#!/usr/bin/env node
/**
 * scripts/host-sdk-eval.mjs — EVAL-1 Host SDK 发布前评估门禁与性能/成本基线（零新依赖）。
 *
 * 评估集（本地确定性 mock suite）：protocol_handshake / task_flow / tool_callback /
 * approval_flow / cancel_flow / reconnect_flow / resume_flow；可选真实模型小样本
 * （须显式 opt-in + owner 成本上限，默认不运行）。
 * 指标/成本口径复用 OBS-1（@petri/std/observability.js 的 normalizeUsage/latencyStats/
 * schema v1 snapshot）；本脚本只产出评估报告/基线，不替代既有 closeout 必跑门。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOOPBACK_SERVER = path.join(ROOT, 'scripts', 'kernel-protocol-loopback-server.mjs');
const PROTOCOL_SCHEMA_PATH = path.join(ROOT, 'core', 'packages', 'kernel', 'sdk', 'protocol.v1.schema.json');
const {
  createObservability, traceIdForTask, normalizeUsage,
} = require(path.join(ROOT, 'core', 'packages', 'std', 'observability.js'));
const { createHostProtocolClient } = require(path.join(ROOT, 'core', 'packages', 'host-protocol', 'index.js'));
const { createWebHost } = require(path.join(ROOT, 'core', 'packages', 'host-sdk', 'examples', 'web-host', 'server.js'));

export const EVAL_SCHEMA_VERSION = 1;
export const EVAL_BASELINE_KIND = 'host-sdk-eval-baseline';
export const EVAL_REPORT_KIND = 'host-sdk-eval-report';
export const EVAL_GATE_KIND = 'host-sdk-eval-gate-result';
export const HOST_SDK_EVAL_BASELINE_PATH = path.join(ROOT, 'test', 'host-sdk-eval-baseline.json');
const DEFAULT_TOLERANCE_PCT = 200;
const DEFAULT_ABSOLUTE_SLACK_MS = 750;

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function parseArgs(argv) {
  const args = new Map();
  let i = 0;
  while (i < argv.length) {
    const arg = argv.at(i);
    if (!arg.startsWith('--')) { i += 1; continue; }
    const eq = arg.indexOf('=');
    if (eq > 0) { args.set(arg.slice(2, eq), arg.slice(eq + 1)); i += 1; continue; }
    const key = arg.slice(2);
    const next = argv.at(i + 1);
    if (next && !next.startsWith('--')) { args.set(key, next); i += 2; }
    else { args.set(key, true); i += 1; }
  }
  return args;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted.at(mid) : Math.round((sorted.at(mid - 1) + sorted.at(mid)) / 2);
}

function publicUsage(usageInput) {
  const usage = normalizeUsage(usageInput);
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
    costCNY: usage.costCNY,
  };
}

function usageFromEvents(events) {
  if (!Array.isArray(events)) return null;
  const terminal = events.at(-1);
  const usage = terminal && terminal.data && terminal.data.usage ? terminal.data.usage : null;
  return usage;
}

export function getEvalBinding() {
  return {
    sourceCommit: gitHead(),
    node: process.version,
    protocolVersion: 1,
    protocolSchemaSha256: sha256File(PROTOCOL_SCHEMA_PATH),
  };
}

function startLoopbackServer({ token, stateFile, env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [LOOPBACK_SERVER, '--port', '0', '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '5000', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('eval loopback server startup timeout'));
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
      reject(new Error(`eval loopback server exited early code=${code} signal=${signal}`));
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

function startDropProxy(targetPort) {
  let dropped = false;
  const proxy = http.createServer((req, res) => {
    const upstream = http.request({
      host: '127.0.0.1', port: targetPort, path: req.url, method: req.method, headers: req.headers,
    }, (upRes) => {
      if (req.method === 'GET' && String(req.url || '').startsWith('/protocol/v1/events') && !dropped) {
        dropped = true;
        res.writeHead(upRes.statusCode || 500, upRes.headers);
        upRes.once('data', (chunk) => {
          res.write(chunk);
          res.destroy();
          upRes.destroy();
        });
        upRes.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
        return;
      }
      res.writeHead(upRes.statusCode || 500, upRes.headers);
      upRes.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) { res.writeHead(502); res.end(); } else { try { res.destroy(); } catch { /* ignore */ } }
    });
    req.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', () => resolve({
      port: proxy.address().port,
      dropped: () => dropped,
      close: () => new Promise((done) => {
        proxy.close(() => done());
        if (typeof proxy.closeAllConnections === 'function') proxy.closeAllConnections();
      }),
    }));
  });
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

