/**
 * HOST-SDK-H1 HK-01：@petri/host-protocol + @petri/host-run-state 公共 API、
 * 握手/能力协商、SSE/工具回调分发、reducer/事件桥、旧路径薄 shim 与协议核心收敛。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

const hostProtocol = require(path.join(ROOT, 'core/packages/host-protocol/index.js'));
const hostRunState = require(path.join(ROOT, 'core/packages/host-run-state/index.js'));
const protocolCore = require(path.join(ROOT, 'core/packages/kernel-sdk-ts/protocol.js'));

function envelopeOk(id, result) {
  return JSON.stringify({ protocolVersion: 1, requestId: id, ok: true, result });
}

function envelopeError(id, code, message) {
  return JSON.stringify({ protocolVersion: 1, requestId: id, ok: false, error: { code, message } });
}

function makeSseConnection(events = [], options = {}) {
  if (options.status && options.status !== 200) {
    return {
      status: options.status,
      headers: {},
      frames: (async function* empty() {})(),
      readText: async () => options.body || '',
      close() {},
    };
  }
  async function* frames() {
    for (const event of events) {
      if (event && event.__throw) throw Object.assign(new Error(event.__throw), { code: event.code || 'event_stream_error' });
      yield `data: ${JSON.stringify(event)}`;
    }
  }
  return { status: 200, headers: {}, frames: frames(), readText: async () => '', close() {} };
}

function makeFakeTransport(config = {}) {
  const calls = [];
  const toolResults = [];
  const transport = {
    calls,
    toolResults,
    async requestJson(req) {
      const body = req.body ? JSON.parse(req.body) : null;
      calls.push({ type: 'json', method: req.method, path: req.path, headers: req.headers, body });
      if (req.path === '/protocol/v1/rpc') {
        if (config.unauthorizedMessage) {
          return { status: 401, headers: {}, text: envelopeError(body.id, 'unauthorized', config.unauthorizedMessage) };
        }
        if (body.kind === 'describe') {
          const result = {
            protocolVersion: 1,
            kernel: { name: '@petri/kernel', version: '0.2.0', contractVersion: 1, ports: ['ModelProvider'] },
            ports: ['ModelProvider'],
            sdk: {
              name: '@petri/kernel-sdk', version: '1.0.0-preview.2', apiVersion: 1, protocolVersion: 1,
              compatibilityMatrix: [{ sdkRange: '^1.0.0', status: 'current', kernelContractVersion: 1, stateSchemaVersion: 1, protocolVersion: 1 }],
            },
            ...(config.describe || {}),
          };
          return { status: 200, headers: {}, text: envelopeOk(body.id, result) };
        }
        if (body.kind === 'capabilities') {
          const features = config.features || ['task_events', 'tool_call_callbacks', 'state_persistence', 'reconnect'];
          return { status: 200, headers: {}, text: envelopeOk(body.id, { protocolVersion: 1, features, ports: ['ModelProvider'], ...(config.capabilities || {}) }) };
        }
        if (body.kind === 'run_task') {
          return { status: 200, headers: {}, text: envelopeOk(body.id, { protocolVersion: 1, taskId: body.payload.task.id || 't-auto', status: 'accepted' }) };
        }
        if (body.kind === 'export_state') {
          return { status: 200, headers: {}, text: envelopeOk(body.id, { schemaVersion: 1, checksum: 'abc', data: { tasks: [] } }) };
        }
        return { status: 200, headers: {}, text: envelopeOk(body.id, {}) };
      }
      if (req.path === '/protocol/v1/tool-result') {
        toolResults.push(body);
        return { status: 200, headers: {}, text: JSON.stringify({ proto: 1, ok: true, result: { duplicate: false } }) };
      }
      return { status: 404, headers: {}, text: '{}' };
    },
    async openSse(req) {
      calls.push({ type: 'sse', path: req.path, headers: req.headers });
      if (config.openSse) return config.openSse(req, calls.filter((c) => c.type === 'sse').length);
      return makeSseConnection(config.events || []);
    },
  };
  return transport;
}

const ECHO_EVENTS = [
  { protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: { goal: 'x' } },
  { protocolVersion: 1, taskId: 't1', seq: 2, type: 'model_requested', data: {} },
  { protocolVersion: 1, taskId: 't1', seq: 3, type: 'tool_call', data: { callId: 'call_1', tool: 'echo', arguments: { text: 'hi' }, idempotencyKey: 'idem-1', permissions: { granted: ['read'], required: 'read' }, timeoutMs: 5000 } },
  { protocolVersion: 1, taskId: 't1', seq: 4, type: 'tool_result', data: { tool: 'echo', ok: true, data: { echoed: 'hi' } } },
  { protocolVersion: 1, taskId: 't1', seq: 5, type: 'task_completed', data: { output: 'done' } },
];

test('H1 包面与边界：0.x 包元数据、导出、README/CHANGELOG、协议核心单源与冻结 schema 未改', () => {
  const pkg = readJson('core/packages/host-protocol/package.json');
  assert.equal(pkg.name, '@petri/host-protocol');
  assert.equal(pkg.version, '1.0.0');
  assert.equal(pkg.private, true);
  assert.equal(pkg.main, 'index.js');
  assert.equal(pkg.types, 'index.d.ts');
  assert.equal(pkg.exports['.'].default, './index.js');
  const runPkg = readJson('core/packages/host-run-state/package.json');
  assert.equal(runPkg.name, '@petri/host-run-state');
  assert.equal(runPkg.version, '1.0.0');
  assert.equal(runPkg.private, true);
  assert.equal(runPkg.types, 'index.d.ts');
  for (const rel of [
    'core/packages/host-protocol/README.md', 'core/packages/host-protocol/CHANGELOG.md',
    'core/packages/host-run-state/README.md', 'core/packages/host-run-state/CHANGELOG.md',
  ]) assert.ok(read(rel).trim().length > 80, `${rel} must be documented`);

  assert.equal(typeof hostProtocol.createHostProtocolClient, 'function');
  assert.equal(typeof hostProtocol.createNodeHttpTransport, 'function');
  assert.equal(hostProtocol.HOST_PROTOCOL_API_VERSION, 1);
  assert.equal(hostProtocol.HOST_PROTOCOL_VERSION, 1);
  assert.deepEqual([...hostProtocol.HOST_PROTOCOL_KINDS], ['describe', 'capabilities', 'run_task', 'export_state', 'import_state']);
  assert.deepEqual([...hostProtocol.TERMINAL_EVENT_TYPES], ['task_completed', 'task_failed', 'task_cancelled']);
  assert.equal(typeof hostRunState.createRunStateStore, 'function');
  assert.equal(typeof hostRunState.createEventBridge, 'function');
  assert.equal(hostRunState.RUN_PHASES.length, 10);
  assert.ok(hostRunState.RUN_STATUSES.includes('stalled'));
  assert.deepEqual([...hostRunState.TERMINAL_RUN_STATUSES], ['completed', 'failed', 'cancelled']);

  const schema = readJson('core/packages/kernel/sdk/protocol.v1.schema.json');
  const freeze = readJson('core/packages/kernel/sdk/protocol.v1.freeze.json');
  const schemaSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json'))).digest('hex');
  assert.equal(schemaSha, freeze.schemaSha256, 'protocol v1 schema 冻结 sha 不得变化');
  assert.deepEqual(schema.properties.kind.enum, [...protocolCore.PROTOCOL_KINDS], 'protocol core kinds 必须与冻结 schema 一致');
  assert.deepEqual([...hostProtocol.HOST_PROTOCOL_KINDS], schema.properties.kind.enum);
  assert.ok(read('core/packages/kernel-sdk-ts/index.ts').includes("require('./protocol.js')"), 'TS 薄 client 复用 protocol core');
  assert.ok(read('core/packages/host-protocol/lib/client.js').includes("../kernel-sdk-ts/protocol.js"), 'host-protocol 复用 protocol core');
  assert.equal(fs.existsSync(path.join(ROOT, 'core/petri-server/kernel-protocol/client.js')), false, 'H5：旧 client shim 已退役删除');
  assert.ok(read('core/petri-server/kernel-protocol/service.js').includes("packages/host-protocol/index.js"), 'Petri service 直连 @petri/host-protocol 公共入口');
  const hostProtocolSources = ['core/packages/host-protocol/index.js', 'core/packages/host-protocol/lib/client.js', 'core/packages/host-protocol/lib/stream.js', 'core/packages/host-protocol/lib/node-transport.js'].map(read).join('\n');
  assert.equal(/require\(['"](?:\.\.\/)*kernel\/|require\(['"]@petri\/kernel/.test(hostProtocolSources), false, 'host-protocol 不得 require kernel 运行时');
  assert.equal(/process\.env/.test(hostProtocolSources), false, 'host-protocol 不读 env');
});

test('host-protocol：connect 握手、tokenProvider 注入、能力缺失/版本不兼容 fail-closed、token 脱敏', async () => {
  const transport = makeFakeTransport();
  let tokenCalls = 0;
  const client = hostProtocol.createHostProtocolClient({
    endpoint: { host: '127.0.0.1', port: 1 },
    tokenProvider: async () => { tokenCalls += 1; return `tok-${tokenCalls}`; },
    transport,
    requiredFeatures: ['task_events', 'tool_call_callbacks'],
  });
  const handshake = await client.connect();
  assert.equal(handshake.protocolVersion, 1);
  assert.equal(handshake.kernelContractVersion, 1);
  assert.equal(handshake.stateSchemaVersion, 1);
  assert.deepEqual([...handshake.features], ['task_events', 'tool_call_callbacks', 'state_persistence', 'reconnect']);
  assert.equal(tokenCalls, 2, 'describe/capabilities 每次请求经 tokenProvider 取 token');
  const rpcCalls = transport.calls.filter((c) => c.type === 'json');
  assert.equal(rpcCalls[0].headers.Authorization, 'Bearer tok-1');
  assert.equal(rpcCalls[1].headers.Authorization, 'Bearer tok-2');
  assert.equal(await client.connect(), handshake);
  assert.equal(transport.calls.filter((c) => c.type === 'json').length, 2, '握手缓存，不重复请求');
  assert.equal(client.handshake(), handshake);

  await assert.rejects(
    () => hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: makeFakeTransport({ features: [] }), requiredFeatures: ['task_events'] }).connect(),
    (error) => error.code === 'capability_missing' && error.details.missingFeatures.includes('task_events')
  );
  await assert.rejects(
    () => hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: makeFakeTransport({ describe: { kernel: { name: '@petri/kernel', contractVersion: 2 } } }) }).connect(),
    (error) => error.code === 'compat_mismatch'
  );
  await assert.rejects(
    () => hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: makeFakeTransport({ describe: { protocolVersion: 2 } }) }).connect(),
    (error) => error.code === 'protocol_version_mismatch'
  );
  assert.throws(() => hostProtocol.createHostProtocolClient({ endpoint: { port: 0 }, transport }), (error) => error.code === 'invalid_protocol_endpoint');

  const secret = 'super-secret-protocol-token';
  const leaking = hostProtocol.createHostProtocolClient({
    endpoint: { port: 1 }, token: secret, transport: makeFakeTransport({ unauthorizedMessage: `bad token ${secret}` }),
  });
  await assert.rejects(() => leaking.describe(), (error) => {
    assert.equal(error.code, 'unauthorized');
    assert.equal(error.message.includes(secret), false);
    assert.ok(error.message.includes('[REDACTED]'));
    return true;
  });

  const noCallbacks = hostProtocol.createHostProtocolClient({
    endpoint: { port: 1 }, transport: makeFakeTransport({ features: ['task_events'] }),
  });
  await assert.rejects(
    () => noCallbacks.runTaskStream({ id: 't1', goal: 'x' }, { dispatcher: { dispatch: async () => ({ ok: true }) } }),
    (error) => error.code === 'capability_missing' && error.details.missingFeatures.includes('tool_call_callbacks')
  );
  assert.equal(transport.calls.filter((c) => c.body && c.body.kind === 'run_task').length, 0, '能力不满足时不得提交任务');
});

test('host-protocol：runTaskStream 经 dispatcher 执行工具回调、回传 tool-result，并支持 streamTaskEvents(afterSeq)', async () => {
  const transport = makeFakeTransport({ events: ECHO_EVENTS });
  const client = hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, token: 'tok', transport });
  const dispatched = [];
  const observed = [];
  const result = await client.runTaskStream(
    { id: 't1', goal: 'echo' },
    {
      dispatcher: { dispatch: async (call, meta) => { dispatched.push({ call, meta }); return { ok: true, data: { echoed: call.arguments.text } }; } },
      context: { projectId: 'p1' },
      onEvent: (event) => { observed.push(event.seq); },
    }
  );
  assert.equal(result.status, 'completed');
  assert.equal(result.output, 'done');
  assert.equal(result.lastSeq, 5);
  assert.deepEqual(result.events.map((event) => event.seq), [1, 2, 3, 4, 5]);
  assert.deepEqual(observed, [1, 2, 3, 4, 5]);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].call.callId, 'call_1');
  assert.equal(dispatched[0].call.idempotencyKey, 'idem-1');
  assert.equal(dispatched[0].meta.taskId, 't1');
  assert.equal(transport.toolResults.length, 1);
  assert.equal(transport.toolResults[0].callId, 'call_1');
  assert.equal(transport.toolResults[0].idempotencyKey, 'idem-1');
  assert.equal(transport.toolResults[0].result.ok, true);
  const rpcRun = transport.calls.find((c) => c.body && c.body.kind === 'run_task');
  assert.equal(rpcRun.body.payload.context.async, true);
  assert.equal(rpcRun.body.payload.context.projectId, 'p1');
  const sse = transport.calls.find((c) => c.type === 'sse');
  assert.ok(sse.path.includes('taskId=t1') && sse.path.includes('after=0'));

  const tailEvents = [
    { protocolVersion: 1, taskId: 't1', seq: 4, type: 'tool_result', data: { tool: 'echo', ok: true } },
    { protocolVersion: 1, taskId: 't1', seq: 5, type: 'task_completed', data: { output: 'done' } },
  ];
  const tailTransport = makeFakeTransport({ events: tailEvents });
  const tailClient = hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: tailTransport });
  const followed = await tailClient.streamTaskEvents('t1', { afterSeq: 3 });
  assert.deepEqual(followed.events.map((event) => event.seq), [4, 5]);
  assert.equal(followed.lastSeq, 5);
  assert.ok(tailTransport.calls.find((c) => c.type === 'sse').path.includes('after=3'));
  assert.equal(tailTransport.calls.some((c) => c.body && c.body.kind === 'run_task'), false, 'streamTaskEvents 不提交新任务');
});

test('host-protocol：事件重连/seq 缺口/410 fail-closed 与 close 语义', async () => {
  const reconnectTransport = makeFakeTransport({
    openSse: (_req, count) => {
      if (count === 1) {
        return makeSseConnection([
          { protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {} },
          { __throw: 'socket dropped', code: 'event_stream_error' },
        ]);
      }
      return makeSseConnection([
        { protocolVersion: 1, taskId: 't1', seq: 2, type: 'task_completed', data: { output: 'ok' } },
      ]);
    },
  });
  const reconnectClient = hostProtocol.createHostProtocolClient({
    endpoint: { port: 1 }, transport: reconnectTransport, reconnect: { maxAttempts: 2, delayMs: 1 },
  });
  const reconnected = await reconnectClient.runTaskStream({ id: 't1', goal: 'x' });
  assert.equal(reconnected.status, 'completed');
  assert.equal(reconnected.reconnectAttempts, 1);
  assert.deepEqual(reconnected.events.map((e) => e.seq), [1, 2]);
  const sseCalls = reconnectTransport.calls.filter((c) => c.type === 'sse');
  assert.equal(sseCalls.length, 2);
  assert.ok(sseCalls[1].path.includes('after=1'), '重连必须带 after=lastSeq');

  const gapTransport = makeFakeTransport({
    events: [
      { protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {} },
      { protocolVersion: 1, taskId: 't2', seq: 2, type: 'task_completed', data: {} },
    ],
  });
  const gapClient = hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: gapTransport });
  await assert.rejects(() => gapClient.runTaskStream({ id: 't1', goal: 'x' }), (error) => error.code === 'event_task_mismatch');

  let openCount = 0;
  const goneTransport = makeFakeTransport({
    openSse: () => {
      openCount += 1;
      return makeSseConnection([], { status: 410, body: JSON.stringify({ protocolVersion: 1, taskId: 't1', ok: false, error: { code: 'events_unavailable', message: 'Event replay unavailable' } }) });
    },
  });
  const goneClient = hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: goneTransport, reconnect: { maxAttempts: 3, delayMs: 1 } });
  await assert.rejects(() => goneClient.streamTaskEvents('t1'), (error) => error.code === 'events_unavailable' && error.details.status === 410);
  assert.equal(openCount, 1, '410 不重试、不静默重置游标');

  const closeTransport = makeFakeTransport();
  const closable = hostProtocol.createHostProtocolClient({ endpoint: { port: 1 }, transport: closeTransport });
  await closable.close();
  await closable.close();
  await assert.rejects(() => closable.describe(), (error) => error.code === 'protocol_client_closed');
});

test('host-run-state：reducer 生命周期/审批/工具活动/seq 去重与本地事件', () => {
  const store = hostRunState.createRunStateStore({ taskId: 't1' });
  const notifications = [];
  const unsubscribe = store.subscribe((snapshot) => notifications.push(snapshot.status));
  assert.equal(store.snapshot().phase, 'Idle');
  assert.equal(store.snapshot().status, 'idle');

  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: { goal: 'x' } }).ok, true);
  assert.equal(store.snapshot().status, 'running');
  assert.equal(store.snapshot().phase, 'AwaitingModel');
  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 2, type: 'model_requested', data: {} }).ok, true);
  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 3, type: 'tool_called', data: { tool: 'echo', arguments: { text: 'hi' } } }).ok, true);
  assert.equal(store.snapshot().phase, 'SchedulingTools');
  assert.equal(store.snapshot().toolActivities.length, 1);
  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 4, type: 'tool_call', data: { callId: 'call_1', tool: 'echo', arguments: { text: 'hi' } } }).ok, true);
  assert.equal(store.snapshot().phase, 'ExecutingTools');
  assert.equal(store.snapshot().toolActivities.length, 1, 'tool_call 合并 tool_called 的合成活动');
  assert.equal(store.snapshot().toolActivities[0].callId, 'call_1');

  const approvalEvent = store.applyLocal('approval_requested', { request: { requestId: 'apr1', toolName: 'workspace_write', scope: 'once' } });
  assert.equal(approvalEvent.localSeq, 1);
  assert.equal(store.snapshot().status, 'awaiting_approval');
  assert.equal(store.snapshot().phase, 'AwaitingPermission');
  assert.equal(store.snapshot().pendingApproval.requestId, 'apr1');
  store.applyLocal('approval_resolved', { requestId: 'apr1', status: 'approved' });
  assert.equal(store.snapshot().pendingApproval, null);
  assert.equal(store.snapshot().status, 'running');
  assert.equal(store.snapshot().phase, 'ExecutingTools');

  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 5, type: 'tool_result', data: { tool: 'echo', ok: true } }).ok, true);
  assert.equal(store.snapshot().phase, 'Aggregating');
  assert.equal(store.snapshot().toolActivities.find((item) => item.tool === 'echo').status, 'succeeded');

  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 6, type: 'task_completed', data: { output: 'done', usage: { inputTokens: 10, outputTokens: 4, costCNY: 0.01 } } }).ok, true);
  assert.equal(store.snapshot().status, 'completed');
  assert.equal(store.snapshot().phase, 'Completing');
  assert.equal(store.snapshot().terminal, true);
  assert.equal(store.snapshot().output, 'done');
  assert.equal(store.snapshot().usage.totalTokens, 14);
  assert.deepEqual(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 6, type: 'task_completed', data: {} }), { ok: false, reason: 'terminal' });
  assert.equal(store.apply({ source: 'kernel', protocolVersion: 1, taskId: 't2', seq: 7, type: 'task_completed', data: {} }).reason, 'task_mismatch');
  unsubscribe();

  const gapStore = hostRunState.createRunStateStore({ taskId: 't1' });
  assert.equal(gapStore.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 2, type: 'task_started', data: {} }).reason, 'sequence_gap');
  assert.equal(gapStore.snapshot().lastKernelSeq, 0);
  gapStore.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {} });
  assert.equal(gapStore.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {} }).reason, 'stale_seq');

  const stallStore = hostRunState.createRunStateStore({ taskId: 't1' });
  stallStore.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {} });
  stallStore.applyLocal('stream_disconnected', { reason: 'drop', lastSeq: 1 });
  assert.equal(stallStore.snapshot().status, 'stalled');
  assert.equal(stallStore.snapshot().terminal, false);
  assert.equal(stallStore.snapshot().error.code, 'event_stream_disconnected');
  stallStore.applyLocal('stream_resumed', { afterSeq: 1, lastSeq: 1 });
  assert.equal(stallStore.snapshot().status, 'running');
  assert.equal(stallStore.snapshot().error, null);
  stallStore.applyLocal('snapshot_required', { reason: 'events_unavailable' });
  assert.equal(stallStore.snapshot().requiresSnapshot, true);
  assert.equal(stallStore.snapshot().error.code, 'events_unavailable');

  const deniedStore = hostRunState.createRunStateStore({ taskId: 't1' });
  deniedStore.applyLocal('approval_requested', { request: { requestId: 'apr2', toolName: 'workspace_write' } });
  deniedStore.applyLocal('approval_resolved', { requestId: 'apr2', status: 'denied', reason: 'user_denied' });
  assert.equal(deniedStore.snapshot().status, 'running');
  assert.equal(deniedStore.snapshot().toolActivities.some((item) => item.status === 'denied'), true);

  const bounded = hostRunState.createRunStateStore({ taskId: 't1', maxToolActivities: 2 });
  for (let i = 1; i <= 4; i += 1) {
    bounded.apply({ source: 'kernel', protocolVersion: 1, taskId: 't1', seq: i, type: 'tool_call', data: { callId: `c${i}`, tool: 'echo', arguments: {} } });
  }
  assert.equal(bounded.snapshot().toolActivities.length, 2);
  assert.deepEqual(bounded.snapshot().toolActivities.map((item) => item.callId), ['c3', 'c4']);
});

test('host-run-state：eventBridge 消费 streamTaskEvents、410→snapshot_required、断流→stalled、stop 中止', async () => {
  const store = hostRunState.createRunStateStore({ taskId: 't1' });
  let captured = null;
  const okBridge = hostRunState.createEventBridge({
    client: {
      async streamTaskEvents(taskId, options) {
        captured = { taskId, afterSeq: options.afterSeq };
        for (const event of [
          { protocolVersion: 1, taskId: 't1', seq: 1, type: 'task_started', data: {} },
          { protocolVersion: 1, taskId: 't1', seq: 2, type: 'task_completed', data: { output: 'ok' } },
        ]) await options.onEvent(event);
        return { status: 'completed' };
      },
    },
    taskId: 't1',
    store,
    afterSeq: 0,
  });
  await okBridge.start();
  assert.deepEqual(captured, { taskId: 't1', afterSeq: 0 });
  assert.equal(store.snapshot().status, 'completed');

  const goneStore = hostRunState.createRunStateStore({ taskId: 't2' });
  const errors = [];
  const goneBridge = hostRunState.createEventBridge({
    client: { streamTaskEvents: async () => { throw Object.assign(new Error('gone'), { code: 'events_unavailable' }); } },
    taskId: 't2',
    store: goneStore,
    onError: (error) => errors.push(error.code),
  });
  await assert.rejects(() => goneBridge.start(), (error) => error.code === 'events_unavailable');
  assert.equal(goneStore.snapshot().requiresSnapshot, true);
  assert.equal(goneStore.snapshot().status, 'stalled');
  assert.deepEqual(errors, ['events_unavailable']);

  const dropStore = hostRunState.createRunStateStore({ taskId: 't3' });
  const dropBridge = hostRunState.createEventBridge({
    client: { streamTaskEvents: async () => { throw Object.assign(new Error('dropped'), { code: 'event_stream_disconnected' }); } },
    taskId: 't3',
    store: dropStore,
  });
  await assert.rejects(() => dropBridge.start(), (error) => error.code === 'event_stream_disconnected');
  assert.equal(dropStore.snapshot().status, 'stalled');
  assert.equal(dropStore.snapshot().error.code, 'event_stream_disconnected');

  const stopStore = hostRunState.createRunStateStore({ taskId: 't4' });
  let sawAbort = false;
  const stopBridge = hostRunState.createEventBridge({
    client: {
      streamTaskEvents: (_taskId, options) => new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => {
          sawAbort = true;
          reject(Object.assign(new Error('aborted'), { code: 'aborted' }));
        }, { once: true });
      }),
    },
    taskId: 't4',
    store: stopStore,
  });
  const pending = stopBridge.start();
  stopBridge.stop();
  await pending;
  assert.equal(sawAbort, true);
  assert.equal(stopStore.snapshot().terminal, false);

  assert.throws(() => hostRunState.createEventBridge({ client: {}, taskId: 't', store: stopStore }), (error) => error.code === 'invalid_run_state_options');
});

test('Petri 纯宿主公共入口：旧 client shim 退役，service 直连 host-protocol 公共 API', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'core/petri-server/kernel-protocol/client.js')), false);
  const serviceSource = read('core/petri-server/kernel-protocol/service.js');
  assert.ok(serviceSource.includes("packages/host-protocol/index.js"));
  assert.equal(serviceSource.includes("require('./client')"), false);
  const client = hostProtocol.createHostProtocolClient({ endpoint: { host: '127.0.0.1', port: 47890 }, token: 'fake' });
  for (const [method, fn] of Object.entries({
    connect: client.connect,
    describe: client.describe,
    capabilities: client.capabilities,
    runTask: client.runTask,
    runTaskStream: client.runTaskStream,
    streamTaskEvents: client.streamTaskEvents,
    exportState: client.exportState,
    importState: client.importState,
  })) {
    assert.equal(typeof fn, 'function', `host-protocol 公共 client 缺少 ${method}`);
  }
  assert.equal(client.protocolVersion, 1);
});
