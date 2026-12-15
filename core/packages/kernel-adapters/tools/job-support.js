'use strict';

const fs = require('fs');
const { activeToolJobs } = require('../../kernel/task/tool-job-lifecycle-registry.js');

/**
 * UPG-P0-04：作业支撑（zombie 恢复 / 失败收敛 / 工具配置 / R 错误翻译）
 * 自 tools-executor.js 迁出，闭包依赖经 deps 注入。
 */
function createJobSupportFactory({
  logger,
  processLifecycle,
  activeJob,
  preflight,
  loadProjectNoticeStore,
  loadPluginLoader,
  loadToolRegistry,
}) {
  const { markUnownedStaleJobs, recoverStaleActiveJobs } = processLifecycle;
  const { transitionToolJobToFailed } = activeJob;
  const { R_ERROR_TRANSLATIONS, ZOMBIE_TIMEOUT_MS } = preflight;

function createJobSupport({ db, notify }) {
  async function recoverZombieJobs({ startup = false, adoptSshDirectJob } = {}) {
    try {
      const cutoff = Date.now() - ZOMBIE_TIMEOUT_MS;
      // BLOCK-57：远程作业无本地子进程，本地 stale-kill 语义不适用（D5.3 连不上≠作业死）。
      const locallyOwned = new Map([...activeToolJobs].filter(([, active]) => !active.remote));
      await recoverStaleActiveJobs({ activeJobs: locallyOwned, cutoff, db });
      const result = await markUnownedStaleJobs({
        db,
        cutoff,
        ownedJobIds: activeToolJobs.keys(),
        excludeRemoteTargets: true,
      });
      if (result.changes > 0) {
        logger.info(`[tools] Recovered ${result.changes} unowned zombie job(s)`);
        try {
          notify.custom({
            title: `⚠️ ${startup ? '启动恢复' : '周期扫描'}：${result.changes} 个无主 zombie 任务标 failed`,
            template: 'orange',
            dedupeKey: `zombie_${startup ? 'startup' : 'periodic'}:${result.changes}`,
            lines: [
              '发现超过活性窗口且没有本次进程句柄的 running/pending 任务。',
              '因无法证明 PID 归属，未发送信号；已如实标记 failed。',
            ],
          });
        } catch { /* A1 A 类：通知面故障不影响作业链；zombie 已标 failed 在作业面可见 */ }
      }
      // BLOCK-57：远程作业对账恢复（D5.2）——running + 有目标 + 本进程无 owner
      // （重启遗留）→ re-attach；节点状态真相决定终态。
      try {
        const remoteRunning = await db
          .prepare("SELECT id FROM tool_jobs WHERE status='running' AND execution_target_id IS NOT NULL")
          .all();
        for (const row of remoteRunning) {
          if (!activeToolJobs.has(row.id)) {
            await adoptSshDirectJob(row.id);
          }
        }
      } catch (e) {
        logger.warn('[tools] remote re-adopt scan failed:', e.message);
      }
    } catch (e) {
      logger.warn(`[tools] recoverZombieJobs failed: ${e.message} — skipping startup scan`);
    }
  }

  function startZombieRecovery({ adoptSshDirectJob } = {}) {
    recoverZombieJobs({ startup: true, adoptSshDirectJob });
    const timer = setInterval(
      () => {
        void recoverZombieJobs({ startup: false, adoptSshDirectJob });
      },
      5 * 60 * 1000
    );
    // 后台清扫不拥有进程生命周期（与 event-bus.js:45 / federation-terminal.js:66 /
    // resident-revisit.js:233 同惯例）：server 进程存活由监听套接字决定，清扫定时器
    // unref 后不再独自吊住事件循环——否则构造本工厂的测试进程永不退出。
    if (typeof timer.unref === 'function') timer.unref();
  }

  async function markJobFailed(jobId, errorMsg, stage) {
    const raw = String(errorMsg || '');
    let errStr;
    if (raw.length <= 3000) {
      errStr = raw;
    } else {
      errStr =
        raw.slice(0, 1200) +
        '\n\n... [truncated ' +
        (raw.length - 2400) +
        ' chars] ...\n\n' +
        raw.slice(-1200);
    }
    const failed = await transitionToolJobToFailed({ db, jobId, error: errStr });
    if (!failed || failed.changes < 1) {
      logger.info('[tools] Job ' + jobId + ' reached another terminal state; skip failure overwrite');
      return;
    }
    const translated = translateRError(errStr);
    if (translated) {
      const combined = '💡 ' + translated + '\n\n--- 原始错误信息 ---\n' + errStr;
      await db
        .prepare('UPDATE tool_jobs SET error=? WHERE id=? AND status=?')
        .run(combined, jobId, 'failed');
    }
    try {
      const job = await db
        .prepare('SELECT user_id, tool_id, name, project_id, created_at, is_test_run FROM tool_jobs WHERE id=?')
        .get(jobId);
      if (!job) return;
      if (job.is_test_run) return;
      // BLOCK-78 P2-⑤：失败终态持久通知（best-effort，绝不阻断作业链路）
      if (job.project_id) {
        try {
          const { getProjectNoticeStore } = loadProjectNoticeStore();
          getProjectNoticeStore().insertNotice({
            projectId: job.project_id,
            kind: 'job_failed',
            title: `${job.name || job.tool_id} 失败`,
            detail: errStr.slice(0, 300),
          });
        } catch { /* 通知面故障不影响作业链 */ }
      }
      let username = null;
      try {
        const u = await db.prepare('SELECT username FROM users WHERE id=?').get(job.user_id);
        username = u && u.username;
      } catch { /* A1 A 类：用户名仅用于通知文案，查询失败按匿名通知照常发送 */ }
      notify.toolJobFailed({
        jobId,
        toolId: job.tool_id,
        username,
        error: errStr,
        durationMs: job.created_at ? Date.now() - job.created_at : null,
        stage,
      });
    } catch (e) {
      logger.warn('[tools] notify on failure error:', e.message);
    }
  }

  function getToolConfig(toolId) {
    // Installed plugins take precedence and carry absolute local script paths.
    try {
      const { getScriptForTool, getPlugin } = loadPluginLoader();
      const plugin = getPlugin(toolId);
      if (plugin) {
        const scriptPath = getScriptForTool(toolId);
        if (scriptPath && fs.existsSync(scriptPath)) {
          return {
            script: scriptPath,
            lang: plugin.language,
            _isPlugin: true,
            pluginDir: plugin.pluginDir,
            // Carry bundle declarations so the run path can (a) auto-provision
            // required capability bundles and (b) mount them via R_LIBS_USER.
            requiresBundle: plugin.requiresBundle,
            requiresBundleVersion: plugin.requiresBundleVersion,
          };
        }
      }
    } catch (e) {
      logger.warn('[tools] plugin-loader lookup failed for', toolId, ':', e.message);
    }

    // Built-in registry is the local R-tool fallback. Python tools run locally via the executor registry.
    try {
      const { getToolConfig: getRegistryConfig } = loadToolRegistry();
      const cfg = getRegistryConfig(toolId);
      if (cfg && cfg.lang === 'r' && cfg.pluginOnly !== true) {
        return {
          script: cfg.script,
          lang: cfg.lang,
        };
      }
    } catch (e) {
      logger.warn('[tools] tool-registry lookup failed for', toolId, ':', e.message);
    }

    return null;
  }

  function translateRError(rawError) {
    if (!rawError) return null;
    for (const { pattern, msg } of R_ERROR_TRANSLATIONS) {
      const m = rawError.match(pattern);
      if (m) return typeof msg === 'function' ? msg(m) : msg;
    }
    return null;
  }

  return {
    markJobFailed,
    getToolConfig,
    startZombieRecovery,
  };
}

  return { createJobSupport };
}

module.exports = { createJobSupportFactory };
