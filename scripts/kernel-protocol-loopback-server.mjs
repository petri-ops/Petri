#!/usr/bin/env node
/**
 * scripts/kernel-protocol-loopback-server.mjs — 本地 protocol v1 回环 server。
 *
 * 独立进程监听 127.0.0.1 指定端口（默认 loopback；非 loopback 需显式
 * KERNEL_PROTOCOL_ALLOW_NON_LOOPBACK=1，本轮本地验证不使用）：
 *  - POST /protocol/v1/rpc         协议 v1 request/response（describe/capabilities/run_task/export_state/import_state）
 *  - GET  /protocol/v1/events      SSE 任务事件流（after/Last-Event-ID 断线重放）
 *  - POST /protocol/v1/tool-result 宿主 tool_call 回调结果回传
 *
 * 鉴权：Authorization: Bearer <KERNEL_PROTOCOL_TOKEN>；token 仅从 env 读入内存，不落盘/不打印。
 * 状态：stateFile 持久化 kernel state data + 事件日志（重启后可查询/继续/重放）。
 * 协议边界：不修改冻结 schema（payload/result 开放对象 + 传输层事件帧）。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));
const { atomicWriteJson } = require(path.join(ROOT, 'host/packages/std/atomic-file.js'));
const { createOpenAICompatibleProvider } = require(path.join(ROOT, 'host/packages/kernel-cli/adapters/openai-compatible.js'));
const { listProtocolToolDescriptors } = require(path.join(ROOT, 'host/shared-backend/domain/kernel-protocol-tools.js'));
const { createObservability, traceIdForTask } = require(path.join(ROOT, 'host/packages/std/observability.js'));
import { TASK_ORCHESTRATION_FEATURE, normalizeProtocolOrchestration } from './kernel-protocol-orchestration.mjs';
import { createHaVolumeStore, HA_FEATURE } from './kernel-protocol-ha.mjs';

function parseArgs(argv) {
  const args = {};
  const setArg = (key, value) => {
    Object.defineProperty(args, key, { value, writable: true, enumerable: true, configurable: true });
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const next = argv.at(i + 1);
    if (eq > 0) {
      setArg(arg.slice(2, eq), arg.slice(eq + 1));
    } else if (next && !next.startsWith('--')) {
      setArg(arg.slice(2), next);
      i += 1;
    } else {
      setArg(arg.slice(2), true);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const host = String(args.host || '127.0.0.1');
const port = Number.parseInt(args.port !== undefined ? String(args.port) : '0', 10);
const haVolumeDir = args['ha-volume-dir'] ? path.resolve(String(args['ha-volume-dir'])) : '';
const stateFile = haVolumeDir && args['state-file'] === undefined
  ? path.join(haVolumeDir, 'state.json')
  : path.resolve(String(args['state-file'] || '.petri-kernel-protocol-state.json'));
const token = String(process.env.KERNEL_PROTOCOL_TOKEN || '');
if (!token) {
  console.error('[protocol-server] KERNEL_PROTOCOL_TOKEN is required (value not printed)');
  process.exit(1);
}
const modelApiKeyEnv = String(process.env.KERNEL_PROTOCOL_MODEL_API_KEY || '');
const redactionSecrets = [token, modelApiKeyEnv].filter(Boolean);
const observability = createObservability({
  service: 'petri-kernel-protocol',
  secrets: redactionSecrets,
  logFile: process.env.KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE || null,
  metricsFile: process.env.KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE || null,
});
function sanitizeSensitive(value) {
  return observability.sanitizeText(value);
}
function positiveIntEnv(raw, fallback, min) {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}
const toolTimeoutMs = positiveIntEnv(process.env.KERNEL_PROTOCOL_TOOL_TIMEOUT_MS, 60000, 10);
const sseHeartbeatMs = positiveIntEnv(process.env.KERNEL_PROTOCOL_SSE_HEARTBEAT_MS, 15000, 10);
const eventRetentionDays = positiveIntEnv(process.env.KERNEL_PROTOCOL_EVENT_RETENTION_DAYS, 30, 0);
const modelTimeoutMs = positiveIntEnv(process.env.KERNEL_PROTOCOL_MODEL_TIMEOUT_MS, 60000, 1000);
const TOOL_CALLBACK_TRANSPORT_GRACE_MS = 1000;
const haRoleArg = String(args['ha-role'] || 'primary');
const haInstanceId = String(args['ha-instance-id'] || `proto_${process.pid}_${crypto.randomBytes(3).toString('hex')}`);
const haLeaseTtlMs = positiveIntEnv(args['ha-lease-ttl-ms'] !== undefined ? String(args['ha-lease-ttl-ms']) : process.env.KERNEL_PROTOCOL_HA_LEASE_TTL_MS, 15000, 20);
const haPromotePollMs = positiveIntEnv(args['ha-promote-poll-ms'] !== undefined ? String(args['ha-promote-poll-ms']) : process.env.KERNEL_PROTOCOL_HA_PROMOTE_POLL_MS, 100, 10);
if (haVolumeDir && !['primary', 'standby'].includes(haRoleArg)) {
  console.error('[protocol-server] invalid --ha-role (expected primary or standby)');
  process.exit(1);
}
const haStore = haVolumeDir
  ? createHaVolumeStore({ volumeDir: haVolumeDir, stateFile, instanceId: haInstanceId, leaseTtlMs: haLeaseTtlMs })
  : null;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('[protocol-server] invalid --port');
  process.exit(1);
}
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && process.env.KERNEL_PROTOCOL_ALLOW_NON_LOOPBACK !== '1') {
  console.error('[protocol-server] non-loopback host blocked (local loopback only)');
  process.exit(1);
}

function createFetchWithTimeout(timeoutMs) {
  return (url, init = {}) => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
    return fetch(url, { ...init, signal });
  };
}

function createConfiguredModelProvider() {
  const type = String(process.env.KERNEL_PROTOCOL_MODEL_PROVIDER || 'mock').trim().toLowerCase();
  if (type === 'mock') {
    return { meta: { type: 'mock', model: 'loopback-mock' }, provider: createMockModelProvider() };
  }
  if (type !== 'openai-compatible') {
    throw new Error(`unsupported KERNEL_PROTOCOL_MODEL_PROVIDER=${type} (only mock or openai-compatible; OpenAI/Anthropic fallback disabled)`);
  }
  const baseUrlRaw = String(process.env.KERNEL_PROTOCOL_MODEL_BASE_URL || '').trim();
  const model = String(process.env.KERNEL_PROTOCOL_MODEL || '').trim();
  const apiKey = modelApiKeyEnv.trim();
  if (!baseUrlRaw) throw new Error('KERNEL_PROTOCOL_MODEL_BASE_URL is required for openai-compatible provider');
  if (!model) throw new Error('KERNEL_PROTOCOL_MODEL is required for openai-compatible provider');
  if (!apiKey) throw new Error('KERNEL_PROTOCOL_MODEL_API_KEY is required for openai-compatible provider');
  let parsedUrl;
  try { parsedUrl = new URL(baseUrlRaw); } catch { throw new Error('KERNEL_PROTOCOL_MODEL_BASE_URL must be a valid https URL'); }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'api.deepseek.com' || !['', '/'].includes(parsedUrl.pathname) || parsedUrl.search || parsedUrl.hash) {
    throw new Error('KERNEL_PROTOCOL_MODEL_BASE_URL must be https://api.deepseek.com (DeepSeek-only, no fallback)');
  }
  const provider = createOpenAICompatibleProvider({
    id: 'deepseek-openai-compatible',
    apiKey,
    baseUrl: 'https://api.deepseek.com',
    model,
    fetchImpl: createFetchWithTimeout(modelTimeoutMs),
  });
  return { meta: { type: 'openai-compatible', model }, provider };
}

let providerConfig;
try {
  providerConfig = createConfiguredModelProvider();
} catch (error) {
  console.error('[protocol-server] model provider configuration invalid:', sanitizeSensitive(error && error.message ? error.message : error));
  process.exit(1);
}
const { meta: providerMeta, provider: modelProviderInstance } = providerConfig;

const TERMINAL_EVENT_TYPES = new Set(['task_completed', 'task_failed', 'task_cancelled']);
function defaultStateData() {
  return { sessions: [], tasks: [], checkpoints: [], memories: [], metadata: { protocolVersion: 1, server: 'kernel-protocol-loopback' } };
}
let stateData = defaultStateData();
const eventLogs = new Map();
const pendingToolCalls = new Map();
const completedToolCalls = new Map();
let haRole = haStore ? 'standby' : 'single';
let haLease = null;
let haFenced = false;
let haToolCalls = [];
let haLeaseTimer = null;
let haPromoteTimer = null;
let toolCallSeq = 0;

function loadState() {
  stateData = defaultStateData();
  eventLogs.clear();
  completedToolCalls.clear();
  haToolCalls = [];
  let dataSource = null;
  let rawEvents = null;
  let rawHa = null;
  if (haStore) {
    const snapshot = haStore.readState();
    dataSource = snapshot.data;
    rawEvents = snapshot.events;
    rawHa = snapshot.ha;
  } else if (fs.existsSync(stateFile)) {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid_state_file');
    const candidate = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
    if (Array.isArray(candidate.tasks) || Array.isArray(candidate.sessions) || Object.keys(candidate).length === 0) {
      dataSource = candidate;
    }
    rawEvents = raw.events && typeof raw.events === 'object' ? raw.events : null;
    rawHa = raw.ha && typeof raw.ha === 'object' ? raw.ha : null;
  }
  if (dataSource && (Array.isArray(dataSource.tasks) || Array.isArray(dataSource.sessions) || Object.keys(dataSource).length === 0)) {
    stateData = kernel.state.normalizeStateData(dataSource);
  }
  if (rawEvents && typeof rawEvents === 'object') {
    for (const [taskId, events] of Object.entries(rawEvents)) {
      if (Array.isArray(events)) eventLogs.set(taskId, events.slice());
    }
  }
  if (rawHa && Array.isArray(rawHa.toolCalls)) {
    haToolCalls = rawHa.toolCalls.filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)).map((entry) => ({ ...entry }));
    for (const record of haToolCalls) {
      if (record && record.callId && record.status !== 'pending' && !completedToolCalls.has(record.callId)) {
        completedToolCalls.set(record.callId, { taskId: record.taskId, idempotencyKey: record.idempotencyKey });
      }
    }
  }
}

function serializeEvents() {
  return Object.fromEntries(eventLogs);
}

function markFenced() {
  if (!haStore || haRole === 'fenced' || haRole === 'standby') return;
  haRole = 'fenced';
  haFenced = true;
  haLease = null;
  if (haLeaseTimer) {
    clearInterval(haLeaseTimer);
    haLeaseTimer = null;
  }
  console.log(JSON.stringify({ event: 'ha_fenced_out', instanceId: haInstanceId }));
}

function persist() {
  if (!haStore) {
    atomicWriteJson(stateFile, { schemaVersion: 1, data: stateData, events: serializeEvents() }, { mode: 0o600 });
    return;
  }
  if (haRole !== 'active' || !haLease || haFenced) {
    const error = new Error('HA instance is not the active writer');
    error.code = haRole === 'fenced' || haFenced ? 'fenced_out' : 'not_leader';
    throw error;
  }
  try {
    haStore.persistState({ lease: haLease, data: stateData, events: serializeEvents(), ha: { toolCalls: haToolCalls } });
  } catch (error) {
    if (error && error.code === 'fenced_out') markFenced();
    throw error;
  }
}

if (!haStore) loadState();

function pruneExpiredEvents(now = Date.now()) {
  if (!eventRetentionDays) return 0;
  if (haStore && haRole !== 'active') return 0;
  const cutoff = now - eventRetentionDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const [taskId, events] of [...eventLogs.entries()]) {
    if (!events.length) continue;
    const last = events[events.length - 1];
    if (!TERMINAL_EVENT_TYPES.has(last.type)) continue;
    const lastTs = Date.parse(String(last.ts || ''));
    if (Number.isFinite(lastTs) && lastTs < cutoff) {
      eventLogs.delete(taskId);
      removed += 1;
    }
  }
  if (removed > 0) persist();
  return removed;
}

if (eventRetentionDays > 0) {
  pruneExpiredEvents();
  const pruneTimer = setInterval(() => { try { pruneExpiredEvents(); } catch { /* best effort */ } }, 60 * 60 * 1000);
  if (typeof pruneTimer.unref === 'function') pruneTimer.unref();
}

