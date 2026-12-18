'use strict';

/**
 * TOOL-2 执行类工具宿主辅助：参数/敏感段前置校验、命令/结果脱敏、host-runtime.toolJobs 记录同步。
 */

const { redactSensitiveText } = require('../../host/packages/kernel/lib/redaction.js');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const EXEC_TOOL_NAMES = new Set(['workspace_exec', 'workspace_exec_background', 'process_status', 'process_stop']);
const EXEC_SENSITIVE_SEGMENTS = Object.freeze([
  '.git', '.ssh', '.env', '.env.local', '.env.production', '.petri-secrets',
  '.netrc', '.npmrc', 'credentials', 'id_rsa', 'id_ed25519', 'keychain',
]);

function sanitizeExecString(value) {
  const text = redactSensitiveText(String(value == null ? '' : value));
  return text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
}

function sanitizeExecValue(value, depth = 0, seen = new WeakSet()) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return sanitizeExecString(value);
  if (typeof value !== 'object') return sanitizeExecString(value);
  if (depth >= 6) return '[truncated]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => sanitizeExecValue(item, depth + 1, seen));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeExecValue(item, depth + 1, seen)]));
  } finally {
    seen.delete(value);
  }
}

function commandSensitiveSegment(command) {
  const text = String(command || '');
  for (const segment of EXEC_SENSITIVE_SEGMENTS) {
    const escaped = segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[\\s"'=;:,&|(<>/\\\\])${escaped}($|[\\s"'/\\\\;:,&|)<>])`, 'i');
    if (re.test(text)) return segment;
  }
  return null;
}

function validateExecToolArgs(name, args) {
  if (name === 'workspace_exec' || name === 'workspace_exec_background') {
    if (typeof args.command !== 'string' || !args.command.trim()) {
      return { error: 'invalid_arguments', message: 'command is required' };
    }
    if (args.command.includes('\0')) return { error: 'invalid_arguments', message: 'command must not contain NUL' };
    if (args.cwd !== undefined && args.cwd !== null && typeof args.cwd !== 'string') {
      return { error: 'invalid_arguments', message: 'cwd must be a string' };
    }
    if (typeof args.cwd === 'string' && args.cwd.trim() && args.cwd.trim() !== '.') {
      const rawCwd = args.cwd.trim().replace(/\\/g, '/');
      if (rawCwd.startsWith('/') || /^[A-Za-z]:/.test(rawCwd)) {
        return { error: 'absolute_path_not_allowed', message: 'cwd 只接受项目工作区相对路径' };
      }
      const segments = rawCwd.split('/').filter(Boolean);
      if (segments.includes('..')) return { error: 'path_escape', message: 'cwd 逃逸出当前项目工作区' };
      if (segments.some((segment) => EXEC_SENSITIVE_SEGMENTS.includes(segment.toLowerCase()))) {
        return { error: 'sensitive_path', message: 'cwd 属于敏感目录，默认禁止' };
      }
    }
    if (args.shell !== undefined && !['auto', 'posix', 'powershell', 'cmd'].includes(String(args.shell))) {
      return { error: 'invalid_arguments', message: 'shell must be one of auto/posix/powershell/cmd' };
    }
    const escaped = /(^|[\s"'=:;,&|(<>/\\])\.\.(\/|\\|$)/.test(args.command);
    if (escaped) return { error: 'path_escape', message: '命令包含路径逃逸片段（..），默认禁止' };
    const sensitive = commandSensitiveSegment(args.command);
    if (sensitive) return { error: 'sensitive_path', message: `命令引用了敏感路径段 ${sensitive}，默认禁止` };
    return null;
  }
  if (name === 'process_status') {
    if (args.processId !== undefined && args.processId !== null && typeof args.processId !== 'string') {
      return { error: 'invalid_arguments', message: 'processId must be a string' };
    }
    if (args.logTailBytes !== undefined && (!Number.isFinite(Number(args.logTailBytes)) || Number(args.logTailBytes) <= 0)) {
      return { error: 'invalid_arguments', message: 'logTailBytes must be a positive integer' };
    }
    return null;
  }
  if (name === 'process_stop') {
    if (typeof args.processId !== 'string' || !args.processId.trim()) {
      return { error: 'invalid_arguments', message: 'processId is required' };
    }
    return null;
  }
  return null;
}

function mapJobStatusFromProcess(view) {
  if (!view || typeof view !== 'object') return 'running';
  if (view.status === 'running' || view.status === 'stopping') return 'running';
  if (view.status === 'completed' || view.status === 'exited') return view.exitCode === 0 || view.exitCode === null ? 'completed' : 'failed';
  if (view.status === 'cancelled' || view.status === 'stopped') return 'cancelled';
  if (view.status === 'timed_out') return 'timed_out';
  return 'failed';
}

async function upsertToolJob(store, record) {
  if (!store || typeof store.upsert !== 'function') return;
  try { await store.upsert(record); } catch { /* tool job persistence is best-effort */ }
}

async function recordBackgroundJobStart(store, meta, name, args) {
  if (name !== 'workspace_exec_background') return null;
  const taskId = meta && meta.taskId ? String(meta.taskId) : '';
  const callId = meta && meta.callId ? String(meta.callId) : '';
  if (!taskId || !callId) return null;
  const startedAt = new Date().toISOString();
  const metadata = { cwd: typeof args.cwd === 'string' && args.cwd ? args.cwd : '.', command: sanitizeExecString(args.command) };
  await upsertToolJob(store, { taskId, callId, tool: name, status: 'running', pid: null, startedAt, metadata });
  return { taskId, callId, metadata, startedAt };
}

async function syncMatchedBackgroundJobs(store, taskId, views, fallbackCallId, fallbackTool) {
  if (!store || typeof store.listByTask !== 'function' || !taskId) return;
  let jobs = [];
  try { jobs = await store.listByTask(taskId); } catch { return; }
  const byProcessId = new Map();
  for (const job of Array.isArray(jobs) ? jobs : []) {
    const processId = job && job.metadata && job.metadata.processId;
    if (processId) byProcessId.set(String(processId), job);
  }
  for (const view of Array.isArray(views) ? views : []) {
    if (!view || !view.processId) continue;
    const existing = byProcessId.get(String(view.processId));
    const status = mapJobStatusFromProcess(view);
    const finishedAt = status === 'running' ? null : (view.finishedAt || new Date().toISOString());
    const error = status === 'failed'
      ? { code: view.status === 'orphaned' ? 'orphaned_process' : 'process_failed', message: `process ${view.status || 'failed'}` }
      : null;
    const base = existing || (fallbackCallId ? {
      taskId,
      callId: fallbackCallId,
      tool: fallbackTool || 'workspace_exec_background',
      startedAt: view.startedAtIso || new Date().toISOString(),
    } : null);
    if (!base) continue;
    const metadata = {
      ...(isPlainObject(base.metadata) ? base.metadata : {}),
      processId: String(view.processId),
      ...(view.logPath ? { logPath: view.logPath } : {}),
      ...(typeof view.command === 'string' ? { command: sanitizeExecString(view.command) } : {}),
      ...(typeof view.cwd === 'string' ? { cwd: view.cwd } : {}),
    };
    await upsertToolJob(store, {
      taskId,
      callId: base.callId,
      tool: base.tool || fallbackTool || 'workspace_exec_background',
      status,
      pid: Number.isInteger(view.pid) ? view.pid : base.pid,
      startedAt: base.startedAt || view.startedAtIso || new Date().toISOString(),
      finishedAt,
      error,
      metadata,
    });
  }
}


module.exports = {
  EXEC_TOOL_NAMES,
  sanitizeExecValue,
  validateExecToolArgs,
  mapJobStatusFromProcess,
  upsertToolJob,
  recordBackgroundJobStart,
  syncMatchedBackgroundJobs,
};