function createEvalClient(port, token) {
  return createHostProtocolClient({
    endpoint: { host: '127.0.0.1', port, tls: false },
    token,
    reconnect: { maxAttempts: 3, delayMs: 20 },
    requiredFeatures: ['task_events', 'tool_call_callbacks'],
  });
}

async function runScenario(observability, id, fn) {
  const startedAt = Date.now();
  const taskId = `eval:${id}`;
  const traceId = traceIdForTask(taskId);
  observability.taskStarted({ taskId, traceId });
  try {
    const out = (await fn()) || {};
    const ok = out.ok !== false;
    const durationMs = Date.now() - startedAt;
    const usage = normalizeUsage(out.usage || null);
    observability.taskFinished({
      taskId, traceId, status: ok ? 'completed' : 'failed', durationMs,
      ...(usage.provided ? { usage } : {}),
      ...(ok ? {} : { errorCode: out.error && out.error.code ? String(out.error.code) : 'scenario_failed' }),
    });
    return {
      id, ok, durationMs, usage: publicUsage(usage),
      details: out.details && typeof out.details === 'object' ? out.details : {},
      ...(ok ? {} : { error: out.error || { code: 'scenario_failed', message: 'eval scenario failed' } }),
    };
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const code = error && error.code ? String(error.code) : 'scenario_error';
    const message = observability.sanitizeText(error && error.message ? error.message : String(error));
    observability.taskFinished({ taskId, traceId, status: 'failed', durationMs, errorCode: code });
    return { id, ok: false, durationMs, usage: publicUsage(null), details: {}, error: { code, message } };
  }
}

function normalizeReportSummary(observability, results) {
  const snapshot = observability.snapshot();
  const finished = snapshot.counts.tasks.finished;
  const passed = snapshot.counts.tasks.completed;
  return {
    total: results.length,
    passed,
    failed: finished - passed,
    successRatePct: finished ? Math.round((passed / finished) * 10000) / 100 : 0,
    usage: {
      inputTokens: snapshot.usage.inputTokens,
      outputTokens: snapshot.usage.outputTokens,
      totalTokens: snapshot.usage.totalTokens,
      costCNY: snapshot.usage.costCNY,
      callsWithUsage: snapshot.usage.callsWithUsage,
    },
    latencyMs: snapshot.latencyMs.task,
    observabilitySchemaVersion: snapshot.schemaVersion,
    healthy: snapshot.healthy,
    alerts: snapshot.alerts,
  };
}

