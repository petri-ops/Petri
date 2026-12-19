#!/usr/bin/env node
/**
 * scripts/install-core-deps.mjs
 *
 * postinstall hook: install node_modules for the embedded core servers
 * (server), which are spawned as child processes at
 * runtime and packaged verbatim via electron-builder extraResources.
 *
 * These directories have their own package.json but their node_modules are
 * gitignored, so a fresh clone needs them installed. We only install when
 * needed to keep repeat `npm install` fast: missing node_modules, or the
 * dependency manifest changed since the last install.
 *
 * ── Lock stamp（FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-05）─────────────────
 * 此前只在 node_modules 缺失时安装：server/package-lock.json 变更后既有安装不会失效，
 * 本机会一直跑旧依赖。现把安装时的依赖清单指纹写进 <dir>/node_modules/.petri-lock-stamp，
 * 指纹不一致（含首次升级到本机制时的「无戳」）即重装；有 lock 走 `npm ci` 保证可复现。
 *
 * ── Native module ABI (dev vs packaged) ────────────────────────────────────
 * In DEV the r/py servers run under the *system* Node (see src/main.js
 * resolveNodeBin(): it uses `which node` in dev mode), so their native
 * modules must be compiled for the *system* Node ABI. At pack time
 * build/afterPack.js overwrites them with the Electron-rebuilt binaries
 * (Electron-ABI, e.g. 149 for Electron 44.x) for the packaged app, so a fresh `npm install` with
 * `--ignore-scripts` leaves core/* with NO usable native binary for dev.
 *
 * We therefore rebuild the native modules here for the *current* system Node
 * and skip the rebuild only when they already load cleanly under it. This
 * prevents the petri-server "ERR_DLOPEN_FAILED / NODE_MODULE_VERSION mismatch"
 * crash that otherwise appears after a fresh clone or a Node upgrade
 * (e.g. Node 23 → 24 ABI 131 → 137).
 *
 * Escape hatches:
 *   PETRI_SKIP_CORE_INSTALL=1   skip entirely (e.g. offline CI that pre-installs)
 *   PETRI_FORCE_CORE_INSTALL=1  reinstall even if node_modules exists
 *
 * ── RELEASE-PACK-CORE-DEPS（2026-12-03，v0.0.5 Windows 包缺依赖根因修复）────
 * ①spawn 根修：win32 上 spawnSync('npm.cmd', …) 不带 shell 在 Node ≥18.20
 *   （CVE-2024-27980 收紧）直接 EINVAL（status=null）。v0.0.5 CI 日志
 *   「npm ci exited null」即此——core 依赖从未真正安装，包内缺 multer/pdfjs-dist
 *   → files/knowledge 路由整域 404。现统一「node + npm-cli.js」直调（跨平台
 *   确定性），npm-cli 不可解析才回退 npm 可执行名（Windows 回退补 shell:true）。
 * ②fail-closed：CI=true（或 PETRI_CORE_DEPS_STRICT=1）下安装失败退出非零，
 *   不再打警告继续出包；本地 dev 保持警告语义（afterPack 完整性门兜发布面）。
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LOCK_STAMP = '.petri-lock-stamp';

/** 依赖清单指纹：sha256(lockfile 原文；无 lock 时取 package.json 原文)。 */
export function lockStamp(manifestSource) {
  return createHash('sha256').update(String(manifestSource ?? '')).digest('hex');
}

/** 是否需要（重）装：缺 node_modules / 强制 / 指纹与安装时留下的戳不一致（含无戳）。 */
export function needsCoreInstall({ hasNodeModules, force, stampMatches }) {
  return !hasNodeModules || Boolean(force) || !stampMatches;
}

function readStamp(dir) {
  const file = join(dir, 'node_modules', LOCK_STAMP);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')).lockSha256 || null;
  } catch {
    return null;
  }
}

