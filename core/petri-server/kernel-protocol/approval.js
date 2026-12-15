'use strict';

/**
 * 协议模式宿主工具审批服务（host-policy 适配；持久化复用 approval_persistence 表）。
 *
 * 旧路径薄适配：记录构造/指纹/过期/决定/一次性消费委托 @petri/host-policy
 * `lib/approval-core.js`；本文件只保留同步 API、SQLite 持久化与协议模式最小安全面
 * （inputEditable:false、仅脱敏有界 argsPreview、不保存结构化原始 args）。
 */

const {
  fingerprintFor,
  createApprovalRecord,
  storedDraftToRecord,
  expireRecordIfNeeded,
  applyApprovalDecision,
  consumeApprovalRecord,
} = require('../../packages/host-policy/lib/approval-core.js');

const PERSISTENCE_KIND = 'protocol_approval';
const DEFAULT_TTL_MS = 45000;
const MIN_TTL_MS = 50;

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

function legacyRecord(raw) {
  const base = storedDraftToRecord(raw);
  if (!base || !base.requestId) return null;
  return {
    requestId: base.requestId,
    taskId: base.taskId,
    toolName: base.toolName,
    fingerprint: base.fingerprint,
    originalFingerprint: base.originalFingerprint || base.fingerprint,
    effectiveFingerprint: null,
    guardKey: base.guardKey,
    scope: base.scope || 'once',
    status: base.status || 'pending',
    capability: base.capability || 'write',
    riskTier: base.riskTier || 'R2',
    sideEffect: base.sideEffect || 'workspace-write',
    argsPreview: typeof base.argsPreview === 'string' ? base.argsPreview : '{}',
    inputEditable: false,
    context: base.context || null,
    createdAt: base.createdAt,
    expiresAt: base.expiresAt,
    decidedAt: base.decidedAt === undefined ? null : base.decidedAt,
    decidedBy: base.decidedBy || null,
    decisionReason: base.decisionReason === undefined ? null : base.decisionReason,
    consumedAt: base.consumedAt === undefined ? null : base.consumedAt,
  };
}

function createProtocolApprovalService(options = {}) {
  const env = options.env || process.env;
  const clock = typeof options.clock === 'function' ? options.clock : (() => Date.now());
  const persistence = options.persistence || null;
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
      for (const raw of perTask.values()) {
        const record = legacyRecord(raw);
        if (record && record.requestId) requests.set(record.requestId, record);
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

  function sweepExpired(now = clock()) {
    ensureLoaded();
    let changed = 0;
    for (const request of requests.values()) {
      if (expireRecordIfNeeded(request, now)) {
        persist(request);
        notify(request.requestId);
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
      }
      : null;
    let record;
    try {
      record = legacyRecord(createApprovalRecord({
        taskId,
        toolName,
        args,
        fingerprint,
        guardKey,
        scope: String(input.scope || 'once'),
        ttlMs: requestedTtl,
        capability: String(input.capability || 'write'),
        riskTier: String(input.riskTier || 'R2'),
        sideEffect: String(input.sideEffect || 'workspace-write'),
        inputEditable: false,
        context,
      }, {
        clock: () => now,
        defaultTtlMs,
        defaultScope: 'once',
        redact: undefined,
      }));
    } catch (error) {
      return { ok: false, error: error && error.code ? error.code : 'approval_request_invalid' };
    }
    requests.set(record.requestId, record);
    persist(record);
    return { ok: true, created: true, request: record };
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
    const outcome = applyApprovalDecision(request, { decision, reason, actor }, {
      now: clock(),
      allowPersistent: false,
      redact: undefined,
    });
    if (!outcome.ok) {
      if (outcome.error === 'approval_expired') {
        if (request.status === 'expired') {
          persist(request);
          notify(request.requestId);
        }
        return { ok: false, error: 'approval_expired', request: publicView(request) };
      }
      return {
        ok: false,
        error: outcome.error || 'invalid_decision',
        ...(outcome.status ? { status: outcome.status } : {}),
      };
    }
    const sanitized = legacyRecord(request) || request;
    requests.set(sanitized.requestId, sanitized);
    persist(sanitized);
    notify(sanitized.requestId);
    return { ok: true, request: sanitized };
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
    const outcome = consumeApprovalRecord(current, {
      toolName,
      args: args && typeof args === 'object' ? args : {},
      now: clock(),
    });
    if (outcome.approved) {
      persist(current);
      const { record: _record, ...rest } = outcome;
      return { ...rest, request: publicView(current) };
    }
    const { record: outcomeRecord, ...rest } = outcome;
    return { ...rest, request: publicView(outcomeRecord || current) };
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
      const current = requests.get(request.requestId);
      if (signal && signal.aborted && current && current.status === 'pending') cancel(request.requestId, 'approval_cancelled');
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
