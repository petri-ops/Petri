'use strict';

/**
 * helpers/loop-orchestrator/run-persistence.js — runLoop 的运行/迭代持久化闭包。
 *
 * UPG-P0-04 从 loop-orchestrator.js 抽出 4 个 `_loop*` 持久化闭包：
 *   - initLoopRun（原 `_loopInit`）：run 建立或 resume 现场回填 + loop_phase 事件；
 *   - emitIterationEvent（原 `_loopEmitIterationEvent`）：loop_iteration 事件投影；
 *   - saveLoopCheckpoint（原 `_loopSaveCheckpoint`）：迭代 checkpoint 落库（失败留痕）；
 *   - persistProgressIteration（原 `_loopPersistProgressIteration`）：工具活动 → 进度迭代。
 *
 * 状态归属：runLoop 的 loopRunId / loopState / loopSequence / loopIterations 仍由
 * 主文件持有，本模块经 `applyState` 回调按**原写入时序**写回（不持有第二套状态）；
 * 事件仍经主文件 `_emit` 外发；`emitIterationEvent` / `saveLoopCheckpoint` 同时供
 * post-turn.js 复用。不反向 require loop-orchestrator.js（避免新环）。
 */

const {
  buildLoopRun,
  buildIteration,
  stableHash,
  REASON_CODES,
  normalizeLoopAutomationMode,
} = require('../../../packages/kernel/loop/loop-contract.js');
const {
  deriveObservedStateDigest,
  mapDecisionToIterationStatus,
} = require('../../../packages/kernel/loop/loop-controller.js');
const { logError } = require('../../../shared-backend/error-log');
const { buildIterationCheckpoint } = require('../../../packages/kernel/loop/loop-checkpoint.js');
const { isUserInputRequiredError } = require('../../../shared-backend/task-confirmation-hooks');
const {
  persistLoopRun,
  updateLoopRunStatus,
  getLoopRun,
  listLoopIterations,
  persistLoopIteration,
  saveContextCheckpoint,
  getToolJob,
} = require('../../db');

/**
 * 建立本 run 的 loop run，或在同会话存在可续跑 run 时恢复现场。
 * 等价于原 `_loopInit(projectId, conversationId)`（首调幂等；loopRunId 已置则 no-op）。
 * @param {object} d
 * @param {string|null} d.loopRunId 当前 loopRunId（已置则直接返回）
 * @param {object} d.executionPolicy runLoop config.executionPolicy
 * @param {object} d.context runLoop config.context
 * @param {object} d.toolCtx runLoop toolCtx
 * @param {string} d.kind runLoop config.kind
 * @param {string|null} d.parentLoopRunId runLoop config.parentLoopRunId
 * @param {(where: string, e: unknown) => void} d.noteSilentCatch 有界静默 catch 留痕
 * @param {(evt: object) => void} d.emit 主文件事件外发（_emit）
 * @param {(next: object) => void} d.applyState 状态写回（loopRunId/loopState/loopIterations/loopSequence）
 */
