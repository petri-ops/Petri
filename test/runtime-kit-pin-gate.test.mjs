/**
 * RUNTIME-KIT-EXTRACT K3 定向测试：runtime-kit pin / 符号链接 / 门禁脚本与宿主 adapter 边界。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('runtime-kit-repo.pin.json 与 host/packages/runtime-kit 包级符号链接一致', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime-kit-repo.pin.json'), 'utf8'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'runtime-kit-repo-pin');
  assert.equal(pin.packagesDir, 'host/packages');
  assert.equal(pin.packages['@petri/runtime-kit'], '0.1.1');
  const link = path.join(ROOT, pin.packagesDir, 'runtime-kit');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(ROOT, pin.repo, 'packages', 'runtime-kit')));
});

test('gate:runtime-kit 脚本通过', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/runtime-kit-pin-gate.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /\[runtime-kit-pin\] PASS/);
});

test('Petri 侧引擎 shim 加载 kit 模块（零副本）', async () => {
  const slots = (await import('../src/main/runtime-slots.js')).default;
  assert.equal(typeof slots.resolveActiveSlot, 'function');
  const loader = (await import('../src/main/runtime-kit-loader.js')).default;
  assert.match(loader.resolveRuntimeKitSrcDir(), /runtime-kit[\\/]+src$/);
});

test('宿主 adapter 边界：wiring 留在宿主（require electron），引擎 shim 不 require electron', () => {
  const wiring = fs.readFileSync(path.join(ROOT, 'src/main/runtime-hotswap-wiring.js'), 'utf8');
  assert.match(wiring, /require\("electron"\)/);
  const shim = fs.readFileSync(path.join(ROOT, 'src/main/runtime-slots.js'), 'utf8');
  assert.match(shim, /runtime-kit-loader/);
  assert.ok(!/require\("electron"\)/.test(shim));
});
