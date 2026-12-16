/**
 * RUNTIME-HOTSWAP P6 定向测试：壳启动 attach 判定（selectBackendPorts + runtime-state 版本矩阵）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as backendPorts from '../src/main/_backend-ports.js';

const identity = { petri: true, dataDir: '/data/a', instanceId: 'i-1', pid: 4242 };
const reserve = async (preferred) => (preferred === 3001 ? 3002 : 3002);
const state = { version: '0.0.8', pid: 4242, dataDir: '/data/a', minShellVersion: '0.0.7' };

test('selectBackendPorts：同源 dataDir + runtime-state 版本满足 → attachExisting', async () => {
  const result = await backendPorts.selectBackendPorts({
    reserveAvailablePort: reserve,
    isDevMode: true,
    probeIdentity: async () => identity,
    ownDataDir: '/data/a',
    runtimeState: state,
    shellVersion: '0.0.7',
    pidAlive: () => true,
  });
  assert.equal(result.attachExisting, true);
  assert.equal(result.r, 3001);
  assert.equal(result.attachReason, 'ok');
});

test('selectBackendPorts：壳版本低于 minShellVersion 或进程已死 → 拒绝 attach 并回落独立端口', async () => {
  const tooOld = await backendPorts.selectBackendPorts({
    reserveAvailablePort: reserve,
    isDevMode: true,
    probeIdentity: async () => identity,
    ownDataDir: '/data/a',
    runtimeState: { ...state, minShellVersion: '0.1.0' },
    shellVersion: '0.0.7',
    pidAlive: () => true,
  });
  assert.equal(tooOld.attachExisting, false);
  assert.equal(tooOld.r, 3002);

  const deadPid = await backendPorts.selectBackendPorts({
    reserveAvailablePort: reserve,
    isDevMode: true,
    probeIdentity: async () => identity,
    ownDataDir: '/data/a',
    runtimeState: state,
    shellVersion: '0.0.7',
    pidAlive: () => false,
  });
  assert.equal(deadPid.attachExisting, false);
  assert.equal(deadPid.r, 3002);
});

test('selectBackendPorts：无 runtime-state（旧壳升级路径）保持 dataDir 同源判据', async () => {
  const result = await backendPorts.selectBackendPorts({
    reserveAvailablePort: reserve,
    isDevMode: true,
    probeIdentity: async () => identity,
    ownDataDir: '/data/a',
    shellVersion: '0.0.7',
    pidAlive: () => false,
  });
  assert.equal(result.attachExisting, true);
  assert.equal(result.r, 3001);
});