function initLoopRun({
  loopRunId,
  executionPolicy,
  context,
  toolCtx,
  kind,
  parentLoopRunId,
  noteSilentCatch,
  emit,
  applyState,
}, projectId, conversationId) {
  if (loopRunId) return;
  const pid = String(projectId || '');
  const cid = String(conversationId || '');
  const executionIntent = executionPolicy.allowExecution ? 'task_execute' : 'task_draft';
  const automationMode = normalizeLoopAutomationMode(
    context && context.automationMode,
    toolCtx.accessMode === 'full' ? 'trusted' : 'guided',
  );

  let resumed = null;
  if (kind !== 'subagent') {
    try {
      resumed = require('../../db').getActiveLoopRunForConversation(pid, cid);
    } catch { resumed = null; }
  }

  if (resumed && resumed.loopRunId) {
    const resumedRunId = resumed.loopRunId;
    const resumedState = resumed.loopStatus === 'planned' ? 'running' : resumed.loopStatus;
    let resumedIterations = [];
    let resumedSequence = 0;
    try {
      const prior = listLoopIterations(resumedRunId, { limit: 500 }) || [];
      resumedIterations = prior.slice().sort((a, b) => (a.sequence || 0) - (b.sequence || 0));
      resumedSequence = resumedIterations.reduce((m, it) => Math.max(m, it.sequence || 0), 0);
    } catch {
      resumedIterations = [];
      resumedSequence = 0;
    }
    applyState({
      loopRunId: resumedRunId,
      loopState: resumedState,
      loopIterations: resumedIterations,
      loopSequence: resumedSequence,
    });
    if (resumed.loopStatus === 'planned' && executionPolicy.allowExecution) {
      try {
        updateLoopRunStatus(resumedRunId, {
          loopStatus: 'running',
          hash: resumed.hash,
          json: JSON.stringify(resumed.record || {}),
          updatedAt: new Date().toISOString(),
        });
      } catch (e) { noteSilentCatch('loop_resume_persist', e); }
    }
    emit({
      event: 'loop_phase',
      phase: 'resumed',
      loopRunId: resumedRunId,
      automationMode: resumed.automationMode || automationMode,
      executionIntent: resumed.executionIntent || executionIntent,
      resumedFromSequence: resumedSequence,
    });
    return;
  }

  const taskSpecHash = stableHash({
    projectId: pid,
    conversationId: cid,
    executionIntent,
  });
  const run = buildLoopRun({
    projectId: pid,
    conversationId: cid,
    taskSpecRef: taskSpecHash,
    automationMode,
    executionIntent,
    loopStatus: 'running',
    kind,
    parentLoopRunId,
    metadata: { taskSpecHash },
  });
  applyState({ loopRunId: run.loopRunId, loopState: 'running' });
  persistLoopRun(run);
  emit({
    event: 'loop_phase',
    phase: 'started',
    loopRunId: run.loopRunId,
    automationMode,
    executionIntent,
  });
}

/**
 * 外发 loop_iteration 事件（等价于原 `_loopEmitIterationEvent`）。
 * @param {object} d
 * @param {string} d.loopRunId
 * @param {object} d.iteration buildIteration 产物
 * @param {string|null} [d.actionKey] 提议动作键（可空；哈希随事件外发）
 * @param {(evt: object) => void} d.emit 主文件事件外发（_emit）
 */
function emitIterationEvent({ loopRunId, iteration, actionKey, emit }) {
  emit({
    event: 'loop_iteration',
    loopRunId,
    iterationId: iteration.iterationId,
    sequence: iteration.sequence,
    decision: iteration.decision,
    decisionReasonCode: iteration.decisionReasonCode,
    publicConclusion: iteration.publicConclusion,
    status: iteration.status,
    proposedActionKey: actionKey || null,
    actionKeyHash: actionKey ? stableHash(actionKey) : null,
  });
}

/**
 * 持久化迭代 checkpoint（等价于原 `_loopSaveCheckpoint`）；失败经 logError 留痕。
 * @param {object} d
 * @param {string} d.loopRunId
 * @param {object} d.iteration
 * @param {string} d.projectId
 * @param {string} d.conversationId
 * @param {object} [d.extra]
 */
function saveLoopCheckpoint({ loopRunId, iteration, projectId, conversationId, extra = {} }) {
  if (!loopRunId || !iteration || !iteration.iterationId) return;
  try {
    const cp = buildIterationCheckpoint({
      loopRunId,
      loopRunHash: iteration.hash,
      sequence: iteration.sequence,
      observedStateDigest: iteration.observedStateDigest || iteration.hash,
      goalGapIds: iteration.goalGapIds || [],
      decision: iteration.decision,
      decisionReasonCode: iteration.decisionReasonCode,
      publicConclusion: iteration.publicConclusion,
      status: iteration.status,
      proposedActionHash: extra.proposedActionHash || null,
      validatorResults: extra.validatorResults || [],
      repairAttempt: extra.repairAttempt || null,
      toolJobId: extra.toolJobId || null,
      artifactIds: extra.artifactIds || [],
      costSnapshot: extra.costSnapshot || null,
      harnessState: extra.harnessState || null,
      failureExplanation: extra.failureExplanation || null,
    });
    saveContextCheckpoint({
      ...cp,
      projectId: String(projectId || ''),
      conversationId: String(conversationId || ''),
      sourceDigest: cp.observedStateDigest || cp.checkpointId,
    });
  } catch (error) {
    // 第二轮 harness 评估 M3：checkpoint 写失败不再静默（与第一轮 OB-004 同向留痕）
    logError('checkpoint_write_failed', error, { loopRunId: loopRunId || null, conversationId: conversationId || null });
  }
}

