'use strict';

/**
 * helpers/loop-orchestrator/post-turn.js — runLoop 轮后收口段（校验/诊断/决策/迭代持久化）。
 *
 * UPG-P0-04 从 loop-orchestrator.js 抽出（原 1289–1575 行「if (loopRunId)」块）：
 *   - 工具活动 → toolJobs 真值（loopArtifactCache 填充）与 artifact 校验；
 *   - 失败诊断与修复策略选择（diagnoseFailure / selectRepairStrategy）；
 *   - 假成功判定、取消/控制器终止分支、BLOCK-335 判据驱动决策、
 *     BLOCK-520 P2 目标证据验证器（只观测不改写 decision）；
 *   - 迭代落库、checkpoint、loop_iteration 事件与 loop_phase 终态持久化。
 *
 * 入参显式传入，返回更新后的 loop 状态标量（主文件仍持有 let 变量）；
 * loopArtifactCache / loopIterations 原地更新，事件与阶段持久化经注入回调原序外发。
 * 不反向 require loop-orchestrator.js。
 */

const { buildIteration, REASON_CODES } = require('../../../packages/kernel/loop/loop-contract.js');
const {
  deriveObservedStateDigest,
  mapDecisionToIterationStatus,
} = require('../../../packages/kernel/loop/loop-controller.js');
const { validateArtifact } = require('../../../packages/kernel/loop/loop-validator-registry.js');
const { diagnoseFailure } = require('../../../packages/kernel/loop/loop-failure-diagnoser.js');
const { selectRepairStrategy } = require('../../../packages/kernel/loop/loop-repair-strategy.js');
const { isUserInputRequiredError } = require('../../../shared-backend/task-confirmation-hooks');
const { getToolJob, persistLoopIteration } = require('../../db');
const { decideIterationOutcome } = require('../decision/loop-decision');
const { extractArtifactFiles } = require('./result-cards');
const { saveLoopCheckpoint, emitIterationEvent } = require('./run-persistence');
const { collectPlanGoalGaps, buildPostTurnFailure, explainHarnessFailure } = require('./harness-integration');

/**
 * 轮后收口处理：仅 loopRunId 存在时执行；未建 run 时原样返回状态。
 *
 * @param {object} d
 * @param {string|null} d.loopRunId
 * @param {number} d.loopSequence
 * @param {Array} d.loopIterations
 * @param {object} d.loopArtifactCache
 * @param {boolean} d.loopAbortedByController
 * @param {boolean} d.cancellationObserved
 * @param {boolean} d.modelFinalized
 * @param {string|null} d.loopState 当前 loop 状态（取消/complete/block/wait 时更新）
 * @param {string|null} d.loopPublicConclusion 当前对外结论（随状态同步）
 * @param {number} d.verifyRedStreak BLOCK-335 跨迭代验证红连续计数
 * @param {object} d.assistantProgress
 * @param {object} d.assistantToolActivities
 * @param {object} d.toolResultEventsByCallId
 * @param {Function|null|undefined} d.decisionVerifier
 * @param {Function|null|undefined} d.goalVerifier
 * @param {object} d.toolCtx
 * @param {object|undefined} d.context
 * @param {string} d.userId
 * @param {(evt: object) => void} d.emit 主文件事件外发（_emit）
 * @param {(nextStatus: string, publicConclusion: string|null|undefined) => void} d.persistPhase 主文件 _loopPersistPhase
 * @param {(where: string, e: unknown) => void} d.noteSilentCatch
 * @param {(next: object) => void} d.applyState 状态写回（loopSequence / loopState / loopPublicConclusion / verifyRedStreak；与原闭包同点写入，异常中止时已写状态不丢）
 * @returns {Promise<{loopSequence: number, loopIterations: Array, loopState: string|null, loopPublicConclusion: string|null, verifyRedStreak: number}>}
 */