function upsertTaskRecord(taskId, patch) {
  const now = new Date().toISOString();
  const idx = stateData.tasks.findIndex((item) => item && item.id === taskId);
  let record;
  if (idx < 0) {
    record = { id: taskId, ...patch, createdAt: now, updatedAt: now };
    stateData.tasks.push(record);
  } else {
    record = { ...stateData.tasks.at(idx), ...patch, updatedAt: now };
    stateData.tasks.splice(idx, 1, record);
  }
  persist();
  return record;
}

const subscribers = new Map();

function writeSseEvent(res, event) {
  res.write(`id: ${event.seq}\nevent: task_event\ndata: ${JSON.stringify(event)}\n\n`);
}

function writeSseHeartbeat(res) {
  res.write(`: heartbeat ${Date.now()}\n\n`);
}

function stopSubscriberHeartbeat(sub) {
  if (sub && sub.heartbeatTimer) {
    clearInterval(sub.heartbeatTimer);
    delete sub.heartbeatTimer;
  }
}

function startSubscriberHeartbeat(sub) {
  if (!sub || !sseHeartbeatMs || sub.heartbeatTimer) return;
  try { writeSseHeartbeat(sub.res); } catch { return; }
  sub.heartbeatTimer = setInterval(() => {
    try {
      writeSseHeartbeat(sub.res);
    } catch {
      stopSubscriberHeartbeat(sub);
    }
  }, sseHeartbeatMs);
  if (typeof sub.heartbeatTimer.unref === 'function') sub.heartbeatTimer.unref();
}

