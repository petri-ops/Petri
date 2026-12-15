'use strict';

const {
  APPROVAL_SCOPES, TOOL_RISK_TIERS, TOOL_SIDE_EFFECTS,
} = require('./constants.js');
const {
  toMs, toIso, fingerprintFor, previewArgs, redactedArgs, randomId, policyError,
} = require('./common.js');

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_PREVIEW_CHARS = 2000;

function normalizeScope(scope, fallback = 'once') {
  const value = scope === undefined || scope === null || scope === '' ? fallback : String(scope);
  if (!APPROVAL_SCOPES.includes(value)) throw policyError('approval_scope_not_allowed', `Unsupported approval scope: ${value}`);
  return value;
}

function createApprovalRecord(input = {}, options = {}) {
  const taskId = String(input.taskId || '').trim();
  const toolName = String(input.toolName || '').trim();
  if (!taskId || !toolName) throw policyError('invalid_policy_input', 'Approval request requires taskId and toolName');
  const args = input.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args : {};
  const at = toMs(typeof options.clock === 'function' ? options.clock() : Date.now());
  const defaultTtlMs = Number.isInteger(options.defaultTtlMs) && options.defaultTtlMs > 0 ? options.defaultTtlMs : DEFAULT_TTL_MS;
  const ttlMs = Number.isInteger(input.ttlMs) && input.ttlMs > 0 ? input.ttlMs : defaultTtlMs;
  const defaultScope = options.defaultScope || 'once';
  const scope = normalizeScope(input.scope, defaultScope);
  const fingerprint = String(input.fingerprint || fingerprintFor(toolName, args));
  const guardKey = input.guardKey ? String(input.guardKey) : `tool:${toolName}`;
  const requestId = String(input.requestId || (typeof options.idGenerator === 'function' ? options.idGenerator('apr') : randomId('apr')));
  const redactFn = options.redact;
  const maxPreviewChars = Number.isInteger(options.maxPreviewChars) && options.maxPreviewChars > 0 ? options.maxPreviewChars : MAX_PREVIEW_CHARS;
  const preview = previewArgs(args, redactFn, maxPreviewChars);
  const capability = String(input.capability || 'write');
  const riskTierRaw = String(input.riskTier || 'R2');
  const riskTier = TOOL_RISK_TIERS.includes(riskTierRaw) ? riskTierRaw : 'R2';
  const sideEffectRaw = String(input.sideEffect || 'workspace-write');
  const sideEffect = TOOL_SIDE_EFFECTS.includes(sideEffectRaw) ? sideEffectRaw : 'workspace-write';
  const inputEditable = typeof input.inputEditable === 'boolean' ? input.inputEditable : Boolean(options.defaultInputEditable === true);
  return {
    requestId,
    taskId,
    toolName,
    fingerprint,
    originalFingerprint: fingerprint,
    effectiveFingerprint: fingerprint,
    originalArgs: redactedArgs(args, redactFn),
    effectiveArgs: redactedArgs(args, redactFn),
    guardKey,
    scope,
    status: 'pending',
    inputEditable,
    capability,
    riskTier,
    sideEffect,
    argsPreview: preview.text,
    argsPreviewTruncated: preview.truncated,
    context: input.context && typeof input.context === 'object' ? input.context : null,
    createdAt: at,
    expiresAt: at + ttlMs,
    decidedAt: null,
    decidedBy: null,
    decisionReason: null,
    decision: null,
    consumedAt: null,
    updatedInput: null,
  };
}

function publicDraftRequest(record) {
  if (!record || typeof record !== 'object') return null;
  const out = {
    requestId: record.requestId,
    taskId: record.taskId,
    toolName: record.toolName,
    fingerprint: record.fingerprint,
    effectiveFingerprint: record.effectiveFingerprint || record.fingerprint,
    originalArgs: record.originalArgs && typeof record.originalArgs === 'object' ? { ...record.originalArgs } : {},
    effectiveArgs: record.effectiveArgs && typeof record.effectiveArgs === 'object' ? { ...record.effectiveArgs } : {},
    guardKey: record.guardKey || null,
    scope: record.scope,
    status: record.status,
    inputEditable: record.inputEditable === true,
    createdAt: toIso(record.createdAt),
    expiresAt: toIso(record.expiresAt),
    decidedBy: record.decidedBy || null,
  };
  if (record.decidedAt !== null && record.decidedAt !== undefined) out.decidedAt = toIso(record.decidedAt);
  if (record.decision) out.decision = record.decision;
  if (record.decisionReason !== null && record.decisionReason !== undefined) out.decisionReason = record.decisionReason;
  if (record.context) out.context = { ...record.context };
  if (record.updatedInput && typeof record.updatedInput === 'object') out.updatedInput = { ...record.updatedInput };
  return out;
}