/**
 * 工具活动 → 进度迭代落库（等价于原 `_loopPersistProgressIteration`）。
 * @param {object} d
 * @param {string|null} d.loopRunId
 * @param {number} d.loopSequence 当前迭代序号（递增 1 后写回 applyState）
 * @param {Array} d.loopIterations 已持久化迭代数组（原地 push）
 * @param {number} d.providerIteration 当前 provider 迭代号（1 起）
 * @param {object} d.assistantProgress 进度 recorder
 * @param {object} d.toolCtx runLoop toolCtx
 * @param {object} d.assistantToolActivities 工具活动 recorder
 * @param {object} d.toolResultEventsByCallId 工具结果事件表（callId → 事件）
 * @param {(evt: object) => void} d.emit 主文件事件外发（_emit）
 * @param {(next: object) => void} d.applyState 状态写回（loopSequence）
 * @returns {object|null} 新建并持久化的 iteration（无活动/未建 run 时 null）
 */
function persistProgressIteration({
  loopRunId,
  loopSequence,
  loopIterations,
  providerIteration,
  assistantProgress,
  toolCtx,
  assistantToolActivities,
  toolResultEventsByCallId,
  harnessState = null,
  emit,
  applyState,
}) {
  if (!loopRunId) return null;
  const batch = assistantToolActivities
    .snapshot()
    .filter((activity) => activity.iteration === providerIteration);
  if (batch.length === 0) return null;

  const runToolJobs = batch
    .filter((activity) => activity.name === 'run_tool' && activity.callId)
    .map((activity) => {
      const event = toolResultEventsByCallId[activity.callId];
      const resultData = event?.toolResult?.data || {};
      const toolJobId = event?.toolJobId || resultData.toolJobId || null;
      let job = null;
      if (toolJobId) {
        // best-effort：Job 真值读取失败时按事件载荷兜底（与抽取前语义一致，失败不阻断迭代落库）。
        try { job = getToolJob(toolJobId) || null; } catch { /* 保留事件载荷兜底 */ }
      }
      const resultFailed = resultData.ok === false || Boolean(resultData.error);
      return {
        id: toolJobId || activity.callId,
        toolJobId,
        toolId: job?.tool_id || resultData.toolId || null,
        status: job?.status || (
          resultFailed
            ? 'failed'
            : activity.status === 'success'
            ? 'completed'
            : activity.status === 'awaiting_confirmation'
              ? 'pending'
              : 'failed'
        ),
        error: job?.error || resultData.error || resultData.message || null,
        requiresUserInput: isUserInputRequiredError(resultData.error),
        finished_at: job?.completed_at || null,
      };
    });
  const failedCount = runToolJobs.filter((job) => ['failed', 'blocked'].includes(job.status)).length;
  const pendingCount = runToolJobs.filter((job) => ['pending', 'queued', 'running'].includes(job.status)).length;
  const completedTools = [...new Set(runToolJobs
    .filter((job) => job.status === 'completed')
    .map((job) => job.toolId)
    .filter(Boolean))];
  const latestProgress = assistantProgress
    .snapshot()
    .filter((progress) => progress.iteration === providerIteration)
    .slice(-1)[0]?.content;

  let decision = 'continue';
  let reasonCode = REASON_CODES.TOOL_SUCCEEDED;
  let publicConclusion = latestProgress || `本阶段已完成 ${batch.length} 项操作，继续推进。`;
  if (failedCount > 0) {
    const requiresUserInput = runToolJobs.some((job) => job.requiresUserInput);
    decision = requiresUserInput ? 'wait' : 'retry';
    reasonCode = requiresUserInput
      ? REASON_CODES.USER_INPUT_REQUIRED
      : REASON_CODES.TRANSIENT_RUNTIME_RETRY;
    publicConclusion = requiresUserInput
      ? '执行前置条件不完整，未创建非法 Job；需要补齐关键输入或科学确认。'
      : `本阶段有 ${failedCount} 个工具任务未成功，已保留 Job 证据并进入自动诊断。`;
  } else if (pendingCount > 0) {
    decision = 'wait';
    publicConclusion = `本阶段有 ${pendingCount} 个工具任务仍在执行或等待，继续监控。`;
  } else if (completedTools.length > 0) {
    publicConclusion = `${completedTools.join('、')} 已生成真实 Job/Artifact，继续验证下游目标。`;
  }

  const nextSequence = loopSequence + 1;
  applyState({ loopSequence: nextSequence });
  const parentHash = loopIterations.length > 0
    ? loopIterations[loopIterations.length - 1].hash
    : null;
  const iteration = buildIteration({
    loopRunId,
    sequence: nextSequence,
    observedStateDigest: deriveObservedStateDigest({
      toolJobs: runToolJobs,
      conversationSummary: publicConclusion,
      dagProgress: { providerIteration, persistedIterations: loopIterations.length },
    }),
    goalGapIds: [],
    proposedAction: null,
    decision,
    decisionReasonCode: reasonCode,
    publicConclusion,
    status: mapDecisionToIterationStatus(decision),
    parentIterationHash: parentHash,
    createdAt: new Date().toISOString(),
  }, {
    validatorResults: [],
    repairAttempt: null,
    costSnapshot: null,
  });
  persistLoopIteration(iteration);
  loopIterations.push(iteration);
  saveLoopCheckpoint({
    loopRunId,
    iteration,
    projectId: toolCtx.projectId,
    conversationId: toolCtx.conversationId,
    extra: {
      toolJobId: runToolJobs.slice(-1)[0]?.toolJobId || null,
      ...(harnessState ? { harnessState } : {}),
    },
  });
  emitIterationEvent({ loopRunId, iteration, actionKey: null, emit });
  return iteration;
}

