/**
 * VENDOR-LAYOUT-2026-12-21 — 外部 SDK 挂载点归位 vendor/（HK-01）。
 *
 * owner 2026-12-21 裁决：「后面是独立运行的包 暂时先按照 vendor 处理；7 个包的真实依赖
 * 情况以后逐个核对再拆解」→ host/packages → 根 vendor/（扁平，去掉 packages 层）；
 * 7 个 pin 的 packagesDir → vendor；vendor/README.md + vendor/VENDORED.lock.json 记 provenance；
 * 代码/配置/测试/CI/打包引用同步。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const PINS = [
  'kernel-repo.pin.json', 'host-sdk-repo.pin.json', 'runtime-kit-repo.pin.json', 'pack-kit-repo.pin.json',
  'shell-kit-repo.pin.json', 'skill-kit-repo.pin.json', 'copilot-ui-repo.pin.json',
];

test('vendor/ 挂载点：19 个包级符号链接直挂，host/packages 不再存在', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'vendor')), 'vendor/ 在场');
  assert.equal(fs.existsSync(path.join(ROOT, 'host', 'packages')), false, 'host/packages 已移除');
  const entries = fs.readdirSync(path.join(ROOT, 'vendor'), { withFileTypes: true }).filter((e) => e.isSymbolicLink());
  assert.equal(entries.length, 19, `vendor/ 应有 19 个包级符号链接，实际 ${entries.length}`);
  for (const e of entries) {
    const target = fs.realpathSync(path.join(ROOT, 'vendor', e.name));
    assert.ok(fs.existsSync(target), `vendor/${e.name} 链接可解析`);
  }
  assert.ok(exists('vendor/README.md'), 'vendor/README.md 在场');
  assert.ok(exists('vendor/VENDORED.lock.json'), 'vendor/VENDORED.lock.json 在场');
});

test('pin 的 packagesDir 全部指向 vendor', () => {
  for (const f of PINS) {
    const pin = JSON.parse(read(f));
    assert.equal(pin.packagesDir, 'vendor', `${f} packagesDir=vendor`);
  }
  const lock = JSON.parse(read('vendor/VENDORED.lock.json'));
  assert.equal(lock.kind, 'vendored-sdks-lock');
  assert.equal(lock.repos.length, 7, 'VENDORED.lock 记 7 仓');
  assert.equal(lock.packageCount, 19, 'VENDORED.lock 记 19 包');
  assert.match(lock.note, /待逐个核对真实依赖后拆解/);
  for (const r of lock.repos) {
    const pin = JSON.parse(read(r.pin));
    assert.equal(r.commit, pin.commit, `${r.name} commit 与 pin 一致`);
    assert.equal(r.repo, pin.repo);
  }
});

test('代码/配置/测试/CI/打包无 host/packages 残留（acceptance 历史证据除外）', () => {
  const roots = ['src', 'server', 'libs', 'scripts', 'frontend', 'test', '.github'];
  const files = ['.agents', 'electron-builder.yml', 'package.json', 'knip.json'];
  const hits = [];
  const scan = (rel) => {
    if (rel === 'test/vendor-layout.test.mjs') return; // 本测试自身含断言字符串
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return;
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      if (rel.startsWith('frontend/node_modules') || rel.startsWith('frontend/dist') || rel.includes('/node_modules/')) return;
      for (const name of fs.readdirSync(abs)) {
        if (name === 'node_modules' || name === 'dist' || name === '.git') continue;
        scan(path.join(rel, name));
      }
      return;
    }
    if (!/\.(js|mjs|cjs|ts|tsx|json|yml|yaml|md|cjs)$/.test(rel)) return;
    const text = fs.readFileSync(abs, 'utf8');
    if (/host\/packages/.test(text) || /['"]host['"],\s*['"]packages['"]/.test(text)) hits.push(rel);
  };
  for (const r of roots) scan(r);
  for (const f of files) scan(f);
  for (const f of PINS) scan(f);
  assert.deepEqual(hits, [], `仍残留 host/packages 引用：\n${hits.slice(0, 20).join('\n')}`);
});

test('vendor 布局下关键门禁通过（kernel-repo / copilot-ui / repo-isolation）', () => {
  for (const script of ['scripts/kernel-repo-pin-gate.mjs', 'scripts/copilot-ui-pin-gate.mjs', 'scripts/repo-isolation-gate.mjs']) {
    const r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    assert.equal(r.status, 0, `${script}\n${r.stdout}\n${r.stderr}`);
  }
});
