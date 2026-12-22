// agent-task lifecycle helpers — extracted from agent-task-store.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

function createAgentTaskLifecycle({ stmts, getAgentTask, requestAgentTaskCancel, getRunningChildAgentTasks, serializeFilesChanged, tryParse, RETRY_POLICY, eventBus }) {
/**
 * AGENT-CONCURRENCY: cancel a primary agent loop and cascade the cancel to all
 * of its child sub-agent loops (enumerated by parent_loop_run_id). Cancelling a
 * sub-agent never cascades upward to its parent or sideways to siblings.
 *
 * The cascade reads LoopRun rows from the shared `db` module (injected as
 * `dbMod`) but flips agent task status through this store's own connection, so
 * a primary cancel reaches every still-running child task in a single call.
 *
 * @param {string} taskId  the task to cancel (primary or sub-agent)
 * @param {{ dbMod: object }} deps  shared db module exposing
 *   getLoopRunByTaskId / getLoopRunsByParentLoopRunId
 * @returns {{ cancelledTaskIds: string[] }} ids whose agent_status was flipped
 *   to cancel_requested by this call
 */
function cancelAgentTaskCascade(taskId, { dbMod }) {
  const cancelledTaskIds = [];
  const requestedTask = getAgentTask(taskId);
  // Always request cancel on the requested task itself.
  if (requestAgentTaskCancel(taskId)) cancelledTaskIds.push(taskId);

  // Agent task identity exists before the first tool call creates a LoopRun.
  // Use the durable task parent relation first so cancellation works during
  // ordinary model thinking and context-assist phases as well.
  if ((requestedTask?.params?.kind || 'primary') === 'primary') {
    for (const child of getRunningChildAgentTasks(taskId)) {
      if (requestAgentTaskCancel(child.taskId)) cancelledTaskIds.push(child.taskId);
    }
  }

  // Compatibility fallback for tasks written before parentTaskId was stored.
  try {
    const loop = dbMod.getLoopRunByTaskId(taskId);
    if (loop && loop.kind === 'primary') {
      const children = dbMod.getLoopRunsByParentLoopRunId(loop.loopRunId);
      for (const child of children) {
        if (child.taskId && requestAgentTaskCancel(child.taskId)) {
          cancelledTaskIds.push(child.taskId);
        }
      }
    }
  } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }

  return { cancelledTaskIds };
}

function isAgentTaskCancellationRequested(taskId) {
  const task = getAgentTask(taskId);
  return task?.agentStatus === 'cancel_requested' || task?.agentStatus === 'cancelled';
}

function markAgentTaskCancelled(taskId, filesChanged) {
  try { require('../vendor/kernel/agent/agent-pause.js').clear(String(taskId)); } catch { /* best-effort */ }
  stmts.updateStatus.run(
    'cancelled',
    'cancelled',
    null,
    new Date().toISOString(),
    serializeFilesChanged(filesChanged),
    taskId
  );
  // W5-08：落库成功后再通知——此前通知先于落库，订阅者读后看到 stale 'running'。
  try { eventBus.publishInvalidation('jobs', { taskId, state: 'cancelled' }); } catch { /* 通知失败不阻塞落库 */ }
}

// W5-08（2026-12-07）：scheduleAgentTaskRetry 零调用死入口已移除——自动重试属产品方向
// 裁决，未经发令不擅自接线（resume.js 409 语义同步如实化）。retry 策略常量 RETRY_POLICY
// 与既有 helpers 原样保留（workbench-queue.js 活消费）；W8-05 store 拆分时统一定性。

/**
 * Get tasks that are ready for retry
 * @returns {Array}
 */
function getRetryableTasks() {
  const now = new Date().toISOString();
  return stmts.listRetryPending.all(now).map((row) => ({
    taskId: row.id,
    params: tryParse(row.params),
    status: row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    error: row.error,
    userId: row.user_id || null,
    agentStatus: row.agent_status || null,
    retryCount: row.retry_count || 0,
    retryErrorType: row.retry_error_type || null,
    nextRetryAt: row.next_retry_at || null,
    maxRetries: row.max_retries || 0,
  }));
}

/**
 * Reset task for retry execution
 * @param {string} taskId
 */
function resetTaskForRetry(taskId) {
  stmts.clearRetryInfo.run(taskId);
  // 重试重新运行前清除上一轮的终态文件清单
  stmts.setFilesChanged.run(null, taskId);
  stmts.updateStatus.run('running', 'running', null, null, null, taskId);
}

/**
 * Check if a task should be retried
 * @param {string} taskId
 * @returns {boolean}
 */
function shouldRetryTask(taskId) {
  const task = getAgentTask(taskId);
  if (!task) return false;
  if (task.status !== 'retry_pending') return false;

  const errorType = task.retryErrorType;
  const policy = errorType ? RETRY_POLICY[errorType] : null;

  if (!policy) return false;
  return task.retryCount < policy.maxRetries;
}


// BLOCK-40 P1: 会话改动权威清单水合源——跨任务按 path 合并（行序 =
// COALESCE(finished_at, created_at) 升序，后写覆盖先写），返回
// [{path,status,iteration,tool,lastChangedAt}]；lastChangedAt 用任务
// finishedAt/createdAt 兜底（files_changed_json 本身不存逐文件时间戳）。
function listConversationChanges(conversationId) {
  if (!conversationId) return [];
  const rows = stmts.listByConversation.all(conversationId);
  const byPath = new Map();
  for (const row of rows) {
    const items = tryParse(row.files_changed_json);
    if (!Array.isArray(items)) continue;
    const ts = row.finished_at || row.created_at;
    for (const item of items) {
      if (!item || typeof item.path !== 'string' || !item.path) continue;
      byPath.set(item.path, {
        path: item.path,
        status: item.status === 'created' ? 'created' : 'modified',
        iteration: typeof item.iteration === 'number' ? item.iteration : undefined,
        tool: typeof item.tool === 'string' ? item.tool : undefined,
        lastChangedAt: ts,
      });
    }
  }
  return Array.from(byPath.values());
}


  return { cancelAgentTaskCascade, isAgentTaskCancellationRequested, markAgentTaskCancelled, getRetryableTasks, resetTaskForRetry, shouldRetryTask, listConversationChanges };
}

module.exports = { createAgentTaskLifecycle };