/**
 * 阶段终态持久化 + loop_phase 事件外发（等价于原 loop-orchestrator 内 `_loopPersistPhase`）。
 * @param {{ loopRunId: string|null, nextStatus: string, publicConclusion?: string|null, emit: (evt: object) => void }} d
 */
function persistLoopPhase({ loopRunId, nextStatus, publicConclusion, emit }) {
  if (!loopRunId || !nextStatus || nextStatus === 'running') return;
  try {
    const current = getLoopRun(loopRunId);
    if (!current || current.loopStatus === nextStatus) return;
    updateLoopRunStatus(loopRunId, {
      loopStatus: nextStatus,
      hash: current.hash,
      json: JSON.stringify({
        ...(current.record || {}),
        loopStatus: nextStatus,
        publicConclusion: publicConclusion || null,
        completedAt: ['completed', 'failed', 'cancelled'].includes(nextStatus) ? new Date().toISOString() : null,
      }),
      updatedAt: new Date().toISOString(),
    });
    emit({
      event: 'loop_phase',
      phase: nextStatus,
      loopRunId,
      publicConclusion: publicConclusion || undefined,
      automationMode: current.automationMode,
      executionIntent: current.executionIntent,
    });
  } catch (error) {
    logError('loop_phase_persist_failed', error, { loopRunId: loopRunId || null });
  }
}

module.exports = {
  initLoopRun,
  emitIterationEvent,
  saveLoopCheckpoint,
  persistProgressIteration,
  persistLoopPhase,
};