async function processPostTurn({
  loopRunId,
  loopSequence,
  loopIterations,
  loopArtifactCache,
  loopAbortedByController,
  cancellationObserved,
  modelFinalized,
  loopState,
  loopPublicConclusion,
  verifyRedStreak,
  assistantProgress,
  assistantToolActivities,
  toolResultEventsByCallId,
  decisionVerifier,
  goalVerifier,
  harnessState = null,
  toolCtx,
  context,
  userId,
  emit,
  persistPhase,
  noteSilentCatch,
  applyState,
}) {
  if (!loopRunId) {
    return { loopSequence, loopIterations, loopState, loopPublicConclusion, verifyRedStreak };
  }
  let sequence = loopSequence;
  let state = loopState;
  let conclusion = loopPublicConclusion;
  let nextVerifyRedStreak = verifyRedStreak;
  const applyOutcome = (nextState, nextConclusion) => {
    state = nextState;
    conclusion = nextConclusion;
    applyState({ loopState: nextState, loopPublicConclusion: nextConclusion });
  };
  let verifyFeedback = null;
  const goalGapIds = harnessState ? collectPlanGoalGaps(userId, toolCtx && toolCtx.conversationId) : [];

  const activities = assistantToolActivities.snapshot();
  const toolJobs = activities
    .filter((a) => a.name === 'run_tool' && a.callId)
    .map((a) => {
      const evt = toolResultEventsByCallId[a.callId];
      const resultData = evt && evt.toolResult && evt.toolResult.data
        ? evt.toolResult.data
        : {};
      const toolJobId = evt?.toolJobId || resultData.toolJobId || null;
      let jobTruth = null;
      if (toolJobId) {
        try {
          jobTruth = getToolJob(toolJobId) || null;
          if (jobTruth) {
            const parsed = jobTruth.result_json ? JSON.parse(jobTruth.result_json) : null;
            loopArtifactCache[toolJobId] = {
              toolJobId,
              job: jobTruth,
              result_json: parsed,
              files: extractArtifactFiles(parsed),
            };
          }
        } catch (e) { noteSilentCatch('tool_result_parse', e); }
      }
      const resultFailed = resultData.ok === false || Boolean(resultData.error);
      const status = jobTruth
        ? jobTruth.status
        : resultFailed
          ? 'failed'
          : (evt && evt.toolResult && evt.toolResult.status)
            ? evt.toolResult.status
            : (a.status === 'error' ? 'failed' : a.status === 'success' ? 'completed' : 'unknown');
      return {
        toolJobId: toolJobId || null,
        toolId: jobTruth?.tool_id || resultData.toolId || evt?.toolId || null,
        callId: a.callId,
        name: a.name,
        status,
        iteration: a.iteration,
        jobTruth,
        error: jobTruth?.error || resultData.error || resultData.message || null,
        reasonCode: resultData.reasonCode || resultData.reason_code || null,
        requiresUserInput: isUserInputRequiredError(resultData.error),
      };
    });

  // Validator check
  const validatorResults = [];
  for (const job of toolJobs) {
    if (!job.toolJobId || !loopArtifactCache[job.toolJobId]) continue;
    const cache = loopArtifactCache[job.toolJobId];
    if (!cache.result_json) continue;
    const sources = [
      ...(cache.result_json.artifacts || []),
      ...(cache.result_json.outputs || []),
      ...(cache.result_json.files || []),
    ];
    for (const item of sources) {
      if (!item || typeof item !== 'object') continue;
      const artifact = {
        kind: item.type || item.kind || cache.result_json.toolId || 'unknown',
        type: item.type || item.kind || 'unknown',
        name: item.name || item.filename || 'unknown',
        url: item.url || null,
        metadata: item,
      };
      try {
        const vr = validateArtifact(artifact, {
          toolJobId: job.toolJobId,
          projectId: toolCtx.projectId,
          userId,
        });
        if (vr.overallStatus !== 'unavailable' || (vr.findings && vr.findings.length > 0)) {
          validatorResults.push({ ...vr, toolJobId: job.toolJobId, artifactName: artifact.name });
        }
      } catch (e) { noteSilentCatch('validator_result_parse', e); }
    }
  }

  // Failure diagnosis and repair
  let repairAttempt = null;
  let diagnosis = null;
  let diagnosisExplanation = null;
  const failedJobs = toolJobs.filter((job) => ['failed', 'blocked'].includes(job.status));
  if (failedJobs.length > 0) {
    const primaryFailed = failedJobs.find((j) => j.toolJobId) || failedJobs[0];
    try {
      diagnosis = diagnoseFailure(
        {
          tool_id: primaryFailed.jobTruth ? primaryFailed.jobTruth.tool_id : null,
          error: primaryFailed.jobTruth ? primaryFailed.jobTruth.error : primaryFailed.error,
          reason_code: primaryFailed.reasonCode,
          status: primaryFailed.jobTruth ? primaryFailed.jobTruth.status : primaryFailed.status,
        },
        {
          toolId: primaryFailed.jobTruth ? primaryFailed.jobTruth.tool_id : null,
          artifactValidationResults: validatorResults.filter((vr) => vr.toolJobId === primaryFailed.toolJobId),
        }
      );
    } catch (e) {
      diagnosis = {
        faultType: 'unknown_failure',
        defaultBehavior: 'require_user',
        strategies: ['ask_user_design'],
        message: `诊断失败: ${e.message}`,
        confidence: 0.1,
      };
    }
    if (diagnosis) {
      try {
        const repairCtx = {
          parentJobId: primaryFailed.toolJobId,
          originalToolId: primaryFailed.jobTruth ? primaryFailed.jobTruth.tool_id : null,
          originalParams: primaryFailed.jobTruth && primaryFailed.jobTruth.params_json
            ? JSON.parse(primaryFailed.jobTruth.params_json)
            : null,
          originalInputs: null,
          parentArtifactIds: [],
          dag: null,
          fallbackProvider: null,
        };
        repairAttempt = selectRepairStrategy(diagnosis, repairCtx);
      } catch (e) { noteSilentCatch('repair_strategy_select', e); }
      if (harnessState) {
        try {
          diagnosisExplanation = explainHarnessFailure({
            diagnosis,
            toolName: primaryFailed.toolId || primaryFailed.name || null,
          });
        } catch { diagnosisExplanation = null; }
      }
    }
  }

  // State digest
  const stateDigest = deriveObservedStateDigest({
    toolJobs: toolJobs.map((job) => ({
      id: job.toolJobId || job.callId,
      status: job.status,
      error: job.jobTruth && job.jobTruth.error,
      finished_at: job.jobTruth && job.jobTruth.completed_at,
    })),
    conversationSummary: assistantProgress.snapshot().slice(-1)[0]?.content || '',
    dagProgress: {
      persistedIterations: loopIterations.length,
      toolActivities: activities.length,
    },
  });

  const activeJobs = toolJobs.filter((j) => j.status === 'running' || j.status === 'pending');
  const unresolvedFailedJobs = failedJobs.filter((_job) => !repairAttempt || !repairAttempt.repaired);

  // False success check
  const falseSuccessJobs = [];
  for (const failed of unresolvedFailedJobs) {
    if (!failed.toolJobId || !loopArtifactCache[failed.toolJobId]) continue;
    const cache = loopArtifactCache[failed.toolJobId];
    if (!cache.files || cache.files.length === 0) continue;
    const truth = cache.result_json?.artifactTruth;
    if (!truth || truth.status !== 'valid') {
      falseSuccessJobs.push(failed.toolJobId);
    }
  }

    if (cancellationObserved || loopAbortedByController) {
      sequence += 1;
      applyState({ loopSequence: sequence });
      const parentHash = loopIterations.length > 0 ? loopIterations[loopIterations.length - 1].hash : null;
    const iteration = buildIteration({
      loopRunId,
      sequence,
      observedStateDigest: stateDigest,
      goalGapIds,
      proposedAction: null,
      decision: 'cancel',
      decisionReasonCode: REASON_CODES.TRANSIENT_RUNTIME_RETRY,
      publicConclusion: cancellationObserved
        ? '用户取消。已完成的阶段已保留。'
        : 'Loop Controller 已终止任务。',
      status: 'skipped',
      parentIterationHash: parentHash,
      createdAt: new Date().toISOString(),
    }, {
      validatorResults: validatorResults.slice(),
      repairAttempt: null,
      costSnapshot: null,
    });
    try { persistLoopIteration(iteration); loopIterations.push(iteration); } catch { /* best-effort：迭代落库失败不阻断收尾（原裸 catch 语义不变） */ }
    saveLoopCheckpoint({
      loopRunId,
      iteration,
      projectId: toolCtx.projectId,
      conversationId: toolCtx.conversationId,
      extra: {
        validatorResults: validatorResults.slice(),
        ...(harnessState ? { harnessState: harnessState.toCheckpoint() } : {}),
      },
    });
      applyOutcome('cancelled', iteration.publicConclusion);
      emitIterationEvent({ loopRunId, iteration, actionKey: null, emit });
    persistPhase('cancelled', iteration.publicConclusion);
  } else {
    const requiresUserDecision = unresolvedFailedJobs.some((job) => job.requiresUserInput) ||
      (diagnosis?.defaultBehavior === 'require_user' || repairAttempt?.requiresUserAuth === true);

    // BLOCK-335 P0 — 判据驱动驾驶员：模型自报 complete 前先跑结构化验证投票。
    // 验证器不在场/抛错 = 无投票（现状语义零变化）；红票由 loop-decision 纯函数
    // 强制 retry（连续上限）→ block，模型自报 complete 不再单独有效。
    let verifyVote = null;
    if (typeof decisionVerifier === 'function') {
      try {
        const base = decideIterationOutcome({
          falseSuccessJobsCount: falseSuccessJobs.length,
          requiresUserDecision,
          unresolvedFailedJobsCount: unresolvedFailedJobs.length,
          activeJobsCount: activeJobs.length,
          modelFinalized,
          noActivities: activities.length === 0,
          verifyRedStreak: nextVerifyRedStreak,
          reasonCodes: REASON_CODES,
        });
        if (base.decision === 'complete') {
          verifyVote = await decisionVerifier({
            taskId: toolCtx.taskId,
            projectId: toolCtx.projectId,
            loopRunId,
            iteration: sequence,
          });
          if (verifyVote && verifyVote.verdict === 'ready') {
            nextVerifyRedStreak = 0;
            applyState({ verifyRedStreak: nextVerifyRedStreak });
          }
        }
      } catch { /* 验证器故障 = 无投票，现状语义；不把故障伪装成绿 */ }
    }

    const outcome = decideIterationOutcome({
      falseSuccessJobsCount: falseSuccessJobs.length,
      requiresUserDecision,
      unresolvedFailedJobsCount: unresolvedFailedJobs.length,
      activeJobsCount: activeJobs.length,
      modelFinalized,
      noActivities: activities.length === 0,
      verifyVote,
      verifyRedStreak: nextVerifyRedStreak,
      reasonCodes: REASON_CODES,
    });
    if (outcome.verifyVoteConsumed && verifyVote && verifyVote.verdict !== 'ready') {
      nextVerifyRedStreak += 1;
      applyState({ verifyRedStreak: nextVerifyRedStreak });
    }
    const decision = outcome.decision;
    const failureOutcome = harnessState
      ? buildPostTurnFailure({
        harnessState,
        diagnosisExplanation,
        verifyVote,
        verifyVoteConsumed: outcome.verifyVoteConsumed,
        decision,
      })
      : { failureExplanation: null, verifyFeedback: null };
    const failureExplanation = failureOutcome.failureExplanation;
    if (failureOutcome.verifyFeedback) verifyFeedback = failureOutcome.verifyFeedback;
    if (failureExplanation) {
      emit({
        event: 'harness_failure',
        loopRunId,
        sequence: sequence + 1,
        decision,
        reasonCode: outcome.decisionReasonCode,
        explanation: failureExplanation,
      });
    }

    // BLOCK-520 P2 OB-008 — 目标证据验证器：未传=零变化，观测 verdict 不改写 decision（行为裁决待主人）
    if (typeof goalVerifier === 'function' && (decision === 'complete' || decision === 'finalize')) {
      try {
        const gv = await goalVerifier({ taskId: toolCtx.taskId, projectId: toolCtx.projectId, loopRunId, iteration: sequence, context });
        if (gv && gv.verdict) emit({ event: 'goal_verdict', verdict: gv.verdict, reasonCodes: gv.reasonCodes || [] });
      } catch { /* 验证器故障 = 无证据投票，不伪装成绿也不阻断终止 */ }
    }
    const decisionReasonCode = outcome.decisionReasonCode;
    let publicConclusion = outcome.publicConclusion;
    if (publicConclusion === '') {
      publicConclusion = assistantProgress.snapshot().slice(-1)[0]?.content || '';
    }

    sequence += 1;
    applyState({ loopSequence: sequence });
    const parentHash = loopIterations.length > 0 ? loopIterations[loopIterations.length - 1].hash : null;
    const iteration = buildIteration({
      loopRunId,
      sequence,
      observedStateDigest: stateDigest,
      goalGapIds,
      proposedAction: null,
      decision,
      decisionReasonCode,
      publicConclusion,
      status: mapDecisionToIterationStatus(decision),
      parentIterationHash: parentHash,
      createdAt: new Date().toISOString(),
    }, {
      validatorResults: validatorResults.slice(),
      repairAttempt,
      costSnapshot: null,
    });
    try { persistLoopIteration(iteration); loopIterations.push(iteration); } catch { /* best-effort：迭代落库失败不阻断收尾（原裸 catch 语义不变） */ }
    saveLoopCheckpoint({
      loopRunId,
      iteration,
      projectId: toolCtx.projectId,
      conversationId: toolCtx.conversationId,
      extra: {
        validatorResults: validatorResults.slice(),
        repairAttempt,
        ...(harnessState ? { harnessState: harnessState.toCheckpoint() } : {}),
        ...(failureExplanation ? { failureExplanation } : {}),
      },
    });
    emitIterationEvent({ loopRunId, iteration, actionKey: null, emit });

    if (decision === 'complete') {
      applyOutcome('completed', iteration.publicConclusion);
      persistPhase('completed', iteration.publicConclusion);
    } else if (decision === 'block') {
      applyOutcome('blocked', iteration.publicConclusion);
      persistPhase('blocked', iteration.publicConclusion);
    } else if (decision === 'wait') {
      applyOutcome('waiting_for_user', iteration.publicConclusion);
      persistPhase('waiting_for_user', iteration.publicConclusion);
    }
  }
  return {
    loopSequence: sequence,
    loopIterations,
    loopState: state,
    loopPublicConclusion: conclusion,
    verifyRedStreak: nextVerifyRedStreak,
    verifyFeedback,
  };
}

module.exports = { processPostTurn };
