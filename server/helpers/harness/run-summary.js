'use strict';

/**
 * helpers/harness/run-summary.js — Harness v2 后台任务可观测投影（只读聚合，不写状态）。
 *
 * 单一事实源：task_events（事件面）+ loop_runs/loop_iterations（Loop 账本）+
 * context_checkpoints.harnessState（产物验证/幂等/检查点投影）+ copilot_plans（阶段进度）。
 * 不新建第二套任务状态：全部字段来自既有表；缺失即如实 null/空数组。
 */

const agentTaskStore = require('../../agent-task-store');

function readTaskParams(task) {
  const params = task && task.params && typeof task.params === 'object' ? task.params : {};
  const context = params.context && typeof params.context === 'object' ? params.context : {};
  return {
    conversationId: params.conversationId || null,
    projectId: context.projectId && String(context.projectId).trim() ? String(context.projectId) : null,
    context,
  };
}

function loadEvents(taskId, limit = 2000) {
  try {
    return agentTaskStore.getAgentTaskEventsSince(taskId, 0, limit) || [];
  } catch {
    return [];
  }
}

function eventPayload(event) {
  const payload = event && event.payload && typeof event.payload === 'object' ? event.payload : {};
  return payload;
}

function readPlan(conversationId) {
  if (!conversationId) return null;
  try {
    const sqlite = require('../../db').getDatabase();
    const plan = sqlite.prepare(
      'SELECT id, title, goal, status, updated_at FROM copilot_plans WHERE conversation_id=? ORDER BY updated_at DESC LIMIT 1'
    ).get(conversationId);
    if (!plan) return null;
    const steps = sqlite.prepare(
      'SELECT n, title, status, result FROM copilot_plan_steps WHERE plan_id=? ORDER BY n ASC'
    ).all(plan.id) || [];
    return {
      planId: plan.id,
      title: plan.title,
      goal: plan.goal || null,
      status: plan.status,
      steps: steps.map((step) => ({ n: step.n, title: step.title, status: step.status, result: step.result || null })),
    };
  } catch {
    return null;
  }
}

function readLoopState(projectId, conversationId) {
  if (!projectId || !conversationId) return { run: null, iterations: [], snapshot: null };
  try {
    const db = require('../../db');
    let run = db.getActiveLoopRunForConversation(projectId, conversationId);
    if (!run) {
      const runs = db.listLoopRunsForConversation(projectId, conversationId, { limit: 1 }) || [];
      run = runs[0] || null;
    }
    let iterations = [];
    if (run && run.loopRunId) {
      try { iterations = db.listLoopIterations(run.loopRunId, { limit: 50 }) || []; } catch { iterations = []; }
    }
    let snapshot = null;
    try {
      const checkpoint = db.getLatestContextCheckpoint(projectId, conversationId);
      const candidate = checkpoint && checkpoint.harnessState;
      if (candidate && run && (!candidate.loopRunId || candidate.loopRunId === run.loopRunId)) snapshot = candidate;
    } catch { snapshot = null; }
    return { run, iterations, snapshot };
  } catch {
    return { run: null, iterations: [], snapshot: null };
  }
}