function writeStamp(dir, sha256) {
  try {
    writeFileSync(join(dir, 'node_modules', LOCK_STAMP), `${JSON.stringify({ schemaVersion: 1, lockSha256: sha256 }, null, 2)}\n`);
  } catch {
    // node_modules 不可写：戳写不进去，下一次 postinstall 仍会按「无戳」重装。
  }
}

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_SERVERS = ['server']; // BLOCK-30 P1: 独立 Python 后端已摘除
// Native modules in the core servers that must match the system Node ABI.
// `binary` is the compiled addon file name (convention: name with - → _).
const NATIVE_MODULES = [{ name: 'better-sqlite3', binary: 'better_sqlite3.node' }];

/**
 * RELEASE-PACK-CORE-DEPS / HK-01-R1 — npm 调用形态解析（可注入、无副作用）。
 *
 * 统一优先「node + npm-cli.js」直调：不依赖 .cmd spawn 语义（Windows EINVAL
 * 根因面）、不依赖 PATH；npm-cli 不可解析才回退 npm 可执行名，Windows 回退
 * 必须 shell:true（.cmd 只能经 shell 起进程）。
 */
export function resolveNpmInvocation({
  platform = process.platform,
  execPath = process.execPath,
  existsSync: exists = existsSync,
} = {}) {
  // Node 官方包布局：<prefix>/bin/node + <prefix>/node_modules/npm；Homebrew 等布局：
  // <prefix>/bin/node + <prefix>/lib/node_modules/npm。两者都走 node 直调，不依赖 PATH。
  const npmCliCandidates = [
    join(dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const npmCli = npmCliCandidates.find((candidate) => exists(candidate));
  if (npmCli) return { cmd: execPath, baseArgs: [npmCli], shell: false };
  if (platform === 'win32') return { cmd: 'npm.cmd', baseArgs: [], shell: true };
  return { cmd: 'npm', baseArgs: [], shell: false };
}

function makeNpmRunner(invocation) {
  return (args, opts = {}) =>
    spawnSync(invocation.cmd, [...invocation.baseArgs, ...args], { shell: invocation.shell, ...opts });
}

// Locate the compiled addon binary for a nested native module. Prefers
// build/Release/<binary>, falling back to a prebuilds/ N-API binary if one
// exists. Returns null when no candidate binary is present at all.
function nativeModuleBinaryPath(modDir) {
  const release = join(modDir, 'build', 'Release', 'better_sqlite3.node');
  if (existsSync(release)) return release;
  const pre = join(modDir, 'prebuilds');
  if (existsSync(pre)) {
    for (const plat of readdirSync(pre)) {
      const cand = join(pre, plat, 'node.napi.gnu.node');
      if (existsSync(cand)) return cand;
    }
  }
  return null;
}

// Returns true when every native module's compiled addon loads cleanly under
// the current system Node (i.e. its .node was built for this ABI).
//
// We `require()` the *specific .node binary file* — NOT the package — because
// a bare `require('better-sqlite3')` resolves upward to the hoisted root copy
// and masks a stale/missing nested binary, and the package entry can even
// resolve a fallback addon. Requiring the file directly makes dlopen fail
// (ERR_DLOPEN_FAILED / MODULE_NOT_FOUND) when it is missing or ABI-mismatched,
// which is exactly the condition we must detect and rebuild.
function nativeModulesLoad(dir, nodeBin) {
  for (const { name } of NATIVE_MODULES) {
    const modDir = join(dir, 'node_modules', name);
    if (!existsSync(modDir)) return false;
    const bin = nativeModuleBinaryPath(modDir);
    if (!bin) return false;
    const res = spawnSync(
      nodeBin,
      ['-e', `require(${JSON.stringify(bin)})`],
      { cwd: dir, stdio: 'ignore' }
    );
    if (res.status !== 0) return false;
  }
  return true;
}

// Rebuild native modules for the current system Node. Tolerant: a build
// failure only warns (the app can still run; user can rebuild manually).
function rebuildNative(dir, runNpm) {
  const names = NATIVE_MODULES.map((m) => m.name);
  const res = runNpm(['rebuild', ...names], { cwd: dir, stdio: 'inherit' });
  if (res.status !== 0) {
    console.warn(
      `[install-core-deps] ${dir}: native rebuild exited ${res.status}. ` +
        `If the backend fails to start, run \`npm rebuild --prefix ${dir} ${names.join(' ')}\` manually.`
    );
  }
}

function main() {
  if (process.env.PETRI_SKIP_CORE_INSTALL === '1') {
    console.log('[install-core-deps] skipped (PETRI_SKIP_CORE_INSTALL=1)');
    process.exit(0);
  }

  const force = process.env.PETRI_FORCE_CORE_INSTALL === '1';
  // RELEASE-PACK-CORE-DEPS ②——CI（或显式严格开关）下安装失败=红，不再 fail-open 出坏包。
  const strict = process.env.CI === 'true' || process.env.PETRI_CORE_DEPS_STRICT === '1';
  const runNpm = makeNpmRunner(resolveNpmInvocation());
  const nodeBin = process.execPath; // the Node running this postinstall
  const abi = process.versions.modules;

  for (const rel of CORE_SERVERS) {
    const dir = join(REPO_ROOT, rel);
    if (!existsSync(join(dir, 'package.json'))) {
      console.log(`[install-core-deps] ${rel}: no package.json, skip`);
      continue;
    }

    const hasNodeModules = existsSync(join(dir, 'node_modules'));
    const lockFile = join(dir, 'package-lock.json');
    const manifestFile = existsSync(lockFile) ? lockFile : join(dir, 'package.json');
    const stamp = lockStamp(readFileSync(manifestFile));
    const stampMatches = hasNodeModules && readStamp(dir) === stamp;

    if (needsCoreInstall({ hasNodeModules, force, stampMatches })) {
      // 首装或依赖清单变更：有 lock 走 ci（干净、可复现），否则 install；跳过 lifecycle
      // 脚本（native 随后统一重建）。强制重装维持 npm install 语义。
      const args = !force && existsSync(lockFile) ? ['ci', '--ignore-scripts'] : ['install', '--ignore-scripts'];
      const why = !hasNodeModules
        ? 'fresh clone'
        : force
          ? 'PETRI_FORCE_CORE_INSTALL=1'
          : 'dependency manifest changed since last install';
      console.log(`[install-core-deps] ${rel}: npm ${args.join(' ')} (${why}) …`);
      const res = runNpm(args, { cwd: dir, stdio: 'inherit' });
      if (res.status !== 0) {
        const message =
          `[install-core-deps] ${rel}: npm ${args[0]} exited ${res.status}` +
          `${res.error ? ` (${res.error.code || res.error.message})` : ''}. ` +
          `The desktop app will still install; run \`npm install --prefix ${rel}\` manually if the backend fails to start.`;
        if (strict) {
          console.error(
            `${message}\n` +
              `[install-core-deps] strict（CI/PETRI_CORE_DEPS_STRICT=1）：core 依赖缺失会让打包后端缺 multer 等路由依赖（RELEASE-PACK-CORE-DEPS 实机案底），构建必须红。` +
              `如确需跳过设 PETRI_SKIP_CORE_INSTALL=1。`
          );
          process.exit(1);
        }
        console.warn(message);
        if (!existsSync(join(dir, 'node_modules'))) continue; // nothing to rebuild yet
      } else {
        writeStamp(dir, stamp);
      }
    }

    // Ensure native modules match the current system Node ABI.
    if (nativeModulesLoad(dir, nodeBin)) {
      console.log(`[install-core-deps] ${rel}: native modules OK for Node ABI ${abi}, skip rebuild`);
    } else {
      console.log(`[install-core-deps] ${rel}: rebuilding native modules for Node ABI ${abi} …`);
      rebuildNative(dir, runNpm);
    }
  }
}

// 副作用守卫：仅直接执行时跑主流程；被测试 import 时只暴露纯函数
//（HK-01-R1 消费 resolveNpmInvocation，不得触发安装）。
const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) main();
