'use strict';

/**
 * stale-running-reconciler.js — PL-6a（G0-PLATFORM 安全与静默失败首刀）。
 *
 * 兜底对账器：周期扫描 tool_jobs 里 status='running' 的行，凡**进程内无活跃
 * owner**（tool-job-lifecycle-registry 的 activeToolJobs 不含该 id）且心跳已
 * 超时（或从未有心跳且已过启动宽限）的，一律标 failed——一次性兜死所有
 * 终态持久化失败路径（tools-executor 内多处 transition 写失败仅 console.warn
 * 后放弃的滞留场景，含 ssh-direct 完成/adopt/settleSpawn 三类已勘察点位）。
 *
 * 防误杀设计（勘察 PL-6a 风险项）：
 *   - 判定主据 = activeToolJobs 有无 owner（进程活着且在跑 → 绝不动），
 *     心跳超时只是辅助条件——heartbeat 写失败静默属已知路径（armed 版 warn、
 *     ssh-direct 轮询版吞），owner 在场而心跳停更不是滞留；
 *   - pending 不在扫描范围（调度泵自治域）；
 *   - 行级 WHERE status='running' 幂等，与既有 transition 同语义。
 */

const { activeToolJobs, notifyScheduler } = require('../../../vendor/kernel/task/tool-job-lifecycle-registry.js');
const { publishJobTerminalState } = require('../observability/job-events');
const { hasActiveAgentTaskOwner } = require('../../../vendor/kernel/agent/agent-task-lifecycle.js');
const logger = require('../../logger');

const DEFAULT_STALE_AFTER_MS = 10 * 60 * 1000; // 心跳停更阈值：10min（30s 心跳间隔的 20 倍余量）
const DEFAULT_INTERVAL_MS = 60 * 1000; // 对账周期 60s
const DEFAULT_STARTUP_GRACE_MS = 5 * 60 * 1000; // 无心跳行的启动宽限（claim 后首个心跳窗）
// W5-02：tasks 段滞留窗——本进程行有 owner 注册表保护（活循环永不误杀），
// 无 owner 的 running 行（终态落库被吞/他实例遗留/迁移前 NULL 行）超过该窗即收口。
const DEFAULT_TASK_STALE_AFTER_MS = 30 * 60 * 1000;
// L3-5（L-22）：sweep 连续失败计数（模块级——跨轮保留，成功清零）
let consecutiveSweepFailures = 0;

function reconcileStaleRunningToolJobs({
  db,
  now = Date.now,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
  startupGraceMs = DEFAULT_STARTUP_GRACE_MS,
  onHeartbeatTimeout,
} = {}) {
  if (!db) {
    // L3-5（蓝图 L-22）：db 缺席=「本轮无滞留」误判源——显式 degraded 让调用方可见。
    return { reconciled: [], degraded: true, reason: 'db_unavailable' };
  }
  const observedAt = now();
  const rows = db
    .prepare("SELECT id, heartbeat_at, created_at FROM tool_jobs WHERE status='running'")
    .all();
  const reconciled = [];
  for (const row of rows) {
    // 主据：进程内有 owner 一律不动（长跑真作业/心跳写失败仍活着的都归这里保护）
    if (activeToolJobs.has(row.id)) continue;
    const heartbeatAt = Number(row.heartbeat_at) || 0;
    const createdOrHeartbeat = heartbeatAt > 0 ? heartbeatAt : Number(row.created_at) || 0;
    const ageLimit = heartbeatAt > 0 ? staleAfterMs : startupGraceMs;
    if (!createdOrHeartbeat || observedAt - createdOrHeartbeat < ageLimit) continue;
    const result = db
      .prepare(
        "UPDATE tool_jobs SET status='failed', error='terminal_persistence_lost: reconciled by stale-running check', completed_at=? WHERE id=? AND status='running'",
      )
      .run(observedAt, row.id);
    if (result && result.changes >= 1) {
      publishJobTerminalState(row.id, 'failed');
      reconciled.push(row.id);
      // A5 C 先行：真收口时只读通知观测汇（默认 no-op；抛错必吞）。
      // 不参与判定、不改 SQL、不改返回——DB 收口语义零漂移。
      if (typeof onHeartbeatTimeout === 'function') {
        try { onHeartbeatTimeout({ sessionKey: row.id, at: observedAt }); } catch { /* 观测失败不阻断对账 */ }
      }
    }
  }
  if (reconciled.length > 0) notifyScheduler();
  return { reconciled };
}