function buildHarnessRunSummary({ task } = {}) {
  if (!task || !task.taskId) throw new Error('task_required');
  const { conversationId, projectId, context } = readTaskParams(task);
  const events = loadEvents(task.taskId);
  const counts = new Map();
  const artifactEvents = [];
  const failureEvents = [];
  const tierEvents = [];
  const loopPhases = [];
  let permissionResolved = 0;
  let guardAcks = 0;
  for (const event of events) {
    const type = String((event && event.eventType) || '');
    counts.set(type, (counts.get(type) || 0) + 1);
    const payload = eventPayload(event);
    if (type === 'harness_artifact_verified') {
      artifactEvents.push({
        path: payload.path || null,
        tool: payload.tool || null,
        sha256: payload.sha256 || null,
        bytes: payload.bytes || 0,
        checks: payload.checks || 0,
        at: payload.at || null,
      });
    } else if (type === 'harness_verification_failed' || type === 'harness_failure') {
      const explanation = payload.explanation || null;
      if (explanation) failureEvents.push({ event: type, ...explanation });
    } else if (type === 'harness_approval_tier') {
      tierEvents.push({
        tool: payload.tool || null,
        tier: payload.tier || null,
        requirement: payload.requirement || null,
        reasonCode: payload.reasonCode || null,
        explanation: payload.explanation || null,
      });
    } else if (type === 'loop_phase') {
      loopPhases.push({ phase: payload.phase || null, loopRunId: payload.loopRunId || null });
    } else if (type === 'permission.resolved') {
      permissionResolved += 1;
    } else if (type === 'guard_ack') {
      guardAcks += 1;
    }
  }
  const { run, iterations, snapshot } = readLoopState(projectId, conversationId);
  const artifactsFromSnapshot = snapshot && Array.isArray(snapshot.artifacts)
    ? snapshot.artifacts.filter((item) => item && item.verified)
    : [];
  const artifactMap = new Map();
  for (const item of artifactsFromSnapshot) artifactMap.set(item.path, { ...item, source: 'checkpoint' });
  for (const item of artifactEvents) {
    if (item.path) artifactMap.set(item.path, { ...(artifactMap.get(item.path) || {}), ...item, source: 'event' });
  }
  const pendingFromSnapshot = snapshot && Array.isArray(snapshot.pendingFailures) ? snapshot.pendingFailures : [];
  const failures = failureEvents.slice(-10);
  for (const pending of pendingFromSnapshot) {
    if (!failures.some((item) => item.summary === pending.summary)) failures.push({ ...pending, source: 'checkpoint' });
  }
  let pendingApprovals = 0;
  try {
    const { listPendingApprovals } = require('../approval/approval-request-store');
    pendingApprovals = listPendingApprovals({ limit: 20 }).filter((item) => item.taskId === task.taskId).length;
  } catch { pendingApprovals = 0; }
  const latestIteration = iterations.length > 0
    ? iterations.slice().sort((a, b) => (b.sequence || 0) - (a.sequence || 0))[0]
    : null;
  const tierCounts = snapshot && snapshot.tierCounts
    ? snapshot.tierCounts
    : tierEvents.reduce((acc, item) => {
      if (item.tier) acc[item.tier] = (acc[item.tier] || 0) + 1;
      return acc;
    }, {});
  return {
    ok: true,
    taskId: task.taskId,
    status: task.status || null,
    agentStatus: task.agentStatus || null,
    interruptedAt: task.interruptedAt || null,
    resumable: Boolean(task.interruptedAt) && task.status === 'failed',
    projectId,
    conversationId,
    loop: {
      loopRunId: run ? run.loopRunId : null,
      loopStatus: run ? run.loopStatus : null,
      iterationCount: iterations.length,
      idempotentReplays: counts.get('harness_idempotent_replay') || 0,
      verificationRetries: counts.get('harness_verification_retry') || 0,
      latestIteration: latestIteration ? {
        sequence: latestIteration.sequence,
        decision: latestIteration.decision,
        decisionReasonCode: latestIteration.decisionReasonCode,
        status: latestIteration.status,
        publicConclusion: latestIteration.publicConclusion || null,
        goalGapIds: latestIteration.goalGapIds || [],
      } : null,
      phases: loopPhases.slice(-12),
    },
    plan: readPlan(conversationId),
    artifacts: [...artifactMap.values()],
    verification: {
      contract: snapshot && Array.isArray(snapshot.contract) ? snapshot.contract : (context.verification || null),
      verifiedEvents: counts.get('harness_artifact_verified') || 0,
      failedEvents: counts.get('harness_verification_failed') || 0,
      checkpointArtifacts: artifactsFromSnapshot.length,
      pendingFailures: pendingFromSnapshot.length,
    },
    approvals: {
      tiers: tierCounts,
      tierEvents: tierEvents.slice(-20),
      pending: pendingApprovals,
      resolved: permissionResolved,
      guardAcks,
    },
    failures,
    activity: {
      toolCalls: counts.get('tool_call') || 0,
      toolResults: counts.get('tool_result') || 0,
      approvals: counts.get('guard_ack') || 0,
      eventCounts: Object.fromEntries(counts),
    },
  };
}

module.exports = { buildHarnessRunSummary };