function emitEvent(taskId, type, data) {
  const list = eventLogs.get(taskId) || [];
  const lastSeq = list.length ? list[list.length - 1].seq : 0;
  const event = {
    protocolVersion: 1,
    taskId,
    seq: lastSeq + 1,
    type: String(type || 'task_event'),
    data: data && typeof data === 'object' ? data : {},
    ts: new Date().toISOString(),
  };
  list.push(event);
  eventLogs.set(taskId, list);
  persist();
  const subs = subscribers.get(taskId);
  if (subs) {
    for (const sub of [...subs]) {
      if (event.seq > sub.lastSentSeq) {
        try {
          writeSseEvent(sub.res, event);
          sub.lastSentSeq = event.seq;
        } catch { /* subscriber closed */ }
      }
      if (TERMINAL_EVENT_TYPES.has(event.type)) {
        stopSubscriberHeartbeat(sub);
        if (!sub.closed) {
          sub.closed = true;
          observability.sseClosed({ taskId, traceId: traceIdForTask(taskId), afterSeq: sub.lastSentSeq });
        }
        try { sub.res.end(); } catch { /* already closed */ }
        subs.delete(sub);
      }
    }
    if (subs.size === 0) subscribers.delete(taskId);
  }
  return event;
}

function taskPermissions(task) {
  return Array.isArray(task && task.permissions) ? [...new Set(task.permissions.map(String))] : [];
}

function capabilityAllowed(granted, required) {
  if (granted.includes('*') || granted.includes(required)) return true;
  if (required === 'exec' && granted.includes('workspace.exec')) return true;
  if (required === 'workspace.exec' && granted.includes('exec')) return true;
  return false;
}

function findHaToolCall(callId) {
  return haToolCalls.find((entry) => entry && entry.callId === callId) || null;
}

function upsertHaToolCall(record) {
  if (!record || !record.callId) return;
  const current = haToolCalls.find((entry) => entry && entry.callId === record.callId);
  if (!current) {
    haToolCalls.push({ ...record });
    return;
  }
  const idx = haToolCalls.indexOf(current);
  haToolCalls.splice(idx, 1, { ...current, ...record });
}

function patchHaToolCall(callId, patch) {
  if (!haStore) return;
  const current = findHaToolCall(callId);
  if (!current) return;
  upsertHaToolCall({ ...current, ...patch });
}

function safePersistHaToolPatch(callId, patch) {
  if (!haStore) return;
  patchHaToolCall(callId, patch);
  try { persist(); } catch { /* lease may be lost; fenced path logs + rejects writes */ }
}

function callHostTool(taskId, toolName, toolArgs, policyMeta) {
  toolCallSeq += 1;
  const callId = `call_${Date.now().toString(36)}_${toolCallSeq}_${crypto.randomBytes(3).toString('hex')}`;
  const idempotencyKey = crypto.createHash('sha256').update(`v1:${taskId}:${callId}`).digest('hex');
  const timeoutMs = policyMeta && Number.isInteger(policyMeta.timeoutMs) ? policyMeta.timeoutMs : toolTimeoutMs;
  const granted = policyMeta && Array.isArray(policyMeta.granted) ? policyMeta.granted.slice() : [];
  const required = policyMeta && policyMeta.capability ? String(policyMeta.capability) : 'read';
  const eventData = {
    callId,
    tool: toolName,
    arguments: toolArgs && typeof toolArgs === 'object' ? toolArgs : {},
    idempotencyKey,
    permissions: { granted, required },
    timeoutMs,
    expiresAt: new Date(Date.now() + timeoutMs).toISOString(),
    ...(policyMeta && policyMeta.subtaskId ? { subtaskId: String(policyMeta.subtaskId) } : {}),
  };
  if (haStore) {
    upsertHaToolCall({
      callId,
      taskId,
      idempotencyKey,
      tool: toolName,
      status: 'pending',
      createdAt: new Date().toISOString(),
      expiresAt: eventData.expiresAt,
      timeoutMs,
    });
  }
  const traceId = traceIdForTask(taskId);
  observability.toolStarted({ taskId, traceId, toolCallId: callId, toolName });
  const resultErrorCode = (result) => {
    if (!result || result.ok === true) return null;
    if (typeof result.error === 'string') return result.error;
    if (result.error && typeof result.error === 'object') return result.error.code || result.error.message || 'tool_failed';
    return 'tool_failed';
  };
  return new Promise((resolve, reject) => {
    let reported = false;
    const finishTool = (ok, errorCode) => {
      if (reported) return;
      reported = true;
      observability.toolFinished({
        taskId, traceId, toolCallId: callId, toolName,
        ok: Boolean(ok),
        errorCode: ok ? null : (errorCode ? String(errorCode) : 'tool_failed'),
      });
    };
    const timer = setTimeout(() => {
      pendingToolCalls.delete(callId);
      safePersistHaToolPatch(callId, { status: 'failed', failureCode: 'host_tool_callback_timeout', resolvedAt: new Date().toISOString() });
      finishTool(false, 'host_tool_callback_timeout');
      const error = new Error('host tool callback timeout');
      error.code = 'host_tool_callback_timeout';
      reject(error);
    }, timeoutMs + TOOL_CALLBACK_TRANSPORT_GRACE_MS);
    if (typeof timer.unref === 'function') timer.unref();
    pendingToolCalls.set(callId, {
      taskId,
      callId,
      idempotencyKey,
      resolve(result) {
        clearTimeout(timer);
        pendingToolCalls.delete(callId);
        completedToolCalls.set(callId, { taskId, idempotencyKey });
        finishTool(Boolean(result && result.ok === true), resultErrorCode(result));
        resolve(result);
      },
      reject(error) {
        clearTimeout(timer);
        pendingToolCalls.delete(callId);
        safePersistHaToolPatch(callId, {
          status: 'failed',
          failureCode: error && error.code ? String(error.code) : 'host_tool_callback_error',
          resolvedAt: new Date().toISOString(),
        });
        finishTool(false, error && error.code ? String(error.code) : 'host_tool_callback_error');
        reject(error);
      },
    });
    emitEvent(taskId, 'tool_call', eventData);
  });
}

