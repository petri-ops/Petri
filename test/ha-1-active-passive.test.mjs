/**
 * HA-1 HK-01 — 主备 + 独占状态卷（Q8）验收：
 *  - 单写者租约/fencing/状态抽象/审批一次消费（模块级 + 跨实例）
 *  - 双副本故障注入：主实例 SIGKILL → 备实例租约过期接管；SSE 游标重放不丢事件
 *  - 在途工具回调/幂等台账跨实例：重复回调不重复执行工具、遗留 running 任务有终态、审批不重复消费
 *  - 回滚单实例：同一 state.json 由单实例模式接管，任务/事件保留、新增任务可用
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  HA_FEATURE,
  createHaVolumeStore,
} from '../scripts/kernel-protocol-ha.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const SCHEMA_PATH = path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json');
const FREEZE_PATH = path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.freeze.json');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startHaServer({ role, volumeDir, token, instanceId, leaseTtlMs = 600, promotePollMs = 40, env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      SERVER_SCRIPT,
      '--port', '0',
      '--ha-volume-dir', volumeDir,
      '--ha-role', role,
      '--ha-lease-ttl-ms', String(leaseTtlMs),
      '--ha-promote-poll-ms', String(promotePollMs),
      '--ha-instance-id', instanceId,
    ], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error(`ha loopback server startup timeout role=${role}`));
    }, 15000);
    if (typeof timer.unref === 'function') timer.unref();
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        let message = null;
        try { message = JSON.parse(line); } catch { message = null; }
        if (message && message.event === 'listening' && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ child, port: message.port, listening: message, role });
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`ha loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
    });
  });
}

function stopChild(child, signal = 'SIGTERM') {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) { resolve(); return; }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve();
    }, 3000);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill(signal); } catch { clearTimeout(timer); resolve(); }
  });
}

function rawHttp(port, method, pathname, { token = '', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const headers = {
      Accept: 'application/json',
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        resolve({ status: res.statusCode || 0, json, text });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function openSse(port, pathname, token) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: pathname,
      method: 'GET',
      headers: { Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }, (res) => {
      let text = '';
      let ended = false;
      const waiters = new Set();
      const notify = () => {
        for (const waiter of [...waiters]) {
          if (waiter.predicate(text) || (waiter.wantEnd && ended)) {
            waiters.delete(waiter);
            clearTimeout(waiter.timer);
            waiter.resolve(text);
          }
        }
      };
      res.on('data', (chunk) => { text += chunk.toString('utf8'); notify(); });
      res.on('end', () => { ended = true; notify(); });
      res.on('error', () => { ended = true; notify(); });
      resolve({
        status: res.statusCode || 0,
        text: () => text,
        waitFor(predicate, timeoutMs = 4000, wantEnd = false) {
          if (predicate(text) || (wantEnd && ended)) return Promise.resolve(text);
          return new Promise((ok, bad) => {
            const waiter = {
              predicate,
              wantEnd,
              resolve: ok,
              timer: setTimeout(() => {
                waiters.delete(waiter);
                bad(new Error(`SSE wait timeout; text=${text.slice(0, 300)}`));
              }, timeoutMs),
            };
            waiters.add(waiter);
          });
        },
        close() { try { res.destroy(); } catch { /* ignore */ } try { req.destroy(); } catch { /* ignore */ } },
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function parseSseEvents(text) {
  const events = [];
  for (const frame of text.split(/\n\n/)) {
    const data = frame.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
    if (!data) continue;
    try { events.push(JSON.parse(data)); } catch { /* partial frame */ }
  }
  return events;
}

let requestSeq = 0;
function rpc(port, token, kind, payload = {}) {
  requestSeq += 1;
  return rawHttp(port, 'POST', '/protocol/v1/rpc', {
    token,
    body: { protocolVersion: 1, id: `ha_req_${requestSeq}`, kind, payload },
  });
}

async function waitForHealth(port, predicate, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await rawHttp(port, 'GET', '/healthz');
      if (predicate(last)) return last;
    } catch { /* server may be restarting */ }
    await sleep(30);
  }
  throw new Error(`health condition timeout; last=${last ? last.text : 'none'}`);
}