async function runLocalSuite({ includeReal = false, secrets = [] } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-host-sdk-eval-'));
  const token = crypto.randomBytes(18).toString('hex');
  const realApiKey = includeReal ? (process.env.KERNEL_PROTOCOL_MODEL_API_KEY || process.env.DEEPSEEK_API_KEY || '') : '';
  const allSecrets = [token, ...secrets, ...(realApiKey ? [realApiKey] : [])].filter(Boolean);
  const observability = createObservability({ service: 'host-sdk-eval', secrets: allSecrets });
  const results = [];
  let loopback = null;
  let proxy = null;
  let web = null;
  let realServer = null;
  try {
    loopback = await startLoopbackServer({
      token,
      stateFile: path.join(tmp, 'state.json'),
      env: { KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock', KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE: '', KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE: '' },
    });
    proxy = await startDropProxy(loopback.port);
    web = createWebHost({
      host: '127.0.0.1', port: 0, protocolHost: '127.0.0.1', protocolPort: loopback.port, token,
      dataDir: path.join(tmp, 'web-data'), workspaceRoot: path.join(tmp, 'web-workspace'),
      hostName: 'host-sdk-eval-web', hostVersion: '0.1.0',
    });
    const webPort = await web.listen();
    const webBase = `http://127.0.0.1:${webPort}`;
    const startRes = await api(webBase, 'POST', '/api/start', {});
    if (startRes.status !== 200) throw new Error('eval web host start failed');

    results.push(await runScenario(observability, 'protocol_handshake', async () => {
      const client = createEvalClient(loopback.port, token);
      try {
        const handshake = await client.connect();
        if (handshake.protocolVersion !== 1) throw new Error('handshake protocolVersion mismatch');
        for (const feature of ['task_events', 'tool_call_callbacks']) {
          if (!handshake.features.includes(feature)) throw new Error(`handshake missing feature ${feature}`);
        }
        return { details: { features: handshake.features.length, ports: handshake.ports.length } };
      } finally {
        await client.close();
      }
    }));

    results.push(await runScenario(observability, 'task_flow', async () => {
      const client = createEvalClient(loopback.port, token);
      try {
        const result = await client.runTaskStream({
          id: 'eval-task-flow', goal: 'eval-task', tools: [], permissions: [],
        }, {});
        if (result.status !== 'completed' || !String(result.output || '').startsWith('done:')) {
          throw new Error('task_flow did not complete');
        }
        return { usage: usageFromEvents(result.events), details: { status: result.status } };
      } finally {
        await client.close();
      }
    }));

    results.push(await runScenario(observability, 'tool_callback', async () => {
      const client = createEvalClient(loopback.port, token);
      try {
        let toolDurationMs = 0;
        const result = await client.runTaskStream({
          id: 'eval-tool-callback', goal: 'eval-echo', tools: ['echo'], permissions: ['read', 'write'],
        }, {
          tools: {
            echo: async (args) => {
              const started = Date.now();
              await new Promise((resolve) => setTimeout(resolve, 5));
              const echoed = String(args && args.text !== undefined ? args.text : '');
              toolDurationMs = Date.now() - started;
              return { ok: true, data: { echoed } };
            },
          },
        });
        if (result.status !== 'completed' || result.output !== 'tool:eval-echo') {
          throw new Error('tool_callback did not complete with echo output');
        }
        return { usage: usageFromEvents(result.events), details: { toolDurationMs } };
      } finally {
        await client.close();
      }
    }));

    results.push(await runScenario(observability, 'approval_flow', async () => {
      const created = await api(webBase, 'POST', '/api/tasks', { taskId: 'eval-approval-1', goal: 'eval-approve', tools: ['echo'], permissions: ['*'] });
      if (created.status !== 200) throw new Error('approval_flow task create failed');
      const pending = await waitFor(async () => {
        const res = await api(webBase, 'GET', '/api/approvals?taskId=eval-approval-1');
        return res.json && res.json.pending && res.json.pending.length ? res.json.pending.at(0) : null;
      });
      const decided = await api(webBase, 'POST', `/api/approvals/${pending.requestId}/decide`, { decision: 'approved', reason: 'eval approve', actor: 'eval-user' });
      if (decided.status !== 200) throw new Error('approval_flow decide failed');
      const task = await waitFor(async () => {
        const res = await api(webBase, 'GET', '/api/tasks/eval-approval-1');
        return res.json && res.json.task && res.json.task.status === 'completed' ? res.json.task : null;
      });
      if (!task.result || task.result.output !== 'tool:eval-approve') throw new Error('approval_flow output mismatch');
      return { usage: usageFromEvents(task.result.events), details: { status: 'approved', pendingCount: 1 } };
    }));

    results.push(await runScenario(observability, 'cancel_flow', async () => {
      const created = await api(webBase, 'POST', '/api/tasks', { taskId: 'eval-cancel-1', goal: 'eval-cancel', tools: ['echo'], permissions: ['*'] });
      if (created.status !== 200) throw new Error('cancel_flow task create failed');
      await waitFor(async () => {
        const res = await api(webBase, 'GET', '/api/approvals?taskId=eval-cancel-1');
        return res.json && res.json.pending && res.json.pending.length > 0;
      });
      const cancelled = await api(webBase, 'POST', '/api/tasks/eval-cancel-1/cancel', {});
      if (cancelled.status !== 200 || !cancelled.json || !cancelled.json.ok) throw new Error('cancel_flow cancel request failed');
      if (cancelled.json.status !== 'cancelled') throw new Error(`cancel_flow status=${cancelled.json.status}`);
      return { details: { status: 'cancelled' } };
    }));

    results.push(await runScenario(observability, 'reconnect_flow', async () => {
      const client = createEvalClient(proxy.port, token);
      try {
        const result = await client.runTaskStream({
          id: 'eval-reconnect-1', goal: 'eval-reconnect', tools: ['echo'], permissions: ['read', 'write'],
        }, {
          reconnect: { maxAttempts: 3, delayMs: 20 },
          tools: { echo: async (args) => ({ ok: true, data: { echoed: String(args && args.text !== undefined ? args.text : '') } }) },
        });
        if (result.status !== 'completed' || !(result.reconnectAttempts >= 1)) {
          throw new Error('reconnect_flow did not reconnect');
        }
        observability.sseReconnected({ taskId: 'eval:reconnect_flow', traceId: traceIdForTask('eval:reconnect_flow'), attempts: result.reconnectAttempts });
        return { usage: usageFromEvents(result.events), details: { reconnectAttempts: result.reconnectAttempts } };
      } finally {
        await client.close();
      }
    }));

    results.push(await runScenario(observability, 'resume_flow', async () => {
      const client = createEvalClient(loopback.port, token);
      try {
        const result = await client.runTaskStream({
          id: 'eval-resume-1', goal: 'eval-resume', tools: [], permissions: [],
        }, { context: { resumeTaskId: 'eval-task-flow' } });
        if (result.status !== 'completed' || !String(result.output || '').includes('[resume:eval-task-flow:')) {
          throw new Error('resume_flow did not resume from previous task');
        }
        return { usage: usageFromEvents(result.events), details: { resumedFrom: 'eval-task-flow' } };
      } finally {
        await client.close();
      }
    }));

    if (includeReal) {
      if (process.env.HOST_SDK_EVAL_REAL_OPT_IN !== '1') {
        throw Object.assign(new Error('real model eval requires HOST_SDK_EVAL_REAL_OPT_IN=1 (owner authorization)'), { code: 'real_eval_not_authorized' });
      }
      const apiKey = process.env.KERNEL_PROTOCOL_MODEL_API_KEY || process.env.DEEPSEEK_API_KEY || '';
      if (!apiKey) throw Object.assign(new Error('real model eval requires KERNEL_PROTOCOL_MODEL_API_KEY or DEEPSEEK_API_KEY'), { code: 'real_eval_credentials_missing' });
      const model = process.env.HOST_SDK_EVAL_REAL_MODEL || 'deepseek-flash';
      const maxCost = Number(process.env.HOST_SDK_EVAL_REAL_MAX_COST_CNY || '0.05');
      const maxTokens = Number(process.env.HOST_SDK_EVAL_REAL_MAX_TOTAL_TOKENS || '2000');
      const realToken = crypto.randomBytes(18).toString('hex');
      realServer = await startLoopbackServer({
        token: realToken,
        stateFile: path.join(tmp, 'real-state.json'),
        env: {
          KERNEL_PROTOCOL_MODEL_PROVIDER: 'openai-compatible',
          KERNEL_PROTOCOL_MODEL_BASE_URL: 'https://api.deepseek.com',
          KERNEL_PROTOCOL_MODEL: model,
          KERNEL_PROTOCOL_MODEL_API_KEY: apiKey,
        },
      });
      results.push(await runScenario(observability, 'real_model_small', async () => {
        const client = createEvalClient(realServer.port, realToken);
        try {
          const result = await client.runTaskStream({
            id: 'eval-real-model-small', goal: 'Reply with the single word OK.', tools: [], permissions: [],
          }, { context: { maxSteps: 1 } });
          const usage = publicUsage(usageFromEvents(result.events));
          const overBudget = usage.totalTokens > maxTokens || usage.costCNY > maxCost;
          if (result.status !== 'completed') {
            return { ok: false, usage, error: { code: 'real_eval_task_failed', message: `status=${result.status}` }, details: { status: result.status } };
          }
          if (overBudget) {
            return { ok: false, usage, error: { code: 'real_eval_budget_exceeded', message: 'real model usage exceeded owner cost/token cap' }, details: { status: 'completed', maxCostCNY: maxCost, maxTotalTokens: maxTokens } };
          }
          return { usage, details: { status: 'completed', model: observability.sanitizeText(model) } };
        } finally {
          await client.close();
        }
      }));
    }

    const binding = getEvalBinding();
    const report = {
      schemaVersion: EVAL_SCHEMA_VERSION,
      kind: EVAL_REPORT_KIND,
      generatedAt: new Date().toISOString(),
      mode: includeReal ? 'local+real' : 'local',
      binding,
      scenarios: results,
      summary: normalizeReportSummary(observability, results),
      observability: observability.snapshot(),
    };
    report.ok = results.every((item) => item.ok === true) && report.summary.failed === 0;
    return report;
  } finally {
    if (web) { try { await web.close(); } catch { /* ignore */ } }
    if (proxy) { try { await proxy.close(); } catch { /* ignore */ } }
    if (realServer) await stopChild(realServer.child);
    if (loopback) await stopChild(loopback.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function scenarioThreshold(base) {
  const tolerancePct = Number.isFinite(Number(base.tolerancePct)) ? Number(base.tolerancePct) : DEFAULT_TOLERANCE_PCT;
  const slackMs = Number.isFinite(Number(base.absoluteSlackMs)) ? Number(base.absoluteSlackMs) : DEFAULT_ABSOLUTE_SLACK_MS;
  const medianMs = Number(base.medianMs) || 0;
  return Math.max(Math.ceil(medianMs * (1 + tolerancePct / 100)), Math.ceil(medianMs + slackMs));
}

export function evaluateEvalGate(report, baseline) {
  const failures = [];
  const warnings = [];
  const addFailure = (code, detail) => failures.push({ code, detail: String(detail || '') });
  if (!baseline || typeof baseline !== 'object' || baseline.schemaVersion !== EVAL_SCHEMA_VERSION || baseline.kind !== EVAL_BASELINE_KIND) {
    return { ok: false, failures: [{ code: 'baseline_invalid', detail: 'missing or invalid baseline' }], warnings: [], checks: {} };
  }
  if (!report || typeof report !== 'object' || report.schemaVersion !== EVAL_SCHEMA_VERSION || report.kind !== EVAL_REPORT_KIND) {
    return { ok: false, failures: [{ code: 'report_invalid', detail: 'missing or invalid eval report' }], warnings: [], checks: {} };
  }
  const rb = report.binding || {};
  const bb = baseline.binding || {};
  if (rb.protocolVersion !== 1) addFailure('protocol_version_mismatch', `report protocolVersion=${rb.protocolVersion}`);
  if (rb.protocolSchemaSha256 !== bb.protocolSchemaSha256) addFailure('protocol_schema_mismatch', 'protocol v1 schema sha differs from baseline');
  if (rb.node !== bb.node) addFailure('node_version_mismatch', `node=${rb.node} baseline=${bb.node}`);
  if (bb.sourceCommit && rb.sourceCommit && rb.sourceCommit !== bb.sourceCommit) {
    warnings.push({ code: 'source_commit_drift', detail: `report=${rb.sourceCommit} baseline=${bb.sourceCommit}` });
  }

  const baselineScenarios = baseline.scenarios && typeof baseline.scenarios === 'object' ? baseline.scenarios : {};
  const reportScenarios = new Map((Array.isArray(report.scenarios) ? report.scenarios : []).map((item) => [item.id, item]));
  const scenarioChecks = new Map();
  for (const [id, base] of Object.entries(baselineScenarios)) {
    const current = reportScenarios.get(id);
    if (!current) { addFailure('scenario_missing', id); continue; }
    if (current.ok !== true) {
      addFailure('scenario_failed', `${id}:${current.error && current.error.code ? current.error.code : 'failed'}`);
    }
    const threshold = scenarioThreshold(base);
    const durationMs = Number(current.durationMs);
    if (!Number.isFinite(durationMs) || durationMs > threshold) {
      addFailure('latency_budget_exceeded', `${id}: ${durationMs}ms > ${threshold}ms (median ${base.medianMs}ms)`);
    }
    scenarioChecks.set(id, { durationMs, thresholdMs: threshold, medianMs: Number(base.medianMs), ok: current.ok === true && durationMs <= threshold });
  }

  const budgets = baseline.budgets && typeof baseline.budgets === 'object' ? baseline.budgets : {};
  const summary = report.summary && typeof report.summary === 'object' ? report.summary : {};
  const usage = summary.usage && typeof summary.usage === 'object' ? summary.usage : {};
  if (Number(summary.successRatePct) < Number(budgets.minSuccessRatePct || 100)) {
    addFailure('success_rate_below_min', `successRatePct=${summary.successRatePct} < ${budgets.minSuccessRatePct || 100}`);
  }
  if (Number.isFinite(Number(budgets.maxTotalTokens)) && Number(usage.totalTokens) > Number(budgets.maxTotalTokens)) {
    addFailure('token_budget_exceeded', `totalTokens=${usage.totalTokens} > ${budgets.maxTotalTokens}`);
  }
  if (Number.isFinite(Number(budgets.maxCostCNY)) && Number(usage.costCNY) > Number(budgets.maxCostCNY) + 1e-9) {
    addFailure('cost_budget_exceeded', `costCNY=${usage.costCNY} > ${budgets.maxCostCNY}`);
  }
  return {
    ok: failures.length === 0,
    failures,
    warnings,
    checks: {
      scenarioChecks: Object.fromEntries(scenarioChecks),
      successRatePct: summary.successRatePct,
      totalTokens: usage.totalTokens,
      costCNY: usage.costCNY,
      budgets,
    },
  };
}

export function buildBaseline(reports) {
  if (!Array.isArray(reports) || reports.length === 0) throw new Error('buildBaseline requires reports');
  const first = reports[0];
  const scenarioIds = first.scenarios.map((item) => item.id);
  const scenarioMap = new Map();
  for (const id of scenarioIds) {
    const samples = reports.map((report) => {
      const match = report.scenarios.find((item) => item.id === id);
      return match ? Math.max(0, Number(match.durationMs) || 0) : 0;
    });
    scenarioMap.set(id, {
      medianMs: median(samples),
      samplesMs: samples,
      tolerancePct: DEFAULT_TOLERANCE_PCT,
      absoluteSlackMs: DEFAULT_ABSOLUTE_SLACK_MS,
      ok: reports.every((report) => (report.scenarios.find((item) => item.id === id) || {}).ok === true),
    });
  }
  return {
    schemaVersion: EVAL_SCHEMA_VERSION,
    kind: EVAL_BASELINE_KIND,
    generatedAt: new Date().toISOString(),
    mode: first.mode,
    binding: first.binding,
    scenarios: Object.fromEntries(scenarioMap),
    budgets: {
      minSuccessRatePct: 100,
      maxTotalTokens: Math.max(...reports.map((report) => Number(report.summary.usage.totalTokens) || 0)),
      maxCostCNY: Math.max(...reports.map((report) => Number(report.summary.usage.costCNY) || 0)),
    },
  };
}

function summarizeReport(report) {
  const failed = report.scenarios.filter((item) => !item.ok).map((item) => `${item.id}:${item.error && item.error.code ? item.error.code : 'failed'}`);
  return `${report.scenarios.length} scenarios, success=${report.summary.successRatePct}%, tokens=${report.summary.usage.totalTokens}, costCNY=${report.summary.usage.costCNY}, p95=${report.summary.latencyMs.p95Ms}ms${failed.length ? `, failed=${failed.join(',')}` : ''}`;
}

function writeJsonFile(file, value) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const gateMode = args.get('gate') === true;
  const writeBaseline = args.get('write-baseline') === true;
  if (gateMode && writeBaseline) {
    process.stderr.write('[eval:host-sdk] --gate and --write-baseline are mutually exclusive\n');
    process.exitCode = 2;
    return;
  }
  const includeReal = args.get('include-real') === true;
  if (includeReal && process.env.HOST_SDK_EVAL_REAL_OPT_IN !== '1') {
    process.stderr.write('[eval:host-sdk] real model eval is disabled by default; set HOST_SDK_EVAL_REAL_OPT_IN=1 with owner cost cap before using --include-real\n');
    process.exitCode = 2;
    return;
  }
  const baselinePath = typeof args.get('baseline') === 'string' ? path.resolve(args.get('baseline')) : HOST_SDK_EVAL_BASELINE_PATH;
  const outPath = typeof args.get('out') === 'string' ? path.resolve(args.get('out')) : null;
  try {
    if (writeBaseline) {
      const samples = positiveInt(args.get('samples'), 3);
      const reports = [];
      for (let i = 0; i < samples; i += 1) {
        const report = await runLocalSuite({ includeReal });
        if (!report.ok) throw new Error(`baseline scenario failed: ${summarizeReport(report)}`);
        reports.push(report);
      }
      const baseline = buildBaseline(reports);
      writeJsonFile(baselinePath, baseline);
      if (outPath) writeJsonFile(outPath, { baseline, reports });
      process.stdout.write(`[eval:host-sdk] baseline written to ${baselinePath} (${samples} samples; ${summarizeReport(reports[0])})\n`);
      return;
    }
    const report = await runLocalSuite({ includeReal });
    if (gateMode) {
      if (!fs.existsSync(baselinePath)) {
        process.stderr.write(`[eval:host-sdk:gate] baseline missing: ${baselinePath}\n`);
        process.exitCode = 2;
        return;
      }
      const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
      const gate = evaluateEvalGate(report, baseline);
      const result = { schemaVersion: EVAL_SCHEMA_VERSION, kind: EVAL_GATE_KIND, generatedAt: new Date().toISOString(), ok: gate.ok, failures: gate.failures, warnings: gate.warnings, checks: gate.checks, report };
      if (outPath) writeJsonFile(outPath, result);
      process.stdout.write(`[eval:host-sdk:gate] ${gate.ok ? 'PASS' : 'FAIL'} — ${summarizeReport(report)}; failures=${gate.failures.length}${gate.failures.length ? ` (${gate.failures.map((item) => item.code).join(',')})` : ''}\n`);
      process.exitCode = gate.ok ? 0 : 1;
      return;
    }
    if (outPath) writeJsonFile(outPath, report);
    process.stdout.write(`[eval:host-sdk] ${report.ok ? 'PASS' : 'FAIL'} — ${summarizeReport(report)}\n`);
    process.exitCode = report.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(`[eval:host-sdk] error: ${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