function createMockModelProvider() {
  return {
    id: 'kernel-protocol-loopback-mock',
    getCapabilities: () => ({ models: ['loopback-mock'], streaming: false, tools: true, vision: false, contextWindow: 8192, costProfile: { unit: 'loopback' } }),
    complete: async ({ messages, tools } = {}) => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      const list = Array.isArray(messages) ? messages : [];
      const last = list[list.length - 1] || {};
      const userMessage = [...list].reverse().find((item) => item && item.role === 'user');
      const goal = String(userMessage && userMessage.content ? userMessage.content : '');
      if (last.role === 'tool') {
        let parsed = null;
        try { parsed = JSON.parse(String(last.content || '{}')); } catch { parsed = null; }
        if (parsed && parsed.ok === true && parsed.data && typeof parsed.data.echoed === 'string') {
          return { content: `tool:${parsed.data.echoed}`, toolCalls: [], usage: { inputTokens: 8, outputTokens: 3, costCNY: 0 } };
        }
        if (parsed && parsed.ok === false) {
          return { content: `tool-denied:${goal}`, toolCalls: [], usage: { inputTokens: 6, outputTokens: 2, costCNY: 0 } };
        }
        return { content: `tool-done:${goal}`, toolCalls: [], usage: { inputTokens: 6, outputTokens: 2, costCNY: 0 } };
      }
      const names = Array.isArray(tools) ? tools.map((tool) => tool && tool.name).filter(Boolean) : [];
      if (names.length > 0) {
        let toolArgs = { text: goal };
        if (String(goal).trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(String(goal));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) toolArgs = parsed;
          } catch { toolArgs = { text: goal }; }
        }
        return {
          content: '',
          toolCalls: [{ id: `mc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, name: names[0], arguments: toolArgs }],
          usage: { inputTokens: 6, outputTokens: 2, costCNY: 0 },
        };
      }
      return { content: `done:${goal}`, toolCalls: [], usage: { inputTokens: 4, outputTokens: 2, costCNY: 0 } };
    },
  };
}

const PROTOCOL_TOOL_CATALOG = new Map(listProtocolToolDescriptors().map((descriptor) => [descriptor.name, descriptor]));

function createLoopbackToolRegistry(taskId, grantedPermissions, extraMeta = {}) {
  return {
    listTools: () => [...PROTOCOL_TOOL_CATALOG.values()],
    getTool: (name) => PROTOCOL_TOOL_CATALOG.get(name) || null,
    execute: async (name, toolArgs) => {
      const descriptor = PROTOCOL_TOOL_CATALOG.get(name);
      if (!descriptor) return { ok: false, error: 'tool_not_found' };
      const required = String((descriptor.contract && descriptor.contract.capability) || 'read');
      if (!capabilityAllowed(grantedPermissions, required)) {
        return { ok: false, error: 'tool_permission_denied' };
      }
      return callHostTool(taskId, name, toolArgs || {}, {
        capability: required,
        granted: grantedPermissions,
        timeoutMs: toolTimeoutMs,
        ...(extraMeta && extraMeta.subtaskId ? { subtaskId: String(extraMeta.subtaskId) } : {}),
      });
    },
  };
}

function createLoopbackPolicy(grantedPermissions) {
  return {
    evaluate: ({ tool } = {}) => {
      const required = String((tool && tool.contract && tool.contract.capability) || 'read');
      return capabilityAllowed(grantedPermissions, required)
        ? { decision: 'allow', reason: 'permission_granted' }
        : { decision: 'deny', reason: `missing_permission:${required}` };
    },
  };
}

const LOOPBACK_EVENT_TYPES = new Set(['task_started', 'model_requested', 'tool_called', 'tool_call', 'tool_result', 'tool_denied', 'task_completed', 'task_failed', 'task_cancelled']);
const ORCHESTRATION_TERMINAL_EVENTS = new Set(['task_completed', 'task_failed', 'task_cancelled']);

async function executeTask({ taskId, task, context, previous, orchestration }) {
  const grantedPermissions = taskPermissions(task);
  const traceId = traceIdForTask(taskId);
  const observedTypes = [];
  const parentMaxSteps = Number.isInteger(context && context.maxSteps) && context.maxSteps > 0 ? context.maxSteps : 4;
  observability.taskStarted({ taskId, traceId, ...(previous ? { resumedFrom: previous.id } : {}) });
  const events = {
    emit(event) {
      emitEvent(taskId, event && event.type ? event.type : 'task_event', event && event.payload ? event.payload : {});
    },
  };
  try {
    if (orchestration !== undefined) {
      const normalized = normalizeProtocolOrchestration(orchestration, {
        parentPermissions: grantedPermissions,
        parentMaxSteps,
      });
      const orchestratedTask = { ...task, permissions: grantedPermissions, orchestration: normalized };
      const parentTools = Array.isArray(task.tools)
        ? task.tools.map((entry) => (typeof entry === 'string' ? entry : entry && typeof entry.name === 'string' ? entry.name : '')).filter(Boolean)
        : [];
      emitEvent(taskId, 'task_started', {
        goal: String(task.goal || ''),
        tools: parentTools,
        orchestration: {
          mode: normalized.mode,
          subtaskCount: Array.isArray(normalized.subtasks) ? normalized.subtasks.length : 0,
          maxSubagents: normalized.maxSubagents,
          maxConcurrency: normalized.maxConcurrency,
        },
      });
      observedTypes.push('task_started');
      const api = kernel.orchestration.createTaskApi({
        runAgentTask: async ({ task: childTask, config = {} } = {}) => {
          const childGranted = taskPermissions(childTask);
          const childId = String(childTask && childTask.id ? childTask.id : '');
          const prefix = `${taskId}:`;
          const subtaskId = childId.startsWith(prefix) ? childId.slice(prefix.length) : childId;
          const childEvents = {
            emit(event) {
              const type = event && event.type ? String(event.type) : '';
              if (!LOOPBACK_EVENT_TYPES.has(type) || !subtaskId) return;
              if (ORCHESTRATION_TERMINAL_EVENTS.has(type)) return;
              if (type === 'task_started') return;
              const payload = event && event.payload && typeof event.payload === 'object' ? event.payload : {};
              const data = {
                ...payload,
                subtaskId,
                ...(event && event.traceId ? { subtaskTraceId: String(event.traceId) } : {}),
              };
              emitEvent(taskId, type, data);
              observedTypes.push(type);
            },
          };
          return kernel.runtime.runAgentTask({
            task: childTask,
            modelProvider: modelProviderInstance,
            toolRegistry: createLoopbackToolRegistry(taskId, childGranted, { subtaskId }),
            policy: createLoopbackPolicy(childGranted),
            approval: null,
            events: childEvents,
            config: {
              host: 'kernel-protocol-loopback',
              traceId: String(config.traceId || `trace_${taskId}:sub:${subtaskId}`),
              maxSteps: Number.isInteger(config.maxSteps) && config.maxSteps > 0 ? config.maxSteps : parentMaxSteps,
              ...(config.signal ? { signal: config.signal } : {}),
            },
          });
        },
      });
      const result = await api.runTask(orchestratedTask, {
        config: { host: 'kernel-protocol-loopback', traceId: `trace_${taskId}`, maxSteps: parentMaxSteps },
        events: { emit() {} },
      });
      const failedSubtask = Array.isArray(result.subtasks)
        ? result.subtasks.find((item) => item && (item.status === 'failed' || item.status === 'max_steps'))
        : null;
      let error = result.error || null;
      if (!error && result.status === 'failed') {
        error = (failedSubtask && failedSubtask.error)
          || { code: failedSubtask && failedSubtask.status === 'max_steps' ? 'max_steps_exceeded' : 'orchestration_failed', message: 'one or more orchestration subtasks failed' };
      }
      const orchestrationSummary = result.orchestration || { mode: normalized.mode, driver: 'builtin' };
      const terminalType = result.status === 'completed' ? 'task_completed' : result.status === 'cancelled' ? 'task_cancelled' : 'task_failed';
      const lineageExtra = result.lineage ? { lineage: result.lineage } : {};
      const swarmExtra = result.swarm ? { swarm: result.swarm } : {};
      const terminalData = terminalType === 'task_completed'
        ? { output: result.output, steps: result.steps, usage: result.usage, orchestration: orchestrationSummary, subtasks: result.subtasks, traceTree: result.traceTree, conflicts: result.conflicts, evidence: result.evidence, ...lineageExtra, ...swarmExtra }
        : terminalType === 'task_cancelled'
          ? { reason: 'aborted', usage: result.usage, orchestration: orchestrationSummary, ...lineageExtra, ...swarmExtra }
          : { phase: 'orchestration', error, steps: result.steps, usage: result.usage, orchestration: orchestrationSummary, subtasks: result.subtasks, traceTree: result.traceTree, conflicts: result.conflicts, evidence: result.evidence, ...lineageExtra, ...swarmExtra };
      emitEvent(taskId, terminalType, terminalData);
      observedTypes.push(terminalType);
      const finalResult = {
        taskId,
        status: result.status,
        output: result.output,
        error,
        steps: result.steps,
        usage: result.usage,
        traceTypes: observedTypes.slice(),
        artifacts: result.artifacts || [],
        subtasks: result.subtasks,
        traceTree: result.traceTree,
        conflicts: result.conflicts,
        evidence: result.evidence,
        orchestration: orchestrationSummary,
        ...(result.lineage ? { lineage: result.lineage } : {}),
        ...(result.swarm ? { swarm: result.swarm } : {}),
        ...(previous ? { resumedFrom: previous.id } : {}),
      };
      upsertTaskRecord(taskId, {
        goal: task.goal,
        status: finalResult.status,
        output: finalResult.output,
        error: finalResult.error,
        steps: finalResult.steps,
        usage: finalResult.usage,
        orchestration: orchestrationSummary,
        resumedFrom: previous ? previous.id : null,
      });
      observability.taskFinished({
        taskId,
        traceId,
        status: finalResult.status,
        steps: finalResult.steps,
        usage: finalResult.usage,
        ...(finalResult.error && finalResult.error.code ? { errorCode: String(finalResult.error.code) } : {}),
        ...(previous ? { resumedFrom: previous.id } : {}),
      });
      return finalResult;
    }
    const result = await kernel.runtime.runAgentTask({
      task,
      modelProvider: modelProviderInstance,
      toolRegistry: createLoopbackToolRegistry(taskId, grantedPermissions),
      policy: createLoopbackPolicy(grantedPermissions),
      events,
      config: {
        host: 'kernel-protocol-loopback',
        traceId: `trace_${taskId}`,
        maxSteps: Number.isInteger(context && context.maxSteps) ? context.maxSteps : 4,
      },
    });
    const finalResult = {
      taskId,
      status: result.status,
      output: result.output,
      error: result.error,
      steps: result.steps,
      usage: result.usage,
      traceTypes: (result.trace || []).map((item) => item.type),
      artifacts: result.artifacts || [],
      ...(previous ? { resumedFrom: previous.id } : {}),
    };
    upsertTaskRecord(taskId, {
      goal: task.goal,
      status: finalResult.status,
      output: finalResult.output,
      error: finalResult.error,
      steps: finalResult.steps,
      usage: finalResult.usage,
      resumedFrom: previous ? previous.id : null,
    });
    observability.taskFinished({
      taskId,
      traceId,
      status: finalResult.status,
      steps: finalResult.steps,
      usage: finalResult.usage,
      ...(finalResult.error && finalResult.error.code ? { errorCode: String(finalResult.error.code) } : {}),
      ...(previous ? { resumedFrom: previous.id } : {}),
    });
    return finalResult;
  } catch (error) {
    const message = sanitizeSensitive(error && error.message ? error.message : String(error));
    const code = error && error.code ? String(error.code) : 'task_failed';
    emitEvent(taskId, 'task_failed', { phase: orchestration !== undefined ? 'orchestration' : 'internal', error: { code, message } });
    observedTypes.push('task_failed');
    const failed = {
      taskId,
      status: 'failed',
      output: null,
      error: { code, message },
      steps: 0,
      usage: null,
      traceTypes: observedTypes.slice(),
      artifacts: [],
      ...(previous ? { resumedFrom: previous.id } : {}),
    };
    upsertTaskRecord(taskId, { goal: task.goal, status: 'failed', output: null, error: failed.error, resumedFrom: previous ? previous.id : null });
    observability.taskFinished({ taskId, traceId, status: 'failed', steps: 0, usage: null, errorCode: code });
    return failed;
  }
}

async function handleRunTask({ task, context = {}, orchestration }) {
  const taskId = String(task.id || `task_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`);
  if (eventLogs.has(taskId) || stateData.tasks.some((item) => item && item.id === taskId)) {
    const error = new Error(`Task id already exists: ${taskId}`);
    error.code = 'task_already_exists';
    throw error;
  }
  let previous = null;
  if (context.resumeTaskId) {
    previous = stateData.tasks.find((item) => item && item.id === String(context.resumeTaskId)) || null;
    if (!previous) {
      const error = new Error(`Resume task not found: ${String(context.resumeTaskId)}`);
      error.code = 'resume_task_not_found';
      throw error;
    }
  }
  const effectiveTask = previous
    ? { ...task, id: taskId, goal: `${task.goal}\n[resume:${previous.id}:${previous.output == null ? '' : previous.output}]` }
    : { ...task, id: taskId };
  eventLogs.set(taskId, []);
  const sessionId = String(task.conversationId || taskId);
  if (!stateData.sessions.some((item) => item && item.id === sessionId)) {
    stateData.sessions.push({ id: sessionId, taskId, updatedAt: new Date().toISOString() });
  }
  upsertTaskRecord(taskId, { goal: effectiveTask.goal, status: 'running', output: null, error: null, resumedFrom: previous ? previous.id : null });
  const runPromise = executeTask({ taskId, task: effectiveTask, context, previous, ...(orchestration !== undefined ? { orchestration } : {}) });
  if (context.async === true) {
    void runPromise.catch(() => {});
    return { protocolVersion: 1, taskId, status: 'accepted' };
  }
  return runPromise;
}

function startHaLeaseRenewal() {
  if (!haStore) return;
  if (haLeaseTimer) clearInterval(haLeaseTimer);
  const intervalMs = Math.max(10, Math.floor(haLeaseTtlMs / 3));
  haLeaseTimer = setInterval(() => {
    if (haRole !== 'active' || !haLease) return;
    try {
      const renewed = haStore.renewLease(haLease);
      if (renewed.ok) {
        haLease = renewed.lease;
        return;
      }
      markFenced();
    } catch {
      markFenced();
    }
  }, intervalMs);
  if (typeof haLeaseTimer.unref === 'function') haLeaseTimer.unref();
}

function recoverHaInterruptedTasks() {
  if (!haStore) return 0;
  let recovered = 0;
  for (const record of [...stateData.tasks]) {
    if (!record || record.status !== 'running') continue;
    const events = eventLogs.get(record.id) || [];
    const last = events.length ? events[events.length - 1] : null;
    if (last && TERMINAL_EVENT_TYPES.has(last.type)) {
      const status = last.type === 'task_completed' ? 'completed' : last.type === 'task_cancelled' ? 'cancelled' : 'failed';
      const data = last.data && typeof last.data === 'object' ? last.data : {};
      upsertTaskRecord(record.id, {
        status,
        ...(last.type === 'task_completed' ? { output: data.output === undefined ? null : data.output } : {}),
        ...(last.type === 'task_failed' ? { error: data.error && typeof data.error === 'object' ? data.error : null } : {}),
      });
    } else {
      const error = { code: 'failover_interrupted', message: 'task interrupted by active-passive failover' };
      emitEvent(record.id, 'task_failed', { phase: 'ha_failover', error });
      upsertTaskRecord(record.id, { status: 'failed', output: null, error });
    }
    for (const call of haToolCalls) {
      if (call && call.taskId === record.id && call.status === 'pending') {
        call.status = 'interrupted';
        call.resolvedAt = new Date().toISOString();
      }
    }
    recovered += 1;
  }
  if (recovered > 0) persist();
  return recovered;
}

function promoteHaStandby() {
  if (!haStore || haRole !== 'standby') return false;
  const current = haStore.readLease();
  const nowMs = Date.now();
  if (current && current.expiresAt > nowMs) return false;
  let acquired;
  try { acquired = haStore.tryAcquireLease(); } catch { return false; }
  if (!acquired.ok) return false;
  haLease = acquired.lease;
  haRole = 'active';
  haFenced = false;
  loadState();
  recoverHaInterruptedTasks();
  startHaLeaseRenewal();
  console.log(JSON.stringify({ event: 'promoted', instanceId: haInstanceId, epoch: haLease.epoch, fencingToken: haLease.fencingToken }));
  return true;
}

function startHaStandbyWatch() {
  if (!haStore) return;
  if (haPromoteTimer) clearInterval(haPromoteTimer);
  haPromoteTimer = setInterval(() => { promoteHaStandby(); }, haPromotePollMs);
  if (typeof haPromoteTimer.unref === 'function') haPromoteTimer.unref();
}

function initializeHa() {
  if (!haStore) {
    loadState();
    return;
  }
  if (haRoleArg === 'primary') {
    let acquired;
    try { acquired = haStore.tryAcquireLease(); } catch (error) {
      console.error('[protocol-server] HA lease acquisition failed:', error && error.code ? error.code : 'unknown');
      process.exit(1);
    }
    if (!acquired.ok) {
      console.error('[protocol-server] HA lease held by another active instance');
      process.exit(1);
    }
    haLease = acquired.lease;
    haRole = 'active';
    haFenced = false;
    loadState();
    recoverHaInterruptedTasks();
    startHaLeaseRenewal();
    return;
  }
  haRole = 'standby';
  haFenced = false;
  loadState();
  startHaStandbyWatch();
}

initializeHa();

const stateStore = {
  getData: () => stateData,
  replace: async (data) => {
    stateData = kernel.state.normalizeStateData(data);
    persist();
  },
};

const baseServer = kernel.sdk.createKernelServer({
  kernel,
  runTask: handleRunTask,
  stateStore,
  features: ['protocol_auth', 'task_events', 'tool_call_callbacks', 'state_persistence', 'reconnect', 'healthz', 'sse_heartbeat', 'tool_callback_policy', 'tool_callback_idempotency', TASK_ORCHESTRATION_FEATURE, ...(haStore ? [HA_FEATURE] : [])],
});

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function isLoopbackPeer(req) {
  const address = String(req && req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : '');
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function isAuthorized(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return false;
  const supplied = header.slice(7);
  return Boolean(supplied) && safeEqual(supplied, token);
}

function writeJson(res, statusCode, payload) {
  if (res.headersSent) { try { res.end(); } catch { /* closed */ } return; }
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function unauthorized(res) {
  writeJson(res, 401, { protocolVersion: 1, requestId: '', ok: false, error: { code: 'unauthorized', message: 'Missing or invalid bearer token' } });
}

function haNotLeader(res) {
  const code = haRole === 'fenced' || haFenced ? 'fenced_out' : 'not_leader';
  const message = code === 'fenced_out'
    ? 'HA instance fenced out: active lease lost'
    : 'HA standby instance is not the active writer';
  return writeJson(res, 503, { protocolVersion: 1, ok: false, error: { code, message } });
}

function readJsonBody(req, limitBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        const error = new Error('request body too large');
        error.code = 'body_too_large';
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        const error = new Error('invalid JSON request body');
        error.code = 'invalid_json';
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${host}`);
    if (url.pathname === '/healthz' && req.method === 'GET') {
      if (!isLoopbackPeer(req) && !isAuthorized(req)) return unauthorized(res);
      let stateFileOk = true;
      try {
        if (fs.existsSync(stateFile)) fs.accessSync(stateFile, fs.constants.R_OK | fs.constants.W_OK);
        else fs.accessSync(path.dirname(stateFile), fs.constants.W_OK);
      } catch { stateFileOk = false; }
      const haHealthy = !haStore || haRole === 'active';
      const healthy = stateFileOk && haHealthy;
      const status = !stateFileOk ? 'degraded' : !haHealthy ? (haRole === 'fenced' || haFenced ? 'fenced' : 'standby') : 'ok';
      return writeJson(res, healthy ? 200 : 503, {
        protocolVersion: 1,
        ok: healthy,
        status,
        service: 'petri-kernel-protocol',
        uptimeSec: Math.floor(process.uptime()),
        stateFileOk,
        provider: { type: providerMeta.type, model: providerMeta.model },
        auth: 'bearer',
        heartbeatMs: sseHeartbeatMs,
        ...(haStore ? {
          ha: {
            enabled: true,
            role: haRole,
            instanceId: haInstanceId,
            leaseTtlMs: haLeaseTtlMs,
            lease: haLease ? {
              epoch: haLease.epoch,
              fencingToken: haLease.fencingToken,
              acquiredAt: new Date(haLease.acquiredAt).toISOString(),
              renewedAt: new Date(haLease.renewedAt).toISOString(),
              expiresAt: new Date(haLease.expiresAt).toISOString(),
            } : null,
          },
        } : {}),
        observability: observability.healthSummary(),
      });
    }
    if (url.pathname === '/protocol/v1/rpc' && req.method === 'POST') {
      if (!isAuthorized(req)) return unauthorized(res);
      if (haStore && haRole !== 'active') return haNotLeader(res);
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        return writeJson(res, 400, { protocolVersion: 1, requestId: '', ok: false, error: { code: error.code || 'invalid_json', message: error.message } });
      }
      const response = await baseServer.handle(body);
      return writeJson(res, 200, response);
    }
    if (url.pathname === '/protocol/v1/events' && req.method === 'GET') {
      if (!isAuthorized(req)) return unauthorized(res);
      if (haStore && haRole !== 'active') return haNotLeader(res);
      const taskId = String(url.searchParams.get('taskId') || '');
      if (!taskId) return writeJson(res, 400, { protocolVersion: 1, ok: false, error: { code: 'invalid_task_id', message: 'taskId required' } });
      const events = eventLogs.get(taskId);
      if (!events) return writeJson(res, 404, { protocolVersion: 1, taskId, ok: false, error: { code: 'task_not_found', message: `Unknown task: ${taskId}` } });
      const cursorRaw = url.searchParams.get('after') ?? req.headers['last-event-id'] ?? '0';
      const after = Number.parseInt(String(cursorRaw), 10);
      if (!Number.isInteger(after) || after < 0) {
        return writeJson(res, 400, { protocolVersion: 1, taskId, ok: false, error: { code: 'invalid_event_cursor', message: 'after must be a non-negative integer' } });
      }
      const maxSeq = events.length ? events[events.length - 1].seq : 0;
      if (after > maxSeq) {
        return writeJson(res, 410, { protocolVersion: 1, taskId, ok: false, error: { code: 'events_unavailable', message: `Event replay unavailable after seq ${after} (max ${maxSeq})` } });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const traceId = traceIdForTask(taskId);
      observability.sseConnected({ taskId, traceId, afterSeq: after });
      const sub = { res, lastSentSeq: after, closed: false };
      let ended = false;
      for (const event of events) {
        if (event.seq <= after) continue;
        writeSseEvent(res, event);
        sub.lastSentSeq = event.seq;
        if (TERMINAL_EVENT_TYPES.has(event.type)) {
          ended = true;
          break;
        }
      }
      if (ended || (events.length > 0 && TERMINAL_EVENT_TYPES.has(events[events.length - 1].type) && sub.lastSentSeq >= maxSeq)) {
        if (!sub.closed) {
          sub.closed = true;
          observability.sseClosed({ taskId, traceId, afterSeq: sub.lastSentSeq });
        }
        res.end();
        return;
      }
      let subs = subscribers.get(taskId);
      if (!subs) {
        subs = new Set();
        subscribers.set(taskId, subs);
      }
      subs.add(sub);
      startSubscriberHeartbeat(sub);
      req.on('close', () => {
        stopSubscriberHeartbeat(sub);
        if (!sub.closed) {
          sub.closed = true;
          observability.sseDisconnected({ taskId, traceId, afterSeq: sub.lastSentSeq });
        }
        const current = subscribers.get(taskId);
        if (!current) return;
        current.delete(sub);
        if (current.size === 0) subscribers.delete(taskId);
      });
      return;
    }
    if (url.pathname === '/protocol/v1/tool-result' && req.method === 'POST') {
      if (!isAuthorized(req)) return unauthorized(res);
      if (haStore && haRole !== 'active') return haNotLeader(res);
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        return writeJson(res, 400, { protocolVersion: 1, ok: false, error: { code: error.code || 'invalid_json', message: error.message } });
      }
      const callId = String(body && body.callId ? body.callId : '');
      const taskId = body && body.taskId ? String(body.taskId) : '';
      const idempotencyKey = body && body.idempotencyKey ? String(body.idempotencyKey) : '';
      const pending = pendingToolCalls.get(callId);
      if (!pending) {
        const completed = completedToolCalls.get(callId);
        if (completed) {
          if (taskId && completed.taskId !== taskId) {
            return writeJson(res, 409, { protocolVersion: 1, ok: false, error: { code: 'tool_call_task_mismatch', message: 'tool result taskId mismatch' } });
          }
          if (idempotencyKey && completed.idempotencyKey !== idempotencyKey) {
            return writeJson(res, 409, { protocolVersion: 1, ok: false, error: { code: 'tool_call_idempotency_mismatch', message: 'tool result idempotencyKey mismatch' } });
          }
          return writeJson(res, 200, { protocolVersion: 1, ok: true, result: { accepted: true, duplicate: true, callId } });
        }
        const persisted = findHaToolCall(callId);
        if (persisted) {
          if (taskId && persisted.taskId !== taskId) {
            return writeJson(res, 409, { protocolVersion: 1, ok: false, error: { code: 'tool_call_task_mismatch', message: 'tool result taskId mismatch' } });
          }
          if (idempotencyKey && persisted.idempotencyKey !== idempotencyKey) {
            return writeJson(res, 409, { protocolVersion: 1, ok: false, error: { code: 'tool_call_idempotency_mismatch', message: 'tool result idempotencyKey mismatch' } });
          }
          const wasPending = persisted.status === 'pending';
          const wasInterrupted = persisted.status === 'interrupted';
          if (wasPending) {
            patchHaToolCall(callId, { status: 'interrupted', failureCode: 'callback_without_active_task', resolvedAt: new Date().toISOString() });
            persist();
          }
          completedToolCalls.set(callId, { taskId: persisted.taskId, idempotencyKey: persisted.idempotencyKey });
          return writeJson(res, 200, { protocolVersion: 1, ok: true, result: { accepted: true, duplicate: true, callId, ...(wasPending || wasInterrupted ? { interrupted: true } : {}) } });
        }
        return writeJson(res, 404, { protocolVersion: 1, ok: false, error: { code: 'tool_call_not_found', message: `Unknown or expired tool call: ${callId}` } });
      }
      if (taskId && pending.taskId !== taskId) {
        return writeJson(res, 409, { protocolVersion: 1, ok: false, error: { code: 'tool_call_task_mismatch', message: 'tool result taskId mismatch' } });
      }
      if (idempotencyKey && pending.idempotencyKey !== idempotencyKey) {
        return writeJson(res, 409, { protocolVersion: 1, ok: false, error: { code: 'tool_call_idempotency_mismatch', message: 'tool result idempotencyKey mismatch' } });
      }
      const toolResult = body && body.result && typeof body.result === 'object' ? body.result : { ok: false, error: 'invalid_tool_result' };
      if (haStore) {
        patchHaToolCall(callId, {
          status: toolResult.ok === true ? 'completed' : 'failed',
          resultOk: toolResult.ok === true,
          resolvedAt: new Date().toISOString(),
        });
        persist();
      }
      pending.resolve(toolResult);
      return writeJson(res, 200, { protocolVersion: 1, ok: true, result: { accepted: true, callId } });
    }
    return writeJson(res, 404, { protocolVersion: 1, ok: false, error: { code: 'not_found', message: 'Unknown endpoint' } });
  } catch (error) {
    const code = error && error.code ? String(error.code) : 'internal_error';
    const status = ['not_leader', 'fenced_out', 'state_volume_locked'].includes(code) ? 503 : 500;
    writeJson(res, status, { protocolVersion: 1, ok: false, error: { code, message: sanitizeSensitive(error && error.message ? error.message : 'internal error') } });
  }
});

