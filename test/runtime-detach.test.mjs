/**
 * RUNTIME-HOTSWAP P6 定向测试：detach 状态文件与 attach 判定（src/main/runtime-detach.js）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as detach from '../src/main/runtime-detach.js';

test('runtime-state 写入/读取往返；损坏文件返回 null', () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-detach-'));
  const file = detach.runtimeStatePath(storeRoot);
  assert.equal(file, path.join(storeRoot, 'runtime-state.json'));
  assert.equal(detach.readRuntimeState(file), null);

  const state = { version: '0.0.8', port: 3001, pid: 4242, dataDir: '/data/a', slot: '/slots/v2', minShellVersion: '0.0.7' };
  const written = detach.writeRuntimeState(file, state);
  assert.equal(written.ok, true);
  assert.deepEqual(detach.readRuntimeState(file), state);

  fs.writeFileSync(file, '{broken');
  assert.equal(detach.readRuntimeState(file), null);
  fs.writeFileSync(file, '[]');
  assert.equal(detach.readRuntimeState(file), null);
});

test('evaluateAttach：状态/进程/dataDir/壳版本四项判据', () => {
  const base = { dataDir: '/data/a', pid: 4242, minShellVersion: '0.0.7' };
  assert.deepEqual(detach.evaluateAttach({ state: null, ownDataDir: '/data/a', pidAlive: true }), {
    attach: false,
    reason: 'state_missing',
  });
  assert.deepEqual(detach.evaluateAttach({ state: base, ownDataDir: '/data/a', pidAlive: false }), {
    attach: false,
    reason: 'pid_dead',
  });
  assert.deepEqual(detach.evaluateAttach({ state: base, ownDataDir: '/data/b', pidAlive: true }), {
    attach: false,
    reason: 'data_dir_mismatch',
  });
  assert.deepEqual(detach.evaluateAttach({ state: base, ownDataDir: '/data/a', pidAlive: true, shellVersion: '0.0.6' }), {
    attach: false,
    reason: 'shell_too_old',
  });
  assert.deepEqual(detach.evaluateAttach({ state: base, ownDataDir: '/data/a', pidAlive: true, shellVersion: '0.0.7' }), {
    attach: true,
    reason: 'ok',
  });
  assert.deepEqual(detach.evaluateAttach({ state: base, ownDataDir: '/data/a', pidAlive: true, shellVersion: '0.1.0' }), {
    attach: true,
    reason: 'ok',
  });
  // 无 minShellVersion 时不卡壳版本
  assert.equal(detach.evaluateAttach({ state: { dataDir: '/data/a' }, ownDataDir: '/data/a', pidAlive: true, shellVersion: '0.0.1' }).attach, true);
});
