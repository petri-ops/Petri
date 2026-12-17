'use strict';

/**
 * boot/startup-recovery.js — 启动恢复（HOST-REMAINING-REFACTOR H2 从 server-main.js 抽出）。
 *
 * 行为与原文一致：服务重启时把中断的 analysis 标 failed、tool_jobs 置 recovery_required、
 * 运行中的 LoopRun 标 failed + recovery_required（逐条日志，异常不外抛）。
 */

function runStartupRecovery({ dbMod, logger }) {
  try {
    const stalled = dbMod.listStalledAnalyses();
    const stalledToolJobs = typeof dbMod.markStalledToolJobsRecovery === 'function'
      ? dbMod.markStalledToolJobsRecovery()
      : [];
    if (stalled.length > 0) {
      logger.info('[Recovery] Marking ' + stalled.length + ' stalled tasks as failed');
      const errMsg = '服务重启时此任务被中断，请重新提交';
      const finishedAt = new Date().toISOString();
      for (const a of stalled) {
        dbMod.updateAnalysis(a.id, { status: 'failed', error: errMsg, finishedAt });
      }
    }
    if (stalledToolJobs.length > 0) {
      logger.info('[Recovery] Preserved ' + stalledToolJobs.length + ' interrupted tool jobs as recovery_required');
    }
    // HLE-C5: Recover running LoopRuns from previous session
    try {
      const runningLoopRuns = dbMod.listRunningLoopRuns();
      if (runningLoopRuns.length > 0) {
        logger.info('[Recovery] Found ' + runningLoopRuns.length + ' running LoopRun(s) from previous session');
        for (const run of runningLoopRuns) {
          // Update status to 'failed' with recovery_required since we can't safely resume mid-session
          // The LoopRun was interrupted by server restart — log it for manual review
          logger.info('[Recovery] LoopRun ' + run.loopRunId + ' (project=' + run.projectId + ') marked as recovery_required');
          try {
            const statusJson = run.loopStatusJson ? JSON.parse(run.loopStatusJson) : {};
            dbMod.updateLoopRunStatus(run.loopRunId, {
              loopStatus: 'failed',
              hash: run.loopStatusHash,
              json: JSON.stringify({ ...statusJson, recovery_required: true, recovery_reason: 'server_restart_during_active_loop' }),
              updatedAt: new Date().toISOString(),
            });
            logger.info('[Recovery] LoopRun ' + run.loopRunId + ' → failed (recovery_required=true)');
          } catch (err) {
            logger.error('[Recovery] Failed to update LoopRun ' + run.loopRunId + ':', err.message);
          }
        }
      }
    } catch (e) {
      logger.error('[Recovery] LoopRun recovery failed:', e.message);
    }
  } catch (e) {
    logger.error('[Recovery] Failed:', e.message);
  }
}

module.exports = { runStartupRecovery };
