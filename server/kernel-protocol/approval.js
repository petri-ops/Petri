'use strict';

/**
 * 协议模式宿主工具审批服务（host-policy 适配；持久化复用 approval_persistence 表）。
 *
 * - 请求/决策/一次性消费写穿 SQLite（kind=protocol_approval），重启后 loadAll 恢复；
 * - 指纹 = sha256(canonical({name,args})) 前 32 hex（与 helpers/approval-request-store.callFingerprint 同算法）；
 * - 同 taskId+fingerprint+guardKey 的 pending 请求幂等复用；
 * - 仅 pending 可决定；过期惰性 sweep→expired；取消→cancelled；
 * - approved 执行前校验实际参数指纹并做一次性 consume（防参数篡改/重复执行）；
 * - 不支持 updatedInput（协议模式最小安全面，拒绝参数编辑）。
 */

const crypto = require('crypto');
const { stableStringify } = require('../../host/packages/kernel/lib/canonical-json.js');
const { redactSensitiveValue, redactSensitiveText } = require('../../host/packages/kernel/lib/redaction.js');

const PERSISTENCE_KIND = 'protocol_approval';
const DEFAULT_TTL_MS = 45000;
const MAX_PREVIEW_CHARS = 2000;
const MIN_TTL_MS = 50;