function storedDraftToRecord(request) {
  if (!request || typeof request !== 'object') return null;
  return {
    requestId: String(request.requestId || ''),
    taskId: String(request.taskId || ''),
    toolName: String(request.toolName || ''),
    fingerprint: String(request.fingerprint || request.originalFingerprint || ''),
    originalFingerprint: String(request.originalFingerprint || request.fingerprint || ''),
    effectiveFingerprint: String(request.effectiveFingerprint || request.fingerprint || ''),
    originalArgs: request.originalArgs && typeof request.originalArgs === 'object' ? { ...request.originalArgs } : {},
    effectiveArgs: request.effectiveArgs && typeof request.effectiveArgs === 'object' ? { ...request.effectiveArgs } : {},
    guardKey: request.guardKey || null,
    scope: request.scope || 'once',
    status: request.status || 'pending',
    inputEditable: request.inputEditable === true,
    capability: request.capability || 'write',
    riskTier: request.riskTier || 'R2',
    sideEffect: request.sideEffect || 'workspace-write',
    argsPreview: typeof request.argsPreview === 'string' ? request.argsPreview : '{}',
    argsPreviewTruncated: request.argsPreviewTruncated === true,
    context: request.context || null,
    createdAt: toMs(request.createdAt),
    expiresAt: toMs(request.expiresAt),
    decidedAt: request.decidedAt === undefined || request.decidedAt === null ? null : toMs(request.decidedAt),
    decidedBy: request.decidedBy || null,
    decisionReason: request.decisionReason === undefined ? null : request.decisionReason,
    decision: request.decision || null,
    consumedAt: request.consumedAt === undefined || request.consumedAt === null ? null : toMs(request.consumedAt),
    updatedInput: request.updatedInput && typeof request.updatedInput === 'object' ? { ...request.updatedInput } : null,
  };
}

function expireRecordIfNeeded(record, at) {
  if (!record || record.status !== 'pending') return false;
  if (record.expiresAt > at) return false;
  record.status = 'expired';
  record.decidedAt = at;
  record.decidedBy = 'system';
  record.decisionReason = 'approval_timeout';
  record.decision = null;
  return true;
}

function normalizeDecisionValue(decision) {
  if (decision === 'approved' || decision === 'approve') return 'approved';
  if (decision === 'denied' || decision === 'deny') return 'denied';
  return null;
}

function applyApprovalDecision(record, input = {}, options = {}) {
  const at = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  if (!record) return { ok: false, error: 'approval_not_found' };
  if (record.status === 'pending' && expireRecordIfNeeded(record, at)) {
    return { ok: false, error: 'approval_expired', status: 'expired' };
  }
  if (record.status !== 'pending') {
    return { ok: false, error: record.status === 'expired' ? 'approval_expired' : 'approval_already_decided', status: record.status };
  }
  const normalized = normalizeDecisionValue(input.decision);
  if (!normalized) return { ok: false, error: 'invalid_decision' };
  if (input.updatedInput !== undefined && input.updatedInput !== null) {
    if (!record.inputEditable) return { ok: false, error: 'approval_updated_input_not_allowed' };
    if (typeof input.updatedInput !== 'object' || Array.isArray(input.updatedInput)) {
      return { ok: false, error: 'invalid_updated_input' };
    }
    record.updatedInput = { ...input.updatedInput };
    record.effectiveFingerprint = fingerprintFor(record.toolName, input.updatedInput);
    record.effectiveArgs = redactedArgs(input.updatedInput, options.redact);
  }
  if (input.scope !== undefined && input.scope !== null) {
    let scope;
    try { scope = normalizeScope(input.scope, record.scope); } catch (error) { return { ok: false, error: error.code || 'approval_scope_not_allowed' }; }
    if (scope === 'always' && record.scope !== 'always' && options.allowPersistent !== true) {
      return { ok: false, error: 'approval_scope_not_allowed' };
    }
    record.scope = scope;
  }
  record.status = normalized;
  record.decision = normalized;
  record.decidedAt = at;
  record.decidedBy = input.actor === undefined || input.actor === null ? null : String(input.actor).slice(0, 100);
  record.decisionReason = input.reason === undefined || input.reason === null ? null : String(input.reason).slice(0, 500);
  return { ok: true, record };
}

