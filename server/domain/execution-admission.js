'use strict';

const { stableStringify } = require('../../vendor/kernel/lib/canonical-json.js');

/**
 * host/shared-backend/execution-admission.js — BLOCK-377（S2 / G-06）执行准入内核。
 *
 * 职责：一次性 capability token 的签发 / 校验 / 消耗（纯决策，不做 IO、不发事件）。
 * 三执行入口（tools-executor / ssh-direct-runner；MCP run-plugin-script 依 BLOCK-374
 * 两轴分离裁决由 MCP trust 轴治理，不走本面）在执行边界校验并消耗本 token——
 * 「策略判定（拦截器/规则层）」与「真正执行」由此焊成一条可审计闭环。
 *
 * Token 形状：{ v, taskId, fingerprint, ctxSnapshotHash, expiresAt, nonce }。
 * 单次消耗：consume 后即刻失效（重放拒绝）；fingerprint/ctxSnapshot/taskId 任一不匹配
 * 即拒绝；过期拒绝；enforcement 关闭时 decide 仍返回判定结果（observe 模式由调用方裁量）。
 *
 * 红线：本模块不引入第二执行器/第二台账；消耗状态是进程内一次性语义（幂等键=nonce），
 * 跨进程审计仍走 task_events / decision_log 既有通道。
 */

const crypto = require('crypto');

const TOKEN_VERSION = 1;
const DEFAULT_TTL_MS = 5 * 60 * 1000;

// L3-5（蓝图 L-16）：nonce → expiresAt Map——惰性回收过期项（原 Set 无淘汰=无界增长）。
const consumedNonces = new Map();

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

/**
 * 签发一次性执行凭据。
 * @param {{ taskId: string, fingerprint: string, ctxSnapshot: object, ttlMs?: number }} input
 * @returns {{ token: object, tokenHash: string }}
 */
function issueExecutionToken({ taskId, fingerprint, ctxSnapshot, ttlMs } = {}) {
  if (!taskId || !fingerprint) {
    throw new Error('execution token requires taskId and fingerprint');
  }
  const now = Date.now();
  const token = {
    v: TOKEN_VERSION,
    taskId: String(taskId),
    fingerprint: String(fingerprint),
    ctxSnapshotHash: sha256(stableStringify(ctxSnapshot ?? null)),
    expiresAt: now + (Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS),
    nonce: crypto.randomBytes(16).toString('hex'),
  };
  return { token, tokenHash: sha256(stableStringify(token)) };
}

/**
 * 校验并消耗（单次）。任一失败不消耗（除重放外——重放本身即违规事实）。
 * @param {{ token: object, taskId?: string, fingerprint?: string, ctxSnapshot?: object, now?: number }} input
 * @returns {{ ok: true, tokenHash: string } | { ok: false, reason: string, detail?: object }}
 */
function verifyAndConsumeExecutionToken({ token, taskId, fingerprint, ctxSnapshot, now, expect } = {}) {
  if (!token || typeof token !== 'object' || token.v !== TOKEN_VERSION) {
    return { ok: false, reason: 'execution_token_invalid' };
  }
  // expect 是签发点写入凭据的「期望绑定」快捷形态（执行边界不必重建计算参数即可对账）。
  const wantTask = taskId !== undefined ? taskId : (expect && expect.taskId);
  const wantFingerprint = fingerprint !== undefined ? fingerprint : (expect && expect.fingerprint);
  const wantCtx = ctxSnapshot !== undefined ? ctxSnapshot : (expect ? expect.ctxSnapshot : undefined);
  const at = Number.isFinite(now) ? now : Date.now();
  if (!Number.isFinite(token.expiresAt) || at > token.expiresAt) {
    return { ok: false, reason: 'execution_token_expired', detail: { expiresAt: token.expiresAt || null } };
  }
  if (wantTask && String(token.taskId) !== String(wantTask)) {
    return { ok: false, reason: 'execution_token_task_mismatch', detail: { tokenTaskId: token.taskId, expected: String(wantTask) } };
  }
  if (wantFingerprint && String(token.fingerprint) !== String(wantFingerprint)) {
    return { ok: false, reason: 'execution_token_fingerprint_mismatch', detail: { tokenFingerprint: token.fingerprint } };
  }
  if (wantCtx !== undefined) {
    const expected = sha256(stableStringify(wantCtx ?? null));
    if (token.ctxSnapshotHash !== expected) {
      return { ok: false, reason: 'execution_token_ctx_rewritten' };
    }
  }
  if (consumedNonces.has(token.nonce)) {
    return { ok: false, reason: 'execution_token_replayed', detail: { nonce: token.nonce } };
  }
  // L3-5（L-16）：登记时惰性清扫过期项（nonce 有 TTL——过期项回收后 Set 语义不变）
  const nowMs = Date.now();
  if (consumedNonces.size > 0) {
    for (const [nonce, expiresAt] of consumedNonces) {
      if (expiresAt <= nowMs) consumedNonces.delete(nonce);
    }
  }
  consumedNonces.set(token.nonce, nowMs + DEFAULT_TTL_MS);
  return { ok: true, tokenHash: sha256(stableStringify(token)) };
}

