/**
 * PETRI-SERVER-CLOUD-CUTOVER HK-01：env 配置解析、云端 protocol 服务封装、
 * petri-server 本地 HTTP 路由（status/describe/capabilities/state/tasks JSON+SSE）与回退配置。
 * 纯本地假 client；真实云端验收另落 acceptance/petri-server-cloud-cutover-2026-12-15/。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {
  resolveKernelProtocolConfig,
  publicKernelProtocolConfig,
} = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/config.js'));
const { createHostToolRegistry } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-tools.js'));
const { createKernelProtocolService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/service.js'));
const { registerKernelProtocolRoutes } = require_(path.join(ROOT, 'core/petri-server/routes/kernel-protocol.js'));
const expressPath = path.join(ROOT, 'core/petri-server/node_modules/express');
const expressActual = require_(expressPath);

const CLOUD_ENV = {
  PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
  KERNEL_PROTOCOL_HOST: '47.110.228.168',
  KERNEL_PROTOCOL_PORT: '443',
  KERNEL_PROTOCOL_TOKEN: 'fake-cloud-token-for-unit-test',
  KERNEL_PROTOCOL_TLS: '1',
  KERNEL_PROTOCOL_TLS_SERVERNAME: 'kernel-protocol.petri.internal',
  KERNEL_PROTOCOL_CA_FILE: '/tmp/fake-ca-outside-repo.crt',
};

function makeFakeClient(overrides = {}) {
  const calls = [];
  const client = {
    calls,
    describe: async () => {
      calls.push(['describe']);
      return { protocolVersion: 1, kernel: { name: '@petri/kernel', contractVersion: 1 }, ports: [], sdk: { version: 'test' } };
    },
    capabilities: async () => {
      calls.push(['capabilities']);
      return { protocolVersion: 1, features: ['protocol_auth', 'task_events', 'tool_call_callbacks', 'state_persistence', 'reconnect'], ports: [] };
    },
    exportState: async () => {
      calls.push(['exportState']);
      return { schemaVersion: 1, checksum: 'fake-checksum', data: { tasks: [{ id: 't-prev', status: 'completed' }] } };
    },
    runTaskWithEvents: async (task, options) => {
      calls.push(['runTaskWithEvents', task, options]);
      if (typeof options.onEvent === 'function') {
        await options.onEvent({ protocolVersion: 1, taskId: task.id || 't-run', seq: 1, type: 'task_started', data: { goal: task.goal } });
      }
      let toolResult = null;
      if (Array.isArray(task.tools) && task.tools.includes('echo')) {
        toolResult = await options.tools.echo({ text: 'unit-echo' }, {
          taskId: task.id || 't-run',
          callId: 'call_unit_1',
          idempotencyKey: 'unit-idem',
          permissions: { granted: ['read'], required: 'read' },
          timeoutMs: 1000,
        });
        if (typeof options.onEvent === 'function') {
          await options.onEvent({ protocolVersion: 1, taskId: task.id || 't-run', seq: 2, type: 'tool_call', data: { callId: 'call_unit_1', tool: 'echo', idempotencyKey: 'unit-idem' } });
          await options.onEvent({ protocolVersion: 1, taskId: task.id || 't-run', seq: 3, type: 'tool_result', data: { tool: 'echo', ok: toolResult.ok, data: toolResult.data } });
        }
      }
      if (typeof options.onEvent === 'function') {
        await options.onEvent({ protocolVersion: 1, taskId: task.id || 't-run', seq: toolResult ? 4 : 2, type: 'task_completed', data: { output: 'OK' } });
      }
      return {
        taskId: task.id || 't-run',
        status: 'completed',
        output: 'OK',
        error: null,
        events: [{ type: 'task_started' }, { type: 'task_completed' }],
        lastSeq: toolResult ? 4 : 2,
        reconnectAttempts: overrides.reconnectAttempts ?? 1,
      };
    },
    ...overrides,
  };
  return client;
}

function startApp(service) {
  const app = expressActual();
  app.use(expressActual.json());
  app.use((req, _res, next) => { req.user = { id: 'local-user', role: 'admin' }; next(); });
  registerKernelProtocolRoutes(app, { service });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({
      server,
      base: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

test('cutover-config：auto/protocol/local 解析、fail-closed 与公开配置脱敏', () => {
  const empty = resolveKernelProtocolConfig({});
  assert.equal(empty.mode, 'local');
  assert.equal(empty.configured, false);
  assert.deepEqual(empty.errors, []);

  const protocol = resolveKernelProtocolConfig(CLOUD_ENV);
  assert.equal(protocol.mode, 'protocol');
  assert.equal(protocol.endpoint.port, 443);
  assert.equal(protocol.endpoint.tls, true);
  assert.equal(protocol.endpoint.servername, 'kernel-protocol.petri.internal');
  assert.deepEqual(protocol.errors, []);
  const publicConfig = publicKernelProtocolConfig(protocol);
  assert.equal(publicConfig.endpoint.caConfigured, true);
  assert.equal(publicConfig.authConfigured, true);
  const serialized = JSON.stringify(publicConfig);
  assert.equal(serialized.includes(CLOUD_ENV.KERNEL_PROTOCOL_TOKEN), false, '公开配置不得包含 token');
  assert.equal(serialized.includes('fake-ca-outside-repo'), false, '公开配置不得包含 CA 路径');
  assert.equal(serialized.includes('token'), false);

  const partialAuto = resolveKernelProtocolConfig({ KERNEL_PROTOCOL_HOST: '47.110.228.168' });
  assert.equal(partialAuto.mode, 'protocol', 'auto 下出现 KERNEL_PROTOCOL_* 即进入 protocol 模式，避免静默忽略半配置');
  assert.ok(partialAuto.errors.some((e) => e.code === 'missing_port'));
  assert.ok(partialAuto.errors.some((e) => e.code === 'missing_token'));

  const fallback = resolveKernelProtocolConfig({ ...CLOUD_ENV, PETRI_KERNEL_EXECUTION_BACKEND: 'local' });
  assert.equal(fallback.mode, 'local');
  assert.deepEqual(fallback.errors, [], '显式 local 回退不受云端配置影响');

  const tlsIpWithoutSni = resolveKernelProtocolConfig({ ...CLOUD_ENV, KERNEL_PROTOCOL_TLS_SERVERNAME: '' });
  assert.ok(tlsIpWithoutSni.errors.some((e) => e.code === 'missing_tls_servername'));

  const invalidMode = resolveKernelProtocolConfig({ PETRI_KERNEL_EXECUTION_BACKEND: 'bogus' });
  assert.ok(invalidMode.errors.some((e) => e.code === 'invalid_backend_mode'));
});

test('cutover-service：run_task 回调 echo、透传 resume/context 与状态/探测', async () => {
  const fake = makeFakeClient();
  const service = createKernelProtocolService({ env: CLOUD_ENV, clientFactory: () => fake, readFileSync: () => 'FAKE-CA-PEM' });
  const status = await service.status({ probe: true });
  assert.equal(status.ok, true);
  assert.equal(status.backend, 'protocol');
  assert.equal(status.endpoint.port, 443);
  assert.equal(status.endpoint.tls, true);
  assert.equal(status.endpoint.servername, 'kernel-protocol.petri.internal');
  assert.equal(status.upstream.ok, true);
  assert.equal(status.upstream.describe.kernel.name, '@petri/kernel');
  assert.equal(JSON.stringify(status).includes(CLOUD_ENV.KERNEL_PROTOCOL_TOKEN), false);

  const events = [];
  const run = await service.runTask({
    task: { id: 't-cutover', goal: 'call echo', tools: ['echo', 'unknown-tool'], permissions: ['read'] },
    context: { resumeTaskId: 't-prev', maxSteps: 3 },
    onEvent: (event) => events.push(event.type),
  });
  assert.equal(run.status, 'completed');
  assert.equal(run.output, 'OK');
  assert.deepEqual(run.hostToolCallbacks, ['echo']);
  assert.deepEqual(events, ['task_started', 'tool_call', 'tool_result', 'task_completed']);
  const call = fake.calls.find((entry) => entry[0] === 'runTaskWithEvents');
  assert.ok(call);
  assert.equal(typeof call[2].tools.echo, 'function');
  assert.equal(call[2].tools['unknown-tool'], undefined);
  assert.equal(call[2].context.resumeTaskId, 't-prev');
  assert.equal(call[2].context.maxSteps, 3);
  assert.equal(call[2].reconnect.maxAttempts, 3);
  const echoResult = await call[2].tools.echo({ text: 'direct' }, {});
  assert.deepEqual(echoResult, { ok: true, data: { echoed: 'direct' } });

  const exported = await service.exportState();
  assert.equal(exported.checksum, 'fake-checksum');

  const tokenLeaking = createKernelProtocolService({
    env: CLOUD_ENV,
    clientFactory: () => makeFakeClient({ describe: async () => { throw Object.assign(new Error(`bad token ${CLOUD_ENV.KERNEL_PROTOCOL_TOKEN}`), { code: 'unauthorized' }); } }),
  });
  const leakedStatus = await tokenLeaking.status({ probe: true });
  assert.equal(leakedStatus.ok, false);
  assert.equal(leakedStatus.upstream.error.code, 'unauthorized');
  assert.equal(JSON.stringify(leakedStatus).includes(CLOUD_ENV.KERNEL_PROTOCOL_TOKEN), false, '上游错误必须脱敏 token');
  assert.ok(leakedStatus.upstream.error.message.includes('[REDACTED]'));
});

test('cutover-service：本地回退、配置非法与 CA 读取失败结构化报错', async () => {
  const local = createKernelProtocolService({ env: {}, clientFactory: () => makeFakeClient() });
  const localStatus = await local.status({ probe: true });
  assert.equal(localStatus.ok, true);
  assert.equal(localStatus.backend, 'local');
  assert.equal(localStatus.upstream.enabled, false);
  await assert.rejects(() => local.describe(), (error) => error.code === 'kernel_protocol_backend_local');

  const invalid = createKernelProtocolService({ env: { PETRI_KERNEL_EXECUTION_BACKEND: 'protocol' } });
  const invalidStatus = await invalid.status({ probe: true });
  assert.equal(invalidStatus.ok, false);
  assert.equal(invalidStatus.upstream.error.code, 'kernel_protocol_config_invalid');
  await assert.rejects(() => invalid.runTask({ task: { goal: 'x' } }), (error) => error.code === 'kernel_protocol_config_invalid');

  const badCa = createKernelProtocolService({
    env: CLOUD_ENV,
    readFileSync: () => { throw Object.assign(new Error('ENOENT /tmp/fake-ca-outside-repo.crt'), { code: 'ENOENT' }); },
  });
  await assert.rejects(() => badCa.describe(), (error) => error.code === 'ca_file_unreadable' && !error.message.includes('FAKE-CA-PEM'));

  const registry = createHostToolRegistry();
  assert.equal(typeof registry.get('echo'), 'function');
  assert.equal(typeof registry.get('missing'), 'undefined');
});

test('cutover-routes：status/describe/capabilities/state/tasks JSON+SSE 与错误映射', async () => {
  const fake = makeFakeClient();
  const service = createKernelProtocolService({ env: CLOUD_ENV, clientFactory: () => fake });
  const app = await startApp(service);
  try {
    const statusRes = await fetch(`${app.base}/api/kernel-protocol/status`, { headers: { Authorization: 'Bearer desktop-local' } });
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    assert.equal(status.ok, true);
    assert.equal(status.backend, 'protocol');
    assert.equal(status.upstream.ok, true);
    const statusText = JSON.stringify(status);
    assert.equal(statusText.includes(CLOUD_ENV.KERNEL_PROTOCOL_TOKEN), false);
    assert.equal(statusText.includes('/tmp/fake-ca'), false);

    const describe = await (await fetch(`${app.base}/api/kernel-protocol/describe`)).json();
    assert.equal(describe.ok, true);
    assert.equal(describe.result.kernel.name, '@petri/kernel');
    const caps = await (await fetch(`${app.base}/api/kernel-protocol/capabilities`)).json();
    assert.equal(caps.ok, true);
    assert.ok(caps.result.features.includes('tool_call_callbacks'));
    const state = await (await fetch(`${app.base}/api/kernel-protocol/state`)).json();
    assert.equal(state.ok, true);
    assert.equal(state.result.checksum, 'fake-checksum');

    const invalid = await fetch(`${app.base}/api/kernel-protocol/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: 'no-task-object' }),
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, 'invalid_task_payload');

    const jsonRunRes = await fetch(`${app.base}/api/kernel-protocol/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: { id: 't-json', goal: 'call echo', tools: ['echo'], permissions: ['read'] }, context: { resumeTaskId: 't-old' } }),
    });
    assert.equal(jsonRunRes.status, 200);
    const jsonRun = await jsonRunRes.json();
    assert.equal(jsonRun.ok, true);
    assert.equal(jsonRun.result.status, 'completed');
    assert.equal(jsonRun.result.output, 'OK');
    assert.deepEqual(jsonRun.result.hostToolCallbacks, ['echo']);
    assert.equal(jsonRun.result.reconnectAttempts, 1);

    const sseRes = await fetch(`${app.base}/api/kernel-protocol/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ task: { id: 't-sse', goal: 'call echo', tools: ['echo'], permissions: ['read'] }, context: { maxSteps: 2 } }),
    });
    assert.equal(sseRes.status, 200);
    assert.ok(String(sseRes.headers.get('content-type')).includes('text/event-stream'));
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('event: kernel_event'));
    assert.ok(sseText.includes('"type":"tool_call"'));
    assert.ok(sseText.includes('event: done'));
    assert.ok(sseText.includes('"hostToolCallbacks":["echo"]'));
    assert.ok(sseText.includes('data: [DONE]'));
  } finally {
    await app.close();
  }
});

test('cutover-routes：401/503 映射、token 错误脱敏与 local 回退路由', async () => {
  const unauthorizedService = createKernelProtocolService({
    env: CLOUD_ENV,
    clientFactory: () => makeFakeClient({
      describe: async () => { throw Object.assign(new Error(`token rejected: ${CLOUD_ENV.KERNEL_PROTOCOL_TOKEN}`), { code: 'unauthorized' }); },
    }),
  });
  const unauthorizedApp = await startApp(unauthorizedService);
  try {
    const res = await fetch(`${unauthorizedApp.base}/api/kernel-protocol/describe`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error, 'unauthorized');
    const text = JSON.stringify(body);
    assert.equal(text.includes(CLOUD_ENV.KERNEL_PROTOCOL_TOKEN), false);
    assert.ok(text.includes('[REDACTED]'));
  } finally {
    await unauthorizedApp.close();
  }

  const localService = createKernelProtocolService({ env: { PETRI_KERNEL_EXECUTION_BACKEND: 'local' } });
  const localApp = await startApp(localService);
  try {
    const status = await (await fetch(`${localApp.base}/api/kernel-protocol/status`)).json();
    assert.equal(status.ok, true);
    assert.equal(status.backend, 'local');
    const localDescribe = await fetch(`${localApp.base}/api/kernel-protocol/describe`);
    assert.equal(localDescribe.status, 503);
    assert.equal((await localDescribe.json()).error, 'kernel_protocol_backend_local');
    const localTask = await fetch(`${localApp.base}/api/kernel-protocol/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ task: { id: 't-local', goal: 'x' } }),
    });
    assert.equal(localTask.status, 503);
    assert.equal((await localTask.json()).error, 'kernel_protocol_backend_local');
  } finally {
    await localApp.close();
  }
});
