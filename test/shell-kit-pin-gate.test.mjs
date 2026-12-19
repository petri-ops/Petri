/**
 * MAIN-REPO-EXTRACT E2 定向测试：shell-kit pin / 符号链接 / 门禁脚本与宿主 adapter 边界。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

test('shell-kit-repo.pin.json 与 host/packages/electron-* 包级符号链接一致', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'shell-kit-repo.pin.json'), 'utf8'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'shell-kit-repo-pin');
  assert.equal(pin.packagesDir, 'host/packages');
  assert.equal(pin.packages['@petri/electron-backend'], '0.1.0');
  assert.equal(pin.packages['@petri/electron-security'], '0.1.0');
  for (const dir of ['electron-backend', 'electron-security']) {
    const link = path.join(ROOT, pin.packagesDir, dir);
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true, `${dir} 必须是符号链接`);
    assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(ROOT, pin.repo, 'packages', dir)));
  }
});

test('gate:shell-kit 脚本通过', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/shell-kit-pin-gate.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /\[shell-kit-pin\] PASS/);
});

test('Petri 侧 adapter 为薄壳（零实现副本），kit 单源加载', () => {
  const adapter = fs.readFileSync(path.join(ROOT, 'src/main/backend-proc-manager.js'), 'utf8');
  assert.ok(adapter.length < 1600, 'backend-proc-manager.js 应为薄 adapter 而非实现副本');
  assert.match(adapter, /packages\/electron-backend\/src\/backend-proc-manager\.js/);
  const hardening = fs.readFileSync(path.join(ROOT, 'src/main/security-hardening.js'), 'utf8');
  assert.match(hardening, /packages\/electron-security\/src\/security-hardening\.js/);
  const { trustedOriginsFromEnv } = require(path.join(ROOT, 'src/main/security-hardening.js'));
  const env = { PETRI_TRUSTED_DESKTOP_ORIGINS: 'http://10.0.0.5:8080,http://localhost:9999' };
  assert.deepEqual(trustedOriginsFromEnv(env), ['http://localhost:9999']);
});

test('兼容 shim 与 kit 真源同一模块实例（显式命名导出）', () => {
  // S-07（2026-12-19）：server/port-guard.js 已本地化（后端不再 require 壳层包）——不再要求与 kit 同一实例；
  // 语义对齐（退出码 77 + tryBindPort 函数）由 cross-layer-stability HK-01 守护。
  const kitPortGuard = require(path.join(ROOT, 'host/packages/electron-backend/src/port-guard.js'));
  const localPortGuard = require(path.join(ROOT, 'server/port-guard.js'));
  assert.equal(typeof localPortGuard.tryBindPort, 'function');
  assert.equal(localPortGuard.PORT_IN_USE_EXIT_CODE, kitPortGuard.PORT_IN_USE_EXIT_CODE);
  const kitReady = require(path.join(ROOT, 'host/packages/electron-backend/src/ready-signal.js'));
  const shimReady = require(path.join(ROOT, 'libs/libcore/ready-signal.js'));
  assert.equal(shimReady.onReady, kitReady.onReady);
  assert.equal(shimReady.signalReady, kitReady.signalReady);
  assert.equal(shimReady.isReady, kitReady.isReady);
  assert.equal(shimReady.getReadyInfo, kitReady.getReadyInfo);
  assert.equal(shimReady.resetReadySignals, kitReady.resetReadySignals);
});