async function waitForTask(port, token, taskId, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let lastTask = null;
  while (Date.now() < deadline) {
    const exported = await rpc(port, token, 'export_state', {});
    if (exported.status === 200 && exported.json && exported.json.ok) {
      const tasks = exported.json.result && exported.json.result.data && Array.isArray(exported.json.result.data.tasks)
        ? exported.json.result.data.tasks
        : [];
      lastTask = tasks.find((task) => task && task.id === taskId) || null;
      if (lastTask && predicate(lastTask)) return lastTask;
    }
    await sleep(30);
  }
  throw new Error(`task condition timeout taskId=${taskId} last=${JSON.stringify(lastTask)}`);
}

async function startToolTask(port, token, taskId, goalPayload) {
  const accepted = await rpc(port, token, 'run_task', {
    task: {
      id: taskId,
      goal: JSON.stringify(goalPayload),
      tools: ['echo'],
      permissions: ['read'],
    },
    context: { async: true },
  });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.json && accepted.json.ok, true);
  assert.equal(accepted.json.result && accepted.json.result.status, 'accepted');
}

test('HA-1 状态卷：单写者租约/fencing/状态抽象/审批跨实例一次消费（不重复消费）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ha-store-'));
  try {
    let now = 1_000_000;
    const clock = () => now;
    const storeA = createHaVolumeStore({ volumeDir: tmp, instanceId: 'inst-a', leaseTtlMs: 1000, now: clock, lockTimeoutMs: 500 });
    const storeB = createHaVolumeStore({ volumeDir: tmp, instanceId: 'inst-b', leaseTtlMs: 1000, now: clock, lockTimeoutMs: 500 });
    assert.equal(HA_FEATURE, 'ha_active_passive');

    const acquiredA = storeA.tryAcquireLease();
    assert.equal(acquiredA.ok, true);
    assert.equal(acquiredA.lease.epoch, 1);
    assert.equal(acquiredA.lease.fencingToken, 1);
    const heldB = storeB.tryAcquireLease();
    assert.equal(heldB.ok, false);
    assert.equal(heldB.code, 'lease_held');

    const stateA = {
      sessions: [{ id: 's1', taskId: 't1' }],
      tasks: [{ id: 't1', status: 'completed', output: 'ok' }],
      checkpoints: [],
      memories: [],
      metadata: { protocolVersion: 1 },
    };
    const persistedA = storeA.persistState({
      lease: acquiredA.lease,
      data: stateA,
      events: { t1: [{ protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {}, ts: '2026-12-15T00:00:00.000Z' }] },
      ha: { toolCalls: [{ callId: 'call_1', taskId: 't1', idempotencyKey: 'idem_1', status: 'completed' }] },
    });
    assert.equal(persistedA.ok, true);
    assert.equal(persistedA.revision, 1);
    assert.equal(persistedA.fencingToken, 1);

    now += 500;
    const renewedA = storeA.renewLease(acquiredA.lease);
    assert.equal(renewedA.ok, true);
    const leaseA = renewedA.lease;

    const approval = storeA.approvalCreate(leaseA, {
      taskId: 't1',
      toolName: 'workspace_exec',
      fingerprint: 'fp_exec_1',
      guardKey: 'tool:workspace_exec',
    });
    assert.equal(approval.ok, true);
    assert.equal(approval.created, true);
    const decided = storeA.approvalDecide(leaseA, {
      requestId: approval.request.requestId,
      decision: 'approve',
      actor: 'owner',
      reason: 'ha approval',
    });
    assert.equal(decided.ok, true);
    assert.equal(decided.request.status, 'approved');

    // 租约过期 → B 接管（epoch/fencing token 递增）；A 变旧主被 fencing。
    now = leaseA.expiresAt + 1;
    const acquiredB = storeB.tryAcquireLease();
    assert.equal(acquiredB.ok, true);
    assert.equal(acquiredB.lease.epoch, 2);
    assert.equal(acquiredB.lease.fencingToken, 2);
    assert.throws(
      () => storeA.persistState({ lease: leaseA, data: { tasks: [{ id: 't1', status: 'failed' }] }, events: {}, ha: { toolCalls: [] } }),
      (error) => error && error.code === 'fenced_out',
      '旧主写入必须被 fenced_out 拒绝',
    );
    assert.equal(storeB.readState().data.tasks[0].status, 'completed', '旧主不得覆盖新主可见状态');
    assert.equal(storeA.renewLease(leaseA).code, 'fenced_out', '旧主续租必须被拒绝');

    const persistedB = storeB.persistState({
      lease: acquiredB.lease,
      data: {
        sessions: [{ id: 's1', taskId: 't1' }],
        tasks: [
          { id: 't1', status: 'completed', output: 'ok' },
          { id: 't2', status: 'completed', output: 'after-failover' },
        ],
        checkpoints: [],
        memories: [],
        metadata: { protocolVersion: 1 },
      },
      events: { t1: storeB.readState().events.t1, t2: [{ protocolVersion: 1, taskId: 't2', seq: 1, type: 'task_started', data: {}, ts: '2026-12-15T00:00:01.000Z' }] },
      ha: { toolCalls: storeB.readState().ha.toolCalls },
    });
    assert.equal(persistedB.revision, 2);
    assert.equal(persistedB.fencingToken, 2);

    // 审批跨实例：B 首次消费成功；重复消费被拒；旧主 A 消费被 fencing。
    const consumed1 = storeB.approvalConsume(acquiredB.lease, { requestId: approval.request.requestId, fingerprint: 'fp_exec_1' });
    assert.equal(consumed1.approved, true);
    assert.equal(consumed1.consumedEpoch, 2);
    assert.equal(consumed1.consumedFencingToken, 2);
    const consumed2 = storeB.approvalConsume(acquiredB.lease, { requestId: approval.request.requestId, fingerprint: 'fp_exec_1' });
    assert.equal(consumed2.approved, false);
    assert.equal(consumed2.errorCode, 'approval_already_used');
    assert.equal(consumed2.status, 'consumed');
    assert.throws(
      () => storeA.approvalConsume(leaseA, { requestId: approval.request.requestId, fingerprint: 'fp_exec_1' }),
      (error) => error && error.code === 'fenced_out',
      '旧主不得消费审批',
    );

    const approval2 = storeB.approvalCreate(acquiredB.lease, { taskId: 't2', toolName: 'workspace_replace', fingerprint: 'fp_rep_2' });
    assert.equal(approval2.ok, true);
    assert.equal(storeB.approvalDecide(acquiredB.lease, { requestId: approval2.request.requestId, decision: 'approve' }).ok, true);
    const wrongFp = storeB.approvalConsume(acquiredB.lease, { requestId: approval2.request.requestId, fingerprint: 'wrong' });
    assert.equal(wrongFp.approved, false);
    assert.equal(wrongFp.errorCode, 'approval_fingerprint_mismatch');
    const rightFp = storeB.approvalConsume(acquiredB.lease, { requestId: approval2.request.requestId, fingerprint: 'fp_rep_2' });
    assert.equal(rightFp.approved, true);

    // protocol v1 schema SHA 不变
    const schemaSha = crypto.createHash('sha256').update(fs.readFileSync(SCHEMA_PATH)).digest('hex');
    const freeze = JSON.parse(fs.readFileSync(FREEZE_PATH, 'utf8'));
    assert.equal(schemaSha, freeze.sha256 || freeze.schemaSha256);
    assert.equal(schemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HA-1 主备切换故障注入：SIGKILL 主实例 → 备接管；SSE 游标重放不丢事件；standby 拒写', { timeout: 30000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ha-failover-'));
  const token = crypto.randomBytes(18).toString('hex');
  let primary = null;
  let standby = null;
  try {
    primary = await startHaServer({ role: 'primary', volumeDir: tmp, token, instanceId: 'primary-a', leaseTtlMs: 700, promotePollMs: 30 });
    standby = await startHaServer({ role: 'standby', volumeDir: tmp, token, instanceId: 'standby-b', leaseTtlMs: 700, promotePollMs: 30 });
    const healthPrimary = await waitForHealth(primary.port, (res) => res.status === 200 && res.json && res.json.ha && res.json.ha.role === 'active');
    assert.equal(healthPrimary.json.ha.lease.epoch, 1);
    await waitForHealth(standby.port, (res) => res.status === 503 && res.json && res.json.ha && res.json.ha.role === 'standby');

    const caps = await rpc(primary.port, token, 'capabilities', {});
    assert.equal(caps.json && caps.json.ok, true);
    assert.ok(caps.json.result.features.includes(HA_FEATURE));

    const standbyRpc = await rpc(standby.port, token, 'describe', {});
    assert.equal(standbyRpc.status, 503);
    assert.equal(standbyRpc.json && standbyRpc.json.error && standbyRpc.json.error.code, 'not_leader');

    const run = await rpc(primary.port, token, 'run_task', { task: { id: 'ha_t1', goal: 'hello-ha' }, context: {} });
    assert.equal(run.status, 200);
    assert.equal(run.json && run.json.ok, true);
    assert.equal(run.json.result && run.json.result.status, 'completed');
    assert.equal(run.json.result.output, 'done:hello-ha');

    const eventsPrimary = await rawHttp(primary.port, 'GET', '/protocol/v1/events?taskId=ha_t1&after=0', { token });
    assert.equal(eventsPrimary.status, 200);
    const listBefore = parseSseEvents(eventsPrimary.text);
    assert.ok(listBefore.length >= 3);
    assert.deepEqual(listBefore.map((event) => event.seq), Array.from({ length: listBefore.length }, (_, index) => index + 1));
    assert.equal(listBefore.at(-1).type, 'task_completed');

    // 主实例模拟崩溃（不释放租约）；备实例等租约过期后接管。
    await stopChild(primary.child, 'SIGKILL');
    primary = null;
    const healthPromoted = await waitForHealth(standby.port, (res) => res.status === 200 && res.json && res.json.ha && res.json.ha.role === 'active', 8000);
    assert.equal(healthPromoted.json.ha.lease.epoch, 2);
    assert.equal(healthPromoted.json.ha.lease.fencingToken, 2);

    const replay = await rawHttp(standby.port, 'GET', '/protocol/v1/events?taskId=ha_t1&after=0', { token });
    assert.equal(replay.status, 200);
    const listAfter = parseSseEvents(replay.text);
    assert.deepEqual(listAfter, listBefore, '切换后事件游标重放不得丢事件/不得改序号');
    const partial = await rawHttp(standby.port, 'GET', '/protocol/v1/events?taskId=ha_t1&after=2', { token });
    assert.deepEqual(parseSseEvents(partial.text), listBefore.slice(2), 'after 游标续传一致');
    const exported = await rpc(standby.port, token, 'export_state', {});
    assert.equal(exported.status, 200);
    assert.equal(exported.json.result.data.tasks.find((task) => task.id === 'ha_t1').status, 'completed');

    const run2 = await rpc(standby.port, token, 'run_task', { task: { id: 'ha_t2', goal: 'after-failover' }, context: {} });
    assert.equal(run2.status, 200);
    assert.equal(run2.json.ok, true);
    assert.equal(run2.json.result.status, 'completed');
    assert.equal(await waitForTask(standby.port, token, 'ha_t2', (task) => task.status === 'completed') !== null, true);
  } finally {
    if (primary) await stopChild(primary.child);
    if (standby) await stopChild(standby.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HA-1 在途工具回调/幂等跨实例：重复回调不重复执行工具、running 任务有 failover 终态', { timeout: 30000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ha-tool-'));
  const token = crypto.randomBytes(18).toString('hex');
  let primary = null;
  let standby = null;
  let sseDone = null;
  let sseInflight = null;
  try {
    primary = await startHaServer({ role: 'primary', volumeDir: tmp, token, instanceId: 'primary-a', leaseTtlMs: 700, promotePollMs: 30 });
    standby = await startHaServer({ role: 'standby', volumeDir: tmp, token, instanceId: 'standby-b', leaseTtlMs: 700, promotePollMs: 30 });
    await waitForHealth(primary.port, (res) => res.status === 200 && res.json && res.json.ha && res.json.ha.role === 'active');
    await waitForHealth(standby.port, (res) => res.status === 503 && res.json && res.json.ha && res.json.ha.role === 'standby');

    // A: 完成一次工具回调（写入 completed 幂等台账）。
    await startToolTask(primary.port, token, 'ha_t_done', { text: 'done-tool' });
    sseDone = await openSse(primary.port, '/protocol/v1/events?taskId=ha_t_done&after=0', token);
    const doneText = await sseDone.waitFor((text) => text.includes('"type":"tool_call"'), 4000);
    const doneToolCall = parseSseEvents(doneText).find((event) => event.type === 'tool_call');
    assert.ok(doneToolCall && doneToolCall.data && doneToolCall.data.callId);
    const doneResult = await rawHttp(primary.port, 'POST', '/protocol/v1/tool-result', {
      token,
      body: {
        protocolVersion: 1,
        taskId: 'ha_t_done',
        callId: doneToolCall.data.callId,
        idempotencyKey: doneToolCall.data.idempotencyKey,
        result: { ok: true, data: { echoed: 'done-tool' } },
      },
    });
    assert.equal(doneResult.status, 200);
    assert.equal(doneResult.json.result.accepted, true);
    await sseDone.waitFor((text) => text.includes('"type":"task_completed"'), 4000);
    sseDone.close();
    sseDone = null;
    const doneEventsBefore = parseSseEvents((await rawHttp(primary.port, 'GET', '/protocol/v1/events?taskId=ha_t_done&after=0', { token })).text);
    assert.equal(doneEventsBefore.filter((event) => event.type === 'tool_call').length, 1);

    // B: 发起第二个工具任务但暂不回调（在途 pending tool call）。
    await startToolTask(primary.port, token, 'ha_t_inflight', { text: 'inflight-tool' });
    sseInflight = await openSse(primary.port, '/protocol/v1/events?taskId=ha_t_inflight&after=0', token);
    const inflightText = await sseInflight.waitFor((text) => text.includes('"type":"tool_call"'), 4000);
    const inflightToolCall = parseSseEvents(inflightText).find((event) => event.type === 'tool_call');
    assert.ok(inflightToolCall && inflightToolCall.data && inflightToolCall.data.callId);
    sseInflight.close();
    sseInflight = null;

    // 故障注入：主实例 SIGKILL；备实例接管。
    await stopChild(primary.child, 'SIGKILL');
    primary = null;
    await waitForHealth(standby.port, (res) => res.status === 200 && res.json && res.json.ha && res.json.ha.role === 'active', 8000);

    const inflightEvents = parseSseEvents((await rawHttp(standby.port, 'GET', '/protocol/v1/events?taskId=ha_t_inflight&after=0', { token })).text);
    assert.equal(inflightEvents.filter((event) => event.type === 'tool_call').length, 1, '在途工具调用只记录一次');
    const terminal = inflightEvents.at(-1);
    assert.equal(terminal.type, 'task_failed');
    assert.equal(terminal.data && terminal.data.error && terminal.data.error.code, 'failover_interrupted');
    assert.deepEqual(inflightEvents.map((event) => event.seq), Array.from({ length: inflightEvents.length }, (_, index) => index + 1));
    const inflightTask = await waitForTask(standby.port, token, 'ha_t_inflight', (task) => task.status === 'failed');
    assert.equal(inflightTask.error && inflightTask.error.code, 'failover_interrupted');

    // 已完成的工具回调在新主重放：返回 duplicate，不产生新事件、不再执行工具。
    const duplicateDone = await rawHttp(standby.port, 'POST', '/protocol/v1/tool-result', {
      token,
      body: {
        protocolVersion: 1,
        taskId: 'ha_t_done',
        callId: doneToolCall.data.callId,
        idempotencyKey: doneToolCall.data.idempotencyKey,
        result: { ok: true, data: { echoed: 'done-tool' } },
      },
    });
    assert.equal(duplicateDone.status, 200);
    assert.equal(duplicateDone.json.result.duplicate, true);
    const doneEventsAfter = parseSseEvents((await rawHttp(standby.port, 'GET', '/protocol/v1/events?taskId=ha_t_done&after=0', { token })).text);
    assert.deepEqual(doneEventsAfter, doneEventsBefore, '重复回调不得新增事件/不得改变工具调用次数');

    // 在途回调在新主到达：按 interrupted 幂等收敛，不重发 tool_call、不重复执行。
    const lateInflight = await rawHttp(standby.port, 'POST', '/protocol/v1/tool-result', {
      token,
      body: {
        protocolVersion: 1,
        taskId: 'ha_t_inflight',
        callId: inflightToolCall.data.callId,
        idempotencyKey: inflightToolCall.data.idempotencyKey,
        result: { ok: true, data: { echoed: 'inflight-tool' } },
      },
    });
    assert.equal(lateInflight.status, 200);
    assert.equal(lateInflight.json.result.duplicate, true);
    assert.equal(lateInflight.json.result.interrupted, true);
    const inflightAfter = parseSseEvents((await rawHttp(standby.port, 'GET', '/protocol/v1/events?taskId=ha_t_inflight&after=0', { token })).text);
    assert.deepEqual(inflightAfter, inflightEvents, '在途回调收敛不得新增事件/不得重发工具调用');

    const wrongKey = await rawHttp(standby.port, 'POST', '/protocol/v1/tool-result', {
      token,
      body: {
        protocolVersion: 1,
        taskId: 'ha_t_done',
        callId: doneToolCall.data.callId,
        idempotencyKey: 'wrong-key',
        result: { ok: true, data: {} },
      },
    });
    assert.equal(wrongKey.status, 409);
    assert.equal(wrongKey.json.error.code, 'tool_call_idempotency_mismatch');
  } finally {
    if (sseDone) sseDone.close();
    if (sseInflight) sseInflight.close();
    if (primary) await stopChild(primary.child);
    if (standby) await stopChild(standby.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HA-1 回滚到单实例：同一 state.json 由单实例模式接管，任务/事件保留且新任务可用', { timeout: 30000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ha-rollback-'));
  const token = crypto.randomBytes(18).toString('hex');
  let primary = null;
  let standby = null;
  let single = null;
  try {
    primary = await startHaServer({ role: 'primary', volumeDir: tmp, token, instanceId: 'primary-a', leaseTtlMs: 500, promotePollMs: 30 });
    await waitForHealth(primary.port, (res) => res.status === 200 && res.json && res.json.ha && res.json.ha.role === 'active');
    const run = await rpc(primary.port, token, 'run_task', { task: { id: 'ha_rollback_t1', goal: 'before-rollback' }, context: {} });
    assert.equal(run.status, 200);
    assert.equal(run.json.ok, true);
    assert.equal(run.json.result.status, 'completed');
    const eventsBefore = parseSseEvents((await rawHttp(primary.port, 'GET', '/protocol/v1/events?taskId=ha_rollback_t1&after=0', { token })).text);
    await stopChild(primary.child);
    primary = null;
    const stateFile = path.join(tmp, 'state.json');
    assert.equal(fs.existsSync(stateFile), true);
    const rawState = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(rawState.schemaVersion, 1);
    assert.equal(typeof rawState.ha.fencingToken, 'number');

    // 单实例模式：不带 --ha-volume-dir，直接复用 state.json（lease 文件被忽略）。
    single = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
        cwd: ROOT,
        env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
        reject(new Error('single rollback server startup timeout'));
      }, 15000);
      if (typeof timer.unref === 'function') timer.unref();
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
        for (const line of stdout.split('\n')) {
          if (!line.trim()) continue;
          let message = null;
          try { message = JSON.parse(line); } catch { message = null; }
          if (message && message.event === 'listening' && !settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ child, port: message.port, listening: message });
          }
        }
      });
      child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
      child.on('exit', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`single rollback server exited early code=${code} stderr=${stderr}`));
      });
    });
    const health = await rawHttp(single.port, 'GET', '/healthz');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.ha, undefined, '单实例模式不宣称 HA');
    const caps = await rpc(single.port, token, 'capabilities', {});
    assert.equal(caps.json.ok, true);
    assert.equal(caps.json.result.features.includes(HA_FEATURE), false);
    const exported = await rpc(single.port, token, 'export_state', {});
    assert.equal(exported.json.ok, true);
    assert.equal(exported.json.result.data.tasks.find((task) => task.id === 'ha_rollback_t1').status, 'completed');
    const eventsAfter = parseSseEvents((await rawHttp(single.port, 'GET', '/protocol/v1/events?taskId=ha_rollback_t1&after=0', { token })).text);
    assert.deepEqual(eventsAfter, eventsBefore, '单实例回滚保留既有事件');
    const runNew = await rpc(single.port, token, 'run_task', { task: { id: 'ha_rollback_t2', goal: 'after-rollback' }, context: {} });
    assert.equal(runNew.status, 200);
    assert.equal(runNew.json.ok, true);
    assert.equal(runNew.json.result.status, 'completed');
    assert.equal(standby, null);
  } finally {
    if (primary) await stopChild(primary.child);
    if (standby) await stopChild(standby.child);
    if (single) await stopChild(single.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