function consumeApprovalRecord(record, input = {}) {
  const at = Number.isFinite(Number(input.now)) ? Number(input.now) : Date.now();
  if (!record) {
    return { approved: false, requestId: null, status: 'cancelled', reason: 'approval_not_found', errorCode: 'approval_failed' };
  }
  if (record.status === 'pending') expireRecordIfNeeded(record, at);
  if (record.status !== 'approved') {
    const errorCode = record.status === 'expired' ? 'approval_timeout'
      : record.status === 'cancelled' ? 'approval_cancelled'
        : record.status === 'denied' ? 'approval_denied' : 'approval_failed';
    return {
      approved: false,
      requestId: record.requestId,
      status: record.status,
      reason: record.decisionReason || record.status,
      errorCode,
      record,
    };
  }
  const actualFingerprint = fingerprintFor(input.toolName || record.toolName, input.args && typeof input.args === 'object' ? input.args : {});
  const expected = record.effectiveFingerprint || record.fingerprint;
  if (actualFingerprint !== expected) {
    return {
      approved: false,
      requestId: record.requestId,
      status: 'denied',
      reason: 'approval_fingerprint_mismatch',
      errorCode: 'approval_fingerprint_mismatch',
      record,
    };
  }
  if (record.consumedAt) {
    return {
      approved: false,
      requestId: record.requestId,
      status: 'consumed',
      reason: 'approval_already_used',
      errorCode: 'approval_already_used',
      record,
    };
  }
  record.consumedAt = at;
  return {
    approved: true,
    requestId: record.requestId,
    status: 'approved',
    effectiveFingerprint: expected,
    effectiveArgs: input.args && typeof input.args === 'object' ? input.args : {},
    ...(record.updatedInput ? { updatedInput: { ...record.updatedInput } } : {}),
    record,
  };
}

function toApprovalResolution(record, extra = {}) {
  if (!record) return { requestId: null, ok: false, status: 'denied', approved: false, ...extra };
  const status = record.status === 'pending' ? 'cancelled' : record.status;
  return {
    requestId: record.requestId,
    ok: status === 'approved',
    status,
    approved: status === 'approved',
    ...(record.decisionReason ? { reason: record.decisionReason } : {}),
    ...(record.updatedInput ? { updatedInput: { ...record.updatedInput } } : {}),
    ...(record.effectiveFingerprint ? { effectiveFingerprint: record.effectiveFingerprint } : {}),
    ...(record.decidedAt !== null && record.decidedAt !== undefined ? { decidedAt: toIso(record.decidedAt) } : {}),
    ...extra,
  };
}

function recordToPresentation(record, pendingCount) {
  const risk = {
    capability: record.capability,
    readOnly: false,
    destructive: false,
    riskTier: record.riskTier,
    sideEffect: record.sideEffect,
  };
  return {
    requestId: record.requestId,
    taskId: record.taskId,
    toolName: record.toolName,
    argsPreview: record.argsPreview,
    argsTruncated: record.argsPreviewTruncated === true,
    reason: record.decisionReason || 'approval_required',
    risk,
    scope: record.scope,
    inputEditable: record.inputEditable === true,
    expiresAt: toIso(record.expiresAt),
    ...(Number.isInteger(pendingCount) ? { pendingCount } : {}),
  };
}

module.exports = {
  DEFAULT_TTL_MS,
  MAX_PREVIEW_CHARS,
  normalizeScope,
  createApprovalRecord,
  publicDraftRequest,
  storedDraftToRecord,
  expireRecordIfNeeded,
  applyApprovalDecision,
  consumeApprovalRecord,
  toApprovalResolution,
  recordToPresentation,
  fingerprintFor,
};
