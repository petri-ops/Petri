'use strict';

/**
 * petri-server 宿主 tool_call 回调注册表（对齐 protocol server 目录单源）。
 *
 * 旧路径薄适配：manifest/registry/policy/approval/幂等/超时/结果规范化委托
 * @petri/host-tools 与 @petri/host-policy；本文件只保留 Petri 旧回调 Map 形态、
 * 旧扁平结果/错误字符串、executeToolCall 项目工作区桥接与 CATALOG 元数据。
 */

const { PROTOCOL_TOOL_NAMES, getProtocolToolCatalogEntry } = require('../../shared-backend/domain/kernel-protocol-tools.js');
const {
  EXEC_TOOL_NAMES,
  sanitizeExecValue,
  validateExecToolArgs,
  mapJobStatusFromProcess,
  upsertToolJob,
  recordBackgroundJobStart,
  syncMatchedBackgroundJobs,
} = require('./host-tools-exec');
const { LOCAL_USER } = require('../auth');
const { decideHostToolPolicy } = require('./host-policy');
const {
  defineTool,
  createToolRegistry,
  createProtocolToolDispatcher,
  TOOL_ERROR_CODES,
} = require('../../packages/host-tools/index.js');

const ERROR_CODE_MAP = new Map([
  ['ENOENT', { error: 'file_not_found', message: '文件或目录不存在' }],
  ['ENOTDIR', { error: 'not_a_file', message: '路径不是文件' }],
  ['EISDIR', { error: 'not_a_file', message: '目标不是文件' }],
  ['EACCES', { error: 'permission_denied', message: '无权访问目标' }],
  ['EPERM', { error: 'permission_denied', message: '无权访问目标' }],
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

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

function stateKey(taskId, callId) {
  return JSON.stringify([String(taskId || ''), String(callId || '')]);
}

function legacyToStructured(result) {
  if (!isPlainObject(result)) {
    return {
      ok: false,
      data: null,
      error: { code: 'tool_failed', message: 'Tool returned invalid result', retryable: true, details: { legacyError: 'tool_failed' } },
      artifacts: [],
    };
  }
  if (result.ok) {
    return { ok: true, data: result.data === undefined ? null : result.data, error: null, artifacts: [] };
  }
  const rawError = result.error === undefined || result.error === null ? 'tool_failed' : String(result.error);
  const message = result.message === undefined || result.message === null ? rawError : String(result.message);
  const code = TOOL_ERROR_CODES.includes(rawError) ? rawError : 'tool_failed';
  return {
    ok: false,
    data: null,
    error: {
      code,
      message,
      retryable: code === 'tool_failed' || code === 'timeout',
      details: {
        legacyError: rawError,
        ...(isPlainObject(result.data) ? { legacyData: result.data } : {}),
      },
    },
    artifacts: [],
  };
}

function fromStructuredToLegacy(result, options = {}) {
  const approvalInfo = options.approvalInfo || null;
  if (result && result.ok) {
    let data = result.data;
    if (approvalInfo) {
      if (isPlainObject(data)) data = { ...data, approval: approvalInfo };
      else data = { approval: approvalInfo };
    }
    return { ok: true, ...(data !== undefined ? { data } : {}) };
  }
  const error = result && result.error ? result.error : { code: 'tool_failed', message: 'tool_failed' };
  const details = isPlainObject(error.details) ? error.details : {};
  if (details.legacyError) {
    return {
      ok: false,
      error: String(details.legacyError),
      ...(error.message && String(error.message) !== String(details.legacyError) ? { message: String(error.message) } : {}),
      ...(isPlainObject(details.legacyData) ? { data: details.legacyData } : {}),
    };
  }
  if (error.code === 'permission_denied') {
    const reason = details.reason;
    if (reason === 'missing_permission') {
      return { ok: false, error: 'tool_permission_denied', message: `宿主权限不足：需要 ${details.required || options.capability || 'read'}` };
    }
    if (reason === 'approval_unavailable') {
      const policyDecision = options.policyDecision;
      return {
        ok: false,
        error: 'approval_unavailable',
        message: '本地审批通道不可用',
        ...(policyDecision ? { data: { policy: { decision: 'approval', reason: policyDecision.reason || null, risk: policyDecision.risk || null } } } : {}),
      };
    }
    if (reason === 'approval_denied' || reason === 'approval_expired' || reason === 'approval_cancelled') {
      const code = reason === 'approval_expired' ? 'approval_timeout' : reason;
      const message = code === 'approval_timeout' ? '审批超时' : code === 'approval_cancelled' ? '审批已取消' : '审批被拒绝';
      const status = details.approvalStatus || (reason === 'approval_expired' ? 'expired' : reason === 'approval_cancelled' ? 'cancelled' : 'denied');
      return {
        ok: false,
        error: code,
        message,
        data: {
          approval: {
            requestId: details.requestId || null,
            status,
            reason: details.approvalReason || reason || null,
          },
        },
      };
    }
    const policyDecision = options.policyDecision;
    if (details.code === 'policy_denied' || (policyDecision && policyDecision.decision === 'deny')) {
      const reason = (policyDecision && policyDecision.reason) || details.reason || null;
      return {
        ok: false,
        error: 'policy_denied',
        message: reason || '策略拒绝',
        data: {
          policy: {
            decision: 'deny',
            code: details.code || 'policy_denied',
            reason,
            risk: (policyDecision && policyDecision.risk) || details.risk || null,
          },
        },
      };
    }
    return { ok: false, error: 'tool_permission_denied', message: error.message || '权限不足' };
  }
  if (error.code === 'timeout') {
    const timeoutMs = details.timeoutMs;
    return {
      ok: false,
      error: 'tool_timeout',
      message: Number.isFinite(timeoutMs) ? `工具回调超时（${timeoutMs}ms）` : (error.message || '工具回调超时'),
    };
  }
  if (error.code === 'tool_cancelled') {
    return { ok: false, error: 'tool_cancelled', message: '工具调用已取消' };
  }
  if (error.code === 'unknown_tool') {
    return { ok: false, error: 'tool_not_available', message: error.message || 'tool_not_available' };
  }
  return {
    ok: false,
    error: error.code === 'tool_failed' ? 'tool_failed' : (error.code || 'tool_failed'),
    ...(error.message ? { message: error.message } : {}),
  };
}

function buildManifest(entry) {
  const capability = String(entry.capability || 'read');
  const readOnly = entry.readOnly !== false;
  const keyed = entry.idempotency === 'keyed';
  return {
    manifestVersion: 1,
    name: entry.name,
    description: String(entry.description || `Petri host tool: ${entry.name}`),
    inputSchema: isPlainObject(entry.schema) ? entry.schema : { type: 'object' },
    source: { kind: 'host', id: 'petri-kernel-protocol' },
    permission: {
      capability,
      readOnly,
      destructive: entry.destructive === true,
      needsApproval: entry.needsApproval === true,
      concurrentSafe: readOnly,
      riskTier: entry.riskTier || 'R0',
      sideEffect: entry.sideEffect || 'none',
    },
    idempotency: keyed
      ? { mode: 'keyed', keyStrategy: 'explicit-confirmation' }
      : { mode: 'pure', keyStrategy: 'none' },
    execution: {
      timeoutMs: 60000,
      cancellable: true,
      concurrentSafe: readOnly,
      ...(Number.isInteger(entry.timeoutMs) && entry.timeoutMs > 0 ? { timeoutMs: entry.timeoutMs } : {}),
    },
    errorModel: 'tool-contract-v2',
    audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
  };
}

async function executeWorkspaceTool(name, args, meta, hostContext, effectiveSignal, entry, executeToolCallImpl, toolJobs) {
  const projectId = String((hostContext && hostContext.projectId) || '').trim();
  if (!projectId) {
    return { ok: false, error: 'project_required', message: '该工具需要 context.projectId 绑定有效项目工作区' };
  }
  const executeToolCall = executeToolCallImpl || require('../agent-tools/tool-execution').executeToolCall;
  const approvalInfo = meta && meta.approvalInfo && typeof meta.approvalInfo === 'object' ? meta.approvalInfo : null;
  const isExecTool = EXEC_TOOL_NAMES.has(name);
  const accessMode = isExecTool ? 'full' : (entry && entry.readOnly === false ? 'workspace-write' : 'read');
  const ctx = {
    projectId,
    userId: (hostContext && hostContext.userId) || LOCAL_USER.id,
    accessMode,
    taskId: (meta && meta.taskId) || (hostContext && hostContext.taskId) || null,
    conversationId: (hostContext && hostContext.conversationId) || null,
    traceId: (meta && meta.callId) || null,
    toolCancelSignal: effectiveSignal || null,
    ...(isExecTool ? { execEnvWhitelist: true } : {}),
    ...(approvalInfo && approvalInfo.fingerprint ? {
      approvedFingerprints: new Set([approvalInfo.fingerprint]),
      dynamicGuardAcks: new Set([`tool:${name}`]),
    } : {}),
  };
  const jobStart = isExecTool ? await recordBackgroundJobStart(toolJobs, meta, name, args) : null;
  const envelope = await executeToolCall(name, args, ctx, {
    traceId: (meta && meta.idempotencyKey) || undefined,
    callId: (meta && meta.callId) || undefined,
  });
  const data = envelope && envelope.data && typeof envelope.data === 'object' && !Array.isArray(envelope.data)
    ? envelope.data
    : {};
  const ok = Boolean(envelope) && envelope.status === 'success' && data.ok !== false;
  if (ok) {
    const safeData = isExecTool ? sanitizeExecValue(data) : data;
    if (isExecTool && toolJobs) {
      if (name === 'workspace_exec_background' && jobStart) {
        const status = mapJobStatusFromProcess({ status: safeData.status || (safeData.yielded ? 'running' : 'completed'), exitCode: safeData.exitCode });
        await upsertToolJob(toolJobs, {
          taskId: jobStart.taskId,
          callId: jobStart.callId,
          tool: name,
          status,
          pid: Number.isInteger(safeData.pid) ? safeData.pid : null,
          startedAt: jobStart.startedAt,
          finishedAt: status === 'running' ? null : new Date().toISOString(),
          metadata: {
            ...jobStart.metadata,
            ...(safeData.processId ? { processId: String(safeData.processId) } : {}),
            ...(safeData.logPath ? { logPath: safeData.logPath } : {}),
          },
        });
      }
      if (name === 'process_status') {
        const taskId = meta && meta.taskId ? String(meta.taskId) : '';
        const views = safeData.process ? [safeData.process] : (Array.isArray(safeData.processes) ? safeData.processes : []);
        await syncMatchedBackgroundJobs(toolJobs, taskId, views, '', name);
      }
      if (name === 'process_stop' && safeData.processId) {
        const taskId = meta && meta.taskId ? String(meta.taskId) : '';
        const view = {
          processId: safeData.processId,
          pid: safeData.pid,
          status: safeData.status,
          exitCode: safeData.exitCode,
          startedAtIso: null,
          command: null,
        };
        await syncMatchedBackgroundJobs(toolJobs, taskId, [view], '', 'workspace_exec_background');
      }
    }
    return { ok: true, data: safeData };
  }
  let mapped;
  if (isExecTool && (data.timedOut === true || data.error === 'timeout')) {
    mapped = { error: 'tool_timeout', message: data.message || '命令执行超时' };
  } else if (isExecTool && (data.cancelled === true || data.error === 'tool_cancelled' || (envelope && envelope.terminationReason === 'tool_cancelled'))) {
    mapped = { error: 'tool_cancelled', message: data.message || '命令执行已取消' };
  } else if (isExecTool && Number.isInteger(data.exitCode) && !data.error) {
    mapped = { error: 'command_failed', message: data.message || `命令退出码 ${data.exitCode}` };
  } else {
    mapped = mapToolError(data.error || (envelope && envelope.terminationReason) || 'tool_failed', data.message);
  }
  const safeData = isExecTool ? sanitizeExecValue({ ...data, error: mapped.error, ...(mapped.message ? { message: mapped.message } : {}) }) : {
    ...data,
    error: mapped.error,
    ...(mapped.message ? { message: mapped.message } : {}),
  };
  if (isExecTool && toolJobs && jobStart) {
    const jobStatus = mapped.error === 'tool_timeout' ? 'timed_out' : (mapped.error === 'tool_cancelled' ? 'cancelled' : 'failed');
    await upsertToolJob(toolJobs, {
      taskId: jobStart.taskId,
      callId: jobStart.callId,
      tool: name,
      status: jobStatus,
      startedAt: jobStart.startedAt,
      finishedAt: new Date().toISOString(),
      error: { code: mapped.error, message: mapped.message || mapped.error },
      metadata: jobStart.metadata,
    });
  }
  return {
    ok: false,
    error: mapped.error,
    ...(mapped.message ? { message: mapped.message } : {}),
    data: safeData,
  };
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
  const observability = options.observability && typeof options.observability.toolStarted === 'function' && typeof options.observability.toolFinished === 'function'
    ? options.observability
    : null;
  const toolJobs = options.toolJobs && typeof options.toolJobs.upsert === 'function' ? options.toolJobs : null;

  const entryByName = new Map();
  const extraHandlers = new Map();
  for (const name of PROTOCOL_TOOL_NAMES) {
    const entry = getProtocolToolCatalogEntry(name);
    if (entry) entryByName.set(name, entry);
  }
  for (const [name, handler] of Object.entries(extraTools)) {
    if (typeof name !== 'string' || !name || typeof handler !== 'function') continue;
    entryByName.set(name, {
      name,
      description: `Petri extra host tool: ${name}`,
      capability: 'read',
      readOnly: true,
      destructive: false,
      needsApproval: false,
      riskTier: 'R0',
      sideEffect: 'none',
      idempotency: 'pure',
      schema: { type: 'object' },
    });
    extraHandlers.set(name, handler);
  }

  const callStateMap = new Map();
  const approvalInfoMap = new Map();
  const policyMap = new Map();
  let internalCallSeq = 0;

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

  const policyAdapter = {
    decide(input) {
      const entry = entryByName.get(input.tool.name) || {
        name: input.tool.name,
        capability: 'read',
        readOnly: true,
        riskTier: 'R0',
        sideEffect: 'none',
      };
      const granted = input.context && Array.isArray(input.context.grantedPermissions) ? input.context.grantedPermissions : null;
      const legacy = decideHostToolPolicy({
        entry,
        meta: granted ? { permissions: { granted } } : {},
        env,
        approvalTtlMs: approvalService && Number.isInteger(approvalService.defaultTtlMs) ? approvalService.defaultTtlMs : undefined,
      });
      const callId = input.context && input.context.metadata && input.context.metadata.callId;
      policyMap.set(stateKey(input.taskId, callId), legacy);
      return {
        decision: legacy.decision,
        reason: legacy.reason,
        code: legacy.code,
        observation: false,
        risk: legacy.risk,
        approval: legacy.approval,
      };
    },
  };

  const approvalAdapter = approvalService ? {
    async requestAndWait(input, waitOptions = {}) {
      const entry = entryByName.get(input.toolName) || { capability: 'write', riskTier: 'R2', sideEffect: 'workspace-write' };
      const capability = entry.capability || 'write';
      const riskTier = entry.riskTier || 'R2';
      const sideEffect = entry.sideEffect || 'workspace-write';
      const projectId = input.context && input.context.projectId ? input.context.projectId : null;
      const resolution = await approvalService.requestAndWait({
        taskId: input.taskId,
        toolName: input.toolName,
        args: input.args,
        guardKey: input.guardKey || `tool:${input.toolName}`,
        scope: input.scope || 'once',
        ...(input.ttlMs !== undefined ? { ttlMs: input.ttlMs } : {}),
        capability,
        riskTier,
        sideEffect,
        context: { projectId, capability, riskTier, ...(input.context && typeof input.context.callId === 'string' && input.context.callId ? { callId: input.context.callId } : {}) },
      }, waitOptions);
      if (resolution && resolution.approved) {
        const callId = input.context && input.context.callId;
        approvalInfoMap.set(stateKey(input.taskId, callId), {
          requestId: resolution.requestId,
          status: 'approved',
          fingerprint: resolution.effectiveFingerprint,
          scope: input.scope || 'once',
          capability,
          riskTier,
        });
      }
      return resolution ? { ...resolution, ok: resolution.approved === true } : resolution;
    },
  } : undefined;

  function makeExecute(name, entry) {
    const extraHandler = extraHandlers.get(name);
    if (extraHandler) {
      return defineTool(buildManifest(entry), async (args, context) => {
        const state = callStateMap.get(stateKey(context.taskId, context.callId)) || {};
        const safeMeta = state.safeMeta || {};
        const hostContext = state.hostContext || {};
        const approvalInfo = approvalInfoMap.get(stateKey(context.taskId, context.callId)) || null;
        const legacyMeta = { ...safeMeta, signal: context.signal, ...(approvalInfo ? { approvalInfo } : {}) };
        let legacyResult;
        try {
          legacyResult = await extraHandler(args, legacyMeta, hostContext);
        } catch (error) {
          legacyResult = structuredFailure(error);
        }
        return legacyToStructured(legacyResult);
      });
    }
    if (name === 'echo') {
      return defineTool(buildManifest(entry), async (args) => ({
        ok: true,
        data: { echoed: String(args && args.text !== undefined ? args.text : '') },
      }));
    }
    return defineTool(buildManifest(entry), async (args, context) => {
      const state = callStateMap.get(stateKey(context.taskId, context.callId)) || {};
      const safeMeta = state.safeMeta || {};
      const hostContext = state.hostContext || {};
      const approvalInfo = approvalInfoMap.get(stateKey(context.taskId, context.callId)) || null;
      const legacyMeta = { ...safeMeta, signal: context.signal, ...(approvalInfo ? { approvalInfo } : {}) };
      let legacyResult;
      try {
        legacyResult = await executeWorkspaceTool(name, args, legacyMeta, hostContext, context.signal, entry, executeToolCallImpl, toolJobs);
      } catch (error) {
        legacyResult = structuredFailure(error);
      }
      return legacyToStructured(legacyResult);
    });
  }

  const toolsList = [];
  for (const [name, entry] of entryByName) {
    toolsList.push(makeExecute(name, entry));
  }
  const registry = createToolRegistry(toolsList);
  const dispatcher = createProtocolToolDispatcher({
    registry,
    policy: policyAdapter,
    ...(approvalAdapter ? { approval: approvalAdapter } : {}),
  });

  function recordCallbackFailure(name, meta, host, code) {
    if (!observability) return;
    const taskId = String((meta && meta.taskId) || (host && host.taskId) || 'unknown-task');
    const traceId = typeof observability.traceIdForTask === 'function' ? observability.traceIdForTask(taskId) : `trace_${taskId}`;
    const toolCallId = typeof meta.callId === 'string' && meta.callId ? meta.callId : 'unknown';
    observability.toolStarted({ taskId, traceId, toolCallId, toolName: name });
    observability.toolFinished({ taskId, traceId, toolCallId, toolName: name, ok: false, errorCode: code });
  }

  const tools = new Map();
  for (const [name, entry] of entryByName) {
    const capability = String((entry && entry.capability) || 'read');
    tools.set(name, async function hostToolCallback(args = {}, meta = {}, hostContext = {}) {
      const safeArgs = isPlainObject(args) ? args : {};
      const safeMeta = meta && typeof meta === 'object' ? meta : {};
      const safeHost = hostContext && typeof hostContext === 'object' ? hostContext : {};
      const permissionInfo = safeMeta.permissions && typeof safeMeta.permissions === 'object' ? safeMeta.permissions : null;
      if (permissionInfo && Array.isArray(permissionInfo.granted)) {
        const granted = permissionInfo.granted.map(String);
        const capabilityOk = granted.includes(capability) || granted.includes('*')
          || (capability === 'exec' && granted.includes('workspace.exec'))
          || (capability === 'workspace.exec' && granted.includes('exec'));
        if (!capabilityOk) {
          recordCallbackFailure(name, safeMeta, safeHost, 'tool_permission_denied');
          return { ok: false, error: 'tool_permission_denied', message: `宿主权限不足：需要 ${capability}` };
        }
      }
      const externalSignal = safeMeta.signal && typeof safeMeta.signal.addEventListener === 'function' ? safeMeta.signal : null;
      if (externalSignal && externalSignal.aborted) {
        recordCallbackFailure(name, safeMeta, safeHost, 'tool_cancelled');
        return { ok: false, error: 'tool_cancelled', message: '工具调用已取消' };
      }
      if (name === 'workspace_replace') {
        if (typeof safeArgs.path !== 'string' || !safeArgs.path.trim()
          || typeof safeArgs.oldText !== 'string' || !safeArgs.oldText
          || typeof safeArgs.newText !== 'string') {
          recordCallbackFailure(name, safeMeta, safeHost, 'invalid_arguments');
          return { ok: false, error: 'invalid_arguments', message: 'path, oldText, newText are required' };
        }
        if (typeof safeArgs.expectedSha256 !== 'string' || !safeArgs.expectedSha256) {
          recordCallbackFailure(name, safeMeta, safeHost, 'expected_sha256_required');
          return { ok: false, error: 'expected_sha256_required', message: '文本替换前必须先读取文件并传入 expectedSha256' };
        }
      }
      if (EXEC_TOOL_NAMES.has(name)) {
        const invalid = validateExecToolArgs(name, safeArgs);
        if (invalid) {
          recordCallbackFailure(name, safeMeta, safeHost, invalid.error);
          return { ok: false, error: invalid.error, message: invalid.message };
        }
      }
      const key = cacheKeyFor(safeMeta);
      if (key) {
        const cached = idempotencyCache.get(key);
        if (cached && cached.expiresAt > Date.now()) return cached.result;
        if (cached) idempotencyCache.delete(key);
      }

      const dispatchTaskId = String(safeMeta.taskId || safeHost.taskId || 'unknown-task');
      const dispatchCallId = typeof safeMeta.callId === 'string' && safeMeta.callId ? safeMeta.callId : `call_${(internalCallSeq += 1)}`;
      const traceId = typeof observability?.traceIdForTask === 'function'
        ? observability.traceIdForTask(dispatchTaskId)
        : `trace_${dispatchTaskId}`;
      let obsReported = false;
      const finishToolObs = (ok, errorCode) => {
        if (!observability || obsReported) return;
        obsReported = true;
        observability.toolFinished({
          taskId: dispatchTaskId, traceId, toolCallId: dispatchCallId, toolName: name,
          ok: ok === true,
          errorCode: ok === true ? null : (errorCode ? String(errorCode) : 'tool_failed'),
        });
      };
      if (observability) observability.toolStarted({ taskId: dispatchTaskId, traceId, toolCallId: dispatchCallId, toolName: name });
      const keyValue = stateKey(dispatchTaskId, dispatchCallId);
      callStateMap.set(keyValue, { safeMeta, hostContext: safeHost, entry });
      const timeoutMs = Number.isInteger(safeMeta.timeoutMs) && safeMeta.timeoutMs > 0 ? safeMeta.timeoutMs : undefined;
      const permissions = permissionInfo && Array.isArray(permissionInfo.granted)
        ? { granted: permissionInfo.granted.map(String), required: capability }
        : undefined;
      const baseMetadata = safeMeta.metadata && typeof safeMeta.metadata === 'object' && !Array.isArray(safeMeta.metadata) ? safeMeta.metadata : {};
      const dispatchMeta = {
        taskId: dispatchTaskId,
        ...(externalSignal ? { signal: externalSignal } : {}),
        metadata: { ...baseMetadata, callId: dispatchCallId, projectId: safeHost.projectId || null },
      };
      try {
        let structured;
        try {
          structured = await dispatcher.dispatch({
            callId: dispatchCallId,
            tool: name,
            arguments: safeArgs,
            ...(permissions ? { permissions } : {}),
            ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          }, dispatchMeta);
        } catch (error) {
          structured = { ok: false, data: null, error: { code: 'tool_failed', message: error && error.message ? error.message : 'Tool dispatch failed', retryable: true, details: {} }, artifacts: [] };
        }
        const result = fromStructuredToLegacy(structured, {
          capability,
          approvalInfo: approvalInfoMap.get(keyValue) || null,
          policyDecision: policyMap.get(keyValue) || null,
        });
        finishToolObs(result.ok === true, result.ok === true ? null : result.error);
        cacheResult(key, result);
        return result;
      } finally {
        finishToolObs(false, 'tool_failed');
        callStateMap.delete(keyValue);
        approvalInfoMap.delete(keyValue);
        policyMap.delete(keyValue);
      }
    });
  }
  return tools;
}

module.exports = { createHostToolRegistry };
