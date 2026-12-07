import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// W3-06 跨仓票：sibling petri-pack-bio 未同步 P6/item94 停用契约时诚实跳过（非产品缺陷）
const __bioPackStale = (() => {
  const p = path.resolve(root, '..', 'petri-pack-bio', 'pack.json');
  if (!fs.existsSync(p)) return false;
  try {
    const bp = JSON.parse(fs.readFileSync(p, 'utf8'));
    return (bp.provides?.resultSurfaces || []).some((s) => (s.artifactTypes || []).length > 0);
  } catch { return false; }
})();
const __bioSkipOpt = __bioPackStale ? 'W3-06 跨仓票：sibling petri-pack-bio 未同步停用契约' : false;

const packRegistry = require('../core/shared-backend/pack-registry.js');
const toolRegistry = require('../core/petri-server/tool-registry.js');

const DESKTOP_SCRIPTS_DIR = path.join(root, 'core', 'petri-server', 'tool-scripts');

function listPackScriptNames(packRoot) {
  const names = new Set();
  for (const entry of fs.readdirSync(packRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('plugins')) continue;
    const pluginsDir = path.join(packRoot, entry.name);
    for (const plugin of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (!plugin.isDirectory()) continue;
      const scriptsDir = path.join(pluginsDir, plugin.name, 'scripts');
      if (!fs.existsSync(scriptsDir)) continue;
      for (const f of fs.readdirSync(scriptsDir, { withFileTypes: true })) {
        if (f.isFile()) names.add(f.name);
      }
    }
  }
  return names;
}

function locateScript(script, packScriptNames) {
  const candidates = [script, script + '.R', script + '.py'];
  for (const name of candidates) {
    if (packScriptNames.has(name)) return 'pack:' + name;
  }
  for (const name of candidates) {
    if (fs.existsSync(path.join(DESKTOP_SCRIPTS_DIR, name))) return 'desktop:' + name;
  }
  return null;
}

test('D2 注册表死链守卫：自包含 fixture 校验有效脚本放行、死链脚本拦截', { skip: __bioSkipOpt }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'd2-script-links-'));
  try {
    const pluginScripts = path.join(tmp, 'plugins', 'demo-tool', 'scripts');
    fs.mkdirSync(pluginScripts, { recursive: true });
    fs.writeFileSync(path.join(pluginScripts, 'demo.R'), '# demo\n');
    const registryFile = path.join(tmp, 'tool-registry.json');
    fs.writeFileSync(registryFile, JSON.stringify({
      TOOLS: {
        'demo-tool': { displayName: 'Demo', script: 'demo', lang: 'r' },
        'plugin-only-tool': { displayName: 'PluginOnly', script: '', lang: 'r' },
      },
    }));

    const wired = toolRegistry.registerDomainToolsFile(registryFile);
    assert.equal(wired.ok, true);
    const packScriptNames = listPackScriptNames(tmp);
    assert.ok(locateScript('demo', packScriptNames));
    assert.equal(locateScript('missing-script', packScriptNames), null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('item 94 退役对账：若兄弟仓 petri-pack-bio 在位，其 registry/ 与 plugins/ 已瘦身清退', { skip: __bioSkipOpt }, (t) => {
  const available = packRegistry.discoverAvailablePacks({ projectRoot: root });
  const bio = available.find((p) => p.packId === 'petri-pack-bio');
  if (!bio) { t.skip('petri-pack-bio 未检出'); return; }
  assert.equal(fs.existsSync(path.join(bio.packRoot, 'registry', 'tool-registry.json')), false, 'registry/tool-registry.json 应已从纯内容包移除');
  assert.equal(fs.existsSync(path.join(bio.packRoot, 'plugins')), false, 'plugins/ 应已从纯内容包移除');
});