/**
 * 解析执行准入强制档（2026-12-23 用户裁决「行」后默认 enforce）：
 * - 显式 PETRI_EXEC_ADMISSION=0 / observe → 'observe'（回退/排障杀开关）
 * - 其余（未设 / '1' / 'enforce'）→ 'enforce'
 */
function resolveExecutionAdmissionMode(env = process.env) {
  const raw = env && typeof env.PETRI_EXEC_ADMISSION === 'string'
    ? env.PETRI_EXEC_ADMISSION.trim().toLowerCase()
    : '';
  if (raw === '0' || raw === 'observe') return 'observe';
  return 'enforce';
}

/**
 * 执行边界消费入口（POST-S7 H1/B-04；2026-12-23 默认 enforce）。
 *
 * 把「策略判定点签发的凭据」与「真正执行」焊成一条可审计闭环：执行边界出示
 * handlerOptions.executionAdmission 并在此消耗。
 *
 * 三态：
 *   enforce（默认）+ 凭据有效 → { ok: true, mode: 'enforce', reason: 'execution_admission_consumed' }
 *   enforce（默认）+ 缺失/无效 → { ok: false, mode: 'enforce', reason }（拒绝执行）
 *   observe（PETRI_EXEC_ADMISSION=0）→ 放行但透出 verdict:false 与真实原因供审计。
 *
 * @param {object} handlerOptions 拦截器透传的选项（含 executionAdmission）
 * @param {NodeJS.ProcessEnv} [env] 环境变量注入（默认 process.env）
 * @returns {{ ok: boolean, mode: 'enforce'|'observe', verdict: boolean, reason: string, detail?: object, tokenHash?: string }}
 */
function consumeExecutionAdmission(handlerOptions, env = process.env) {
  const admission = handlerOptions && handlerOptions.executionAdmission;
  const mode = admission && (admission.enforcement === 'enforce' || admission.enforcement === 'observe')
    ? admission.enforcement
    : resolveExecutionAdmissionMode(env);
  // L3-6（蓝图 L-15）：ok 与 verdict 分离——ok=放行与否（observe 恒 true，兼容语义），
  // verdict=准入判定真实结论（observe 下重放/过期/缺凭据四类 ok:true 但 verdict:false，
  // 可审计）。缺 verdict 字段的旧消费方零影响（additive）。
  if (admission && admission.issuanceFailed) {
    // 签发点已如实标记「这次没有凭据」：不得退化成 missing 把原因抹平。
    return {
      ok: mode === 'observe',
      mode,
      verdict: false,
      reason: admission.reasonCode || 'execution_admission_issue_failed',
      detail: admission.detail ? { detail: admission.detail } : undefined,
    };
  }
  if (!admission || !admission.token) {
    return { ok: mode === 'observe', mode, verdict: false, reason: 'execution_admission_missing' };
  }
  const decision = verifyAndConsumeExecutionToken({
    token: admission.token,
    expect: admission.expect,
  });
  if (decision.ok) {
    return { ok: true, mode, verdict: true, reason: 'execution_admission_consumed', tokenHash: decision.tokenHash };
  }
  return { ok: mode === 'observe', mode, verdict: false, reason: decision.reason, detail: decision.detail };
}

/** observe 模式辅助：只判定不消耗（enforcement 关闭时的同构判定面）。 */
function inspectExecutionToken(input) {
  if (!input || !input.token) return { ok: false, reason: 'execution_token_invalid' };
  const probe = { ...input.token };
  const decision = verifyAndConsumeExecutionToken({ ...input, token: probe });
  if (decision.ok) {
    // inspect 不消耗：把试探 nonce 从消耗集合移除
    consumedNonces.delete(probe.nonce);
  }
  return decision;
}

/** 测试缝：清空消耗集合（进程内单次语义不跨进程）。 */
function _resetConsumedNonces() {
  consumedNonces.clear();
}

module.exports = {
  issueExecutionToken,
  verifyAndConsumeExecutionToken,
  inspectExecutionToken,
  consumeExecutionAdmission,
  resolveExecutionAdmissionMode,
  TOKEN_VERSION,
  DEFAULT_TTL_MS,
  _resetConsumedNonces,
};
