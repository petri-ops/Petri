'use strict';

const crypto = require('crypto');
const {
  isPlainObject, normalizeToolResult, structuredToolError, toolError,
} = require('./manifest.js');
const { TOOL_ERROR_CODES } = require('./constants.js');
const { stableStringify } = require('../../kernel/lib/canonical-json.js');
const { redactSensitiveValue } = require('../../kernel/lib/redaction.js');

const DEFAULT_TIMEOUT_CAP_MS = 60000;
const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;

function createProtocolToolDispatcher(options = {}) {
  if (!options || !options.registry || typeof options.registry.getTool !== 'function') {
    throw toolError('invalid_tool_dispatcher', 'createProtocolToolDispatcher requires a registry');
  }
  const registry = options.registry;
  const policy = options.policy;
  const approval = options.approval;
  const idempotencyStore = options.idempotencyStore;
  const audit = options.audit;
  const onEvent = options.onEvent;
  const redact = typeof options.redact === 'function' ? options.redact : redactSensitiveValue;
  const timeoutCapMs = Number.isFinite(options.toolTimeoutCapMs) && options.toolTimeoutCapMs > 0
    ? options.toolTimeoutCapMs : DEFAULT_TIMEOUT_CAP_MS;
  const maxOutputBytes = Number.isFinite(options.maxOutputBytes) && options.maxOutputBytes > 0
    ? options.maxOutputBytes : DEFAULT_MAX_OUTPUT_BYTES;

  function safeRedact(value) {
    try { return redact(value); } catch { return '[REDACTED]'; }
  }

  function failure(code, message, details, retryable) {
    const error = structuredToolError({
      code: TOOL_ERROR_CODES.includes(code) ? code : 'tool_failed',
      message: message || code,
      ...(retryable !== undefined ? { retryable } : {}),
      ...(details !== undefined ? { details } : {}),
    });
    return { ok: false, data: null, error, artifacts: [] };
  }

  function permissionDenied(reason, message, extra = {}) {
    return failure('permission_denied', message || `Permission denied: ${reason}`, { reason, ...extra }, false);
  }

  function truncateOutput(result, maxBytes) {
    if (!result || result.ok === false || result.data === null || result.data === undefined) return result;
    const isString = typeof result.data === 'string';
    let serialized;
    try { serialized = isString ? result.data : JSON.stringify(result.data); } catch { serialized = String(result.data); }
    const size = Buffer.byteLength(serialized, 'utf8');
    if (size <= maxBytes) return result;
    const preview = Buffer.from(serialized, 'utf8').subarray(0, maxBytes).toString('utf8');
    return {
      ...result,
      data: isString ? preview : { truncated: true, preview },
      meta: { ...(isPlainObject(result.meta) ? result.meta : {}), truncated: true, originalBytes: size },
    };
  }

  function computeIdempotencyKey(call, args) {
    if (typeof call.idempotencyKey === 'string' && call.idempotencyKey) return call.idempotencyKey;
    return crypto.createHash('sha256').update(stableStringify({ name: call.tool, args })).digest('hex');
  }

  function actualTimeoutMs(manifest, call) {
    const candidates = [timeoutCapMs];
    const manifestTimeout = manifest && manifest.execution && manifest.execution.timeoutMs;
    if (Number.isFinite(manifestTimeout) && manifestTimeout > 0) candidates.push(manifestTimeout);
    if (Number.isFinite(call.timeoutMs) && call.timeoutMs > 0) candidates.push(call.timeoutMs);
    return Math.max(1, Math.min(...candidates));
  }

  async function runControlled(executePromise, timeoutMs, outerSignal) {
    const controller = new AbortController();
    let settleControl;
    const control = new Promise((resolve) => { settleControl = resolve; });
    let outerAbort = null;
    if (outerSignal) {
      outerAbort = () => {
        controller.abort();
        settleControl({ kind: 'cancelled' });
      };
      if (outerSignal.aborted) outerAbort();
      else outerSignal.addEventListener('abort', outerAbort, { once: true });
    }
    const timer = setTimeout(() => {
      controller.abort();
      settleControl({ kind: 'timeout' });
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    let settled = false;
    const runPromise = Promise.resolve()
      .then(() => executePromise(controller.signal))
      .then((value) => ({ kind: 'result', value }), (error) => ({ kind: 'error', error }));
    if (outerSignal && outerSignal.aborted) settleControl({ kind: 'cancelled' });
    const outcome = await Promise.race([runPromise, control]);
    settled = true;
    clearTimeout(timer);
    if (outerSignal && outerAbort) outerSignal.removeEventListener('abort', outerAbort);
    void settled;
    return outcome;
  }

  async function dispatch(call, meta = {}) {
    const taskId = String(meta && meta.taskId ? meta.taskId : 'kernel');
    const startedAt = Date.now();
    const ts = () => new Date().toISOString();
    const callId = call && typeof call.callId === 'string' ? call.callId : '';
    const toolName = call && typeof call.tool === 'string' ? call.tool : '';
    const emit = async (type, data) => {
      if (typeof onEvent !== 'function') return;
      try {
        await onEvent({
          type,
          taskId,
          ...(callId ? { callId } : {}),
          ...(toolName ? { tool: toolName } : {}),
          data: data || {},
          ts: ts(),
        });
      } catch { /* event observers must not break dispatch */ }
    };
    const auditAppend = async (entry) => {
      if (!audit || typeof audit.append !== 'function') return;
      try { await audit.append(safeRedact(entry)); } catch { /* audit sink errors are isolated */ }
    };

    let idem = null;
    let executed = false;
    let callLogged = false;
    let approvalInfo = null;
    let policySummary = null;

    const releaseIdemOnPreExecutionFailure = async (result) => {
      if (!idem || executed) return;
      if (idem.modeType !== 'claim') return;
      try {
        if (typeof idempotencyStore.fail === 'function') await idempotencyStore.fail(idem.key, result.error || result);
        else if (typeof idempotencyStore.complete === 'function') await idempotencyStore.complete(idem.key, result);
      } catch { /* store errors are isolated after finalization */ }
    };

    const completeIdem = async (result) => {
      if (!idem) return;
      const code = result && result.error ? result.error.code : null;
      const transient = code === 'timeout' || code === 'tool_cancelled';
      const mode = idem.mode;
      try {
        if (idem.modeType === 'claim') {
          if (transient) { if (typeof idempotencyStore.fail === 'function') await idempotencyStore.fail(idem.key, result.error || result); return; }
          if (mode === 'non-idempotent' && !result.ok) { if (typeof idempotencyStore.fail === 'function') await idempotencyStore.fail(idem.key, result.error || result); return; }
          if (typeof idempotencyStore.complete === 'function') await idempotencyStore.complete(idem.key, result);
          return;
        }
        if (transient) return;
        if (mode === 'non-idempotent' && !result.ok) return;
        if (typeof idempotencyStore.set === 'function') await idempotencyStore.set(idem.key, result);
      } catch { /* final result is already determined; store write failures are not re-raised */ }
    };

    const finalize = async (result, extras = {}) => {
      const durationMs = Date.now() - startedAt;
      if (idem && !extras.cached) {
        if (executed) await completeIdem(result);
        else await releaseIdemOnPreExecutionFailure(result);
      }
      await auditAppend({
        type: 'tool_result',
        taskId,
        callId: callId || undefined,
        tool: toolName || undefined,
        ok: Boolean(result.ok),
        error: result.error || null,
        durationMs,
        artifacts: Array.isArray(result.artifacts) ? result.artifacts.map((item) => ({ path: item.path, mime: item.mime, sha256: item.sha256 })) : [],
        policy: policySummary || undefined,
        approval: approvalInfo || undefined,
        ...(extras.cached ? { cached: true } : {}),
        ts: ts(),
      });
      await emit(result.ok ? 'tool_result' : (result.error && result.error.code === 'permission_denied' ? 'tool_denied' : 'tool_result'), {
        ok: Boolean(result.ok),
        ...(result.error ? { error: { code: result.error.code, message: result.error.message, details: result.error.details } } : {}),
        durationMs,
        ...(extras.cached ? { cached: true } : {}),
      });
      return result;
    };

    try {
      // 1. Validate call shape.
      if (!isPlainObject(call) || typeof call.callId !== 'string' || !call.callId.trim()
        || typeof call.tool !== 'string' || !call.tool.trim() || !isPlainObject(call.arguments)) {
        return finalize(failure('invalid_arguments', 'Tool call requires callId, tool and arguments object', { reason: 'invalid_call' }));
      }

      // 2. Resolve tool.
      const toolEntry = registry.getTool(call.tool);
      if (!toolEntry || !toolEntry.manifest || typeof toolEntry.execute !== 'function') {
        return finalize(failure('unknown_tool', `Unknown tool: ${call.tool}`));
      }
      const manifest = toolEntry.manifest;
      if (!callLogged) {
        callLogged = true;
        await emit('tool_call', { argumentsPreview: safeRedact(call.arguments) });
        await auditAppend({
          type: 'tool_call',
          taskId,
          callId: call.callId,
          tool: call.tool,
          arguments: safeRedact(call.arguments),
          timeoutMs: call.timeoutMs,
          ts: ts(),
        });
      }

      let args = call.arguments;
      const mode = manifest.idempotency && manifest.idempotency.mode ? manifest.idempotency.mode : 'non-idempotent';

      // 3. Idempotency claim/get.
      const storeUsable = idempotencyStore && (mode !== 'pure' || typeof call.idempotencyKey === 'string');
      if (storeUsable) {
        const key = computeIdempotencyKey(call, args);
        const hasClaim = typeof idempotencyStore.claim === 'function';
        if (hasClaim) {
          let claim;
          try {
            claim = await idempotencyStore.claim(key, { taskId, callId: call.callId, tool: call.tool });
          } catch {
            return finalize(failure('tool_failed', 'Idempotency store unavailable', { reason: 'idempotency_store_error' }, true));
          }
          if (claim && claim.claimed) {
            idem = { key, mode, modeType: 'claim' };
          } else if (claim && claim.value !== undefined && claim.value !== null) {
            return finalize(normalizeToolResult(claim.value), { cached: true });
          } else {
            return finalize(failure('tool_failed', 'Idempotency key is in progress or indeterminate', { reason: 'in_progress_or_indeterminate' }, false));
          }
        } else if (typeof idempotencyStore.get === 'function') {
          let cached;
          try { cached = await idempotencyStore.get(key); } catch {
            return finalize(failure('tool_failed', 'Idempotency store unavailable', { reason: 'idempotency_store_error' }, true));
          }
          if (cached !== null && cached !== undefined) {
            const cachedResult = normalizeToolResult(cached);
            if (mode === 'non-idempotent' && cachedResult.ok === false) {
              return finalize(failure('tool_failed', 'Idempotency key has an indeterminate prior failure', { reason: 'in_progress_or_indeterminate' }, false));
            }
            return finalize(cachedResult, { cached: true });
          }
          idem = { key, mode, modeType: 'getset' };
        }
      }

      // 4. Defense-in-depth permission recheck.
      if (call.permissions && typeof call.permissions === 'object') {
        const granted = Array.isArray(call.permissions.granted) ? call.permissions.granted : [];
        const required = call.permissions.required;
        if (typeof required === 'string' && required && !granted.includes(required) && !granted.includes('*')) {
          return finalize(permissionDenied('missing_permission', `Host callback lacks permission: ${required}`, { required }));
        }
      }

      // 5. Policy decision.
      let approvalNotes = null;
      if (policy && typeof policy.decide === 'function') {
        let decision;
        try {
          decision = await Promise.resolve(policy.decide({
            taskId,
            tool: { name: call.tool, manifest },
            args,
            context: {
              ...(call.permissions && Array.isArray(call.permissions.granted) ? { grantedPermissions: call.permissions.granted.slice() } : {}),
              ...(call.timeoutMs !== undefined ? { timeoutMs: call.timeoutMs } : {}),
              ...(typeof meta.accessMode === 'string' ? { accessMode: meta.accessMode } : {}),
              ...(typeof meta.trustLevel === 'string' ? { trustLevel: meta.trustLevel } : {}),
              ...(typeof meta.workspaceId === 'string' ? { workspaceId: meta.workspaceId } : {}),
              ...(isPlainObject(meta.metadata) ? { metadata: meta.metadata } : {}),
            },
          }));
        } catch {
          return finalize(permissionDenied('policy_error', 'Policy evaluation failed closed'));
        }
        if (!decision || typeof decision !== 'object' || !['allow', 'approval', 'deny'].includes(decision.decision)) {
          return finalize(permissionDenied('invalid_policy_decision', 'Policy returned an invalid decision'));
        }
        policySummary = {
          decision: decision.decision,
          reason: decision.reason,
          code: decision.code,
          matchedRuleId: decision.matchedRuleId,
          observation: decision.observation === true ? true : undefined,
        };
        if (decision.decision === 'deny') {
          return finalize(permissionDenied(decision.reason || decision.code || 'policy_denied', decision.reason || 'Policy denied tool call', {
            ...(decision.code ? { code: decision.code } : {}),
            ...(decision.matchedRuleId ? { matchedRuleId: decision.matchedRuleId } : {}),
          }));
        }
        if (decision.decision === 'approval') {
          const approvalDecision = isPlainObject(decision.approval) ? decision.approval : {};
          if (!approval || typeof approval.requestAndWait !== 'function') {
            return finalize(permissionDenied('approval_unavailable', 'Approval required but no approval service is configured'));
          }
          const approvalInput = {
            taskId,
            toolName: call.tool,
            args,
            ...(approvalDecision.guardKey ? { guardKey: approvalDecision.guardKey } : {}),
            ...(approvalDecision.scope ? { scope: approvalDecision.scope } : {}),
            ...(Number.isFinite(approvalDecision.ttlMs) ? { ttlMs: approvalDecision.ttlMs } : {}),
            inputEditable: approvalDecision.editable !== false,
            context: {
              ...(isPlainObject(meta.metadata) ? meta.metadata : {}),
              callId: call.callId,
              ...(decision.code ? { policyCode: decision.code } : {}),
              ...(decision.matchedRuleId ? { ruleId: decision.matchedRuleId } : {}),
            },
          };
          let resolution;
          try {
            resolution = await approval.requestAndWait(approvalInput, { signal: meta.signal });
          } catch (error) {
            if (meta.signal && meta.signal.aborted) {
              return finalize(permissionDenied('approval_cancelled', 'Approval cancelled', { approvalStatus: 'cancelled' }));
            }
            return finalize(permissionDenied('approval_unavailable', `Approval service unavailable: ${error && error.message ? error.message : 'error'}`));
          }
          approvalInfo = {
            requestId: resolution && resolution.requestId,
            status: resolution && resolution.status,
            updatedInput: resolution && resolution.updatedInput !== undefined ? true : undefined,
            effectiveFingerprint: resolution && resolution.effectiveFingerprint,
          };
          if (!resolution || !resolution.ok || resolution.status !== 'approved' || resolution.approved === false) {
            const status = resolution && resolution.status ? resolution.status : 'denied';
            const reason = status === 'expired' ? 'approval_expired' : status === 'cancelled' ? 'approval_cancelled' : 'approval_denied';
            return finalize(permissionDenied(reason, `Approval ${status}`, {
              approvalStatus: status,
              ...(resolution && resolution.requestId ? { requestId: resolution.requestId } : {}),
              ...(resolution && resolution.reason ? { approvalReason: resolution.reason } : {}),
            }));
          }
          if (isPlainObject(resolution.updatedInput)) {
            approvalNotes = { originalArgsPreview: safeRedact(args), effectiveFingerprint: resolution.effectiveFingerprint };
            args = { ...resolution.updatedInput };
          }
        }
      }
      if (approvalNotes) approvalInfo = { ...(approvalInfo || {}), ...approvalNotes };

      // 6. Execute with bounded timeout and cancellation.
      const timeoutMs = actualTimeoutMs(manifest, call);
      const executeContext = {
        taskId,
        callId: call.callId,
        idempotencyKey: idem ? idem.key : undefined,
        signal: undefined,
        timeoutMs,
        ...(typeof meta.step === 'number' ? { step: meta.step } : {}),
        ...(typeof meta.traceId === 'string' ? { traceId: meta.traceId } : {}),
        ...(typeof meta.workspaceId === 'string' ? { workspaceId: meta.workspaceId } : {}),
        ...(typeof meta.workspaceRoot === 'string' ? { workspaceRoot: meta.workspaceRoot } : {}),
        ...(call.permissions && Array.isArray(call.permissions.granted) ? { grantedPermissions: call.permissions.granted.slice() } : {}),
        ...(isPlainObject(meta.metadata) ? { metadata: meta.metadata } : {}),
      };
      if (meta.signal && meta.signal.aborted) {
        return finalize(failure('tool_cancelled', 'Tool execution cancelled', { reason: 'tool_cancelled' }, false));
      }
      executed = true;
      const outcome = await runControlled((signal) => {
        executeContext.signal = signal;
        return toolEntry.execute(args, executeContext);
      }, timeoutMs, meta.signal);
      let result;
      if (outcome.kind === 'timeout') {
        result = failure('timeout', `Tool timed out after ${timeoutMs}ms`, { reason: 'timeout', timeoutMs }, true);
      } else if (outcome.kind === 'cancelled') {
        result = failure('tool_cancelled', 'Tool execution cancelled', { reason: 'tool_cancelled' }, false);
      } else if (outcome.kind === 'error') {
        const error = outcome.error;
        if (error && (error.name === 'AbortError' || error.code === 'tool_cancelled')) {
          result = failure('tool_cancelled', 'Tool execution cancelled', { reason: 'tool_cancelled' }, false);
        } else if (error && typeof error.code === 'string' && TOOL_ERROR_CODES.includes(error.code)) {
          result = failure(error.code, error.message || error.code, error.details && isPlainObject(error.details) ? error.details : undefined, error.retryable);
        } else {
          result = failure('tool_failed', error && error.message ? error.message : 'Tool execution failed', { reason: 'tool_failed' }, true);
        }
      } else {
        result = normalizeToolResult(outcome.value);
      }

      // 7. Normalize + output truncation.
      result = truncateOutput(result, maxOutputBytes);
      if (!isPlainObject(result.error) && result.error !== null && result.error !== undefined) result.error = null;
      if (!Array.isArray(result.artifacts)) result.artifacts = [];
      return finalize(result);
    } catch (error) {
      const result = failure('tool_failed', error && error.message ? error.message : 'Tool dispatch failed', { reason: 'dispatcher_error' }, true);
      return finalize(result);
    }
  }

  return { dispatch };
}

module.exports = { createProtocolToolDispatcher };
