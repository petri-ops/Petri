'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../../../shared-backend/logger');
const { activeToolJobs } = require('../task/tool-job-lifecycle-registry');
const { createTargetRegistry } = require('../remote-execution/target-registry');
const { createRemoteJobRunner } = require('../remote-execution/remote-job-runner');
const { createSshDirectRunner, captureREnv } = require('../remote-execution/ssh-direct-runner');
const {
  claimActiveToolJob,
  releaseActiveToolJob,
  settleConfirmedToolCancellation,
  transitionToolJobToCompleted,
} = require('./active-job');
const { HEARTBEAT_INTERVAL_MS } = require('./preflight');
const {
  buildCancelledToolResult,
  buildFailedToolResult,
} = require('./tool-result-misc');

/**
 * UPG-P0-04：远程目标解析 + SSH 直跑作业 + 重启 re-adopt（自 tools-executor.js 迁出）。
 */
function createSshDirectCluster({ db, dbMod, markJobFailed, activeDirectJobs }) {
  // BLOCK-57 —— 远程执行编排（daemonless：节点真相在 state/exit 文件，见设计评审 D1/D4/D5）
  const targetRegistry = createTargetRegistry({ db, ensureAgent: ({ alias }) => remoteRunner.ensureAgent({ alias }) });
  const remoteRunner = createRemoteJobRunner();

  const REMOTE_RUNNER_SAMPLES = {
    peak: {},
    sampling: { status: 'unavailable', sampleCount: null, reason: 'remote_execution' },
    peakStatus: 'unavailable',
  };
  const REMOTE_LOG_CAP_BYTES = 10 * 1024 * 1024;

  /**
   * 提交前解析执行目标：目标存在 → 节点探测 → 语言运行时解析（诚实失败）。
   * argmode 镜像本地 spawn 约定：R 一律 job_dir；Python 插件 job_dir / 内置 params。
   */
  async function resolveRemoteTargetForJob({ cfg, targetId }) {
    const target = await targetRegistry.getById({ id: targetId });
    if (!target) {
      return { error: true, stage: 'setup', message: '执行目标不存在或已被移除（' + String(targetId).slice(0, 40) + '）' };
    }
    const probe = await targetRegistry.probe({ id: target.id });
    if (!probe.ok) {
      return { error: true, stage: 'setup', message: '执行目标探测失败（' + probe.error + '）：' + (probe.detail || '') };
    }
    const runtime = remoteRunner.resolveRuntime(probe.info, cfg.lang);
    // 目标级运行时覆盖（module 系统 / 非 PATH 安装）优先于探测结果
    let override = null;
    try { override = target.runtime_json ? JSON.parse(target.runtime_json) : null; } catch { override = null; }
    const overrideBin = override && typeof override[cfg.lang] === 'string' ? override[cfg.lang] : null;
    if (overrideBin) {
      runtime.ready = true;
      runtime.runtimeBin = overrideBin;
      runtime.reason = null;
      runtime.overridden = true;
    }
    if (!runtime.ready) {
      return { error: true, stage: 'runtime', message: runtime.reason + '（目标 ' + target.alias + '）' };
    }
    const argmode = cfg.lang === 'r' || cfg._isPlugin ? 'jobdir' : 'params';
    return { target, probeInfo: probe.info, runtime, argmode, mode: 'submit' };
  }

  async function runSshDirectToolJob({
    owner,
    jobId,
    jobDir,
    cfg,
    sshContext,
    remoteDispatch,
    markFailed,
  }) {
    let runner;
    try {
      runner = createSshDirectRunner({ project: sshContext.project });
    } catch (e) {
      await markFailed(jobId, 'SSH 直跑初始化失败：' + e.message, 'setup');
      activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    const alias = sshContext.project.ssh_host;
    const outputRel = `results/jobs/${jobId}/output`;

    owner.phase = 'remote-submitting';
    const staged = await runner.stage({ jobId, localJobDir: jobDir }).catch((e) => ({
      ok: false,
      stage: 'stage',
      error: { kind: 'ssh_direct_transport', retryable: true, detail: e.message },
    }));
    if (!staged.ok) {
      await markFailed(jobId, 'SSH 直跑编排面上传失败（' + staged.stage + '/' + staged.error.kind + '）：' + (staged.error.detail || ''), 'setup');
      activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    const started = await runner.start({ jobId, lang: cfg.lang, runtimeBin: remoteDispatch.runtime.runtimeBin }).catch((e) => ({
      ok: false,
      stage: 'start',
      error: { kind: 'ssh_direct_transport', retryable: true, detail: e.message },
    }));
    if (!started.ok) {
      await markFailed(jobId, 'SSH 直跑启动失败（' + started.stage + '/' + started.error.kind + '）：' + (started.error.detail || ''), 'execute');
      activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    const pid = started.pid;
    activeDirectJobs.set(jobId, { runner, pid });

    owner.phase = 'remote-running';
    let stdoutText = '';
    const mirrorLogPath = path.join(jobDir, 'output', 'remote-runner.log');
    const appendLog = (text) => {
      stdoutText = (stdoutText + text).slice(-REMOTE_LOG_CAP_BYTES);
      // A1 A 类：本地日志镜像是运行期缓存，服务器 run.log 为真值；写盘失败不阻断轮询。
      try { fs.appendFileSync(mirrorLogPath, text); } catch { /* 镜像缓存失败可容忍 */ }
    };

    let logOffset = 0;
    let unknownCount = 0;
    let cancelSent = false;
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, HEARTBEAT_INTERVAL_MS));
      // 日志增量：服务器 run.log 为真值，本地 output/remote-runner.log 仅为运行期镜像缓存（R4）。
      try {
        const log = await runner.pullLog({ jobId, offset: logOffset });
        if (log.chunk && log.chunk.length > 0) {
          logOffset += log.chunk.length;
          appendLog(log.chunk.toString('utf8'));
        }
      } catch { /* 日志传输失败不影响状态轮询 */ }
      if (owner.cancelRequested && !cancelSent) {
        cancelSent = true;
        // A1 A 类：取消按 best-effort 投递，终态由 .exit/.pid 对账收敛，不因 cancel 失败卡死轮询。
        await runner.cancel({ pid }).catch(() => { /* A1 A 类：best-effort 取消，终态由 .exit 对账 */ });
      }
      let status;
      try {
        status = await runner.poll({ jobId, pid });
      } catch {
        status = { ok: true, kind: 'unknown' };
      }
      if (!status.ok || status.kind === 'unknown') {
        unknownCount += 1;
        if (unknownCount >= 3 && !owner.cancelRequested) {
          await markFailed(jobId, 'SSH 直跑：节点侧连续无应答（进程与退出标记均不可见），诚实失败', 'execute');
          activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
          return;
        }
        if (owner.cancelRequested && unknownCount >= 2) break; // 取消后进程组已死且无 .exit——按取消收敛
        continue;
      }
      if (status.kind === 'active') {
        unknownCount = 0;
        try {
          await db.prepare("UPDATE tool_jobs SET heartbeat_at=? WHERE id=? AND status='running'").run(Date.now(), jobId);
        } catch { /* A1 A 类：心跳更新失败不影响本轮状态轮询，活性窗口会自行收敛 */ }
        owner.lastHeartbeatAt = Date.now();
        continue;
      }
      break; // terminal —— .exit 标记真值
    }

    // ── 终态收敛（独立于本地 finalizeJobRun：产物面在服务器，本地文件副作用仅日志镜像）──
    if (owner.cancelRequested) {
      const cancelledResult = buildCancelledToolResult({
        existingResult: null,
        jobId,
        resourceUsage: REMOTE_RUNNER_SAMPLES,
        executionProvenance: null,
        provenanceRef: null,
      });
      try {
        await settleConfirmedToolCancellation({ db, jobId, result: cancelledResult });
      } catch (error) {
        logger.warn('[tools] ssh-direct cancelled terminal persistence failed:', error.message);
      }
      activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    const exit = await runner.poll({ jobId, pid }).catch(() => ({ ok: true, kind: 'unknown' }));
    const code = exit.kind === 'terminal' ? exit.code : null;
    if (!Number.isFinite(code) || code !== 0) {
      const failedResult = buildFailedToolResult({
        existingResult: null,
        jobId,
        reason: Number.isFinite(code) ? 'nonzero_exit' : 'node_unknown_terminal',
        exitCode: Number.isFinite(code) ? code : null,
        resourceUsage: REMOTE_RUNNER_SAMPLES,
        executionProvenance: null,
        provenanceRef: null,
      });
      try {
        await db
          .prepare('UPDATE tool_jobs SET result_json=? WHERE id=? AND status IN (?,?,?)')
          .run(JSON.stringify(failedResult), jobId, 'pending', 'running', 'failed');
      } catch (error) {
        logger.warn('[tools] ssh-direct failed terminal persistence failed:', error.message);
      }
      await markFailed(jobId, `SSH 直跑脚本退出码 ${Number.isFinite(code) ? code : '未知'}（详见服务器 results/jobs/${jobId}/output/run.log）`, 'execute');
      activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    const outputs = await runner.listOutputs({ jobId });
    // BLOCK-76 P3 — provenance 环境留痕平移：服务器 R 包清单（D4，沿用 BLOCK-57 P3 语义）
    let environment = null;
    if (cfg.lang === 'r') {
      try {
        const { resolveWorkspaceBackend } = require('../workspace-gateway');
        const rres = resolveWorkspaceBackend(sshContext.project);
        if (rres.backend) environment = await captureREnv(rres.backend, rres.root);
      } catch (e) {
        logger.warn('[tools] ssh-direct R env capture failed:', e.message);
      }
    }
    const result = {
      workspaceKind: 'ssh',
      ssh: { alias, path: sshContext.project.remote_path },
      outputPath: outputRel,
      transport: 'gateway-ssh-direct',
      runtime: { name: cfg.lang || null, version: remoteDispatch.runtime.version, command: remoteDispatch.runtime.runtimeBin },
      environment,
      files: outputs.ok
        ? outputs.outputs.map((f) => ({
          name: f.name,
          type: f.name.endsWith('.png') ? 'plot' : f.name.endsWith('.csv') ? 'table' : 'file',
          url: '/api/tools/file/' + jobId + '/' + f.name,
          size: f.size,
        }))
        : [],
    };
    try {
      await transitionToolJobToCompleted({ db, jobId, result });
    } catch (error) {
      logger.warn('[tools] ssh-direct completed terminal persistence failed:', error.message);
    }
    activeDirectJobs.delete(jobId);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
  }
  /**
   * 重启恢复（D5.2 启动扫描）：re-attach 节点侧仍在运行的远程作业，走同一
   * 收尾工厂。节点探测失败不标败（连不上≠作业死），留待下次扫描。
   */
  /**
   * BLOCK-76 P5 — 直跑作业重启恢复：running 的 ssh 直跑作业，读服务器
   * output/.pid 恢复轮询（setsid 进程跨后端重启存活），.exit 终态对账。
   * 服务器作业目录缺失（已被清理）→ 诚实按节点现状落终态（不猜测运行中）。
   */
  async function adoptSshDirectJob(jobId) {
    let job;
    try {
      job = await db.prepare('SELECT * FROM tool_jobs WHERE id=?').get(jobId);
    } catch {
      return;
    }
    if (!job || job.status !== 'running' || !job.project_id) return;
    if (activeToolJobs.has(jobId)) return;
    let sshProjectRow = null;
    try {
      sshProjectRow = await dbMod.getAsyncDatabase()
        .prepare('SELECT id, workspace_kind, ssh_host, remote_path FROM projects WHERE id = ?')
        .get(job.project_id);
    } catch {
      sshProjectRow = null;
    }
    if (!sshProjectRow || sshProjectRow.workspace_kind !== 'ssh') return;
    const owner = claimActiveToolJob(activeToolJobs, { jobId, toolId: job.tool_id });
    if (!owner) return;
    owner.remote = true;
    try {
      const outputBase = `results/jobs/${jobId}/output`;
      let exitCode = null;
      try {
        const exitBuf = await (require('../workspace-gateway').resolveWorkspaceBackend(sshProjectRow).backend).read(`${outputBase}/.exit`);
        const c = parseInt(String(exitBuf).trim(), 10);
        if (Number.isFinite(c)) exitCode = c;
      } catch { exitCode = null; }
      const summary = {
        workspaceKind: 'ssh',
        ssh: { alias: sshProjectRow.ssh_host, path: sshProjectRow.remote_path },
        outputPath: outputBase,
        transport: 'gateway-ssh-direct',
        files: [],
        stdout: '',
        executionTarget: { kind: 'ssh-native', transport: 'gateway-ssh-direct', note: 'adopted after backend restart' },
      };
      if (exitCode === null) {
        // 节点侧进程记录与退出标记均缺失——诚实按节点现状落失败（不猜测运行中）。
        await markJobFailed(jobId, 'SSH 直跑作业重启恢复失败：服务器侧进程记录（.pid/.exit）缺失，可能已被清理', 'execute');
        releaseActiveToolJob(activeToolJobs, jobId, owner);
        return;
      }
      summary.exitCode = exitCode;
      await transitionToolJobToCompleted({ db, jobId, result: summary });
      releaseActiveToolJob(activeToolJobs, jobId, owner);
    } catch (e) {
      logger.warn('[tools] adoptSshDirectJob failed:', e.message);
      releaseActiveToolJob(activeToolJobs, jobId, owner);
    }
  }

  return {
    targetRegistry,
    resolveRemoteTargetForJob,
    runSshDirectToolJob,
    adoptSshDirectJob,
  };
}

module.exports = { createSshDirectCluster };