const sockets = new Set();
server.on('connection', (socket) => {
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
});

function shutdown() {
  if (haLeaseTimer) { clearInterval(haLeaseTimer); haLeaseTimer = null; }
  if (haPromoteTimer) { clearInterval(haPromoteTimer); haPromoteTimer = null; }
  if (haStore && haRole === 'active' && haLease) {
    try { haStore.releaseLease(haLease); } catch { /* best effort */ }
  }
  for (const subs of subscribers.values()) {
    for (const sub of subs) {
      stopSubscriberHeartbeat(sub);
      try { sub.res.end(); } catch { /* closed */ }
    }
  }
  subscribers.clear();
  for (const socket of sockets) {
    try { socket.destroy(); } catch { /* closed */ }
  }
  server.close(() => process.exit(0));
  const timer = setTimeout(() => process.exit(0), 500);
  if (typeof timer.unref === 'function') timer.unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.on('error', (error) => {
  console.error('[protocol-server] server error:', error.message);
  process.exit(1);
});

server.listen(port, host, () => {
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  console.log(JSON.stringify({
    event: 'listening',
    host,
    port: actualPort,
    protocolVersion: 1,
    auth: 'bearer',
    provider: providerMeta.type,
    model: providerMeta.model,
    heartbeatMs: sseHeartbeatMs,
    toolTimeoutMs,
    stateFile,
    ...(haStore ? {
      ha: {
        enabled: true,
        role: haRole,
        instanceId: haInstanceId,
        leaseTtlMs: haLeaseTtlMs,
        epoch: haLease ? haLease.epoch : null,
        fencingToken: haLease ? haLease.fencingToken : null,
      },
    } : {}),
  }));
});
