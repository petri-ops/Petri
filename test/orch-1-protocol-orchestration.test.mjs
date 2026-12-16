/**
 * ORCH-1 HK-01 — protocol run_task payload.orchestration → Task API 编排接线
 * （Q4 拍板：嵌套 payload.orchestration / feature task_orchestration / 硬上限 8·2 / 交集权限 / maxSteps 继承受父约束）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  TASK_ORCHESTRATION_FEATURE,
  ORCHESTRATION_HARD_LIMITS,
  ORCHESTRATION_DEFAULT_MODE,
  ORCHESTRATION_DEFAULT_CONFLICT_POLICY,
  intersectTaskPermissions,
  normalizeProtocolOrchestration,
} from '../scripts/kernel-protocol-orchestration.mjs';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kernel = require_(path.join(ROOT, 'host/packages/kernel/index.js'));
const { createHostProtocolClient } = require_(path.join(ROOT, 'host/packages/host-protocol/index.js'));
const hostSdk = require_(path.join(ROOT, 'host/packages/host-sdk/index.js'));
const { createNodeSqliteDriver } = require_(path.join(ROOT, 'host/packages/host-sdk/examples/web-host/sqlite-driver.js'));
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const SCHEMA_PATH = path.join(ROOT, 'host/packages/kernel/sdk/protocol.v1.schema.json');
const FREEZE_PATH = path.join(ROOT, 'host/packages/kernel/sdk/protocol.v1.freeze.json');
const ALLOWED_EVENT_TYPES = new Set(['task_started', 'model_requested', 'tool_called', 'tool_call', 'tool_result', 'tool_denied', 'task_completed', 'task_failed', 'task_cancelled']);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startServer({ token, stateFile, env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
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
      reject(new Error('orch-1 loopback server startup timeout'));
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
          resolve({ child, port: message.port });
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`orch-1 loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
    });
  });
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) { resolve(); return; }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve();
    }, 3000);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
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

function openRawSse(port, pathname, token) {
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
              timer: setTimeout(() => { waiters.delete(waiter); bad(new Error(`SSE wait timeout; text=${text.slice(0, 300)}`)); }, timeoutMs),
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

function assertContiguous(events) {
  assert.deepEqual(events.map((event) => event.seq), Array.from({ length: events.length }, (_, index) => index + 1));
  for (const event of events) assert.ok(ALLOWED_EVENT_TYPES.has(event.type), `unexpected event type: ${event.type}`);
}

function makeFakeTransport({ features = [], onRunTask = null } = {}) {
  const calls = [];
  return {
    calls,
    async requestJson(request) {
      const body = request.body ? JSON.parse(request.body) : null;
      calls.push({ method: request.method, path: request.path, body });
      if (!body) return { status: 200, text: JSON.stringify({ protocolVersion: 1, requestId: '', ok: true, result: {} }) };
      const respond = (result) => ({ status: 200, text: JSON.stringify({ protocolVersion: 1, requestId: body.id, ok: true, result }) });
      if (body.kind === 'describe') return respond({ protocolVersion: 1, kernel: { name: '@petri/kernel', version: '1.0.0', contractVersion: 1, layers: ['kernel'], ports: [], hostDependencyFree: true }, ports: [], sdk: { protocolVersion: 1, compatibilityMatrix: [] } });
      if (body.kind === 'capabilities') return respond({ protocolVersion: 1, features, ports: [] });
      if (body.kind === 'run_task') {
        if (onRunTask) return respond(onRunTask(body.payload));
        return respond({ taskId: body.payload.task.id, status: 'completed', output: 'ok' });
      }
      return respond({});
    },
    async openSse() {
      throw new Error('not used');
    },
  };
}

test('ORCH-1 Q4 规范化与能力协商 fail-closed：硬上限/默认值/权限交集/maxSteps 约束/feature 未声明拒绝', async () => {
  assert.equal(TASK_ORCHESTRATION_FEATURE, 'task_orchestration');
  assert.deepEqual({ ...ORCHESTRATION_HARD_LIMITS }, { maxSubagents: 8, maxConcurrency: 2 });
  assert.equal(ORCHESTRATION_DEFAULT_MODE, 'orchestrator-workers');
  assert.equal(ORCHESTRATION_DEFAULT_CONFLICT_POLICY, 'first');

  const defaults = normalizeProtocolOrchestration({ subtasks: [{ id: 'a', goal: 'a' }] });
  assert.equal(defaults.mode, 'orchestrator-workers');
  assert.equal(defaults.conflictPolicy, 'first');
  assert.equal(defaults.maxSubagents, 8);
  assert.equal(defaults.maxConcurrency, 2);
  const loosened = normalizeProtocolOrchestration({ maxSubagents: 99, maxConcurrency: 99, subtasks: [{ id: 'a' }] });
  assert.equal(loosened.maxSubagents, 8, '请求不能放宽硬上限 maxSubagents');
  assert.equal(loosened.maxConcurrency, 2, '请求不能放宽硬上限 maxConcurrency');
  const tightened = normalizeProtocolOrchestration({ maxSubagents: 3, maxConcurrency: 1, subtasks: [{ id: 'a' }] });
  assert.equal(tightened.maxSubagents, 3);
  assert.equal(tightened.maxConcurrency, 1);

  const bounded = normalizeProtocolOrchestration({
    subtasks: [
      { id: 'a', goal: 'a', maxSteps: 99, permissions: ['read', 'exec'] },
      { id: 'b', goal: 'b', maxSteps: 2, permissions: ['read'] },
      { id: 'c', goal: 'c' },
    ],
  }, { parentPermissions: ['read', 'write'], parentMaxSteps: 4 });
  assert.equal(bounded.subtasks[0].maxSteps, 4, '子任务 maxSteps 受父 maxSteps 约束');
  assert.equal(bounded.subtasks[1].maxSteps, 2, '子任务可收紧 maxSteps');
  assert.equal(bounded.subtasks[2].maxSteps, undefined, '未传 maxSteps 继承父任务');
  assert.deepEqual(bounded.subtasks[0].permissions, ['read'], '子任务权限与父任务取交集');
  assert.deepEqual(bounded.subtasks[1].permissions, ['read']);
  assert.deepEqual(intersectTaskPermissions(['*'], ['read']), ['read']);
  assert.deepEqual(intersectTaskPermissions(['read'], ['*']), ['read']);
  assert.deepEqual(intersectTaskPermissions([], ['read']), []);
  for (const bad of [null, [], 'x']) {
    assert.throws(() => normalizeProtocolOrchestration(bad), (error) => error.code === 'invalid_orchestration_spec');
  }
  assert.throws(() => normalizeProtocolOrchestration({ maxSubagents: 0, subtasks: [] }), (error) => error.code === 'invalid_orchestration_spec');
  assert.throws(() => normalizeProtocolOrchestration({ subtasks: [{ id: 'a', permissions: 'read' }] }), (error) => error.code === 'invalid_orchestration_spec');

  // protocol v1 schema SHA 不变
  const schemaSha = crypto.createHash('sha256').update(fs.readFileSync(SCHEMA_PATH)).digest('hex');
  const freeze = JSON.parse(fs.readFileSync(FREEZE_PATH, 'utf8'));
  assert.equal(schemaSha, freeze.schemaSha256);
  assert.equal(schemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');

  // 服务端：未声明 task_orchestration 却收到编排字段 → fail-closed（不调用 runTask）
  let called = 0;
  const noFeature = kernel.sdk.createKernelServer({
    kernel,
    runTask: async () => { called += 1; return { ok: true }; },
    features: [],
  });
  const rejected = await noFeature.handle({ protocolVersion: 1, id: 'r1', kind: 'run_task', payload: { task: { id: 't1', goal: 'g' }, orchestration: { subtasks: [{ id: 'a', goal: 'a' }] } } });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, 'capability_missing');
  assert.equal(called, 0, 'feature 未声明时不得执行任务');

  const withFeature = kernel.sdk.createKernelServer({
    kernel,
    runTask: async ({ task, context, orchestration }) => ({ id: task.id, context, orchestration }),
    features: ['task_orchestration'],
  });
  const caps = await withFeature.handle({ protocolVersion: 1, id: 'r2', kind: 'capabilities', payload: {} });
  assert.equal(caps.result.features.includes('task_orchestration'), true);
  const accepted = await withFeature.handle({ protocolVersion: 1, id: 'r3', kind: 'run_task', payload: { task: { id: 't1', goal: 'g' }, orchestration: { subtasks: [{ id: 'a', goal: 'a' }] } } });
  assert.equal(accepted.ok, true);
  assert.deepEqual(accepted.result.orchestration, { subtasks: [{ id: 'a', goal: 'a' }] });
  const invalid = await withFeature.handle({ protocolVersion: 1, id: 'r4', kind: 'run_task', payload: { task: { id: 't1', goal: 'g' }, orchestration: [] } });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'invalid_orchestration_spec');

  // kernel 客户端：runTask 第三参 orchestration 透传 payload.orchestration
  const requested = [];
  const kernelClient = kernel.sdk.createKernelClient({ transport: { request: async (message) => { requested.push(message); return { protocolVersion: 1, requestId: message.id, ok: true, result: { ok: true } }; } } });
  await kernelClient.runTask({ id: 'k1', goal: 'g' }, {}, { orchestration: { mode: 'chain', subtasks: [{ id: 'a' }] } });
  assert.deepEqual(requested[0].payload.orchestration, { mode: 'chain', subtasks: [{ id: 'a' }] });

  // host-protocol 客户端：feature 缺失 fail-closed 且不提交 run_task；feature 存在则 payload 带 orchestration
  const noFeatureTransport = makeFakeTransport({ features: ['task_events', 'tool_call_callbacks'] });
  const noFeatureClient = createHostProtocolClient({ endpoint: { port: 1 }, token: 't', transport: noFeatureTransport });
  await assert.rejects(() => noFeatureClient.runTask({ id: 'x', goal: 'g' }, {}, { orchestration: { subtasks: [{ id: 'a' }] } }), (error) => error.code === 'capability_missing');
  await assert.rejects(() => noFeatureClient.runTaskStream({ id: 'x', goal: 'g' }, { orchestration: { subtasks: [{ id: 'a' }] } }), (error) => error.code === 'capability_missing');
  assert.equal(noFeatureTransport.calls.some((call) => call.body && call.body.kind === 'run_task'), false, '缺 feature 不得提交 run_task');

  let capturedPayload = null;
  const withFeatureTransport = makeFakeTransport({
    features: ['task_events', 'tool_call_callbacks', 'task_orchestration'],
    onRunTask: (payload) => { capturedPayload = payload; return { taskId: payload.task.id, status: 'completed', output: 'ok' }; },
  });
  const withFeatureClient = createHostProtocolClient({ endpoint: { port: 1 }, token: 't', transport: withFeatureTransport });
  const syncResult = await withFeatureClient.runTask({ id: 'x', goal: 'g' }, {}, { orchestration: { mode: 'parallel', subtasks: [{ id: 'a' }] } });
  assert.equal(syncResult.ok, undefined);
  assert.equal(syncResult.status, 'completed');
  assert.deepEqual(capturedPayload.orchestration, { mode: 'parallel', subtasks: [{ id: 'a' }] });
  await noFeatureClient.close();
  await withFeatureClient.close();
});

test('ORCH-1 回环 5 模式：payload.orchestration → Task API，事件映射/usage/traceTree/兼容回归', { timeout: 60000 }, async () => {
  const token = crypto.randomBytes(18).toString('hex');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-orch-1-'));
  let server = null;
  try {
    server = await startServer({ token, stateFile: path.join(tmp, 'state.json') });
    const client = createHostProtocolClient({ endpoint: { host: '127.0.0.1', port: server.port }, token });
    try {
      const caps = await client.capabilities();
      assert.ok(caps.features.includes('task_orchestration'), 'capabilities 应声明 task_orchestration');

      // 旧路径兼容：无 orchestration 时不走 Task API，结果/事件不变
      const plain = await client.runTaskStream({ id: 'orch-plain', goal: 'plain-goal', tools: [], permissions: ['read'] });
      assert.equal(plain.status, 'completed');
      assert.equal(plain.output, 'done:plain-goal');
      assert.deepEqual(plain.events.map((event) => event.type), ['task_started', 'model_requested', 'task_completed']);
      assert.equal(Object.prototype.hasOwnProperty.call(plain.events.at(-1).data, 'orchestration'), false);

      const cases = [
        { id: 'orch-chain', orchestration: { mode: 'chain', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] }, expectMode: 'chain', expectSubIds: ['a', 'b'], expectOutput: 'done:done:a' },
        { id: 'orch-route', orchestration: { mode: 'route', route: 'b', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] }, expectMode: 'route', expectSubIds: ['b'], expectOutput: 'done:b' },
        { id: 'orch-parallel', orchestration: { mode: 'parallel', maxConcurrency: 2, subtasks: [{ id: 'x', goal: 'x' }, { id: 'y', goal: 'y' }, { id: 'z', goal: 'z' }] }, expectMode: 'parallel', expectSubIds: ['x', 'y', 'z'], expectOutput: 'done:x\n\ndone:y\n\ndone:z' },
        { id: 'orch-workers', orchestration: { subtasks: [{ id: 'w1', goal: 'w1' }, { id: 'w2', goal: 'w2' }] }, expectMode: 'orchestrator-workers', expectSubIds: ['w1', 'w2'], expectOutput: 'done:w1\n\ndone:w2' },
        { id: 'orch-evalopt', orchestration: { mode: 'evaluator-optimizer', subtasks: [{ id: 'worker', goal: 'draft' }, { id: 'evaluator', goal: 'review' }] }, expectMode: 'evaluator-optimizer', expectSubIds: ['worker', 'evaluator'], expectOutput: 'done:done:draft' },
      ];
      for (const item of cases) {
        const result = await client.runTaskStream(
          { id: item.id, goal: 'root', tools: [], permissions: ['read'] },
          { orchestration: item.orchestration },
        );
        assert.equal(result.status, 'completed', `${item.id} status`);
        assert.equal(result.output, item.expectOutput, `${item.id} output`);
        assertContiguous(result.events);
        assert.equal(result.events[0].type, 'task_started');
        assert.equal(result.events.at(-1).type, 'task_completed');
        assert.equal(result.events.filter((event) => event.type === 'task_started').length, 1, `${item.id} 只应有一个父 task_started`);
        assert.equal(result.events.filter((event) => event.type === 'task_completed').length, 1, `${item.id} 只应有一个父 task_completed`);
        const childEvents = result.events.filter((event) => event.type === 'model_requested');
        assert.deepEqual([...new Set(childEvents.map((event) => event.data.subtaskId))].sort(), item.expectSubIds.slice().sort(), `${item.id} 子任务事件映射`);
        assert.ok(childEvents.every((event) => typeof event.data.subtaskTraceId === 'string' && event.data.subtaskTraceId.startsWith(`trace_${item.id}`)));
        const terminal = result.events.at(-1);
        assert.equal(terminal.data.orchestration.mode, item.expectMode);
        assert.equal(terminal.data.orchestration.subtasks, item.expectSubIds.length);
        assert.equal(terminal.data.subtasks.length, item.expectSubIds.length);
        assert.equal(terminal.data.traceTree.mode, item.expectMode);
        assert.equal(terminal.data.traceTree.subtasks.length, item.expectSubIds.length);
        assert.ok(terminal.data.usage.totalTokens > 0);
      }

      // 同步 runTask 返回完整编排结果（subtasks/traceTree/evidence/usage/orchestration）
      const full = await client.runTask(
        { id: 'orch-sync', goal: 'root', tools: [], permissions: ['read'] },
        {},
        { orchestration: { mode: 'chain', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } },
      );
      assert.equal(full.status, 'completed');
      assert.equal(full.orchestration.mode, 'chain');
      assert.equal(full.subtasks.length, 2);
      assert.equal(full.traceTree.subtasks.length, 2);
      assert.ok(full.traceTree.subtasks.every((item) => item.traceId.startsWith('trace_orch-sync:sub:')));
      assert.equal(full.evidence.length, 2);
      assert.ok(full.evidence.every((item) => /^[0-9a-f]{64}$/.test(item.outputDigest)));
      assert.equal(full.usage.totalTokens, 12);
      assert.equal(full.traceTypes[0], 'task_started');
      assert.equal(full.traceTypes.at(-1), 'task_completed');
      assert.ok(full.traceTypes.includes('model_requested'));
    } finally {
      await client.close();
    }
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ORCH-1 约束/工具/失败传播/超时/心跳/取消：硬上限、权限交集、Tool 回调、失败事件、SSE 心跳、Task API 取消', { timeout: 60000 }, async () => {
  const token = crypto.randomBytes(18).toString('hex');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-orch-1-limits-'));
  let server = null;
  try {
    server = await startServer({ token, stateFile: path.join(tmp, 'state.json'), env: { KERNEL_PROTOCOL_SSE_HEARTBEAT_MS: '50', KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '200' } });
    const client = createHostProtocolClient({ endpoint: { host: '127.0.0.1', port: server.port }, token });
    try {
      // 硬上限：9 个子任务即便请求 maxSubagents=99 也失败（有效上限 8）
      const budget = await client.runTaskStream(
        { id: 'orch-budget', goal: 'root', tools: [], permissions: [] },
        { orchestration: { maxSubagents: 99, subtasks: Array.from({ length: 9 }, (_, index) => ({ id: `s${index}`, goal: `g${index}` })) } },
      );
      assert.equal(budget.status, 'failed');
      assert.equal(budget.error.code, 'orchestration_budget_exceeded');
      assertContiguous(budget.events);
      assert.equal(budget.events[0].type, 'task_started');
      assert.equal(budget.events.at(-1).type, 'task_failed');
      assert.equal(budget.events.at(-1).data.phase, 'orchestration');

      const tightened = await client.runTaskStream(
        { id: 'orch-tight', goal: 'root', tools: [], permissions: [] },
        { orchestration: { maxSubagents: 1, subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } },
      );
      assert.equal(tightened.status, 'failed');
      assert.equal(tightened.error.code, 'orchestration_budget_exceeded');

      const badMode = await client.runTaskStream(
        { id: 'orch-bad-mode', goal: 'root', tools: [], permissions: [] },
        { orchestration: { mode: 'swarm-bad', subtasks: [{ id: 'a', goal: 'a' }] } },
      );
      assert.equal(badMode.status, 'failed');
      assert.equal(badMode.error.code, 'invalid_orchestration_mode');
      assertContiguous(badMode.events);

      // 失败传播：子任务引用未知工具 → runAgentTask 抛 tool_not_found → 父 task_failed
      const failed = await client.runTaskStream(
        { id: 'orch-fail', goal: 'root', tools: ['ghost_tool'], permissions: ['read'] },
        { orchestration: { mode: 'chain', subtasks: [{ id: 'a', goal: 'a', tools: ['ghost_tool'] }] } },
      );
      assert.equal(failed.status, 'failed');
      assert.ok(failed.error && (failed.error.code === 'tool_not_found' || failed.error.code === 'orchestration_failed'), JSON.stringify(failed.error));
      assertContiguous(failed.events);
      assert.equal(failed.events.at(-1).type, 'task_failed');

      // 子任务权限交集 + 工具回调：父 ['read','write']，子 a ['read'] / b ['read','write','exec']
      const seenPermissions = new Map();
      const toolRun = await client.runTaskStream(
        { id: 'orch-tools', goal: 'root', tools: ['echo'], permissions: ['read', 'write'] },
        {
          orchestration: {
            mode: 'parallel',
            subtasks: [
              { id: 'a', goal: 'A', tools: ['echo'], permissions: ['read'] },
              { id: 'b', goal: 'B', tools: ['echo'], permissions: ['read', 'write', 'exec'] },
            ],
          },
          tools: {
            echo: async (args, meta) => {
              seenPermissions.set(args.text, meta.permissions && meta.permissions.granted);
              return { ok: true, data: { echoed: args.text } };
            },
          },
        },
      );
      assert.equal(toolRun.status, 'completed');
      assert.equal(toolRun.output, 'tool:A\n\ntool:B');
      assert.deepEqual(seenPermissions.get('A'), ['read'], '子任务 a 权限收紧为 read');
      assert.deepEqual(seenPermissions.get('B'), ['read', 'write'], '子任务 b 的 exec 被父交集裁剪');
      assertContiguous(toolRun.events);
      const calls = toolRun.events.filter((event) => event.type === 'tool_call');
      assert.equal(calls.length, 2);
      assert.ok(calls.every((event) => event.data.subtaskId && event.data.permissions.required === 'read'));
      assert.deepEqual(calls.map((event) => event.data.subtaskId).sort(), ['a', 'b']);

      // Tool 回调超时：宿主超时返回 tool_timeout，编排优雅收尾并记录事件
      const timedOut = await client.runTaskStream(
        { id: 'orch-tool-timeout', goal: 'root', tools: ['echo'], permissions: ['read'] },
        {
          orchestration: { mode: 'chain', subtasks: [{ id: 'slow', goal: 'slow', tools: ['echo'] }] },
          toolTimeoutMs: 60,
          tools: {
            echo: async () => {
              await sleep(180);
              return { ok: true, data: { echoed: 'late' } };
            },
          },
        },
      );
      assert.equal(timedOut.status, 'completed');
      assertContiguous(timedOut.events);
      assert.ok(timedOut.events.some((event) => event.type === 'tool_result' && event.data.ok === false && event.data.error === 'tool_timeout'), '超时应映射为 tool_result 失败事件');

      // SSE 心跳：异步编排任务 + 延迟 tool 回调期间收到 heartbeat，随后完成并带编排终态
      const hbAccepted = await rawHttp(server.port, 'POST', '/protocol/v1/rpc', {
        token,
        body: {
          protocolVersion: 1,
          id: 'orch-hb',
          kind: 'run_task',
          payload: {
            task: { id: 'orch-hb-task', goal: 'root', tools: ['echo'], permissions: ['read'] },
            context: { async: true },
            orchestration: { mode: 'route', route: 'a', subtasks: [{ id: 'a', goal: 'A', tools: ['echo'] }] },
          },
        },
      });
      assert.equal(hbAccepted.status, 200);
      assert.equal(hbAccepted.json.ok, true);
      const hbSse = await openRawSse(server.port, '/protocol/v1/events?taskId=orch-hb-task&after=0', token);
      const hbText = await hbSse.waitFor((text) => text.includes(': heartbeat') && text.includes('"type":"tool_call"'), 4000);
      assert.ok(hbText.includes(': heartbeat'), '编排任务 SSE 应发送心跳');
      const hbToolCall = parseSseEvents(hbText).find((event) => event.type === 'tool_call');
      assert.ok(hbToolCall && hbToolCall.data.callId && hbToolCall.data.subtaskId === 'a');
      const posted = await rawHttp(server.port, 'POST', '/protocol/v1/tool-result', {
        token,
        body: { protocolVersion: 1, taskId: 'orch-hb-task', callId: hbToolCall.data.callId, idempotencyKey: hbToolCall.data.idempotencyKey, result: { ok: true, data: { echoed: 'hb' } } },
      });
      assert.equal(posted.status, 200);
      const hbFinal = await hbSse.waitFor((text) => text.includes('task_completed'), 4000, true);
      hbSse.close();
      const hbEvents = parseSseEvents(hbFinal);
      assertContiguous(hbEvents);
      const hbTerminal = hbEvents.at(-1);
      assert.equal(hbTerminal.type, 'task_completed');
      assert.equal(hbTerminal.data.orchestration.mode, 'route');
      assert.equal(hbTerminal.data.output, 'tool:hb');
    } finally {
      await client.close();
    }
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Task API 取消语义（规范化后的编排 + parent AbortSignal）
  const calls = [];
  const api = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => {
      calls.push(task.id);
      return { status: 'completed', output: `out:${task.id}`, steps: 1, trace: [], artifacts: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costCNY: 0 }, error: null };
    },
  });
  const controller = new AbortController();
  controller.abort();
  const normalized = normalizeProtocolOrchestration({ mode: 'chain', subtasks: [{ id: 'a' }, { id: 'b' }] }, { parentPermissions: [], parentMaxSteps: 4 });
  const cancelled = await api.runTask({ id: 'orch-cancel', goal: 'g', permissions: [], orchestration: normalized }, { config: { signal: controller.signal } });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(calls.length, 0);
  assert.ok(cancelled.subtasks.every((item) => item.status === 'cancelled' && item.error && item.error.code === 'aborted'));
  assert.equal(cancelled.traceTree.subtasks.every((item) => item.status === 'cancelled'), true);
});

test('ORCH-1 host-sdk 事件桥消费编排事件：store 终态/output/usage/lastSeq 连续', { timeout: 60000 }, async () => {
  const token = crypto.randomBytes(18).toString('hex');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-orch-1-sdk-'));
  let server = null;
  let sdk = null;
  try {
    server = await startServer({ token, stateFile: path.join(tmp, 'state.json') });
    sdk = hostSdk.createHostSdk({
      host: { name: 'orch-1-sdk-test' },
      protocol: { endpoint: { host: '127.0.0.1', port: server.port }, token },
      runtime: { dataDir: path.join(tmp, 'data'), driver: createNodeSqliteDriver() },
      autoConnect: true,
    });
    await sdk.start();
    const handshake = sdk.handshake();
    assert.equal(handshake.features.includes('task_orchestration'), true);
    const taskId = 'orch-sdk-task';
    const accepted = await sdk.protocol.runTask(
      { id: taskId, goal: 'root', tools: [], permissions: ['read'] },
      { async: true },
      { orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } },
    );
    assert.equal(accepted.status, 'accepted');
    const store = sdk.state.createStore({ taskId });
    const bridge = sdk.state.createEventBridge({ taskId, store });
    await bridge.start();
    const snapshot = store.snapshot();
    assert.equal(snapshot.status, 'completed');
    assert.equal(snapshot.terminal, true);
    assert.equal(snapshot.output, 'done:a\n\ndone:b');
    assert.equal(snapshot.error, null);
    assert.ok(snapshot.usage.totalTokens > 0);
    assert.ok(snapshot.lastKernelSeq >= 4);
    const audit = await sdk.runtime.audit.query();
    assert.ok(Array.isArray(audit));
  } finally {
    if (sdk) await sdk.close();
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
