'use strict';

/**
 * petri-server 宿主 tool_call 回调注册表（对齐 protocol server 目录单源）。
 *
 * 目录范围：echo + 只读 workspace_list/find/search/read + 经本地审批的 workspace_write。
 * 每个回调遵循 D9 + host-sdk 草案：
 * - 权限上限复核（capability：read/write/exec）；
 * - host-policy 最终门：只读自动 allow；写/执行默认 approval（PETRI_KERNEL_PROTOCOL_TOOL_POLICY=deny 可关闭）；
 * - 需要审批时经本地审批通道请求/等待（持久化 + 指纹 + 一次性消费）；
 * - 幂等缓存、超时/取消、结构化错误；真实工具经 petri-server executeToolCall 执行
 *   （只读 accessMode=read；workspace_write 经审批后 accessMode=workspace-write）。
 */

const { PROTOCOL_TOOL_NAMES, getProtocolToolCatalogEntry } = require('../../shared-backend/kernel-protocol-tools.js');
const { LOCAL_USER } = require('../auth');
const { decideHostToolPolicy } = require('./host-policy');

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
  const approvalService = options.approvalService && typeof options.approvalService.requestAndWait === 'function'
    ? options.approvalService
    : null;
  const env = options.env || process.env;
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
    if (String(result.error || '').startsWith('approval_')) return;
    const existing = idempotencyCache.get(key);
    if (existing) idempotencyCache.delete(key);
    idempotencyCache.set(key, { expiresAt: Date.now() + idempotencyTtlMs, result });
    while (idempotencyCache.size > maxCacheEntries) {
      const oldest = idempotencyCache.keys().next().value;
      if (oldest === undefined) break;
      idempotencyCache.delete(oldest);
    }
  }

  async function executeWorkspaceTool(name, args, meta, hostContext, effectiveSignal, entry) {
    const projectId = String((hostContext && hostContext.projectId) || '').trim();
    if (!projectId) {
      return { ok: false, error: 'project_required', message: '该工具需要 context.projectId 绑定有效项目工作区' };
    }
    const executeToolCall = executeToolCallImpl || require('../agent-tools/tool-execution').executeToolCall;
    const approvalInfo = meta && meta.approvalInfo && typeof meta.approvalInfo === 'object' ? meta.approvalInfo : null;
    const accessMode = entry && entry.readOnly === false ? 'workspace-write' : 'read';
    const ctx = {
      projectId,
      userId: (hostContext && hostContext.userId) || LOCAL_USER.id,
      accessMode,
      taskId: (meta && meta.taskId) || (hostContext && hostContext.taskId) || null,
      conversationId: (hostContext && hostContext.conversationId) || null,
      traceId: (meta && meta.callId) || null,
      toolCancelSignal: effectiveSignal || null,
      ...(approvalInfo && approvalInfo.fingerprint ? {
        approvedFingerprints: new Set([approvalInfo.fingerprint]),
        dynamicGuardAcks: new Set([`tool:${name}`]),
      } : {}),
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
    const policyEntry = entry && typeof entry === 'object' ? entry : { name, capability: 'read', readOnly: true, riskTier: 'R0', sideEffect: 'none' };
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
        const execPromise = (async () => {
          const decision = decideHostToolPolicy({
            entry: policyEntry,
            meta: safeMeta,
            env,
            approvalTtlMs: approvalService && Number.isInteger(approvalService.defaultTtlMs) ? approvalService.defaultTtlMs : undefined,
          });
          if (decision.decision === 'deny') {
            return {
              ok: false,
              error: decision.code || 'policy_denied',
              message: decision.reason || '策略拒绝',
              data: { policy: { decision: 'deny', code: decision.code || 'policy_denied', reason: decision.reason || null, risk: decision.risk || null } },
            };
          }
          let approvalInfo = null;
          if (decision.decision === 'approval') {
            if (!approvalService) {
              return {
                ok: false,
                error: 'approval_unavailable',
                message: '本地审批通道不可用',
                data: { policy: { decision: 'approval', reason: decision.reason, risk: decision.risk || null } },
              };
            }
            const approvalMeta = decision.approval && typeof decision.approval === 'object' ? decision.approval : {};
            const resolution = await approvalService.requestAndWait({
              taskId: safeMeta.taskId || hostContext.taskId || 'unknown-task',
              toolName: name,
              args: safeArgs,
              guardKey: approvalMeta.guardKey || `tool:${name}`,
              scope: approvalMeta.scope || 'once',
              ttlMs: approvalMeta.ttlMs,
              capability: policyEntry.capability || 'write',
              riskTier: policyEntry.riskTier || 'R2',
              sideEffect: policyEntry.sideEffect || 'workspace-write',
              context: { projectId: hostContext.projectId || null, capability: policyEntry.capability || 'write', riskTier: policyEntry.riskTier || 'R2' },
            }, { signal: effectiveSignal });
            if (!resolution || !resolution.approved) {
              const code = resolution && resolution.errorCode ? resolution.errorCode : 'approval_denied';
              const approvalMessages = new Map([
                ['approval_denied', '审批被拒绝'],
                ['approval_timeout', '审批超时'],
                ['approval_cancelled', '审批已取消'],
                ['approval_fingerprint_mismatch', '审批参数指纹不匹配'],
                ['approval_already_used', '审批已使用'],
              ]);
              return {
                ok: false,
                error: code,
                message: approvalMessages.get(code) || '审批未通过',
                data: {
                  approval: {
                    requestId: resolution && resolution.requestId ? resolution.requestId : null,
                    status: resolution && resolution.status ? resolution.status : 'denied',
                    reason: resolution && resolution.reason ? resolution.reason : null,
                  },
                },
              };
            }
            approvalInfo = {
              requestId: resolution.requestId,
              status: 'approved',
              fingerprint: resolution.effectiveFingerprint,
              scope: approvalMeta.scope || 'once',
              capability: policyEntry.capability || 'write',
              riskTier: policyEntry.riskTier || 'R2',
            };
          }
          const result = await handler(safeArgs, { ...safeMeta, signal: effectiveSignal, approvalInfo }, hostContext);
          const normalized = result && typeof result === 'object' ? result : { ok: false, error: 'invalid_tool_result' };
          if (approvalInfo) {
            if (normalized.data && typeof normalized.data === 'object' && !Array.isArray(normalized.data)) {
              return { ...normalized, data: { ...normalized.data, approval: approvalInfo } };
            }
            return { ...normalized, data: { approval: approvalInfo } };
          }
          return normalized;
        })().catch((error) => structuredFailure(error));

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
            if (externalSignal.aborted) abortListener();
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
      executeWorkspaceTool(name, args, meta, hostContext, meta && meta.signal, entry)
    )));
  }
  for (const [name, handler] of Object.entries(extraTools)) {
    if (typeof name === 'string' && name && typeof handler === 'function') {
      tools.set(name, wrapHandler(name, { capability: 'read', readOnly: true, riskTier: 'R0', sideEffect: 'none' }, handler));
    }
  }
  return tools;
}

module.exports = { createHostToolRegistry };
