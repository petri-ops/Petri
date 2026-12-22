// agent-task maintenance sweeps — extracted from agent-task-store.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

function createAgentTaskMaintenance({ db, logger, INSTANCE_ID }) {
const TASK_EVENTS_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
function sweepOldTaskEvents(dbMod = db, { now = () => new Date() } = {}) {
  try {
    const cutoff = new Date(now().getTime() - TASK_EVENTS_RETENTION_DAYS * DAY_MS).toISOString();
    const result = dbMod
      .prepare('DELETE FROM task_events WHERE created_at < ?')
      .run(cutoff);
    if (result.changes > 0) {
      logger.warn(`[agent-task-store] retention: pruned ${result.changes} task_events older than ${TASK_EVENTS_RETENTION_DAYS}d (cutoff ${cutoff})`);
    }
    return result.changes;
  } catch (err) {
    logger.warn(`[agent-task-store] task_events retention sweep failed: ${err && err.message}`);
    return 0;
  }
}
let taskEventsSweepScheduled = false;
function scheduleTaskEventsRetention(dbMod = db) {
  if (taskEventsSweepScheduled) return;
  taskEventsSweepScheduled = true;
  sweepOldTaskEvents(dbMod);
  const timer = setTimeout(function reschedule() {
    sweepOldTaskEvents(dbMod);
    setTimeout(reschedule, 24 * 60 * 60 * 1000).unref();
  }, 24 * 60 * 60 * 1000);
  timer.unref();
}

// BLOCK-38 P1: 服务重启清扫（dbMod 可注入以便测试，缺省用单例 db——测试必须复用
// 同一连接，另开第二个 better-sqlite3 连接会触发 SQLITE_IOERR_SHORT_READ）。
// 把仍在 running 的 agent_loop 任务标记为 failed 并写入显式 interrupted_at 时间戳
// ——这是 resume 端点判定「可续跑」的唯一依据。模块加载时对单例 db 执行一次。
function sweepInterruptedRunningTasks(dbMod = db, { now = () => new Date().toISOString() } = {}) {
  try {
    // W5-04（2026-12-07）归属过滤：只清「他实例」的 running 遗留行——本实例的活任务
    // 由进程内循环负责终态，此前无差别清扫会让同库第二进程杀掉第一进程的运行中任务
    //（审查实测）。NULL（迁移前存量行）保守不扫，真滞留由 stale-running 对账器收口。
    const interrupted = dbMod
      .prepare(
        `UPDATE tasks
         SET status = 'failed', agent_status = 'failed', error = '服务重启，Agent 任务中断', finished_at = ?, interrupted_at = ?
         WHERE type = 'agent_loop' AND status = 'running'
           AND owner_instance IS NOT NULL AND owner_instance != ?`
      )
      .run(now(), now(), INSTANCE_ID);
    if (interrupted.changes > 0) {
      logger.warn(`Marked ${interrupted.changes} interrupted Agent task(s) as failed on startup (other-instance only)`);
    }
    return interrupted.changes;
  } catch (err) {
    // 迁移未含 owner_instance 列（旧库直挂）时退回保守不扫——不因列缺失误杀全量。
    logger.warn(`[agent-task-store] interrupted task sweep failed: ${err && err.message}`);
    return 0;
  }
}

  return { TASK_EVENTS_RETENTION_DAYS, sweepOldTaskEvents, scheduleTaskEventsRetention, sweepInterruptedRunningTasks };
}

module.exports = { createAgentTaskMaintenance };