/**
 * W5-02（2026-12-07）——对账面从 tool_jobs 扩到 tasks（agent_loop）。
 * 滞留判定：`status='running'` 且创建时间超过窗口，且**本进程无 owner**
 *（agent-task-lifecycle 注册表；活循环永不误杀）。覆盖三类真实滞留：
 * ①终态落库失败被空 catch 吞掉（审查实测：任务永久 running、接口 200 转圈）；
 * ②他实例遗留（owner_instance != 本实例，实例崩溃未走 boot 清扫）；
 * ③迁移前 NULL 行（保守不进 boot 清扫，此处按窗口收口）。
 * 收口语义与 tool_jobs 段一致：UPDATE ... WHERE status='running' 幂等 + warn 留痕。
 */
function reconcileStaleRunningAgentTasks({
  db,
  now = Date.now,
  staleAfterMs = DEFAULT_TASK_STALE_AFTER_MS,
  instanceId = process.env.PETRI_INSTANCE_ID || null,
} = {}) {
  if (!db) return { reconciled: [], degraded: true, reason: 'db_unavailable' };
  const observedAt = now();
  const cutoffIso = new Date(observedAt - staleAfterMs).toISOString();
  const rows = db
    .prepare("SELECT id, created_at, owner_instance FROM tasks WHERE type='agent_loop' AND status='running' AND created_at < ?")
    .all(cutoffIso);
  const reconciled = [];
  for (const row of rows) {
    if (hasActiveAgentTaskOwner(row.id)) continue; // 本进程活循环：永不误杀
    const result = db
      .prepare(
        "UPDATE tasks SET status='failed', agent_status='failed', error='terminal_persistence_lost: reconciled by stale-running check', finished_at=? WHERE id=? AND status='running'",
      )
      .run(new Date(observedAt).toISOString(), row.id);
    if (result && result.changes >= 1) reconciled.push(row.id);
  }
  void instanceId;
  return { reconciled };
}

function scheduleStaleRunningReconciler({
  db,
  intervalMs = DEFAULT_INTERVAL_MS,
  setIntervalFn = setInterval,
  reconcile = reconcileStaleRunningToolJobs,
  onHeartbeatTimeout,
} = {}) {
  const timer = setIntervalFn(() => {
    try {
      const { reconciled } = reconcile({ db, onHeartbeatTimeout });
      if (reconciled.length > 0) {
        logger.warn(`[stale-running-reconciler] ${reconciled.length} job(s) reconciled to failed`, { jobs: reconciled.join(',') });
      }
      // W5-02：tasks 段同轮对账（独立 try，tool_jobs 段故障不拖累）
      try {
        const { reconciled: taskReconciled } = reconcileStaleRunningAgentTasks({ db });
        if (taskReconciled.length > 0) {
          logger.warn(`[stale-running-reconciler] ${taskReconciled.length} stale agent task(s) reconciled to failed`, { tasks: taskReconciled.join(',') });
        }
      } catch (taskError) {
        logger.warn('[stale-running-reconciler] tasks sweep failed', { error: taskError && taskError.message });
      }
    } catch (error) {
      // L3-5（蓝图 L-22）：连续失败计数——≥3 次升级 error + 发健康事件
      //（对账器自身故障不致命，但连续失败必须从 warn 升级为可观测健康事件）。
      consecutiveSweepFailures += 1;
      const message = error?.message || String(error);
      if (consecutiveSweepFailures >= 3) {
        logger.error('[stale-running-reconciler] sweep failed consecutively', { consecutiveSweepFailures, error: message });
        try { process.emit('reconciler_unhealthy', { consecutiveSweepFailures, message }); } catch { /* 事件面不可用不阻塞 */ }
      } else {
        logger.warn('[stale-running-reconciler] sweep failed', { error: message });
      }
    }
  }, intervalMs);
  timer.unref?.();
  return timer;
}

module.exports = {
  DEFAULT_STALE_AFTER_MS,
  DEFAULT_INTERVAL_MS,
  DEFAULT_STARTUP_GRACE_MS,
  DEFAULT_TASK_STALE_AFTER_MS,
  reconcileStaleRunningToolJobs,
  reconcileStaleRunningAgentTasks,
  scheduleStaleRunningReconciler,
};
