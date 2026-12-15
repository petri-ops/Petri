'use strict';

/**
 * helpers/loop-orchestrator/harness-integration.js — Harness v2 主链接线薄层。
 *
 * 把 loop-orchestrator / post-turn 里的 Harness 逻辑收进独立模块，主文件只留薄调用：
 *   - initHarnessRun：主链（primary+项目会话）从 loop 起点建 LoopRun 并回填 checkpoint；
 *   - createReplayEnvelope / applyHarnessToolGuards：恢复幂等重放 + 每产物验证/重试/回滚；
 *   - computeLiveToolTier：审批分级标签（只读自动/写入审批/破坏确认 + 用户规则）；
 *   - collectPlanGoalGaps / buildPostTurnFailure：Plan 缺口与失败解释。
 * 不反向 require loop-orchestrator.js（避免新环）。
 */

const {
  createHarnessRunState,
  makeHarnessDecisionVerifier,
  explainHarnessFailure,
} = require('../../kernel/harness/harness-state.js');
const {
  classifyApprovalTier,
  explainTier: explainHarnessTier,
} = require('../../kernel/harness/approval-tiers.js');


function createHarnessIntegration(deps = {}) {
  const {
    TOOL_CONTRACT_VERSION,
    MAX_VERIFY_RETRIES,
    getToolContract = () => null,
    policy = {},
    getProject = () => null,
    getLatestContextCheckpoint = () => null,
    getActivePlanForUser = () => null,
  } = deps || {};

function computeLiveToolTier(name, args, toolCtx) {
  let contract = null;
  let mutating = false;
  let guard = null;
  let userRule = null;
  try {
    contract = getToolContract(name);
  } catch { contract = null; }
  try {
    mutating = Boolean(policy.effectiveOperation(name, args || {}, contract).mutating);
    if (mutating) {
      guard = policy.evaluateDynamicGuards(name, args || {});
      userRule = policy.evaluateUserRules(name, args || {}, toolCtx || {});
    }
  } catch { /* classification best-effort，不影响主链 */ }
  const mcpApproval = toolCtx && toolCtx.mcpApproval ? toolCtx.mcpApproval : null;
  const info = classifyApprovalTier({ mutating, contract, guard, mcpApproval, userRule });
  return { ...info, explanation: explainHarnessTier(info, { guard, userRule, toolName: name, mcpApproval }) };
}

function initHarnessRun({ toolCtx, kind, context, ensureLoop, getLoopRunId, noteSilentCatch = () => {} } = {}) {
  const eligible = Boolean(
    toolCtx && toolCtx.taskId && toolCtx.projectId && toolCtx.conversationId && kind !== 'subagent'
  );
  if (!eligible) return null;
  try {
    if (typeof ensureLoop === 'function') ensureLoop();
    const loopRunId = typeof getLoopRunId === 'function' ? getLoopRunId() : null;
    const projectRow = getProject(toolCtx.projectId);
    const workspaceRoot = projectRow && typeof projectRow.workspace_path === 'string' ? projectRow.workspace_path : null;
    const contractRaw = context && (context.verification || (context.harness && context.harness.verification));
    let restored = null;
    try {
      const latestCheckpoint = getLatestContextCheckpoint(toolCtx.projectId, toolCtx.conversationId);
      const snapshot = latestCheckpoint && latestCheckpoint.harnessState;
      // 重启恢复：启动清扫会把旧 running LoopRun 标 failed(recovery_required)，resume 任务
      // 会建新 LoopRun；context.harnessResume=true 时允许按会话最新 checkpoint 回填。
      const resumeFromCheckpoint = Boolean(context && context.harnessResume === true);
      if (snapshot && loopRunId && (resumeFromCheckpoint || !snapshot.loopRunId || snapshot.loopRunId === loopRunId)) {
        restored = snapshot;
      }
    } catch { restored = null; }
    return createHarnessRunState({
      loopRunId,
      taskId: toolCtx.taskId,
      projectId: toolCtx.projectId,
      conversationId: toolCtx.conversationId,
      workspaceRoot,
      verificationContract: contractRaw || null,
      restored,
      resumed: Boolean(restored),
    });
  } catch (error) {
    noteSilentCatch('harness_state_init', error);
    return null;
  }
}

function createReplayEnvelope({ name, traceId, callId, replayEntry }) {
  return {
    contractVersion: TOOL_CONTRACT_VERSION,
    traceId,
    callId,
    tool: name,
    status: 'success',
    terminationReason: 'success',
    durationMs: 0,
    truncated: false,
    sideEffects: { type: 'none', riskTier: 'R0', resources: [] },
    data: { ...((replayEntry && replayEntry.replay) || {}), idempotentReplay: true },
  };
}

async function executeToolWithHarness({
  harnessState,
  name,
  args,
  callId,
  traceId,
  iteration,
  toolCtx,
  outputOptions = null,
  registerCancel = null,
  releaseCancel = null,
  executeToolCall,
  emit = () => {},
} = {}) {
  const replayEntry = harnessState ? harnessState.lookupReplay(name, args) : null;
  const preImage = harnessState && !replayEntry ? harnessState.preImageFor(name, args) : null;
  const executeOnce = async () => {
    const signal = typeof registerCancel === 'function' ? registerCancel(callId, name) : undefined;
    const env = await executeToolCall(name, args, signal ? { ...toolCtx, toolCancelSignal: signal } : toolCtx, {
      traceId,
      callId,
      ...(outputOptions || {}),
    });
    if (typeof releaseCancel === 'function') releaseCancel(callId);
    return env;
  };
  let envelope;
  if (replayEntry) {
    envelope = createReplayEnvelope({ name, traceId, callId, replayEntry });
    emit({
      event: 'harness_idempotent_replay',
      tool: name,
      callId,
      iteration,
      actionKey: replayEntry.key,
      message: '恢复后检测到已完成动作，复用既有结果（幂等重放，未重复执行）',
    });
  } else {
    envelope = await executeOnce();
  }
  return { envelope, replayEntry, preImage, executeOnce };
}

async function applyHarnessToolGuards({
  harnessState,
  name,
  args,
  callId,
  iteration,
  envelope,
  preImage = null,
  toolCtx = null,
  retryExecute,
  emit = () => {},
  noteSilentCatch = () => {},
  localize = (data) => data,
} = {}) {
  if (!harnessState) return { envelope, patch: null };
  let nextEnvelope = envelope;
  let patch = null;
  try {
    let outcome = harnessState.completeAction({ name, args, result: nextEnvelope.data, preImage });
    if (outcome.needsRetry && typeof retryExecute === 'function') {
      harnessState.restore(preImage);
      nextEnvelope = await retryExecute();
      outcome = harnessState.completeAction({ name, args, result: nextEnvelope.data, preImage });
    }
    if (outcome.failure) {
      emit({
        event: 'harness_verification_failed',
        tool: name,
        callId,
        iteration,
        rolledBack: outcome.rolledBack === true,
        explanation: outcome.failure,
      });
    } else if (outcome.verified === true) {
      emit({
        event: 'harness_artifact_verified',
        tool: name,
        callId,
        iteration,
        path: outcome.artifact && outcome.artifact.path ? outcome.artifact.path : null,
        sha256: outcome.artifact && outcome.artifact.sha256 ? outcome.artifact.sha256 : null,
        bytes: outcome.artifact && outcome.artifact.bytes ? outcome.artifact.bytes : null,
        checks: outcome.verification && Array.isArray(outcome.verification.checks) ? outcome.verification.checks.length : 0,
      });
    }
    if (outcome.finalResult && outcome.finalResult !== nextEnvelope.data) {
      patch = localize(outcome.finalResult);
    }
  } catch (error) { noteSilentCatch('harness_complete_action', error); }
  try {
    const tierInfo = computeLiveToolTier(name, args, toolCtx);
    harnessState.recordTier(tierInfo.tier);
    if (tierInfo.tier !== 'read') {
      emit({
        event: 'harness_approval_tier',
        tool: name,
        callId,
        iteration,
        tier: tierInfo.tier,
        requirement: tierInfo.requirement,
        reasonCode: tierInfo.reasonCode,
        explanation: tierInfo.explanation,
      });
    }
  } catch (error) { noteSilentCatch('harness_tier', error); }
  return { envelope: nextEnvelope, patch };
}

function collectPlanGoalGaps(userId, conversationId) {
  try {
    const plan = getActivePlanForUser(userId, conversationId);
    if (!plan || !Array.isArray(plan.steps)) return [];
    return plan.steps
      .filter((step) => step && step.status !== 'done' && step.status !== 'skipped')
      .map((step) => `plan:${plan.id}:step:${step.n}`);
  } catch {
    return [];
  }
}

function buildPostTurnFailure({ harnessState, diagnosisExplanation = null, verifyVote = null, verifyVoteConsumed = false, decision = null } = {}) {
  if (!harnessState) return { failureExplanation: null, verifyFeedback: null };
  if (verifyVoteConsumed && verifyVote && verifyVote.verdict !== 'ready') {
    let contractResult = null;
    try { contractResult = harnessState.verifyContract(); } catch { contractResult = null; }
    return {
      failureExplanation: explainHarnessFailure({
        source: 'verification-contract',
        detail: verifyVote.detail || '验收条件未通过',
        contractResult,
      }),
      verifyFeedback: decision === 'retry' ? String(verifyVote.detail || '验收条件未通过') : null,
    };
  }
  if (diagnosisExplanation) return { failureExplanation: diagnosisExplanation, verifyFeedback: null };
  if (harnessState.hasPendingFailure()) {
    return { failureExplanation: harnessState.pendingFailures().slice(-1)[0] || null, verifyFeedback: null };
  }
  return { failureExplanation: null, verifyFeedback: null };
}

/**
 * 模型收尾前的验证门（真正自动重试）：契约/验证失败 → 注入失败原因并继续循环，
 * 上限 MAX_VERIFY_RETRIES；达上限不再重试，交 post-turn 决策器 block（禁宣称完成）。
 */
async function checkHarnessVerifyGate({ harnessState, streak = 0, messages = [], content = '' } = {}) {
  if (!harnessState) return { retry: false, streak };
  let vote = null;
  try {
    const verifier = makeHarnessDecisionVerifier(harnessState);
    vote = verifier ? await verifier({}) : null;
  } catch { vote = null; }
  if (!vote || !vote.verdict || vote.verdict === 'ready' || vote.verdict === 'unavailable') {
    return { retry: false, streak };
  }
  if (streak >= MAX_VERIFY_RETRIES) return { retry: false, streak };
  const nextStreak = streak + 1;
  const failure = buildPostTurnFailure({
    harnessState,
    verifyVote: vote,
    verifyVoteConsumed: true,
    decision: 'retry',
  });
  const feedback = failure.verifyFeedback || String(vote.detail || '验收条件未通过');
  messages.push({ role: 'assistant', content: String(content || '') });
  messages.push({
    role: 'system',
    content: `【Harness 验证未通过（自动重试 ${nextStreak}/${MAX_VERIFY_RETRIES}）】${feedback}。请修正未通过的验收项后重新交付；已完成的步骤不要重复。`,
  });
  return {
    retry: true,
    streak: nextStreak,
    events: [
      {
        event: 'harness_failure',
        decision: 'retry',
        reasonCode: 'VERIFY_RED_RETRY',
        explanation: failure.failureExplanation,
      },
      {
        event: 'harness_verification_retry',
        attempt: nextStreak,
        maxRetries: MAX_VERIFY_RETRIES,
        detail: String(vote.detail || '').slice(0, 200),
      },
    ],
  };
}

  return {
    computeLiveToolTier,
    initHarnessRun,
    createReplayEnvelope,
    executeToolWithHarness,
    applyHarnessToolGuards,
    collectPlanGoalGaps,
    buildPostTurnFailure,
    checkHarnessVerifyGate,
    makeHarnessDecisionVerifier,
    explainHarnessFailure,
  };
}

module.exports = { createHarnessIntegration };
