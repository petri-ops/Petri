'use strict';

/**
 * petri-server 宿主 tool_call 回调注册表（对齐 protocol server 目录单源）。
 *
 * 对齐范围：echo + 只读 workspace 工具（workspace_list/find/search/read）。
 * 每个回调遵循 D9：权限复核（capability）、幂等键缓存、超时/取消、
 * 结构化错误；真实 workspace 工具经 petri-server executeToolCall 在固定
 * accessMode=read 下执行（写入/执行类不在目录内，策略拒绝且无回调）。
 */

const { PROTOCOL_TOOL_NAMES, getProtocolToolCatalogEntry } = require('../../shared-backend/kernel-protocol-tools.js');
const { LOCAL_USER } = require('../auth');

const CONTROL_TIMEOUT = Object.freeze({ __hostToolControl: 'timeout' });
const CONTROL_ABORT = Object.freeze({ __hostToolControl: 'abort' });
const ERROR_CODE_MAP = new Map([
  ['ENOENT', { error: 'file_not_found', message: '文件或目录不存在' }],
  ['ENOTDIR', { error: 'not_a_file', message: '路径不是文件' }],
  ['EISDIR', { error: 'not_a_file', message: '目标不是文件' }],
  ['EACCES', { error: 'permission_denied', message: '无权访问目标' }],
  ['EPERM', { error: 'permission_denied', message: '无权访问目标' }],
]);

function mapToolError(rawError, rawMessage) {
  const mapped = ERROR_CODE_MAP.get(String(rawError || ''));
  if (mapped) return mapped;
  return {
    error: String(rawError || 'tool_failed'),
    message: rawMessage === undefined || rawMessage === null ? undefined : String(rawMessage),
  };
}

function structuredFailure(error, fallback = 'tool_failed') {
  const isAbort = Boolean(error) && (error.name === 'AbortError' || error.code === 'tool_cancelled' || /tool_cancel_requested/.test(String(error.message || '')));
  const rawCode = isAbort ? 'tool_cancelled' : (error && error.code ? String(error.code) : fallback);
  const mapped = mapToolError(rawCode, error && error.message);
  return { ok: false, error: mapped.error, ...(mapped.message ? { message: mapped.message } : {}) };
}

