/**
 * MAIN-REPO-EXTRACT E1 定向测试：pack-kit pin / 符号链接 / 门禁脚本与宿主 adapter 边界。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

test('pack-kit-repo.pin.json 与 host/packages/pack-sdk 包级符号链接一致', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'pack-kit-repo.pin.json'), 'utf8'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'pack-kit-repo-pin');
  assert.equal(pin.packagesDir, 'host/packages');
  assert.equal(pin.packages['@petri/pack-sdk'], '0.1.0');
  const link = path.join(ROOT, pin.packagesDir, 'pack-sdk');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(ROOT, pin.repo, 'packages', 'pack-sdk')));
});

test('gate:pack-kit 脚本通过', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/pack-kit-pin-gate.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /\[pack-kit-pin\] PASS/);
});

test('Petri 侧 shim 加载 kit 模块（零副本），kernelVersion 注入 Petri 根版本', () => {
  const sdk = require(path.join(ROOT, 'host/shared-backend/compat/pack-sdk.js'));
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(sdk.getKernelVersion(), rootPkg.version);
  const shim = fs.readFileSync(path.join(ROOT, 'host/shared-backend/compat/pack-sdk.js'), 'utf8');
  assert.ok(shim.length < 600, 'pack-sdk.js 应为薄 adapter 而非实现副本');
  assert.match(shim, /packages\/pack-sdk\/src\/index\.js/);
});

test('pack-registry adapter：PETRI_PACK_DIRS 发现面留在宿主 adapter', () => {
  const registry = require(path.join(ROOT, 'host/shared-backend/domain/pack-registry.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-pack-adapter-'));
  const prev = process.env.PETRI_PACK_DIRS;
  try {
    const packDir = path.join(tmp, 'env-pack');
    fs.mkdirSync(path.join(packDir, 'skills', 's1'), { recursive: true });
    fs.writeFileSync(path.join(packDir, 'skills', 's1', 'SKILL.md'), '# s1\n');
    fs.writeFileSync(path.join(packDir, 'pack.json'), JSON.stringify({
      packId: 'env-pack', version: '1.0.0', name: 'Env Pack', requires: { core: '>=0.0.1' },
    }));
    process.env.PETRI_PACK_DIRS = packDir;
    const found = registry.discoverAvailablePacks({});
    assert.ok(found.some((p) => p.packId === 'env-pack'));
  } finally {
    if (prev === undefined) delete process.env.PETRI_PACK_DIRS;
    else process.env.PETRI_PACK_DIRS = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
