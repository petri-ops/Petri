/**
 * 本地 protocol v1 回环端到端测试（独立 server 进程 + petri-server protocol client）。
 * 覆盖：鉴权、task/事件流、tool_call 宿主回调、状态落盘与重启恢复、SSE 断线重连/明确错误。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_PATH = path.join(ROOT, 'host/packages/host-protocol/index.js');
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const { createHostProtocolClient } = require(CLIENT_PATH);

function createKernelProtocolClient(options = {}) {
  const tls = options.tls === true || options.transport === 'https' || options.protocol === 'https:';
  const client = createHostProtocolClient({
    endpoint: {
      host: options.host || '127.0.0.1',
      port: options.port,
      tls,
      servername: options.servername || undefined,
      ca: options.ca,
      rejectUnauthorized: options.rejectUnauthorized,
    },
    token: options.token,
    tokenProvider: options.tokenProvider,
    requestTimeoutMs: options.requestTimeoutMs,
    reconnect: options.reconnect,
    requiredFeatures: options.requiredFeatures,
  });
  return {
    protocolVersion: client.protocolVersion,
    describe: () => client.describe(),
    capabilities: () => client.capabilities(),
    request: (kind, payload) => client.request(kind, payload),
    runTask: (task, context = {}) => client.runTask(task, context),
    runTaskWithEvents: (task, streamOptions = {}) => client.runTaskStream(task, streamOptions),
    exportState: (data) => (data === undefined ? client.exportState() : client.request('export_state', { data })),
    importState: (envelope) => client.importState(envelope),
    close: () => client.close(),
  };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startServer({ port, stateFile, token, env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', String(port), '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('protocol server startup timeout'));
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
          resolve({ child, port: message.port, logs: () => ({ stdout, stderr }) });
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`protocol server exited early code=${code} signal=${signal} stderr=${stderr}`));
    });
  });
}

function stopServer(handle) {
  return new Promise((resolve) => {
    const child = handle && handle.child;
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve();
    }, 3000);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
  });
}

function startDropProxy(targetPort) {
  let dropped = false;
  let sseConnections = 0;
  const proxy = http.createServer((req, res) => {
    const upstream = http.request({
      host: '127.0.0.1',
      port: targetPort,
      path: req.url,
      method: req.method,
      headers: req.headers,
    }, (upRes) => {
      if (req.method === 'GET' && String(req.url || '').startsWith('/protocol/v1/events')) {
        sseConnections += 1;
        res.writeHead(upRes.statusCode || 500, upRes.headers);
        upRes.on('data', (chunk) => {
          if (!dropped) {
            dropped = true;
            res.write(chunk);
            res.destroy();
            upRes.destroy();
            return;
          }
          res.write(chunk);
        });
        upRes.on('end', () => { if (!res.writableEnded) res.end(); });
        upRes.on('error', () => { if (!res.writableEnded) res.destroy(); });
      } else {
        res.writeHead(upRes.statusCode || 500, upRes.headers);
        upRes.pipe(res);
      }
    });
    upstream.on('error', () => {
      if (!res.headersSent) { res.writeHead(502); res.end(); } else { try { res.destroy(); } catch { /* ignore */ } }
    });
    req.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', () => {
      resolve({
        port: proxy.address().port,
        isDropped: () => dropped,
        sseConnections: () => sseConnections,
        close: () => new Promise((done) => proxy.close(done)),
      });
    });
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
        ended: () => ended,
        waitFor(predicate, timeoutMs = 3000, wantEnd = false) {
          if (predicate(text) || (wantEnd && ended)) return Promise.resolve(text);
          return new Promise((ok, bad) => {
            const waiter = {
              predicate,
              wantEnd,
              resolve: ok,
              timer: setTimeout(() => { waiters.delete(waiter); bad(new Error(`SSE wait timeout; text=${text.slice(0, 400)}`)); }, timeoutMs),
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
    try { events.push(JSON.parse(data)); } catch { /* ignore partial frame */ }
  }
  return events;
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

test('protocol server D4/D8/D9：provider 配置 fail-fast（仅 DeepSeek openai-compatible，无 fallback）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-protocol-provider-'));
  const stateFile = path.join(tmp, 'state.json');
  const token = crypto.randomBytes(16).toString('hex');
  const run = (env) => spawnSync(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
    cwd: ROOT,
    env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, ...env },
    encoding: 'utf8',
    timeout: 5000,
  });
  try {
    const missingKey = run({ KERNEL_PROTOCOL_MODEL_PROVIDER: 'openai-compatible', KERNEL_PROTOCOL_MODEL_BASE_URL: 'https://api.deepseek.com', KERNEL_PROTOCOL_MODEL: 'deepseek-flash', KERNEL_PROTOCOL_MODEL_API_KEY: '' });
    assert.notEqual(missingKey.status, 0);
    assert.ok(`${missingKey.stdout}${missingKey.stderr}`.includes('KERNEL_PROTOCOL_MODEL_API_KEY'), '缺 key 应 fail-fast 并提示变量名');
    assert.equal(`${missingKey.stdout}${missingKey.stderr}`.includes(token), false);

    const fallbackSecret = 'sk-test-secret-must-not-leak';
    const rejectedHost = run({ KERNEL_PROTOCOL_MODEL_PROVIDER: 'openai-compatible', KERNEL_PROTOCOL_MODEL_BASE_URL: 'https://api.openai.com/v1', KERNEL_PROTOCOL_MODEL: 'gpt-test', KERNEL_PROTOCOL_MODEL_API_KEY: fallbackSecret });
    assert.notEqual(rejectedHost.status, 0);
    assert.ok(`${rejectedHost.stdout}${rejectedHost.stderr}`.includes('api.deepseek.com'));
    assert.equal(`${rejectedHost.stdout}${rejectedHost.stderr}`.includes(fallbackSecret), false, '配置错误不得回显 key');

    const rejectedProvider = run({ KERNEL_PROTOCOL_MODEL_PROVIDER: 'anthropic', KERNEL_PROTOCOL_MODEL_API_KEY: fallbackSecret });
    assert.notEqual(rejectedProvider.status, 0);
    assert.ok(`${rejectedProvider.stdout}${rejectedProvider.stderr}`.includes('unsupported KERNEL_PROTOCOL_MODEL_PROVIDER'));
    assert.equal(`${rejectedProvider.stdout}${rejectedProvider.stderr}`.includes(fallbackSecret), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('protocol v1 本地回环 E2E：独立 server 进程 + petri-server 网络 client（鉴权/事件/tool_call/重启/重连）', { timeout: 60000 }, async () => {
  const clientSource = fs.readFileSync(CLIENT_PATH, 'utf8');
  assert.equal(clientSource.includes('packages/kernel'), false, 'host-protocol 不得回落 require kernel');
  assert.equal(Object.keys(require.cache).some((key) => key.includes('/host/packages/kernel/')), false, 'client 进程不得加载 kernel');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-protocol-loopback-'));
  const stateFile = path.join(tmp, 'state.json');
  const token = crypto.randomBytes(24).toString('hex');
  const fakeModelKey = 'sk-fake-model-key-do-not-leak';
  const serverEnv = { KERNEL_PROTOCOL_SSE_HEARTBEAT_MS: '50', KERNEL_PROTOCOL_MODEL_API_KEY: fakeModelKey };
  const port = await freePort();
  let server = await startServer({ port, stateFile, token, env: serverEnv });
  let proxy = null;
  try {
    const noToken = createKernelProtocolClient({ host: '127.0.0.1', port });
    await assert.rejects(() => noToken.describe(), (error) => error.code === 'unauthorized');
    const wrongToken = createKernelProtocolClient({ host: '127.0.0.1', port, token: `${token}-wrong` });
    await assert.rejects(() => wrongToken.describe(), (error) => error.code === 'unauthorized');
    const rawUnauthorized = await rawHttp(port, 'POST', '/protocol/v1/rpc', {
      body: { protocolVersion: 1, id: 'noauth', kind: 'describe', payload: {} },
    });
    assert.equal(rawUnauthorized.status, 401);
    assert.equal(rawUnauthorized.json && rawUnauthorized.json.error && rawUnauthorized.json.error.code, 'unauthorized');

    const client = createKernelProtocolClient({ host: '127.0.0.1', port, token });
    const desc = await client.describe();
    assert.equal(desc.protocolVersion, 1);
    assert.equal(desc.kernel.name, '@petri/kernel');
    assert.equal(desc.kernel.contractVersion, 1);
    const caps = await client.capabilities();
    for (const feature of ['protocol_auth', 'task_events', 'tool_call_callbacks', 'state_persistence', 'reconnect', 'healthz', 'sse_heartbeat', 'tool_callback_policy', 'tool_callback_idempotency']) {
      assert.ok(caps.features.includes(feature), `capabilities 缺 ${feature}`);
    }

    const health = await rawHttp(port, 'GET', '/healthz');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.protocolVersion, 1);
    assert.equal(health.json.service, 'petri-kernel-protocol');
    assert.equal(health.json.stateFileOk, true);
    assert.equal(health.json.provider.type, 'mock');
    assert.equal(health.json.heartbeatMs, 50);
    assert.equal(health.text.includes(token), false);
    assert.equal(health.text.includes(fakeModelKey), false);

    const observedTypes = [];
    let localToolCalls = 0;
    let echoMeta = null;
    const run = await client.runTaskWithEvents({
      id: 't1',
      goal: 'loopback-echo',
      tools: ['echo'],
      permissions: ['read', 'write'],
    }, {
      tools: {
        echo: async (args, meta) => {
          localToolCalls += 1;
          echoMeta = meta;
          return { ok: true, data: { echoed: args.text } };
        },
      },
      onEvent: (event) => { observedTypes.push(event.type); },
    });
    assert.equal(run.status, 'completed');
    assert.equal(run.output, 'tool:loopback-echo');
    assert.equal(localToolCalls, 1, '客户端应执行一次本地 tool callback');
    assert.deepEqual(run.events.map((event) => event.seq), Array.from({ length: run.events.length }, (_, index) => index + 1));
    for (const type of ['task_started', 'model_requested', 'tool_called', 'tool_call', 'tool_result', 'task_completed']) {
      assert.ok(run.events.some((event) => event.type === type), `事件流缺 ${type}`);
    }
    assert.deepEqual(observedTypes, run.events.map((event) => event.type));
    assert.equal(run.events.filter((event) => event.type === 'tool_call').length, 1);
    const toolCallEvent = run.events.find((event) => event.type === 'tool_call');
    assert.match(toolCallEvent.data.idempotencyKey, /^[0-9a-f]{64}$/);
    assert.equal(toolCallEvent.data.permissions.required, 'read');
    assert.ok(toolCallEvent.data.permissions.granted.includes('write'));
    assert.equal(toolCallEvent.data.timeoutMs, 60000);
    assert.equal(typeof toolCallEvent.data.expiresAt, 'string');
    assert.equal(echoMeta.idempotencyKey, toolCallEvent.data.idempotencyKey);
    assert.equal(echoMeta.permissions.required, 'read');
    assert.equal(echoMeta.timeoutMs, 60000);

    let deniedCalls = 0;
    const deniedRun = await client.runTaskWithEvents({
      id: 't_permission_denied',
      goal: 'permission-denied',
      tools: ['echo'],
      permissions: ['write'],
    }, {
      tools: { echo: async () => { deniedCalls += 1; return { ok: true, data: { echoed: 'should-not-run' } }; } },
    });
    assert.equal(deniedCalls, 0, '缺 capability 不得触发宿主 tool callback');
    assert.equal(deniedRun.status, 'completed');
    assert.ok(deniedRun.output.includes('tool-denied:permission-denied'));
    assert.ok(deniedRun.events.some((event) => event.type === 'tool_denied'));
    assert.equal(deniedRun.events.some((event) => event.type === 'tool_call'), false);

    let timeoutCalls = 0;
    const timeoutRun = await client.runTaskWithEvents({
      id: 't_tool_timeout',
      goal: 'timeout-goal',
      tools: ['echo'],
      permissions: ['read', 'write'],
    }, {
      tools: {
        echo: async () => {
          timeoutCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 250));
          return { ok: true, data: { echoed: 'too-late' } };
        },
      },
      toolTimeoutMs: 80,
    });
    assert.equal(timeoutCalls, 1);
    assert.equal(timeoutRun.status, 'completed');
    const timeoutResultEvent = timeoutRun.events.find((event) => event.type === 'tool_result');
    assert.ok(timeoutResultEvent);
    assert.equal(timeoutResultEvent.data.ok, false);
    assert.equal(timeoutResultEvent.data.error, 'tool_timeout');
    assert.ok(timeoutRun.output.includes('tool-denied:timeout-goal'));

    let cancelStarted = false;
    let cancelAborted = false;
    let resolveCancelStarted;
    const cancelStartedPromise = new Promise((resolve) => { resolveCancelStarted = resolve; });
    const cancelController = new AbortController();
    const cancelPromise = client.runTaskWithEvents({
      id: 't_tool_cancel',
      goal: 'cancel-goal',
      tools: ['echo'],
      permissions: ['read', 'write'],
    }, {
      tools: {
        echo: async (_args, meta) => {
          cancelStarted = true;
          resolveCancelStarted();
          return new Promise((resolve) => {
            meta.signal.addEventListener('abort', () => {
              cancelAborted = true;
              resolve({ ok: false, error: 'tool_cancelled' });
            });
          });
        },
      },
      signal: cancelController.signal,
    });
    await cancelStartedPromise;
    cancelController.abort();
    await assert.rejects(() => cancelPromise, (error) => Boolean(error) && (error.code === 'aborted' || error.code === 'tool_cancelled'));
    assert.equal(cancelStarted, true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(cancelAborted, true, '外部取消信号应传播到宿主 tool callback');

    const hbAccepted = await rawHttp(port, 'POST', '/protocol/v1/rpc', {
      token,
      body: { protocolVersion: 1, id: 'hb-run', kind: 'run_task', payload: { task: { id: 't_heartbeat', goal: 'heartbeat', tools: ['echo'], permissions: ['read', 'write'] }, context: { async: true } } },
    });
    assert.equal(hbAccepted.status, 200);
    const hbSse = await openRawSse(port, '/protocol/v1/events?taskId=t_heartbeat&after=0', token);
    assert.equal(hbSse.status, 200);
    const hbText = await hbSse.waitFor((text) => text.includes(': heartbeat') && text.includes('"type":"tool_call"'), 3000);
    assert.ok(hbText.includes(': heartbeat'), 'SSE 应发送心跳注释帧');
    const hbToolCall = parseSseEvents(hbText).find((event) => event.type === 'tool_call');
    assert.ok(hbToolCall && hbToolCall.data.callId);
    const hbIdem = hbToolCall.data.idempotencyKey;
    const hbResult = await rawHttp(port, 'POST', '/protocol/v1/tool-result', { token, body: { protocolVersion: 1, taskId: 't_heartbeat', callId: hbToolCall.data.callId, idempotencyKey: hbIdem, result: { ok: true, data: { echoed: 'hb' } } } });
    assert.equal(hbResult.status, 200);
    const hbDuplicate = await rawHttp(port, 'POST', '/protocol/v1/tool-result', { token, body: { protocolVersion: 1, taskId: 't_heartbeat', callId: hbToolCall.data.callId, idempotencyKey: hbIdem, result: { ok: true, data: { echoed: 'hb' } } } });
    assert.equal(hbDuplicate.status, 200);
    assert.equal(hbDuplicate.json.result.duplicate, true);
    const hbMismatch = await rawHttp(port, 'POST', '/protocol/v1/tool-result', { token, body: { protocolVersion: 1, taskId: 't_heartbeat', callId: hbToolCall.data.callId, idempotencyKey: 'wrong-key', result: { ok: true, data: {} } } });
    assert.equal(hbMismatch.status, 409);
    assert.equal(hbMismatch.json.error.code, 'tool_call_idempotency_mismatch');
    const hbFinal = await hbSse.waitFor((text) => text.includes('task_completed'), 3000, true);
    assert.ok(hbFinal.includes('task_completed'));
    hbSse.close();

    const exported = await client.exportState();
    assert.equal(exported.schemaVersion, 1);
    assert.equal(typeof exported.checksum, 'string');
    const t1 = exported.data.tasks.find((task) => task.id === 't1');
    assert.ok(t1);
    assert.equal(t1.status, 'completed');
    assert.equal(t1.output, 'tool:loopback-echo');
    assert.equal(JSON.stringify(exported).includes(token), false, 'state 不得包含 token');
    assert.equal(JSON.stringify(exported).includes(fakeModelKey), false, 'state 不得包含模型 key');

    const logsBeforeRestart = server.logs();
    assert.equal(`${logsBeforeRestart.stdout}${logsBeforeRestart.stderr}`.includes(token), false, 'server 日志不得打印 token');
    assert.equal(`${logsBeforeRestart.stdout}${logsBeforeRestart.stderr}`.includes(fakeModelKey), false, 'server 日志不得打印模型 key');
    const stateBeforeRestart = fs.readFileSync(stateFile, 'utf8');
    assert.equal(stateBeforeRestart.includes(token), false, 'stateFile 不得落盘 token');
    assert.equal(stateBeforeRestart.includes(fakeModelKey), false, 'stateFile 不得落盘模型 key');
    assert.ok(stateBeforeRestart.includes('t1'));

    await stopServer(server);
    server = await startServer({ port, stateFile, token, env: serverEnv });
    const clientAfterRestart = createKernelProtocolClient({ host: '127.0.0.1', port, token });
    const exportedAfterRestart = await clientAfterRestart.exportState();
    const restored = exportedAfterRestart.data.tasks.find((task) => task.id === 't1');
    assert.ok(restored, '重启后既有状态仍可查询');
    assert.equal(restored.status, 'completed');
    assert.equal(restored.output, 'tool:loopback-echo');

    const continued = await clientAfterRestart.runTaskWithEvents({
      id: 't2',
      goal: 'continue-after-restart',
      tools: [],
      permissions: ['read'],
    }, { context: { resumeTaskId: 't1' } });
    assert.equal(continued.status, 'completed');
    assert.ok(continued.output.includes('[resume:t1:tool:loopback-echo]'), '重启后应可基于既有任务继续');
    assert.deepEqual(continued.events.map((event) => event.seq), Array.from({ length: continued.events.length }, (_, index) => index + 1));

    proxy = await startDropProxy(port);
    const proxyClient = createKernelProtocolClient({
      host: '127.0.0.1',
      port: proxy.port,
      token,
      reconnect: { maxAttempts: 4, delayMs: 30 },
    });
    let reconnectToolCalls = 0;
    const reconnectRun = await proxyClient.runTaskWithEvents({
      id: 't3',
      goal: 'reconnect-echo',
      tools: ['echo'],
      permissions: ['read', 'write'],
    }, {
      tools: {
        echo: async (args) => {
          reconnectToolCalls += 1;
          return { ok: true, data: { echoed: args.text } };
        },
      },
    });
    assert.equal(proxy.isDropped(), true, '故障 proxy 应已中断首个 SSE 连接');
    assert.ok(proxy.sseConnections() >= 2, '客户端应重连事件流');
    assert.ok(reconnectRun.reconnectAttempts >= 1, '应记录重连次数');
    assert.equal(reconnectRun.status, 'completed');
    assert.equal(reconnectRun.output, 'tool:reconnect-echo');
    assert.equal(reconnectToolCalls, 1, '重放不得重复执行本地 tool callback');
    assert.deepEqual(reconnectRun.events.map((event) => event.seq), Array.from({ length: reconnectRun.events.length }, (_, index) => index + 1));
    assert.ok(reconnectRun.events.some((event) => event.type === 'tool_call'));
    assert.ok(reconnectRun.events.some((event) => event.type === 'task_completed'));

    const unavailable = await rawHttp(port, 'GET', '/protocol/v1/events?taskId=t3&after=999', { token });
    assert.equal(unavailable.status, 410);
    assert.equal(unavailable.json && unavailable.json.error && unavailable.json.error.code, 'events_unavailable');

    const logsAfter = server.logs();
    assert.equal(`${logsAfter.stdout}${logsAfter.stderr}`.includes(token), false, 'server 日志不得打印 token');
    assert.equal(`${logsAfter.stdout}${logsAfter.stderr}`.includes(fakeModelKey), false, 'server 日志不得打印模型 key');
    const stateAfter = fs.readFileSync(stateFile, 'utf8');
    assert.equal(stateAfter.includes(token), false, 'stateFile 重启后仍不得包含 token');
    assert.equal(stateAfter.includes(fakeModelKey), false, 'stateFile 重启后仍不得包含模型 key');
  } finally {
    if (proxy) await proxy.close();
    if (server) await stopServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