function createHostToolRegistry(options = {}) {
  const executeToolCallImpl = typeof options.executeToolCall === 'function' ? options.executeToolCall : null;
  const idempotencyCache = options.idempotencyCache instanceof Map ? options.idempotencyCache : new Map();
  const idempotencyTtlMs = Number.isInteger(options.idempotencyTtlMs) && options.idempotencyTtlMs > 0 ? options.idempotencyTtlMs : 10 * 60 * 1000;
  const maxCacheEntries = Number.isInteger(options.maxCacheEntries) && options.maxCacheEntries > 0 ? options.maxCacheEntries : 256;
  const extraTools = options.extraTools && typeof options.extraTools === 'object' ? options.extraTools : {};

  function cacheKeyFor(meta) {
    if (!meta || !meta.taskId || !meta.idempotencyKey) return '';
    return `${String(meta.taskId)}:${String(meta.idempotencyKey)}`;
  }

  function cacheResult(key, result) {
    if (!key || !result || result.error === 'tool_timeout' || result.error === 'tool_cancelled' || result.error === 'tool_permission_denied') return;
    const existing = idempotencyCache.get(key);
    if (existing) idempotencyCache.delete(key);
    idempotencyCache.set(key, { expiresAt: Date.now() + idempotencyTtlMs, result });
    while (idempotencyCache.size > maxCacheEntries) {
      const oldest = idempotencyCache.keys().next().value;
      if (oldest === undefined) break;
      idempotencyCache.delete(oldest);
    }
  }

  async function executeWorkspaceTool(name, args, meta, hostContext, effectiveSignal) {
    const projectId = String((hostContext && hostContext.projectId) || '').trim();
    if (!projectId) {
      return { ok: false, error: 'project_required', message: '该工具需要 context.projectId 绑定有效项目工作区' };
    }
    const executeToolCall = executeToolCallImpl || require('../agent-tools/tool-execution').executeToolCall;
    const ctx = {
      projectId,
      userId: (hostContext && hostContext.userId) || LOCAL_USER.id,
      accessMode: 'read',
      taskId: (meta && meta.taskId) || (hostContext && hostContext.taskId) || null,
      conversationId: (hostContext && hostContext.conversationId) || null,
      traceId: (meta && meta.callId) || null,
      toolCancelSignal: effectiveSignal || null,
    };
    const envelope = await executeToolCall(name, args, ctx, {
      traceId: (meta && meta.idempotencyKey) || undefined,
      callId: (meta && meta.callId) || undefined,
    });
    const data = envelope && envelope.data && typeof envelope.data === 'object' && !Array.isArray(envelope.data)
      ? envelope.data
      : {};
    const ok = Boolean(envelope) && envelope.status === 'success' && data.ok !== false;
    if (ok) return { ok: true, data };
    const mapped = mapToolError(data.error || (envelope && envelope.terminationReason) || 'tool_failed', data.message);
    return {
      ok: false,
      error: mapped.error,
      ...(mapped.message ? { message: mapped.message } : {}),
      data: {
        ...data,
        error: mapped.error,
        ...(mapped.message ? { message: mapped.message } : {}),
      },
    };
  }

  function wrapHandler(name, entry, handler) {
    const capability = String((entry && entry.capability) || 'read');
    return async function hostToolCallback(args = {}, meta = {}, hostContext = {}) {
      const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
      const safeMeta = meta && typeof meta === 'object' ? meta : {};
      const permissionInfo = safeMeta.permissions && typeof safeMeta.permissions === 'object' ? safeMeta.permissions : null;
      if (permissionInfo && Array.isArray(permissionInfo.granted)) {
        const granted = permissionInfo.granted.map(String);
        if (!granted.includes(capability) && !granted.includes('*')) {
          return { ok: false, error: 'tool_permission_denied', message: `宿主权限不足：需要 ${capability}` };
        }
      }
      const externalSignal = safeMeta.signal && typeof safeMeta.signal.addEventListener === 'function' ? safeMeta.signal : null;
      if (externalSignal && externalSignal.aborted) {
        return { ok: false, error: 'tool_cancelled', message: '工具调用已取消' };
      }
      const key = cacheKeyFor(safeMeta);
      if (key) {
        const cached = idempotencyCache.get(key);
        if (cached && cached.expiresAt > Date.now()) return cached.result;
        if (cached) idempotencyCache.delete(key);
      }

      const timeoutMs = Number.isInteger(safeMeta.timeoutMs) && safeMeta.timeoutMs > 0 ? safeMeta.timeoutMs : null;
      const timeoutController = new AbortController();
      const effectiveSignal = externalSignal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([externalSignal, timeoutController.signal])
        : (externalSignal || timeoutController.signal);
      let timer = null;
      let abortListener = null;
      try {
        const execPromise = Promise.resolve()
          .then(() => handler(safeArgs, { ...safeMeta, signal: effectiveSignal }, hostContext))
          .then((result) => (result && typeof result === 'object' ? result : { ok: false, error: 'invalid_tool_result' }))
          .catch((error) => structuredFailure(error));
        const race = [execPromise];
        if (timeoutMs) {
          race.push(new Promise((resolve) => {
            timer = setTimeout(() => {
              timeoutController.abort();
              resolve(CONTROL_TIMEOUT);
            }, timeoutMs);
            if (typeof timer.unref === 'function') timer.unref();
          }));
        }
        if (externalSignal) {
          race.push(new Promise((resolve) => {
            abortListener = () => {
              timeoutController.abort();
              resolve(CONTROL_ABORT);
            };
            externalSignal.addEventListener('abort', abortListener, { once: true });
          }));
        }
        let result = await Promise.race(race);
        if (result === CONTROL_TIMEOUT) {
          result = { ok: false, error: 'tool_timeout', message: `工具回调超时（${timeoutMs}ms）` };
        } else if (result === CONTROL_ABORT) {
          result = { ok: false, error: 'tool_cancelled', message: '工具调用已取消' };
        }
        cacheResult(key, result);
        return result;
      } finally {
        if (timer) clearTimeout(timer);
        if (externalSignal && abortListener) externalSignal.removeEventListener('abort', abortListener);
      }
    };
  }

  const tools = new Map();
  const catalogNames = new Set(PROTOCOL_TOOL_NAMES);
  for (const name of catalogNames) {
    const entry = getProtocolToolCatalogEntry(name);
    if (!entry) continue;
    if (name === 'echo') {
      tools.set(name, wrapHandler(name, entry, async (args) => ({
        ok: true,
        data: { echoed: String(args && args.text !== undefined ? args.text : '') },
      })));
      continue;
    }
    tools.set(name, wrapHandler(name, entry, async (args, meta, hostContext) => (
      executeWorkspaceTool(name, args, meta, hostContext, meta && meta.signal)
    )));
  }
  for (const [name, handler] of Object.entries(extraTools)) {
    if (typeof name === 'string' && name && typeof handler === 'function') {
      tools.set(name, wrapHandler(name, { capability: 'read' }, handler));
    }
  }
  return tools;
}

module.exports = { createHostToolRegistry };
