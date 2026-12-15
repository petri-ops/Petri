'use strict';

/**
 * @petri/std/observability.js — OBS-1 统一可观测与审计辅助基座（零外部依赖）。
 *
 * 单一 schema v1：结构化 JSONL 日志 + 可机读指标快照 + 告警阈值判断。
 * 只产生运行观测信号（traceId/taskId/toolCallId/approvalId 贯穿），不替代既有审计真相：
 * host-runtime.audit / localEvents / approval_persistence 语义保持原样。
 */

const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('./atomic-file.js');

const OBSERVABILITY_SCHEMA_VERSION = 1;
const REDACTED = '[REDACTED]';
const DEFAULT_OBSERVABILITY_THRESHOLDS = Object.freeze({
  minSamples: 5,
  taskFailureRatePct: 10,
  toolFailureRatePct: 25,
  sseReconnectRatePct: 25,
  taskP95Ms: 30000,
  maxInflightTasks: 50,
});
const SENSITIVE_KEY_RE = /(authorization|secret|password|passwd|credential|cookie|session|api[_-]?key|token(?![a-z]))/i;
const MAX_LATENCY_SAMPLES = 2000;

function traceIdForTask(taskId) {
  const raw = taskId === undefined || taskId === null || String(taskId).trim() === '' ? 'unknown' : String(taskId);
  return `trace_${raw}`;
}

function sanitizeText(value, secrets) {
  let text = String(value == null ? '' : value);
  const list = (Array.isArray(secrets) ? secrets : [])
    .filter((item) => typeof item === 'string' && item.length > 0)
    .sort((a, b) => b.length - a.length);
  for (const secret of list) text = text.split(secret).join(REDACTED);
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
  text = text.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, REDACTED);
  text = text.replace(/((?:token|api[_-]?key|secret|password)\s*[=:]\s*)[^&\s,'"]+/gi, `$1${REDACTED}`);
  return text;
}

function redactValue(value, secrets, depth = 0, seen = new Set()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeText(value, secrets);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return sanitizeText(String(value), secrets);
  if (depth >= 6) return '[truncated]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (Array.isArray(value)) {
    const out = value.map((item) => redactValue(item, secrets, depth + 1, seen));
    seen.delete(value);
    return out;
  }
  const entries = [];
  for (const [key, item] of Object.entries(value)) {
    const safeKey = sanitizeText(key, secrets);
    if (SENSITIVE_KEY_RE.test(key)) entries.push([safeKey, REDACTED]);
    else entries.push([safeKey, redactValue(item, secrets, depth + 1, seen)]);
  }
  seen.delete(value);
  return Object.fromEntries(entries);
}

function normalizeUsage(usage) {
  const src = usage && typeof usage === 'object' && !Array.isArray(usage) ? usage : null;
  if (!src) return { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0, provided: false };
  const num = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const inputTokens = num(src.inputTokens !== undefined ? src.inputTokens : src.input);
  const outputTokens = num(src.outputTokens !== undefined ? src.outputTokens : src.output);
  const rawTotal = src.totalTokens !== undefined ? Number(src.totalTokens) : (src.total !== undefined ? Number(src.total) : NaN);
  const totalTokens = Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : inputTokens + outputTokens;
  const rawCost = src.costCNY !== undefined ? src.costCNY : (src.costCny !== undefined ? src.costCny : src.cost);
  return { inputTokens, outputTokens, totalTokens, costCNY: num(rawCost), provided: true };
}

