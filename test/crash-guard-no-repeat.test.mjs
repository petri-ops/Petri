/**
 * UI-817 / HK-01 — crash-guard 不重复弹历史异常退出提示契约（红绿先行）。
 *
 * 根因：原 readPrevious() 扫描 session-health/ 下所有 cleanExit!==true 记录并保留 30 天，
 * 却从不标记已消费（acknowledged），也不检查最新记录是否已干净退出、也不排除仍存活的兄弟实例。
 * 导致任意一次强杀/开发热重启后，未来 30 天每次启动都反复弹出「上次运行未正常结束」。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createCrashGuard } = require('../src/main/crash-guard.js');

function makeEnv(userDataDir) {
  const crashDumpsDir = path.join(userDataDir, 'crashDumps');
  fs.mkdirSync(crashDumpsDir, { recursive: true });
  return {
    app: {
      getPath: (key) => (key === 'crashDumps' ? crashDumpsDir : userDataDir),
    },
    crashReporter: { start: () => {} },
  };
}

function writeSession(userDataDir, fileName, payload) {
  const dir = path.join(userDataDir, 'session-health');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, JSON.stringify(payload));
  return filePath;
}

test('死进程留下的 unclean 记录仅提示一次，消费后二次启动不再重弹', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-crash-guard-'));
  try {
    const staleId = '11111111-1111-4111-8111-111111111111';
    const stalePath = writeSession(dir, `session-${staleId}.json`, {
      instanceId: staleId,
      pid: 999999,
      startedAt: '2026-12-20T01:00:00.000Z',
      cleanExit: false,
    });

    const first = createCrashGuard({ ...makeEnv(dir), isPidAlive: () => false });
    first.start();
    assert.equal(first.getStatus().uncleanExit, true, '首次启动应提示未正常收尾');
    assert.equal(first.getStatus().previousStartedAt, '2026-12-20T01:00:00.000Z');
    first.markCleanExit();

    const persisted = JSON.parse(fs.readFileSync(stalePath, 'utf8'));
    assert.equal(persisted.acknowledged, true, '已提示的残留记录须落盘标记 acknowledged:true');

    const second = createCrashGuard({ ...makeEnv(dir), isPidAlive: () => false });
    second.start();
    assert.equal(second.getStatus().uncleanExit, false, '二次启动不得重复翻旧账');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('旧 unclean 之后已有更新的 cleanExit:true 记录时，不翻旧账并顺带标记旧记录已消费', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-crash-guard-'));
  try {
    const oldId = '22222222-2222-4222-8222-222222222222';
    const newId = '33333333-3333-4333-8333-333333333333';
    const oldPath = writeSession(dir, `session-${oldId}.json`, {
      instanceId: oldId,
      pid: 888888,
      startedAt: '2026-12-20T01:00:00.000Z',
      cleanExit: false,
    });
    writeSession(dir, `session-${newId}.json`, {
      instanceId: newId,
      pid: 777777,
      startedAt: '2026-12-21T01:00:00.000Z',
      cleanExit: true,
      cleanExitAt: '2026-12-21T02:00:00.000Z',
    });

    const guard = createCrashGuard({ ...makeEnv(dir), isPidAlive: () => false });
    guard.start();
    assert.equal(guard.getStatus().uncleanExit, false, '最新已干净退出时不应再提示更早崩溃');

    const oldPersisted = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
    assert.equal(oldPersisted.acknowledged, true, '被更新的 cleanExit 覆盖的旧记录也须标为 acknowledged:true');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('同目录存在仍存活的兄弟实例（cleanExit:false）时不误报且不修改其记录', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-crash-guard-'));
  try {
    const siblingId = '44444444-4444-4444-8444-444444444444';
    const siblingPayload = {
      instanceId: siblingId,
      pid: 424242,
      startedAt: '2026-12-26T04:00:00.000Z',
      cleanExit: false,
    };
    const siblingPath = writeSession(dir, `session-${siblingId}.json`, siblingPayload);

    const guard = createCrashGuard({
      ...makeEnv(dir),
      isPidAlive: (pid) => pid === 424242,
    });
    guard.start();
    assert.equal(guard.getStatus().uncleanExit, false, '存活兄弟实例不得误报崩溃');

    const persisted = JSON.parse(fs.readFileSync(siblingPath, 'utf8'));
    assert.equal(persisted.acknowledged, undefined, '不得篡改存活兄弟实例的 session 文件');
    assert.deepEqual(persisted, siblingPayload);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
