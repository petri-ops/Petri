'use strict';

const crypto = require('crypto');
const {
  policyError, toMs, sha256Text, stableStringify,
} = require('./common.js');

const DEFAULT_TTL_MS = 5 * 60 * 1000;

function createExecutionAdmissionService(options = {}) {
  const mode = options.mode === 'enforce' ? 'enforce' : 'observe';
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now();
  const defaultTtlMs = Number.isInteger(options.ttlMs) && options.ttlMs > 0 ? options.ttlMs : DEFAULT_TTL_MS;
  const consumedNonces = new Map();

  function now() {
    return toMs(clock());
  }

  function prune(at) {
    for (const [nonce, expiresAt] of consumedNonces) {
      if (expiresAt <= at) consumedNonces.delete(nonce);
    }
  }

  function issue(input = {}) {
    const taskId = String(input.taskId || '');
    const fingerprint = String(input.fingerprint || '');
    if (!taskId || !fingerprint) {
      throw policyError('invalid_policy_input', 'issue requires taskId and fingerprint');
    }
    const at = now();
    const ttlMs = Number.isInteger(input.ttlMs) && input.ttlMs > 0 ? input.ttlMs : defaultTtlMs;
    const token = {
      v: 1,
      taskId,
      fingerprint,
      ctxSnapshotHash: sha256Text(stableStringify(input.ctxSnapshot === undefined ? null : input.ctxSnapshot)),
      expiresAt: at + ttlMs,
      nonce: crypto.randomBytes(16).toString('hex'),
    };
    return { token, tokenHash: sha256Text(stableStringify(token)) };
  }

  function verify(input = {}) {
    const { token, expect } = input;
    if (!token || typeof token !== 'object' || token.v !== 1) {
      return { verdict: false, reason: 'execution_admission_invalid' };
    }
    const at = Number.isFinite(Number(input.now)) ? Number(input.now) : now();
    if (!Number.isFinite(token.expiresAt) || at > token.expiresAt) {
      return { verdict: false, reason: 'execution_admission_expired', detail: { expiresAt: token.expiresAt || null } };
    }
    const wantTask = input.taskId !== undefined ? input.taskId : (expect && expect.taskId);
    const wantFingerprint = input.fingerprint !== undefined ? input.fingerprint : (expect && expect.fingerprint);
    const hasCtx = input.ctxSnapshot !== undefined || (expect && Object.prototype.hasOwnProperty.call(expect, 'ctxSnapshot'));
    const wantCtx = input.ctxSnapshot !== undefined ? input.ctxSnapshot : (expect ? expect.ctxSnapshot : undefined);
    if (wantTask && String(token.taskId) !== String(wantTask)) {
      return { verdict: false, reason: 'execution_admission_task_mismatch', detail: { tokenTaskId: token.taskId } };
    }
    if (wantFingerprint && String(token.fingerprint) !== String(wantFingerprint)) {
      return { verdict: false, reason: 'execution_admission_fingerprint_mismatch', detail: { tokenFingerprint: token.fingerprint } };
    }
    if (hasCtx) {
      const expected = sha256Text(stableStringify(wantCtx === undefined ? null : wantCtx));
      if (token.ctxSnapshotHash !== expected) {
        return { verdict: false, reason: 'execution_admission_ctx_rewritten' };
      }
    }
    prune(at);
    if (consumedNonces.has(token.nonce)) {
      return { verdict: false, reason: 'execution_admission_replayed', detail: { nonce: token.nonce } };
    }
    return { verdict: true, reason: 'execution_admission_verified', tokenHash: sha256Text(stableStringify(token)), at };
  }

  function consume(input = {}) {
    const checked = verify(input);
    if (!checked.verdict) {
      return {
        ok: mode === 'observe',
        mode,
        verdict: false,
        reason: checked.reason,
        ...(checked.detail ? { detail: checked.detail } : {}),
      };
    }
    const token = input.token;
    const at = checked.at;
    consumedNonces.set(token.nonce, Math.max(at + defaultTtlMs, token.expiresAt));
    return {
      ok: true,
      mode,
      verdict: true,
      reason: 'execution_admission_consumed',
      tokenHash: checked.tokenHash,
    };
  }

  function inspect(input = {}) {
    const checked = verify(input);
    if (!checked.verdict) {
      return { ok: false, reason: checked.reason, ...(checked.detail ? { detail: checked.detail } : {}) };
    }
    return { ok: true, reason: checked.reason };
  }

  return { mode, ttlMs: defaultTtlMs, issue, consume, inspect };
}

module.exports = { DEFAULT_TTL_MS, createExecutionAdmissionService };