function fingerprintFor(toolName, args) {
  const canonical = (() => {
    try { return stableStringify({ name: String(toolName || ''), args: args && typeof args === 'object' ? args : {} }); }
    catch { return JSON.stringify(String(toolName || '')); }
  })();
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

function previewArgs(args) {
  try {
    const redacted = redactSensitiveValue(args && typeof args === 'object' ? args : {});
    const raw = JSON.stringify(redacted);
    if (typeof raw !== 'string') return '{}';
    const text = redactSensitiveText(raw).replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
    return text.length <= MAX_PREVIEW_CHARS ? text : `${text.slice(0, MAX_PREVIEW_CHARS)}…`;
  } catch {
    return '{}';
  }
}

function publicView(request) {
  if (!request || typeof request !== 'object') return null;
  return {
    requestId: request.requestId,
    taskId: request.taskId,
    toolName: request.toolName,
    capability: request.capability,
    riskTier: request.riskTier,
    sideEffect: request.sideEffect,
    fingerprint: request.fingerprint,
    originalFingerprint: request.originalFingerprint,
    guardKey: request.guardKey,
    scope: request.scope,
    status: request.status,
    argsPreview: request.argsPreview,
    inputEditable: false,
    context: request.context || null,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    decidedAt: request.decidedAt || null,
    decidedBy: request.decidedBy || null,
    decisionReason: request.decisionReason || null,
    consumedAt: request.consumedAt || null,
  };
}

function createProtocolApprovalService(options = {}) {
  const env = options.env || process.env;
  const clock = typeof options.clock === 'function' ? options.clock : (() => Date.now());
  const persistence = options.persistence || null;
  const observability = options.observability && typeof options.observability.approvalRequested === 'function'
    ? options.observability
    : null;
  const envTtl = Number.parseInt(String(env.PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS || ''), 10);
  const defaultTtlMs = Number.isInteger(envTtl) && envTtl >= MIN_TTL_MS ? envTtl : DEFAULT_TTL_MS;
  const requests = new Map();
  const waiters = new Map();
  let loaded = false;

  function getPersistence() {
    if (persistence) return persistence;
    return require('../helpers/approval/approval-persistence');
  }

  function ensureLoaded() {
    if (loaded) return;
    const store = getPersistence();
    if (typeof store.loadAll !== 'function') {
      throw Object.assign(new Error('approval_persistence_unavailable'), { code: 'approval_persistence_unavailable' });
    }
    const all = store.loadAll(PERSISTENCE_KIND);
    for (const perTask of all.values()) {
      for (const request of perTask.values()) {
        if (request && request.requestId) requests.set(request.requestId, request);
      }
    }
    loaded = true;
  }

  function persist(request) {
    getPersistence().saveState(request.taskId, PERSISTENCE_KIND, request.requestId, request);
  }

  function notify(requestId) {
    const set = waiters.get(requestId);
    if (!set) return;
    for (const resolve of [...set]) {
      try { resolve(); } catch { /* waiter cleanup best effort */ }
    }
    waiters.delete(requestId);
  }

  function approvalObsFields(request) {
    const taskId = request && request.taskId ? String(request.taskId) : 'unknown';
    return {
      taskId,
      traceId: typeof observability.traceIdForTask === 'function' ? observability.traceIdForTask(taskId) : `trace_${taskId}`,
      approvalId: request && request.requestId ? String(request.requestId) : 'unknown',
      toolCallId: request && request.context && request.context.callId ? String(request.context.callId) : undefined,
      toolName: request && request.toolName ? String(request.toolName) : 'unknown',
    };
  }

  function emitApprovalRequested(request) {
    if (!observability || typeof observability.approvalRequested !== 'function') return;
    const fields = approvalObsFields(request);
    observability.approvalRequested({
      ...fields,
      ...(request.capability ? { capability: request.capability } : {}),
      ...(request.riskTier ? { riskTier: request.riskTier } : {}),
    });
  }

  function emitApprovalResolved(request, status, reason) {
    if (!observability || typeof observability.approvalResolved !== 'function') return;
    const fields = approvalObsFields(request);
    const created = Number(request && request.createdAt);
    const decided = Number(request && request.decidedAt);
    const durationMs = Number.isFinite(created) && Number.isFinite(decided) ? Math.max(0, decided - created) : undefined;
    observability.approvalResolved({
      ...fields,
      status,
      ...(reason ? { reason: String(reason) } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
    });
  }

  function sweepExpired(now = clock()) {
    ensureLoaded();
    let changed = 0;
    for (const request of requests.values()) {
      if (request.status === 'pending' && request.expiresAt <= now) {
        request.status = 'expired';
        request.decidedAt = now;
        request.decidedBy = 'system';
        request.decisionReason = 'approval_timeout';
        persist(request);
        notify(request.requestId);
        emitApprovalResolved(request, 'expired', request.decisionReason);
        changed += 1;
      }
    }
    return changed;
  }

  function create(input = {}) {
    ensureLoaded();
    const now = clock();
    sweepExpired(now);
    const taskId = String(input.taskId || '').trim();
    const toolName = String(input.toolName || '').trim();
    if (!taskId || !toolName) {
      return { ok: false, error: 'approval_request_invalid' };
    }
    const args = input.args && typeof input.args === 'object' ? input.args : {};
    const fingerprint = String(input.fingerprint || fingerprintFor(toolName, args));
    const guardKey = String(input.guardKey || `tool:${toolName}`);
    for (const request of requests.values()) {
      if (request.status === 'pending' && request.taskId === taskId && request.fingerprint === fingerprint && request.guardKey === guardKey) {
        return { ok: true, created: false, request };
      }
    }
    const requestedTtl = Number.isInteger(input.ttlMs) && input.ttlMs >= MIN_TTL_MS ? input.ttlMs : defaultTtlMs;
    const context = input.context && typeof input.context === 'object'
      ? {
        projectId: input.context.projectId || null,
        capability: input.context.capability || null,
        riskTier: input.context.riskTier || null,
        ...(typeof input.context.callId === 'string' && input.context.callId ? { callId: input.context.callId } : {}),
      }
      : null;
    const request = {
      requestId: `apr_${crypto.randomBytes(9).toString('hex')}`,
      taskId,
      toolName,
      fingerprint,
      originalFingerprint: fingerprint,
      effectiveFingerprint: null,
      guardKey,
      scope: String(input.scope || 'once'),
      status: 'pending',
      capability: String(input.capability || 'write'),
      riskTier: String(input.riskTier || 'R2'),
      sideEffect: String(input.sideEffect || 'workspace-write'),
      argsPreview: previewArgs(args),
      inputEditable: false,
      context,
      createdAt: now,
      expiresAt: now + requestedTtl,
      decidedAt: null,
      decidedBy: null,
      decisionReason: null,
      consumedAt: null,
    };
    requests.set(request.requestId, request);
    persist(request);
    emitApprovalRequested(request);
    return { ok: true, created: true, request };
  }

  function get(requestId) {
    ensureLoaded();
    sweepExpired();
    return requests.get(String(requestId || '')) || null;
  }

  function list({ taskId = null, status = 'pending', limit = 50 } = {}) {
    ensureLoaded();
    sweepExpired();
    let items = [...requests.values()];
    if (taskId) items = items.filter((request) => request.taskId === String(taskId));
    if (status && status !== 'all') items = items.filter((request) => request.status === String(status));
    items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const max = Math.max(1, Math.min(Number(limit) || 50, 200));
    return items.slice(0, max).map(publicView);
  }

  function decide({ requestId, decision, reason = null, actor = 'local-user' } = {}) {
    ensureLoaded();
    sweepExpired();
    const request = requests.get(String(requestId || ''));
    if (!request) return { ok: false, error: 'approval_not_found' };
    if (request.status === 'expired') return { ok: false, error: 'approval_expired', request: publicView(request) };
    if (request.status !== 'pending') {
      return { ok: false, error: 'approval_already_decided', status: request.status, request: publicView(request) };
    }
    const normalized = decision === 'approve' ? 'approved' : decision === 'deny' ? 'denied' : decision;
    if (!['approved', 'denied'].includes(normalized)) return { ok: false, error: 'invalid_decision' };
    request.status = normalized;
    request.decidedAt = clock();
    request.decidedBy = String(actor || 'local-user').slice(0, 100);
    request.decisionReason = reason === null || reason === undefined ? null : String(reason).slice(0, 500);
    persist(request);
    notify(request.requestId);
    emitApprovalResolved(request, normalized, request.decisionReason);
    return { ok: true, request };
  }

  function cancel(requestId, reason = 'approval_cancelled') {
    ensureLoaded();
    const request = requests.get(String(requestId || ''));
    if (!request) return null;
    if (request.status !== 'pending') return request;
    request.status = 'cancelled';
    request.decidedAt = clock();
    request.decidedBy = 'system';
    request.decisionReason = String(reason || 'approval_cancelled').slice(0, 500);
    persist(request);
    notify(request.requestId);
    emitApprovalResolved(request, 'cancelled', request.decisionReason);
    return request;
  }

  function waitForDecision(requestId, signal) {
    return new Promise((resolve) => {
      const request = requests.get(requestId);
      if (!request || request.status !== 'pending') {
        resolve();
        return;
      }
      let done = false;
      let timer = null;
      let set = waiters.get(requestId);
      if (!set) {
        set = new Set();
        waiters.set(requestId, set);
      }
      let onAbort = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        const current = waiters.get(requestId);
        if (current) {
          current.delete(finish);
          if (current.size === 0) waiters.delete(requestId);
        }
        resolve();
      };
      set.add(finish);
      if (signal) {
        onAbort = finish;
        if (signal.aborted) {
          finish();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      const tick = () => {
        if (done) return;
        const current = requests.get(requestId);
        if (!current || current.status !== 'pending' || current.expiresAt <= clock()) {
          finish();
          return;
        }
        timer = setTimeout(tick, 50);
        if (typeof timer.unref === 'function') timer.unref();
      };
      timer = setTimeout(tick, 50);
      if (typeof timer.unref === 'function') timer.unref();
    });
  }

  function consumeApproved(requestId, { toolName, args } = {}) {
    ensureLoaded();
    const current = requests.get(String(requestId || ''));
    if (!current) {
      return { approved: false, requestId: null, status: 'cancelled', reason: 'approval_not_found', errorCode: 'approval_failed', request: null };
    }
    if (current.status !== 'approved') {
      const errorCode = current.status === 'expired'
        ? 'approval_timeout'
        : current.status === 'cancelled'
          ? 'approval_cancelled'
          : current.status === 'denied'
            ? 'approval_denied'
            : 'approval_failed';
      return {
        approved: false,
        requestId: current.requestId,
        status: current.status,
        reason: current.decisionReason || current.status,
        errorCode,
        request: publicView(current),
      };
    }
    const actualFingerprint = fingerprintFor(toolName, args && typeof args === 'object' ? args : {});
    if (actualFingerprint !== current.fingerprint || actualFingerprint !== current.originalFingerprint) {
      return {
        approved: false,
        requestId: current.requestId,
        status: 'denied',
        reason: 'approval_fingerprint_mismatch',
        errorCode: 'approval_fingerprint_mismatch',
        request: publicView(current),
      };
    }
    if (current.consumedAt) {
      return {
        approved: false,
        requestId: current.requestId,
        status: 'consumed',
        reason: 'approval_already_used',
        errorCode: 'approval_already_used',
        request: publicView(current),
      };
    }
    current.consumedAt = clock();
    persist(current);
    return {
      approved: true,
      requestId: current.requestId,
      status: 'approved',
      effectiveFingerprint: current.fingerprint,
      effectiveArgs: args && typeof args === 'object' ? args : {},
      request: publicView(current),
    };
  }

  async function requestAndWait(input = {}, waitOptions = {}) {
    ensureLoaded();
    const created = create(input);
    if (!created.ok) {
      return { approved: false, requestId: null, status: 'denied', reason: created.error || 'approval_request_invalid', errorCode: 'approval_request_invalid', request: null };
    }
    const request = created.request;
    const signal = waitOptions.signal && typeof waitOptions.signal.addEventListener === 'function' ? waitOptions.signal : null;
    if (signal && signal.aborted) cancel(request.requestId, 'approval_cancelled');
    if (request.status === 'pending') {
      await waitForDecision(request.requestId, signal);
      if (signal && signal.aborted && request.status === 'pending') cancel(request.requestId, 'approval_cancelled');
      sweepExpired();
    }
    return consumeApproved(request.requestId, { toolName: input.toolName, args: input.args || {} });
  }

  return {
    defaultTtlMs,
    create,
    get,
    list,
    decide,
    cancel,
    sweepExpired,
    requestAndWait,
    consumeApproved,
    publicView: (request) => publicView(request),
  };
}

module.exports = {
  DEFAULT_TTL_MS,
  fingerprintFor,
  publicView,
  createProtocolApprovalService,
};
