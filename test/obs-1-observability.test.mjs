/**
 * OBS-1 HK-01 — 可观测与审计基座（统一 traceId/taskId/toolCallId/approvalId、指标与成本口径、
 * 告警阈值、脱敏；回环 server / 第二宿主 / Petri 宿主真实路径按 taskId 关联）。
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

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const {
  createObservability, traceIdForTask, normalizeUsage, evaluateAlerts, sanitizeText,
} = require(path.join(ROOT, 'core/packages/std/observability.js'));
const { createHostProtocolClient } = require(path.join(ROOT, 'core/packages/host-protocol/index.js'));
const { createWebHost } = require(path.join(ROOT, 'core/packages/host-sdk/examples/web-host/server.js'));
const { createKernelProtocolService } = require(path.join(ROOT, 'core/petri-server/kernel-protocol/service.js'));
const { createHostToolRegistry } = require(path.join(ROOT, 'core/petri-server/kernel-protocol/host-tools.js'));
const { createProtocolApprovalService } = require(path.join(ROOT, 'core/petri-server/kernel-protocol/approval.js'));

function makeTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function waitFor(check, timeoutMs = 8000, intervalMs = 25) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw lastError || new Error('waitFor timeout');
}

function startLoopbackServer({ token, stateFile, env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock', KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '5000', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('loopback server startup timeout'));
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
      reject(new Error(`loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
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

function httpRequest(port, method, pathname, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: pathname, method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function api(base, method, pathname, body) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let json = null;
  try { json = await response.json(); } catch { json = null; }
  return { status: response.status, json };
}

test('OBS-1 单元：统一 schema / 脱敏 / 指标与成本口径 / 告警阈值 / JSONL+metrics 文件', () => {
  const tmp = makeTmp('petri-obs-unit-');
  const logFile = path.join(tmp, 'logs', 'obs.jsonl');
  const metricsFile = path.join(tmp, 'metrics', 'obs.json');
  const secrets = ['secret-token-123', 'sk-abcdef123456'];
  try {
    assert.equal(traceIdForTask('t-1'), 'trace_t-1');
    assert.deepEqual(normalizeUsage({ input: 5, output: 3, cost: 0.2 }), { inputTokens: 5, outputTokens: 3, totalTokens: 8, costCNY: 0.2, provided: true });
    assert.deepEqual(normalizeUsage(null), { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0, provided: false });
    assert.equal(sanitizeText('Bearer abc123 secret-token-123 sk-abcdef123456', secrets).includes('secret-token-123'), false);
    assert.equal(sanitizeText('api_key=sk-abcdef123456', secrets).includes('sk-abcdef123456'), false);

    const obs = createObservability({ service: 'obs-unit', secrets, logFile, metricsFile });
    obs.taskStarted({ taskId: 't-1', traceId: traceIdForTask('t-1'), note: 'Bearer secret-token-123', apiKey: 'sk-abcdef123456' });
    obs.toolStarted({ taskId: 't-1', traceId: traceIdForTask('t-1'), toolCallId: 'call-1', toolName: 'echo' });
    obs.toolFinished({ taskId: 't-1', traceId: traceIdForTask('t-1'), toolCallId: 'call-1', toolName: 'echo', ok: true });
    obs.toolStarted({ taskId: 't-1', traceId: traceIdForTask('t-1'), toolCallId: 'call-2', toolName: 'workspace_read' });
    obs.toolFinished({ taskId: 't-1', traceId: traceIdForTask('t-1'), toolCallId: 'call-2', toolName: 'workspace_read', ok: false, errorCode: 'file_not_found' });
    obs.approvalRequested({ taskId: 't-1', traceId: traceIdForTask('t-1'), approvalId: 'apr-1', toolCallId: 'call-2', toolName: 'workspace_write' });
    obs.approvalResolved({ taskId: 't-1', traceId: traceIdForTask('t-1'), approvalId: 'apr-1', toolCallId: 'call-2', toolName: 'workspace_write', status: 'approved' });
    obs.sseConnected({ taskId: 't-1', traceId: traceIdForTask('t-1'), afterSeq: 0 });
    obs.sseDisconnected({ taskId: 't-1', traceId: traceIdForTask('t-1'), afterSeq: 2 });
    obs.sseConnected({ taskId: 't-1', traceId: traceIdForTask('t-1'), afterSeq: 2 });
    obs.sseClosed({ taskId: 't-1' });
    obs.taskFinished({ taskId: 't-1', traceId: traceIdForTask('t-1'), status: 'completed', steps: 2, usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.01 } });
    obs.sseReconnected({ taskId: 't-1', traceId: traceIdForTask('t-1'), attempts: 1 });

    const snapshot = obs.snapshot();
    assert.equal(snapshot.schemaVersion, 1);
    assert.equal(snapshot.service, 'obs-unit');
    assert.equal(snapshot.counts.tasks.started, 1);
    assert.equal(snapshot.counts.tasks.finished, 1);
    assert.equal(snapshot.counts.tasks.completed, 1);
    assert.equal(snapshot.counts.tools.ok, 1);
    assert.equal(snapshot.counts.tools.failed, 1);
    assert.equal(snapshot.counts.tools.byErrorCode.file_not_found, 1);
    assert.equal(snapshot.counts.approvals.requested, 1);
    assert.equal(snapshot.counts.approvals.approved, 1);
    assert.equal(snapshot.counts.sse.connections, 2);
    assert.equal(snapshot.counts.sse.reconnects, 2);
    assert.equal(snapshot.counts.sse.disconnects, 1);
    assert.equal(snapshot.usage.inputTokens, 10);
    assert.equal(snapshot.usage.outputTokens, 5);
    assert.equal(snapshot.usage.totalTokens, 15);
    assert.equal(snapshot.usage.costCNY, 0.01);
    const task = snapshot.tasks.recent.find((entry) => entry.taskId === 't-1');
    assert.ok(task && task.traceId === 'trace_t-1');
    assert.equal(task.durationMs >= 0, true);
    assert.equal(task.steps, 2);
    assert.equal(task.toolCalls.length, 2);
    assert.equal(task.toolCalls.find((entry) => entry.toolCallId === 'call-2').errorCode, 'file_not_found');
    assert.equal(task.approvals.at(0).approvalId, 'apr-1');
    assert.equal(task.approvals.at(0).toolCallId, 'call-2');
    assert.equal(snapshot.healthy, true);
    assert.deepEqual(snapshot.alerts, []);

    const records = readJsonl(logFile);
    assert.ok(records.length >= 9);
    const events = records.map((item) => item.event);
    for (const expected of ['task_started', 'task_finished', 'tool_started', 'tool_finished', 'approval_requested', 'approval_resolved', 'sse_connected', 'sse_disconnected', 'sse_reconnected']) {
      assert.ok(events.includes(expected), `missing log event ${expected}`);
    }
    const finished = records.find((item) => item.event === 'task_finished');
    assert.equal(finished.taskId, 't-1');
    assert.equal(finished.traceId, 'trace_t-1');
    assert.equal(finished.usage.totalTokens, 15);
    const toolLog = records.find((item) => item.event === 'tool_finished' && item.toolCallId === 'call-2');
    assert.equal(toolLog.errorCode, 'file_not_found');
    const approvalLog = records.find((item) => item.event === 'approval_resolved');
    assert.equal(approvalLog.approvalId, 'apr-1');
    assert.equal(approvalLog.toolCallId, 'call-2');
    const logText = fs.readFileSync(logFile, 'utf8');
    for (const secret of secrets) assert.equal(logText.includes(secret), false, '日志不得泄漏 secret');
    const metrics = readJson(metricsFile);
    assert.equal(metrics.counts.tasks.completed, 1);
    assert.ok(metrics.tasks.recent.some((item) => item.taskId === 't-1'));
    const metricsText = fs.readFileSync(metricsFile, 'utf8');
    for (const secret of secrets) assert.equal(metricsText.includes(secret), false, '指标不得泄漏 secret');

    const noisy = createObservability({ service: 'obs-alert', thresholds: { minSamples: 2, taskFailureRatePct: 10, toolFailureRatePct: 10, sseReconnectRatePct: 10, taskP95Ms: 1, maxInflightTasks: 1 } });
    noisy.taskStarted({ taskId: 'a' });
    noisy.taskStarted({ taskId: 'b' });
    noisy.taskFinished({ taskId: 'a', status: 'failed', durationMs: 5, errorCode: 'boom' });
    noisy.taskFinished({ taskId: 'b', status: 'failed', durationMs: 5, errorCode: 'boom' });
    noisy.toolStarted({ taskId: 'a', toolCallId: 'c1' });
    noisy.toolFinished({ taskId: 'a', toolCallId: 'c1', ok: false, errorCode: 'nope', durationMs: 3 });
    noisy.toolStarted({ taskId: 'b', toolCallId: 'c2' });
    noisy.toolFinished({ taskId: 'b', toolCallId: 'c2', ok: false, errorCode: 'nope', durationMs: 3 });
    noisy.sseConnected({ taskId: 'a', afterSeq: 0 });
    noisy.sseConnected({ taskId: 'a', afterSeq: 2 });
    noisy.sseConnected({ taskId: 'a', afterSeq: 4 });
    noisy.sseConnected({ taskId: 'a', afterSeq: 6 });
    const alerts = noisy.snapshot();
    assert.equal(alerts.healthy, false);
    const codes = alerts.alerts.map((item) => item.code);
    for (const code of ['task_failure_rate', 'tool_failure_rate', 'sse_reconnect_rate', 'task_latency_p95']) {
      assert.ok(codes.includes(code), `expected alert ${code}`);
    }
    assert.ok(evaluateAlerts(alerts, { minSamples: 100 }).length === 0, '样本不足不应触发告警');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('OBS-1 回环真实路径：loopback server 日志/指标按 taskId 关联，SSE 重连/usage/健康可见且不泄漏 secret', { timeout: 60000 }, async () => {
  const tmp = makeTmp('petri-obs-loop-');
  const token = crypto.randomBytes(18).toString('hex');
  const fakeModelKey = 'sk-fakemodelkey123456';
  const logFile = path.join(tmp, 'loop-obs.jsonl');
  const metricsFile = path.join(tmp, 'loop-metrics.json');
  let server = null;
  try {
    server = await startLoopbackServer({
      token,
      stateFile: path.join(tmp, 'state.json'),
      env: {
        KERNEL_PROTOCOL_MODEL_API_KEY: fakeModelKey,
        KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE: logFile,
        KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE: metricsFile,
      },
    });
    const client = createHostProtocolClient({
      endpoint: { host: '127.0.0.1', port: server.port, tls: false },
      token,
      reconnect: { maxAttempts: 2, delayMs: 20 },
    });
    const result = await client.runTaskStream({
      id: 'obs-loop-1', goal: 'obs-echo', tools: ['echo'], permissions: ['read', 'write'],
    }, {
      tools: {
        echo: async (args) => ({ ok: true, data: { echoed: args.text } }),
      },
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.output, 'tool:obs-echo');
    await client.close();

    const eventsRes = await httpRequest(server.port, 'GET', '/protocol/v1/events?taskId=obs-loop-1&after=1', { token });
    assert.equal(eventsRes.status, 200);
    assert.ok(eventsRes.text.includes('task_completed'));

    const health = await waitFor(async () => {
      const res = await httpRequest(server.port, 'GET', '/healthz');
      const current = res.json;
      if (!current || !current.observability) return null;
      const recent = readJson(metricsFile);
      if (!recent.tasks || !recent.tasks.recent.some((item) => item.taskId === 'obs-loop-1' && item.toolCalls.length > 0)) return null;
      return { res, current, recent };
    });
    assert.equal(health.res.status, 200);
    assert.equal(health.current.ok, true);
    assert.equal(health.current.observability.schemaVersion, 1);
    assert.equal(health.current.observability.healthy, true);
    assert.equal(health.current.observability.counts.tasks.completed >= 1, true);

    const records = readJsonl(logFile);
    const taskLog = records.filter((item) => item.taskId === 'obs-loop-1');
    assert.ok(taskLog.some((item) => item.event === 'task_started' && item.traceId === 'trace_obs-loop-1'));
    const finished = taskLog.find((item) => item.event === 'task_finished');
    assert.ok(finished);
    assert.equal(finished.status, 'completed');
    assert.equal(typeof finished.durationMs, 'number');
    assert.ok(finished.usage && finished.usage.totalTokens > 0);
    const toolFinish = taskLog.find((item) => item.event === 'tool_finished' && item.toolName === 'echo');
    assert.ok(toolFinish && toolFinish.toolCallId);
    assert.equal(toolFinish.ok, true);
    assert.equal(typeof toolFinish.durationMs, 'number');
    const sseReconnect = taskLog.find((item) => item.event === 'sse_connected' && item.reconnected === true);
    assert.ok(sseReconnect, 'after=1 重放应记录 SSE 重连');
    const metrics = readJson(metricsFile);
    const taskMetric = metrics.tasks.recent.find((item) => item.taskId === 'obs-loop-1');
    assert.ok(taskMetric);
    assert.equal(taskMetric.usage.totalTokens > 0, true);
    assert.ok(taskMetric.toolCalls.some((item) => item.toolName === 'echo' && item.ok === true));
    assert.ok(metrics.counts.sse.reconnects >= 1);
    assert.ok(metrics.counts.tasks.completed >= 1);
    assert.ok(metrics.usage.totalTokens > 0);

    const allOutput = `${fs.readFileSync(logFile, 'utf8')}\n${fs.readFileSync(metricsFile, 'utf8')}\n${health.res.text}`;
    assert.equal(allOutput.includes(token), false, '回环日志/指标/健康不得泄漏 token');
    assert.equal(allOutput.includes(fakeModelKey), false, '回环日志/指标/健康不得泄漏模型 key');
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('OBS-1 第二宿主真实路径：Web Host 任务/工具/审批日志与指标可按 taskId 关联，健康摘要无 secret', { timeout: 60000 }, async () => {
  const tmp = makeTmp('petri-obs-web-');
  const token = crypto.randomBytes(18).toString('hex');
  const logFile = path.join(tmp, 'web-obs.jsonl');
  const metricsFile = path.join(tmp, 'web-metrics.json');
  let loopback = null;
  let web = null;
  try {
    loopback = await startLoopbackServer({ token, stateFile: path.join(tmp, 'state.json') });
    web = createWebHost({
      host: '127.0.0.1', port: 0, protocolHost: '127.0.0.1', protocolPort: loopback.port, token,
      dataDir: path.join(tmp, 'data'), workspaceRoot: path.join(tmp, 'workspace'),
      hostName: 'obs-web-host', hostVersion: '0.1.0',
      observability: { logFile, metricsFile },
    });
    const port = await web.listen();
    const base = `http://127.0.0.1:${port}`;
    const health = await api(base, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.ok(health.json.observability && health.json.observability.schemaVersion === 1);
    assert.equal((await api(base, 'POST', '/api/start', {})).status, 200);
    const created = await api(base, 'POST', '/api/tasks', { taskId: 'obs-web-1', goal: 'hello-obs', tools: ['echo'], permissions: ['*'] });
    assert.equal(created.status, 200);
    const pending = await waitFor(async () => {
      const res = await api(base, 'GET', '/api/approvals?taskId=obs-web-1');
      return res.json && res.json.pending && res.json.pending.length ? res.json.pending.at(0) : null;
    });
    const decided = await api(base, 'POST', `/api/approvals/${pending.requestId}/decide`, { decision: 'approved', reason: 'obs smoke', actor: 'obs-user' });
    assert.equal(decided.status, 200);
    const completed = await waitFor(async () => {
      const res = await api(base, 'GET', '/api/tasks/obs-web-1');
      return res.json && res.json.task && res.json.task.status === 'completed' ? res.json.task : null;
    });
    assert.equal(completed.result.output, 'tool:hello-obs');
    const metrics = await waitFor(() => {
      try {
        const current = readJson(metricsFile);
        const task = current.tasks.recent.find((item) => item.taskId === 'obs-web-1');
        return task && task.finishedAt && task.toolCalls.some((item) => item.ok === true) && task.approvals.some((item) => item.status === 'approved')
          ? current : null;
      } catch { return null; }
    });
    const taskMetric = metrics.tasks.recent.find((item) => item.taskId === 'obs-web-1');
    assert.equal(taskMetric.status, 'completed');
    assert.equal(taskMetric.approvals.at(0).approvalId, pending.requestId);
    assert.equal(taskMetric.toolCalls.at(0).toolName, 'echo');
    assert.ok(metrics.counts.tasks.completed >= 1);
    assert.ok(metrics.counts.tools.ok >= 1);
    assert.equal(metrics.counts.approvals.approved >= 1, true);
    assert.ok(metrics.usage.totalTokens > 0);

    const records = readJsonl(logFile);
    const taskLogs = records.filter((item) => item.taskId === 'obs-web-1');
    assert.ok(taskLogs.some((item) => item.event === 'task_started' && item.traceId === 'trace_obs-web-1'));
    const taskFinished = taskLogs.find((item) => item.event === 'task_finished');
    assert.ok(taskFinished && taskFinished.status === 'completed' && taskFinished.usage && taskFinished.usage.totalTokens > 0);
    const toolStarted = taskLogs.find((item) => item.event === 'tool_started' && item.toolName === 'echo');
    assert.ok(toolStarted && toolStarted.toolCallId);
    const toolFinished = taskLogs.find((item) => item.event === 'tool_finished' && item.toolName === 'echo');
    assert.ok(toolFinished && toolFinished.ok === true && typeof toolFinished.durationMs === 'number');
    const approvalRequested = taskLogs.find((item) => item.event === 'approval_requested');
    const approvalResolved = taskLogs.find((item) => item.event === 'approval_resolved');
    assert.ok(approvalRequested && approvalRequested.approvalId === pending.requestId);
    assert.ok(approvalResolved && approvalResolved.status === 'approved');
    assert.equal(approvalResolved.approvalId, pending.requestId);
    assert.ok(approvalResolved.toolCallId, '审批日志应携带 toolCallId');

    const healthAfter = await api(base, 'GET', '/api/health');
    assert.ok(healthAfter.json.observability.healthy === true);
    const allOutput = `${fs.readFileSync(logFile, 'utf8')}\n${fs.readFileSync(metricsFile, 'utf8')}\n${JSON.stringify(healthAfter.json)}\n${JSON.stringify((await api(base, 'GET', '/api/audit')).json)}`;
    assert.equal(allOutput.includes(token), false, '第二宿主日志/指标/健康/审计不得泄漏 token');
  } finally {
    if (web) await web.close();
    if (loopback) await stopChild(loopback.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('OBS-1 Petri 真实路径：service 经真实 loopback 与 host-tools/审批适配记录 taskId/toolCallId/approvalId 指标与日志', { timeout: 60000 }, async () => {
  const tmp = makeTmp('petri-obs-petri-');
  const token = crypto.randomBytes(18).toString('hex');
  const logFile = path.join(tmp, 'petri-obs.jsonl');
  const metricsFile = path.join(tmp, 'petri-metrics.json');
  let server = null;
  try {
    server = await startLoopbackServer({ token, stateFile: path.join(tmp, 'state.json') });
    const observability = createObservability({ service: 'petri-kernel-protocol-host', secrets: [token], logFile, metricsFile });
    const service = createKernelProtocolService({
      env: {
        PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
        KERNEL_PROTOCOL_HOST: '127.0.0.1',
        KERNEL_PROTOCOL_PORT: String(server.port),
        KERNEL_PROTOCOL_TOKEN: token,
        KERNEL_PROTOCOL_RECONNECT_MAX_ATTEMPTS: '2',
        KERNEL_PROTOCOL_RECONNECT_DELAY_MS: '20',
      },
      observability,
    });
    assert.equal(service.observability, observability);
    const run = await service.runTask({
      task: { id: 'obs-petri-1', goal: 'obs-petri-echo', tools: ['echo'], permissions: ['read', 'write'] },
      context: { maxSteps: 2 },
    });
    assert.equal(run.status, 'completed');
    assert.equal(run.output, 'tool:obs-petri-echo');
    assert.deepEqual(run.hostToolCallbacks, ['echo']);

    const records = readJsonl(logFile);
    const taskLogs = records.filter((item) => item.taskId === 'obs-petri-1');
    assert.ok(taskLogs.some((item) => item.event === 'task_started' && item.traceId === 'trace_obs-petri-1'));
    const finished = taskLogs.find((item) => item.event === 'task_finished');
    assert.ok(finished && finished.status === 'completed');
    assert.ok(finished.usage && finished.usage.totalTokens > 0);
    const toolFinish = taskLogs.find((item) => item.event === 'tool_finished' && item.toolName === 'echo');
    assert.ok(toolFinish && toolFinish.toolCallId && toolFinish.ok === true);
    assert.equal(toolFinish.traceId, 'trace_obs-petri-1');
    const snapshot1 = observability.snapshot();
    const petriTask = snapshot1.tasks.recent.find((item) => item.taskId === 'obs-petri-1');
    assert.ok(petriTask && petriTask.toolCalls.some((item) => item.toolName === 'echo' && item.ok === true));
    assert.ok(snapshot1.usage.totalTokens > 0);

    const memory = new Map();
    const persistence = {
      loadAll() { return memory; },
      saveState(taskId, kind, requestId, value) {
        let perTask = memory.get(taskId);
        if (!perTask) { perTask = new Map(); memory.set(taskId, perTask); }
        perTask.set(requestId, value);
        void kind;
      },
    };
    const approvalService = createProtocolApprovalService({ persistence, observability });
    let executed = 0;
    const registry = createHostToolRegistry({
      approvalService,
      observability,
      executeToolCall: async () => {
        executed += 1;
        return { status: 'success', data: { ok: true, path: 'out.txt', content: 'ok', sha256: 'a'.repeat(64) }, terminationReason: 'success' };
      },
    });
    const toolPromise = registry.get('workspace_write')(
      { path: 'out.txt', content: 'ok' },
      { taskId: 'obs-petri-2', callId: 'call_petri_2', idempotencyKey: 'idem_petri_2', permissions: { granted: ['write'], required: 'write' }, timeoutMs: 5000 },
      { projectId: 'p-obs', userId: 'local-user' },
    );
    const pending = await waitFor(() => {
      const items = approvalService.list({ status: 'pending', taskId: 'obs-petri-2' });
      return items.length ? items.at(0) : null;
    });
    assert.equal(pending.context.callId, 'call_petri_2');
    const decided = approvalService.decide({ requestId: pending.requestId, decision: 'approve', reason: 'obs approve', actor: 'obs-user' });
    assert.equal(decided.ok, true);
    const toolResult = await toolPromise;
    assert.equal(toolResult.ok, true);
    assert.equal(executed, 1);

    const allRecords = readJsonl(logFile);
    const toolLogs = allRecords.filter((item) => item.taskId === 'obs-petri-2');
    const approvalReq = toolLogs.find((item) => item.event === 'approval_requested');
    const approvalRes = toolLogs.find((item) => item.event === 'approval_resolved');
    assert.ok(approvalReq && approvalReq.approvalId === pending.requestId && approvalReq.toolCallId === 'call_petri_2');
    assert.ok(approvalRes && approvalRes.approvalId === pending.requestId && approvalRes.status === 'approved');
    assert.equal(approvalRes.traceId, 'trace_obs-petri-2');
    assert.ok(toolLogs.some((item) => item.event === 'tool_finished' && item.toolCallId === 'call_petri_2' && item.ok === true));
    const snapshot2 = observability.snapshot();
    assert.ok(snapshot2.counts.approvals.approved >= 1);
    assert.ok(snapshot2.counts.tools.ok >= 2);
    const secondTask = snapshot2.tasks.recent.find((item) => item.taskId === 'obs-petri-2');
    assert.ok(secondTask && secondTask.approvals.some((item) => item.approvalId === pending.requestId && item.status === 'approved'));
    assert.ok(secondTask.toolCalls.some((item) => item.toolCallId === 'call_petri_2' && item.ok === true));

    const metrics = readJson(metricsFile);
    assert.ok(metrics.tasks.recent.some((item) => item.taskId === 'obs-petri-1' && item.usage && item.usage.totalTokens > 0));
    assert.equal(typeof metrics.latencyMs.task.avgMs, 'number');
    const allOutput = `${fs.readFileSync(logFile, 'utf8')}\n${fs.readFileSync(metricsFile, 'utf8')}`;
    assert.equal(allOutput.includes(token), false, 'Petri 宿主日志/指标不得泄漏 token');
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