function latencyStats(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return { count: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
  const sorted = samples.slice().sort((a, b) => a - b);
  const sum = sorted.reduce((total, value) => total + value, 0);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  const round = (value) => Math.round(value * 1000) / 1000;
  return {
    count: sorted.length,
    avgMs: round(sum / sorted.length),
    p95Ms: round(sorted.at(index) || 0),
    maxMs: round(sorted.at(-1) || 0),
  };
}

function percent(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

function resolveThresholds(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const pick = (value, fallback, allowZero = true) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return fallback;
    if (!allowZero && parsed === 0) return fallback;
    return parsed;
  };
  return {
    minSamples: pick(source.minSamples, DEFAULT_OBSERVABILITY_THRESHOLDS.minSamples, false),
    taskFailureRatePct: pick(source.taskFailureRatePct, DEFAULT_OBSERVABILITY_THRESHOLDS.taskFailureRatePct),
    toolFailureRatePct: pick(source.toolFailureRatePct, DEFAULT_OBSERVABILITY_THRESHOLDS.toolFailureRatePct),
    sseReconnectRatePct: pick(source.sseReconnectRatePct, DEFAULT_OBSERVABILITY_THRESHOLDS.sseReconnectRatePct),
    taskP95Ms: pick(source.taskP95Ms, DEFAULT_OBSERVABILITY_THRESHOLDS.taskP95Ms),
    maxInflightTasks: pick(source.maxInflightTasks, DEFAULT_OBSERVABILITY_THRESHOLDS.maxInflightTasks),
  };
}

function evaluateAlerts(snapshotInput, thresholdsInput) {
  const snapshot = snapshotInput && typeof snapshotInput === 'object' ? snapshotInput : {};
  const thresholds = resolveThresholds(thresholdsInput || snapshot.thresholds);
  const counts = snapshot.counts && typeof snapshot.counts === 'object' ? snapshot.counts : {};
  const tasks = counts.tasks || {};
  const tools = counts.tools || {};
  const sse = counts.sse || {};
  const latency = snapshot.latencyMs && typeof snapshot.latencyMs === 'object' ? snapshot.latencyMs : {};
  const alerts = [];
  const minSamples = thresholds.minSamples;

  if (Number(tasks.finished) >= minSamples) {
    const failureRate = percent(Number(tasks.failed) || 0, Number(tasks.finished) || 0);
    if (failureRate > thresholds.taskFailureRatePct) {
      alerts.push({
        code: 'task_failure_rate', severity: 'warning', value: failureRate, threshold: thresholds.taskFailureRatePct,
        message: `task failure rate ${failureRate}% > ${thresholds.taskFailureRatePct}%`,
      });
    }
  }
  if (Number(tools.finished) >= minSamples) {
    const failureRate = percent(Number(tools.failed) || 0, Number(tools.finished) || 0);
    if (failureRate > thresholds.toolFailureRatePct) {
      alerts.push({
        code: 'tool_failure_rate', severity: 'warning', value: failureRate, threshold: thresholds.toolFailureRatePct,
        message: `tool failure rate ${failureRate}% > ${thresholds.toolFailureRatePct}%`,
      });
    }
  }
  if (Number(sse.connections) >= minSamples) {
    const reconnectRate = percent(Number(sse.reconnects) || 0, Number(sse.connections) || 0);
    if (reconnectRate > thresholds.sseReconnectRatePct) {
      alerts.push({
        code: 'sse_reconnect_rate', severity: 'warning', value: reconnectRate, threshold: thresholds.sseReconnectRatePct,
        message: `SSE reconnect rate ${reconnectRate}% > ${thresholds.sseReconnectRatePct}%`,
      });
    }
  }
  const taskLatency = latency.task && typeof latency.task === 'object' ? latency.task : null;
  if (taskLatency && Number(taskLatency.count) >= minSamples && Number(taskLatency.p95Ms) > thresholds.taskP95Ms) {
    alerts.push({
      code: 'task_latency_p95', severity: 'warning', value: Number(taskLatency.p95Ms), threshold: thresholds.taskP95Ms,
      message: `task p95 ${taskLatency.p95Ms}ms > ${thresholds.taskP95Ms}ms`,
    });
  }
  if (Number(tasks.inflight) > thresholds.maxInflightTasks) {
    alerts.push({
      code: 'inflight_tasks', severity: 'warning', value: Number(tasks.inflight), threshold: thresholds.maxInflightTasks,
      message: `inflight tasks ${tasks.inflight} > ${thresholds.maxInflightTasks}`,
    });
  }
  return alerts;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function createObservability(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('createObservability requires an options object');
  }
  const service = typeof options.service === 'string' && options.service.trim() ? options.service.trim() : 'petri-host';
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now();
  const secrets = Array.isArray(options.secrets) ? options.secrets.filter((item) => typeof item === 'string' && item.length > 0) : [];
  const thresholds = resolveThresholds(options.thresholds);
  const logFile = typeof options.logFile === 'string' && options.logFile.trim() ? path.resolve(options.logFile) : null;
  const metricsFile = typeof options.metricsFile === 'string' && options.metricsFile.trim() ? path.resolve(options.metricsFile) : null;
  const maxTrackedTasks = positiveInt(options.maxTrackedTasks, 200);
  const maxTaskEvents = positiveInt(options.maxTaskEvents, 50);
  const startedAtMs = nowMs();
  let writeErrors = 0;

  const counts = {
    tasks: { started: 0, finished: 0, inflight: 0, completed: 0, failed: 0, cancelled: 0, other: 0 },
    tools: { started: 0, finished: 0, inflight: 0, ok: 0, failed: 0 },
    approvals: { requested: 0, resolved: 0, approved: 0, denied: 0, expired: 0, cancelled: 0, other: 0 },
    sse: { connections: 0, active: 0, disconnects: 0, reconnects: 0 },
  };
  const usageTotals = { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0, callsWithUsage: 0 };
  const errorCodeCounts = new Map();
  const latencySamples = { task: [], tool: [], approval: [] };
  const taskStarts = new Map();
  const toolStarts = new Map();
  const approvalStarts = new Map();
  const taskSummaries = new Map();

  function nowMs() {
    const raw = clock();
    const value = raw instanceof Date ? raw.getTime() : Number(raw);
    return Number.isFinite(value) ? value : Date.now();
  }
  function nowIso() { return new Date(nowMs()).toISOString(); }
  function safeId(value) { return sanitizeText(value === undefined || value === null ? '' : value, secrets).slice(0, 200); }
  function pushSample(kind, value) {
    const list = kind === 'task' ? latencySamples.task : (kind === 'tool' ? latencySamples.tool : latencySamples.approval);
    list.push(Math.max(0, Number(value) || 0));
    if (list.length > MAX_LATENCY_SAMPLES) list.shift();
  }
  function consumeDuration(map, key, explicit) {
    const started = map.get(key);
    map.delete(key);
    const explicitValue = Number(explicit);
    if (explicit !== undefined && explicit !== null && Number.isFinite(explicitValue) && explicitValue >= 0) return explicitValue;
    return started === undefined ? 0 : Math.max(0, nowMs() - started);
  }
  function pruneTaskSummaries() {
    while (taskSummaries.size > maxTrackedTasks) {
      const oldest = taskSummaries.keys().next().value;
      if (oldest === undefined) break;
      taskSummaries.delete(oldest);
    }
  }
  function ensureTask(taskIdInput) {
    const taskId = safeId(taskIdInput) || 'unknown';
    let item = taskSummaries.get(taskId);
    if (!item) {
      item = {
        taskId,
        traceId: traceIdForTask(taskId),
        status: 'running',
        startedAt: nowIso(),
        finishedAt: null,
        durationMs: null,
        steps: null,
        usage: null,
        sse: { connections: 0, reconnects: 0, disconnects: 0 },
        toolCalls: [],
        approvals: [],
      };
      taskSummaries.set(taskId, item);
      pruneTaskSummaries();
    }
    return item;
  }
  function trim(array) {
    while (array.length > maxTaskEvents) array.shift();
    return array;
  }
  function writeLogRecord(level, event, fields) {
    const sanitized = redactValue(fields && typeof fields === 'object' ? fields : {}, secrets);
    const record = {
      ...sanitized,
      schemaVersion: OBSERVABILITY_SCHEMA_VERSION,
      ts: nowIso(),
      level: String(level || 'info'),
      event: String(event || 'event'),
      service,
    };
    if (record.taskId && !record.traceId) record.traceId = traceIdForTask(record.taskId);
    if (!logFile) return record;
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    } catch {
      writeErrors += 1;
    }
    return record;
  }
  function persistMetrics() {
    if (!metricsFile) return;
    try {
      atomicWriteJson(metricsFile, snapshot(), { mode: 0o600 });
    } catch {
      writeErrors += 1;
    }
  }
  function log(level, event, fields = {}) {
    const record = writeLogRecord(level, event, fields);
    return record;
  }
  function taskStarted(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    taskStarts.set(taskId, nowMs());
    const task = ensureTask(taskId);
    task.status = 'running';
    task.startedAt = nowIso();
    counts.tasks.started += 1;
    counts.tasks.inflight += 1;
    writeLogRecord('info', 'task_started', { ...input, taskId, traceId });
    persistMetrics();
  }
  function taskFinished(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const durationMs = consumeDuration(taskStarts, taskId, input.durationMs);
    const rawStatus = String(input.status || 'unknown').toLowerCase();
    const status = ['completed', 'failed', 'cancelled'].includes(rawStatus) ? rawStatus : 'other';
    const usage = normalizeUsage(input.usage);
    const task = ensureTask(taskId);
    task.status = rawStatus;
    task.finishedAt = nowIso();
    task.durationMs = durationMs;
    if (input.steps !== undefined && input.steps !== null && Number.isFinite(Number(input.steps))) task.steps = Number(input.steps);
    if (usage.provided) {
      task.usage = { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens, costCNY: usage.costCNY };
      usageTotals.inputTokens += usage.inputTokens;
      usageTotals.outputTokens += usage.outputTokens;
      usageTotals.totalTokens += usage.totalTokens;
      usageTotals.costCNY += usage.costCNY;
      usageTotals.callsWithUsage += 1;
    }
    counts.tasks.finished += 1;
    counts.tasks.inflight = Math.max(0, counts.tasks.inflight - 1);
    if (status === 'completed') counts.tasks.completed += 1;
    else if (status === 'failed') counts.tasks.failed += 1;
    else if (status === 'cancelled') counts.tasks.cancelled += 1;
    else counts.tasks.other += 1;
    pushSample('task', durationMs);
    writeLogRecord('info', 'task_finished', {
      ...input,
      taskId,
      traceId,
      status: rawStatus,
      durationMs,
      ...(usage.provided ? { usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens, costCNY: usage.costCNY } } : {}),
    });
    persistMetrics();
  }
  function toolStarted(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const toolCallId = safeId(input.toolCallId) || `call_${counts.tools.started + 1}`;
    const key = `${taskId}:${toolCallId}`;
    toolStarts.set(key, nowMs());
    counts.tools.started += 1;
    counts.tools.inflight += 1;
    const task = ensureTask(taskId);
    trim(task.toolCalls).push({
      toolCallId,
      toolName: safeId(input.toolName) || 'unknown',
      ok: null,
      errorCode: null,
      durationMs: null,
    });
    writeLogRecord('info', 'tool_started', { ...input, taskId, traceId, toolCallId });
    persistMetrics();
  }
  function toolFinished(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const toolCallId = safeId(input.toolCallId) || 'unknown';
    const key = `${taskId}:${toolCallId}`;
    const durationMs = consumeDuration(toolStarts, key, input.durationMs);
    const ok = input.ok === true;
    const errorCode = ok ? null : (safeId(input.errorCode || 'tool_failed') || 'tool_failed');
    counts.tools.finished += 1;
    counts.tools.inflight = Math.max(0, counts.tools.inflight - 1);
    if (ok) counts.tools.ok += 1;
    else counts.tools.failed += 1;
    if (errorCode) errorCodeCounts.set(errorCode, (errorCodeCounts.get(errorCode) || 0) + 1);
    pushSample('tool', durationMs);
    const task = ensureTask(taskId);
    let span = task.toolCalls.findLast((candidate) => candidate.toolCallId === toolCallId && candidate.ok === null) || null;
    if (!span) {
      span = { toolCallId, toolName: safeId(input.toolName) || 'unknown', ok: null, errorCode: null, durationMs: null };
      trim(task.toolCalls).push(span);
    }
    span.ok = ok;
    span.errorCode = errorCode;
    span.durationMs = durationMs;
    writeLogRecord('info', 'tool_finished', {
      ...input, taskId, traceId, toolCallId, ok, errorCode, durationMs,
    });
    persistMetrics();
  }
  function approvalRequested(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const approvalId = safeId(input.approvalId || input.requestId) || `approval_${counts.approvals.requested + 1}`;
    const toolCallId = safeId(input.toolCallId) || null;
    approvalStarts.set(approvalId, nowMs());
    counts.approvals.requested += 1;
    const task = ensureTask(taskId);
    trim(task.approvals).push({
      approvalId,
      toolCallId,
      toolName: safeId(input.toolName) || 'unknown',
      status: 'pending',
      reason: null,
      durationMs: null,
    });
    writeLogRecord('info', 'approval_requested', { ...input, taskId, traceId, approvalId, toolCallId });
    persistMetrics();
  }
  function approvalResolved(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const approvalId = safeId(input.approvalId || input.requestId) || 'unknown';
    const toolCallId = safeId(input.toolCallId) || null;
    const durationMs = consumeDuration(approvalStarts, approvalId, input.durationMs);
    const rawStatus = String(input.status || 'unknown').toLowerCase();
    const status = ['approved', 'denied', 'expired', 'cancelled'].includes(rawStatus) ? rawStatus : 'other';
    const reason = input.reason === undefined || input.reason === null ? null : safeId(input.reason);
    counts.approvals.resolved += 1;
    if (status === 'approved') counts.approvals.approved += 1;
    else if (status === 'denied') counts.approvals.denied += 1;
    else if (status === 'expired') counts.approvals.expired += 1;
    else if (status === 'cancelled') counts.approvals.cancelled += 1;
    else counts.approvals.other += 1;
    pushSample('approval', durationMs);
    const task = ensureTask(taskId);
    let span = task.approvals.findLast((candidate) => candidate.approvalId === approvalId) || null;
    if (!span) {
      span = { approvalId, toolCallId, toolName: safeId(input.toolName) || 'unknown', status: 'pending', reason: null, durationMs: null };
      trim(task.approvals).push(span);
    }
    span.status = rawStatus;
    span.reason = reason;
    span.durationMs = durationMs;
    writeLogRecord('info', 'approval_resolved', {
      ...input, taskId, traceId, approvalId, toolCallId, status: rawStatus, reason, durationMs,
    });
    persistMetrics();
  }
  function sseConnected(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const afterSeq = Number.isFinite(Number(input.afterSeq)) ? Number(input.afterSeq) : 0;
    const reconnected = input.reconnected === true || afterSeq > 0;
    counts.sse.connections += 1;
    counts.sse.active += 1;
    if (reconnected) counts.sse.reconnects += 1;
    const task = ensureTask(taskId);
    task.sse.connections += 1;
    if (reconnected) task.sse.reconnects += 1;
    writeLogRecord('info', 'sse_connected', { ...input, taskId, traceId, afterSeq, reconnected });
    persistMetrics();
  }
  function sseClosed(input = {}) {
    void input;
    counts.sse.active = Math.max(0, counts.sse.active - 1);
    persistMetrics();
  }
  function sseDisconnected(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const afterSeq = Number.isFinite(Number(input.afterSeq)) ? Number(input.afterSeq) : 0;
    counts.sse.active = Math.max(0, counts.sse.active - 1);
    counts.sse.disconnects += 1;
    const task = ensureTask(taskId);
    task.sse.disconnects += 1;
    writeLogRecord('warn', 'sse_disconnected', { ...input, taskId, traceId, afterSeq });
    persistMetrics();
  }
  function sseReconnected(input = {}) {
    const taskId = safeId(input.taskId) || 'unknown';
    const traceId = input.traceId ? safeId(input.traceId) : traceIdForTask(taskId);
    const attempts = positiveInt(input.attempts, 1);
    counts.sse.reconnects += attempts;
    const task = ensureTask(taskId);
    task.sse.reconnects += attempts;
    writeLogRecord('info', 'sse_reconnected', { ...input, taskId, traceId, attempts });
    persistMetrics();
  }
  function snapshot() {
    const errorCodesEntries = [...errorCodeCounts.entries()].sort((a, b) => b[1] - a[1]);
    const recent = [...taskSummaries.values()].map((item) => ({
      taskId: item.taskId,
      traceId: item.traceId,
      status: item.status,
      startedAt: item.startedAt,
      finishedAt: item.finishedAt,
      durationMs: item.durationMs,
      steps: item.steps,
      usage: item.usage ? { ...item.usage } : null,
      sse: { ...item.sse },
      toolCalls: item.toolCalls.map((call) => ({ ...call })),
      approvals: item.approvals.map((approval) => ({ ...approval })),
    }));
    const base = {
      schemaVersion: OBSERVABILITY_SCHEMA_VERSION,
      service,
      generatedAt: nowIso(),
      uptimeMs: Math.max(0, nowMs() - startedAtMs),
      thresholds: { ...thresholds },
      counts: {
        tasks: { ...counts.tasks },
        tools: {
          ...counts.tools,
          byErrorCode: Object.fromEntries(errorCodesEntries),
        },
        approvals: { ...counts.approvals },
        sse: { ...counts.sse },
      },
      latencyMs: {
        task: latencyStats(latencySamples.task),
        tool: latencyStats(latencySamples.tool),
        approval: latencyStats(latencySamples.approval),
      },
      usage: { ...usageTotals },
      tasks: { recent },
      writeErrors,
    };
    const alerts = evaluateAlerts(base, thresholds);
    return { ...base, healthy: alerts.length === 0, alerts };
  }
  function healthSummary() {
    const current = snapshot();
    return {
      schemaVersion: current.schemaVersion,
      service: current.service,
      healthy: current.healthy,
      alerts: current.alerts,
      thresholds: current.thresholds,
      counts: {
        tasks: current.counts.tasks,
        tools: { ...current.counts.tools },
        approvals: current.counts.approvals,
        sse: current.counts.sse,
      },
      usage: current.usage,
      writeErrors: current.writeErrors,
    };
  }
  function getTaskMetrics(taskId) {
    const id = safeId(taskId);
    const item = taskSummaries.get(id);
    if (!item) return null;
    return snapshot().tasks.recent.find((entry) => entry.taskId === id) || null;
  }

  return {
    service,
    thresholds: { ...thresholds },
    traceIdForTask,
    sanitizeText: (value) => sanitizeText(value, secrets),
    log,
    taskStarted,
    taskFinished,
    toolStarted,
    toolFinished,
    approvalRequested,
    approvalResolved,
    sseConnected,
    sseClosed,
    sseDisconnected,
    sseReconnected,
    snapshot,
    healthSummary,
    getTaskMetrics,
  };
}

module.exports = {
  OBSERVABILITY_SCHEMA_VERSION,
  DEFAULT_OBSERVABILITY_THRESHOLDS,
  traceIdForTask,
  sanitizeText,
  redactValue,
  normalizeUsage,
  latencyStats,
  evaluateAlerts,
  createObservability,
};
