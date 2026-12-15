'use strict';

const {
  fingerprintFor, previewArgs, policyError, toMs, toIso,
} = require('./common.js');
const {
  DEFAULT_TTL_MS,
  createApprovalRecord,
  publicDraftRequest,
  storedDraftToRecord,
  expireRecordIfNeeded,
  applyApprovalDecision,
  toApprovalResolution,
  recordToPresentation,
  normalizeScope,
} = require('./approval-core.js');

function createApprovalService(options = {}) {
  const store = options.store;
  if (!store || typeof store.save !== 'function' || typeof store.get !== 'function' || typeof store.listPending !== 'function') {
    throw policyError('invalid_policy_input', 'createApprovalService requires store.save/store.get/store.listPending');
  }
  const clock = typeof options.clock === 'function' ? options.clock : () => new Date();
  const defaultTtlMs = Number.isInteger(options.defaultTtlMs) && options.defaultTtlMs > 0 ? options.defaultTtlMs : DEFAULT_TTL_MS;
  const defaultScope = normalizeScope(options.defaultScope || 'once');
  const idGenerator = typeof options.idGenerator === 'function' ? options.idGenerator : null;
  const presenter = options.presenter && typeof options.presenter.requestApproval === 'function' ? options.presenter : null;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  const redact = typeof options.redact === 'function' ? options.redact : undefined;
  const allowPersistentApproval = options.allowPersistentApproval === true;
  const records = new Map();
  const waiters = new Map();

  function now() { return toMs(clock()); }

  async function persist(record) {
    await store.save(publicDraftRequest(record));
  }

  async function emit(event) {
    if (!onEvent) return;
    try { await onEvent(event); } catch { /* approval event observers must not break state transitions */ }
  }

  async function fetchRecord(requestId) {
    const id = String(requestId || '');
    if (!id) return null;
    if (records.has(id)) return records.get(id);
    const stored = await store.get(id);
    if (!stored) return null;
    const record = storedDraftToRecord(stored);
    records.set(id, record);
    return record;
  }

  function remember(record) {
    records.set(record.requestId, record);
    return record;
  }

  function notify(requestId) {
    const set = waiters.get(requestId);
    if (!set) return;
    for (const wake of [...set]) {
      try { wake(); } catch { /* waiter cleanup best effort */ }
    }
    waiters.delete(requestId);
  }

  async function emitResolved(record) {
    await emit({ type: 'approval_resolved', taskId: record.taskId, request: publicDraftRequest(record), ts: toIso(now()) });
  }

  async function sweepExpired(nowInput) {
    const at = nowInput === undefined ? now() : toMs(nowInput);
    const candidates = new Map();
    for (const record of records.values()) candidates.set(record.requestId, record);
    let pending = [];
    try { pending = await store.listPending(); } catch { pending = []; }
    for (const item of Array.isArray(pending) ? pending : []) {
      const record = storedDraftToRecord(item);
      if (record && record.requestId) candidates.set(record.requestId, record);
    }
    let changed = 0;
    for (const record of candidates.values()) {
      if (expireRecordIfNeeded(record, at)) {
        remember(record);
        await persist(record);
        notify(record.requestId);
        await emitResolved(record);
        changed += 1;
      }
    }
    return changed;
  }

  async function create(input = {}) {
    const taskId = String(input.taskId || '').trim();
    const toolName = String(input.toolName || '').trim();
    if (!taskId || !toolName) throw policyError('invalid_policy_input', 'Approval request requires taskId and toolName');
    await sweepExpired();
    const args = input.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args : {};
    const fingerprint = String(input.fingerprint || fingerprintFor(toolName, args));
    const guardKey = input.guardKey ? String(input.guardKey) : `tool:${toolName}`;
    let pending = [];
    try { pending = await store.listPending(taskId); } catch { pending = []; }
    const candidates = new Map();
    for (const record of records.values()) if (record.taskId === taskId && record.status === 'pending') candidates.set(record.requestId, record);
    for (const item of Array.isArray(pending) ? pending : []) {
      const record = storedDraftToRecord(item);
      if (record && record.requestId && record.status === 'pending') candidates.set(record.requestId, record);
    }
    for (const record of candidates.values()) {
      if (record.taskId === taskId && record.fingerprint === fingerprint && record.guardKey === guardKey) {
        remember(record);
        return publicDraftRequest(record);
      }
    }
    const record = createApprovalRecord({
      ...input,
      taskId,
      toolName,
      args,
      fingerprint,
      guardKey,
    }, {
      clock,
      defaultTtlMs,
      defaultScope,
      idGenerator: idGenerator || undefined,
      redact,
    });
    remember(record);
    await persist(record);
    await emit({ type: 'approval_requested', taskId: record.taskId, request: publicDraftRequest(record), ts: toIso(now()) });
    return publicDraftRequest(record);
  }

  async function get(requestId) {
    const record = await fetchRecord(requestId);
    if (record && record.status === 'pending' && expireRecordIfNeeded(record, now())) {
      await persist(record);
      notify(record.requestId);
      await emitResolved(record);
    }
    return record ? publicDraftRequest(record) : null;
  }

  async function listPending(taskId) {
    await sweepExpired();
    const stored = await store.listPending(taskId);
    const merged = new Map();
    for (const record of records.values()) {
      if (record.status === 'pending' && (taskId === undefined || taskId === null || record.taskId === String(taskId))) {
        merged.set(record.requestId, record);
      }
    }
    for (const item of Array.isArray(stored) ? stored : []) {
      const record = storedDraftToRecord(item);
      if (record && record.requestId && record.status === 'pending') {
        remember(record);
        merged.set(record.requestId, record);
      }
    }
    return [...merged.values()].map(publicDraftRequest);
  }

  async function decide(input = {}) {
    const record = await fetchRecord(input.requestId);
    if (!record) throw policyError('approval_not_found', 'Approval request not found');
    const outcome = applyApprovalDecision(record, {
      decision: input.decision,
      scope: input.scope,
      reason: input.reason,
      actor: input.actor,
      updatedInput: input.updatedInput,
    }, { now: now(), allowPersistent: allowPersistentApproval, redact });
    if (!outcome.ok) {
      if (outcome.error === 'approval_expired') {
        await persist(record);
        notify(record.requestId);
        await emitResolved(record);
      }
      const map = {
        approval_not_found: 'approval_not_found',
        approval_expired: 'approval_expired',
        approval_already_decided: 'approval_already_decided',
        approval_updated_input_not_allowed: 'approval_updated_input_not_allowed',
        approval_scope_not_allowed: 'approval_scope_not_allowed',
      };
      const code = map[outcome.error] || (outcome.error === 'invalid_decision' || outcome.error === 'invalid_updated_input' ? 'invalid_policy_input' : outcome.error);
      throw policyError(code, `Approval decision rejected: ${outcome.error}`, { status: outcome.status || record.status });
    }
    remember(record);
    await persist(record);
    notify(record.requestId);
    await emitResolved(record);
    return publicDraftRequest(record);
  }

  function wait(requestId, waitOptions = {}) {
    return new Promise((resolve, reject) => {
      const id = String(requestId || '');
      let settled = false;
      let timer = null;
      let onAbort = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (waitOptions.signal && onAbort) waitOptions.signal.removeEventListener('abort', onAbort);
        const set = waiters.get(id);
        if (set) {
          set.delete(wake);
          if (set.size === 0) waiters.delete(id);
        }
      };
      const settle = async (force = null) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          let current = await fetchRecord(id);
          if (current && force === 'expired' && current.status === 'pending') {
            current.status = 'expired';
            current.decidedAt = now();
            current.decidedBy = 'system';
            current.decisionReason = 'approval_timeout';
            await persist(current);
            notify(id);
            await emitResolved(current);
          } else if (current && force === 'cancelled' && current.status === 'pending') {
            current.status = 'cancelled';
            current.decidedAt = now();
            current.decidedBy = 'system';
            current.decisionReason = 'approval_cancelled';
            await persist(current);
            notify(id);
            await emitResolved(current);
          } else if (current && current.status === 'pending' && expireRecordIfNeeded(current, now())) {
            await persist(current);
            notify(id);
            await emitResolved(current);
          }
          current = await fetchRecord(id);
          resolve(toApprovalResolution(current));
        } catch (error) {
          reject(error);
        }
      };
      function wake() { void settle(); }
      void (async () => {
        try {
          let record = await fetchRecord(id);
          if (!record) return reject(policyError('approval_not_found', 'Approval request not found'));
          if (record.status === 'pending' && expireRecordIfNeeded(record, now())) {
            await persist(record);
            await emitResolved(record);
          }
          if (record.status !== 'pending') {
            settled = true;
            return resolve(toApprovalResolution(record));
          }
          let set = waiters.get(id);
          if (!set) { set = new Set(); waiters.set(id, set); }
          set.add(wake);
          const at = now();
          let deadline = record.expiresAt;
          if (Number.isInteger(waitOptions.timeoutMs) && waitOptions.timeoutMs > 0) {
            deadline = Math.min(deadline, at + waitOptions.timeoutMs);
          }
          const delay = Math.max(0, deadline - now());
          timer = setTimeout(() => { void settle('expired'); }, delay);
          if (typeof timer.unref === 'function') timer.unref();
          if (waitOptions.signal) {
            onAbort = () => { void settle('cancelled'); };
            if (waitOptions.signal.aborted) onAbort();
            else waitOptions.signal.addEventListener('abort', onAbort, { once: true });
          }
          return undefined;
        } catch (error) {
          return reject(error);
        }
      })();
    });
  }

  async function requestAndWait(input = {}, waitOptions = {}) {
    const created = await create(input);
    const requestId = created.requestId;
    const chosenPresenter = waitOptions.presenter && typeof waitOptions.presenter.requestApproval === 'function'
      ? waitOptions.presenter
      : presenter;
    if (chosenPresenter) {
      let record = await fetchRecord(requestId);
      if (record && record.status === 'pending') {
        const presentation = recordToPresentation(record);
        let presenterResult = null;
        let presenterCancelled = false;
        try {
          const signal = waitOptions.signal;
          if (signal && signal.aborted) {
            presenterCancelled = true;
          } else {
            const call = Promise.resolve().then(() => chosenPresenter.requestApproval(presentation, signal));
            if (signal) {
              presenterResult = await new Promise((resolve, reject) => {
                const onAbort = () => reject(Object.assign(new Error('approval_cancelled'), { code: 'approval_cancelled' }));
                signal.addEventListener('abort', onAbort, { once: true });
                call.then((value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
                  (error) => { signal.removeEventListener('abort', onAbort); reject(error); });
              });
            } else {
              presenterResult = await call;
            }
          }
        } catch (error) {
          if ((waitOptions.signal && waitOptions.signal.aborted) || (error && error.code === 'approval_cancelled')) {
            presenterCancelled = true;
          }
          presenterResult = { approved: false, reason: presenterCancelled ? 'approval_cancelled' : 'presenter_failed' };
        }
        try {
          record = await fetchRecord(requestId);
          if (record && record.status === 'pending') {
            if (presenterCancelled) {
              await cancel(requestId, 'approval_cancelled');
            } else {
              await decide({
                requestId,
                decision: presenterResult && presenterResult.approved === true ? 'approved' : 'denied',
                reason: presenterResult && presenterResult.reason ? presenterResult.reason : undefined,
                actor: presenterResult && presenterResult.actor ? presenterResult.actor : 'presenter',
                updatedInput: presenterResult && presenterResult.updatedInput ? presenterResult.updatedInput : undefined,
              });
            }
          }
        } catch {
          if (record && record.status === 'pending') {
            await cancel(requestId, 'approval_cancelled').catch(() => {});
          }
        }
        const finalRecord = await fetchRecord(requestId);
        return toApprovalResolution(finalRecord);
      }
      return toApprovalResolution(record);
    }
    return wait(requestId, { signal: waitOptions.signal, timeoutMs: waitOptions.timeoutMs });
  }

  async function cancel(requestId, reason = 'approval_cancelled') {
    const record = await fetchRecord(requestId);
    if (!record) throw policyError('approval_not_found', 'Approval request not found');
    if (record.status === 'pending') {
      if (expireRecordIfNeeded(record, now())) {
        await persist(record);
        notify(record.requestId);
        await emitResolved(record);
        return toApprovalResolution(record);
      }
      record.status = 'cancelled';
      record.decidedAt = now();
      record.decidedBy = 'system';
      record.decisionReason = String(reason || 'approval_cancelled').slice(0, 500);
      remember(record);
      await persist(record);
      notify(record.requestId);
      await emitResolved(record);
    }
    return toApprovalResolution(record);
  }

  async function cancelTask(taskId, reason = 'approval_cancelled') {
    const id = String(taskId || '');
    if (!id) return;
    let pending = [];
    try { pending = await store.listPending(id); } catch { pending = []; }
    const ids = new Set();
    for (const record of records.values()) if (record.taskId === id && record.status === 'pending') ids.add(record.requestId);
    for (const item of Array.isArray(pending) ? pending : []) {
      const record = storedDraftToRecord(item);
      if (record && record.status === 'pending') { remember(record); ids.add(record.requestId); }
    }
    for (const requestId of ids) {
      try { await cancel(requestId, reason); } catch { /* best effort */ }
    }
  }

  function asApprovalHandler() {
    return {
      async requestApproval(input = {}) {
        const taskId = String(input.taskId || 'kernel');
        const toolName = String((input.tool && input.tool.name) || 'tool');
        const resolution = await requestAndWait({
          taskId,
          toolName,
          args: input.args && typeof input.args === 'object' ? input.args : {},
          guardKey: `tool:${toolName}`,
          scope: 'once',
          context: { reason: input.reason || null, step: input.step || null, traceId: input.traceId || null },
        });
        return {
          approved: resolution.approved === true,
          reason: resolution.reason || (resolution.approved ? 'approved' : resolution.status),
        };
      },
    };
  }

  return {
    create,
    get,
    listPending,
    decide,
    wait,
    requestAndWait,
    cancel,
    cancelTask,
    sweepExpired,
    asApprovalHandler,
  };
}

module.exports = { createApprovalService, DEFAULT_TTL_MS, fingerprintFor, previewArgs };
