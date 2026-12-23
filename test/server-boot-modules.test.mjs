'use strict';

/**
 * HOST-REMAINING-REFACTOR H1 — server-main 装配块抽出的行为特征化测试
 * （exit-lifecycle / startup-recovery / event-loop-monitor）。
 * 行为基线：抽出前后语义逐项一致（非新增功能）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { installBackendExitLifecycle } = require('../server/boot/exit-lifecycle.js');
const { runStartupRecovery } = require('../server/boot/startup-recovery.js');
const { startEventLoopMonitor } = require('../server/boot/event-loop-monitor.js');

test('exit-lifecycle：SIGTERM 先关 httpServer→再关库（P0-3 有序排水）→2000ms 兜底退出', () => {
  const processRef = new EventEmitter();
  const events = [];
  const db = { closes: 0, close() { this.closes += 1; events.push('db.close'); } };
  const httpServer = { closed: false, close(cb) { this.closed = true; events.push('http.close'); if (cb) cb(); } };
  const exits = [];
  const timeouts = [];
  const state = { installed: false };
  installBackendExitLifecycle({
    db,
    getHttpServer: () => httpServer,
    processRef,
    state,
    log: () => {},
    logWarn: () => {},
    exit: (code) => exits.push(code),
    scheduleTimeout: (fn, ms) => { timeouts.push({ fn, ms, unrefCalled: false }); return { unref() { timeouts[timeouts.length - 1].unrefCalled = true; } }; },
  });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.equal(processRef.listenerCount(sig), 1, `${sig} listener installed`);
  assert.equal(processRef.listenerCount('beforeExit'), 1);
  assert.equal(processRef.listenerCount('exit'), 1);
  processRef.emit('SIGTERM');
  assert.equal(db.closes, 1);
  assert.equal(httpServer.closed, true);
  assert.deepEqual(events, ['http.close', 'db.close']);
  assert.deepEqual(exits, [0], 'httpServer.close callback 触发 exit(0)');
  assert.equal(processRef.listenerCount('SIGTERM'), 0, '一次性监听自移除');
  assert.equal(timeouts.length, 1);
  assert.equal(timeouts[0].ms, 2000);
  assert.equal(timeouts[0].unrefCalled, true);
  // beforeExit / exit 兜底关库并自移除（SIGTERM 已跑 finish 1 次，此处 +1/+1）
  processRef.emit('beforeExit');
  assert.equal(db.closes, 2);
  assert.equal(processRef.listenerCount('beforeExit'), 0);
  processRef.emit('exit');
  assert.equal(db.closes, 3);
  assert.equal(processRef.listenerCount('exit'), 0);
  // 幂等：同 state 再次安装不重复注册
  installBackendExitLifecycle({ db, getHttpServer: () => httpServer, processRef, state });
  assert.equal(processRef.listenerCount('SIGTERM'), 0);
});

test('exit-lifecycle：db.close 抛错不阻断 httpServer 关闭与退出兜底', () => {
  const processRef = new EventEmitter();
  const db = { close() { throw new Error('close boom'); } };
  let closed = false;
  const httpServer = { close(cb) { closed = true; if (cb) cb(); } };
  const exits = [];
  const warns = [];
  installBackendExitLifecycle({
    db,
    getHttpServer: () => httpServer,
    processRef,
    state: { installed: false },
    log: () => {},
    logWarn: (msg) => warns.push(String(msg)),
    exit: (code) => exits.push(code),
    scheduleTimeout: () => ({ unref() {} }),
  });
  processRef.emit('SIGINT');
  assert.equal(closed, true);
  assert.deepEqual(exits, [0]);
  assert.ok(warns.some((w) => w.includes('db.close failed on SIGINT')));
});

test('startup-recovery：中断 analysis/tool_jobs/LoopRun 标记恢复态并逐条日志', () => {
  const calls = { analyses: [], loopRuns: [] };
  const logs = { info: [], error: [] };
  const dbMod = {
    listStalledAnalyses: () => [{ id: 'a1' }],
    updateAnalysis: (id, patch) => calls.analyses.push({ id, patch }),
    markStalledToolJobsRecovery: () => [{ id: 'j1' }],
    listRunningLoopRuns: () => [{ loopRunId: 'lr1', projectId: 'p1', loopStatusJson: '{"x":1}', loopStatusHash: 'h1' }],
    updateLoopRunStatus: (id, patch) => calls.loopRuns.push({ id, patch }),
  };
  const logger = { info: (...a) => logs.info.push(a.join(' ')), error: (...a) => logs.error.push(a.join(' ')) };
  runStartupRecovery({ dbMod, logger });
  assert.equal(calls.analyses.length, 1);
  assert.equal(calls.analyses[0].id, 'a1');
  assert.equal(calls.analyses[0].patch.status, 'failed');
  assert.equal(calls.analyses[0].patch.error, '服务重启时此任务被中断，请重新提交');
  assert.ok(calls.analyses[0].patch.finishedAt);
  assert.equal(calls.loopRuns.length, 1);
  assert.equal(calls.loopRuns[0].id, 'lr1');
  assert.equal(calls.loopRuns[0].patch.loopStatus, 'failed');
  assert.equal(calls.loopRuns[0].patch.hash, 'h1');
  const loopJson = JSON.parse(calls.loopRuns[0].patch.json);
  assert.equal(loopJson.x, 1);
  assert.equal(loopJson.recovery_required, true);
  assert.equal(loopJson.recovery_reason, 'server_restart_during_active_loop');
  assert.ok(logs.info.some((l) => l.includes('1 stalled tasks')));
  assert.ok(logs.info.some((l) => l.includes('1 interrupted tool jobs')));
  assert.ok(logs.info.some((l) => l.includes('LoopRun lr1') && l.includes('recovery_required=true')));
  assert.deepEqual(logs.error, []);
});

test('startup-recovery：整体异常被捕获并记 error 不抛出', () => {
  const errors = [];
  const dbMod = { listStalledAnalyses: () => { throw new Error('db down'); } };
  const logger = { info: () => {}, error: (...a) => errors.push(a.join(' ')) };
  assert.doesNotThrow(() => runStartupRecovery({ dbMod, logger }));
  assert.ok(errors.some((e) => e.includes('[Recovery] Failed:')));
});

test('event-loop-monitor：tick 采样 observeBlock 与 >2000ms 告警；timer unref', () => {
  const times = [1000, 5000, 6100];
  let idx = 0;
  const observed = [];
  const warns = [];
  let enabled = 0;
  let intervalCb = null;
  let intervalMs = 0;
  let unrefCalled = false;
  const perfProbe = { enableProbe: () => { enabled += 1; }, observeBlock: (lag) => observed.push(lag) };
  const timer = startEventLoopMonitor({
    logger: { warn: (msg) => warns.push(String(msg)) },
    tickMs: 1000,
    blockThresholdMs: 2000,
    now: () => times[Math.min(idx++, times.length - 1)],
    setIntervalFn: (cb, ms) => { intervalCb = cb; intervalMs = ms; return { unref() { unrefCalled = true; } }; },
    perfProbe,
  });
  assert.equal(enabled, 1);
  assert.equal(intervalMs, 1000);
  assert.equal(unrefCalled, true);
  assert.ok(timer);
  intervalCb();
  assert.deepEqual(observed, [3000]);
  assert.ok(warns.some((w) => w.includes('blocked ~3000ms')));
  intervalCb();
  assert.deepEqual(observed, [3000, 100]);
  assert.equal(warns.length, 1, 'lag ≤ 阈值不告警');
});
