// ============================================================
// src/plugin/uninstall.js — uninstall / update-check / startup reload
//
// Extracted from src/plugin-manager.js by BLOCK-9.2 PHASE 3.
// Original location: lines 1204-1283 (uninstallPlugin + uninstallRuntime
// + removePackage), 1304-1322 (checkUpdates), 1326-1398 (loadAllPlugins).
//
// Three startup/teardown lifecycle flows:
//   uninstallPlugin(id): removes a plugin directory + its packages;
//     special cases for runtime/content-plugin/plugin-types.
//   checkUpdates(): compares installed versions vs latest remote manifest
//     and returns an updates[] list. Read-only.
//   loadAllPlugins(): startup-time restore — rehydrates runtime env
//     vars, registers content-plugin docs in globalThis, and pushes
//     tool plugin metadata to petri-server via registerPluginInServer.
// ============================================================

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { getRuntimeBinCandidates } = require('../platform-compat');
const { resolveLibs } = require('../main/core-utils');
const logger = require('../main/shell-logger');
// BLOCK-10-audit-closeout: getPythonRuntimeExecutable lives in
// libs/libcore/runtime-paths.js, NOT in src/platform-compat.js.
// L21 of this file previously tried to destructure it from '../platform-compat'
// and called the missing export as a function — this broke uninstallPlugin
// and surfaced as "[desktop] plugin load failed: getPythonRuntimeExecutable is not a function"
// during the dev Electron boot (loadAllPlugins → uninstallPlugin → runtime check).
// Mirror src/plugin/runtime.js L20: pull it from runtime-paths via __dirname.
const { getPythonRuntimeExecutable, getPythonSitePackagesDir } = require(resolveLibs('libcore/runtime-paths'));
const {
  PLUGINS_DIR,
  RUNTIMES_DIR,
  PROJECT_ROOT,
  getServerConfig,
} = require('./paths');
const pluginLoader = require(path.join(PROJECT_ROOT, 'server', 'plugin-loader.js'));
const {
  getInstalledPlugins,
  removeInstalledPlugin,
  addInstalledPlugin,
} = require('./installed');
const { detectPlatform } = require('./runtime');
const { registerContentPlugin } = require('./content-plugin');
const { registerPluginInServer } = require('./registry');

async function uninstallRuntime(pluginId, plug) {
  const lang = plug.language;
  const runtimeName = lang === 'r' ? 'R' : 'Python';
  const runtimeDir = path.join(RUNTIMES_DIR, runtimeName);

  if (fs.existsSync(runtimeDir)) {
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    logger.info(`[plugin] removed runtime dir: ${runtimeDir}`);
  }

  // 清环境变量（回退到打包内嵌或 null）
  if (lang === 'r') {
    delete process.env.PETRI_R_HOME;
  } else {
    delete process.env.PETRI_PY_HOME;
  }

  removeInstalledPlugin(pluginId);
  logger.info(`[plugin] runtime uninstalled: ${pluginId}`);
}

function removePackage(executor, language, pkgName) {
  try {
    const cfg = getServerConfig();
    const libDir =
      language === 'r'
        ? path.join(cfg.rHome || '', 'library')
        : getPythonSitePackagesDir(process.env.PETRI_PY_HOME || '');
    const pkgPath = path.join(libDir, pkgName);
    if (fs.existsSync(pkgPath)) {
      fs.rmSync(pkgPath, { recursive: true, force: true });
      logger.info(`[plugin] removed package: ${pkgName}`);
    }
  } catch (e) {
    logger.warn(`[plugin] remove package ${pkgName} failed: ${e.message}`);
  }
}

// ── 检查更新 ───────────────────────────────────────────────────

async function loadAllPlugins() {
  const installed = getInstalledPlugins();
  for (const plug of installed) {
    // Runtime 类型：只恢复环境变量，不走 registerPluginInServer
    if (plug.type === 'runtime') {
      const runtimeName = plug.language === 'r' ? 'R' : 'Python';
      const runtimeDir = path.join(RUNTIMES_DIR, runtimeName);
      const platformMatch =
        !plug.platform ||
        (Array.isArray(plug.platform)
          ? plug.platform.includes(detectPlatform())
          : String(plug.platform).split(',').map((s) => s.trim()).includes(detectPlatform()));
      const binExists =
        plug.language === 'r'
          ? getRuntimeBinCandidates('r', process.platform).some((name) =>
              fs.existsSync(path.join(runtimeDir, 'bin', name)),
            )
          : getPythonRuntimeExecutable(runtimeDir, process.platform) !== null;
      if (fs.existsSync(runtimeDir) && platformMatch && binExists) {
        if (plug.language === 'r') process.env.PETRI_R_HOME = runtimeDir;
        else process.env.PETRI_PY_HOME = runtimeDir;
        logger.info(`[plugin] runtime loaded: ${plug.id} → ${runtimeDir}`);
      } else {
        logger.warn(
          `[plugin] runtime ${plug.id} incompatible with ${detectPlatform()} or missing executable, skipping`,
        );
      }
      continue;
    }

    // Content 插件：恢复 docsDir 注册到 globalThis._petriContentPlugins
    if (plug.type === 'content-plugin') {
      const pluginDir = path.join(PLUGINS_DIR, plug.id);
      if (!fs.existsSync(pluginDir)) {
        logger.warn(`[plugin] content-plugin ${plug.id} directory missing, skipping`);
        continue;
      }
      const metaPath = path.join(pluginDir, 'plugin.json');
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        registerContentPlugin(pluginDir, meta);
      } catch (e) {
        logger.warn(`[plugin] content-plugin ${plug.id} load failed: ${e.message}`);
      }
      continue;
    }

    // 普通工具插件
    const pluginDir = path.join(PLUGINS_DIR, plug.id);
    if (!fs.existsSync(pluginDir)) {
      logger.warn(`[plugin] ${plug.id} directory missing, skipping`);
      continue;
    }
    const metaPath = path.join(pluginDir, 'plugin.json');
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (plug.type !== 'runtime') {
        const scriptFingerprint = pluginLoader.computePluginFingerprint(
          { ...meta, pluginDir, scriptPath: path.join(pluginDir, 'scripts') },
          fs.existsSync(path.join(pluginDir, 'tool-definition.json'))
            ? JSON.parse(fs.readFileSync(path.join(pluginDir, 'tool-definition.json'), 'utf8'))
            : null
        );
        if (scriptFingerprint && !plug.scriptFingerprint) {
          addInstalledPlugin({ ...plug, scriptFingerprint });
        }
      }
      registerPluginInServer(pluginDir, meta);
    } catch (e) {
      logger.warn(`[plugin] load ${plug.id} failed: ${e.message}`);
    }
  }
}

// Suppress unused-import lint for execFile (kept for future helper expansion)
void execFile;

module.exports = {
  uninstallRuntime,
  removePackage,
  loadAllPlugins,
};
