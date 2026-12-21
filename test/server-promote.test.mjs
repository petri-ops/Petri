/**
 * SERVER-PROMOTE-2026-12-18 — 后端提升为项目根一级目录 server/ 终态契约（HK-01）。
 *
 * 锁定：server/ 为实体顶层目录，server 不存在；host/ 收敛为 SDK 挂载容器；
 * 打包 extraResources from ./server → to server；活动代码/脚本无 server 字面量残留；
 * server 内跨出引用（libs/host-packages）按深度正确回指仓根；后端子域与关键入口随迁可加载。
 * 历史证据（acceptance/、docs/archive/）的路径文本不纳入本契约。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const OLD = 'host' + '/server'; // 拆写避免本测试文件被路径重写脚本命中

function walkCode(rel, out = []) {
  const dir = path.join(ROOT, rel);
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && !e.isSymbolicLink()) walkCode(path.join(rel, e.name), out);
    } else if (/\.(js|mjs|cjs|ts|tsx)$/.test(e.name)) {
      out.push({ rel: path.join(rel, e.name), text: fs.readFileSync(p, 'utf8') });
    }
  }
  return out;
}

test('server/ 为实体顶层目录，server 不存在，host/ 收敛为 SDK 容器', () => {
  assert.equal(exists('server'), true, 'server/ 顶层目录必须在场');
  assert.equal(fs.lstatSync(path.join(ROOT, 'server')).isSymbolicLink(), false, 'server/ 必须是实体目录');
  assert.equal(exists(OLD), false, `${OLD} 必须不存在`);
  // VENDOR-LAYOUT-2026-12-21：host/ 已归位 vendor/（外部 SDK 挂载点）
  assert.equal(fs.existsSync(path.join(ROOT, 'host')), false, 'host/ 已移除（归位 vendor/）');
  assert.ok(fs.existsSync(path.join(ROOT, 'vendor', 'README.md')) && fs.existsSync(path.join(ROOT, 'vendor', 'VENDORED.lock.json')), 'vendor/ 有 README + VENDORED.lock');
});

test('后端关键入口与子域随迁 server/ 且在场', () => {
  for (const rel of [
    'server/server.js', 'server/server-main.js', 'server/db.js', 'server/agent-runner.js',
    'server/loop-orchestrator.js', 'server/agent-task-store.js', 'server/mcp/registry.js',
    'server/domain', 'server/governance', 'server/compat', 'server/agent-tools', 'server/routes',
    'server/ARCHITECTURE.md',
  ]) assert.ok(exists(rel), `${rel} 必须在场`);
});

test('打包 extraResources 以 ./server → server，旧目标清零', () => {
  const yml = read('electron-builder.yml');
  assert.match(yml, /from:\s*\.\/server\s*\n\s*to:\s*server\b/, '打包需含 from ./server → to server');
  assert.equal(/from:\s*\.\/host\/server/.test(yml), false, 'electron-builder 不得再引用旧路径');
  assert.equal(/to:\s*host\/server/.test(yml), false, 'electron-builder 不得再输出到旧路径');
});

test('活动代码/脚本无 server 字面量残留（src/libs/frontend/scripts/build/server）', () => {
  const needle = 'host' + '/server';
  const hits = [];
  for (const d of ['src', 'libs', 'frontend/src', 'scripts', 'build', 'server']) {
    for (const f of walkCode(d)) {
      if (f.text.includes(needle)) hits.push(f.rel);
    }
  }
  assert.deepEqual(hits, [], `旧字面量残留：${hits.slice(0, 20).join(', ')}${hits.length > 20 ? ` …(+${hits.length - 20})` : ''}`);
});

test('server 内跨出引用按文件深度回指仓根：libs / vendor 可解析', () => {
  const SERVER = path.join(ROOT, 'server');
  const bad = [];
  const check = (rel) => {
    const text = read(rel);
    for (const m of text.matchAll(/require\(['"]([^'"]*(?:libs|host\/packages)\/[^'"]+)['"]\)/g)) {
      const target = path.resolve(path.join(ROOT, path.dirname(rel)), m[1]);
      const ok = fs.existsSync(target) || fs.existsSync(target + '.js') || fs.existsSync(path.join(target, 'index.js'));
      if (!ok) bad.push(`${rel}: ${m[1]}`);
    }
  };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.isSymbolicLink()) walk(abs); }
      else if (/\.(js|mjs|cjs)$/.test(e.name)) check(path.relative(ROOT, abs));
    }
  };
  walk(SERVER);
  assert.deepEqual(bad, [], `不可解析的跨出引用：${bad.slice(0, 15).join(', ')}${bad.length > 15 ? ` …(+${bad.length - 15})` : ''}`);
});

test('libs 反指 server 子域用新层级，且不残留旧前缀', () => {
  const needle = 'host' + '/server/';
  const hits = [];
  for (const f of walkCode('libs')) {
    if (f.text.includes(needle)) hits.push(f.rel);
  }
  assert.deepEqual(hits, [], `libs 旧子域路径残留：${hits.join(', ')}`);
});
