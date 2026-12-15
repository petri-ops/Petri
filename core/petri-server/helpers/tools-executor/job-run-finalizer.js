'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../../../shared-backend/logger');
const { logError } = require('../../../shared-backend/error-log');
const { createResultArchive } = require('../../packs/result-studio/result-archive');
const { decodeRDeparseManifest } = require('../../../shared-backend/r-deparse-decode');
const { reconcileArtifactTruth } = require('../artifact-truth');
const {
  createExecutionContext: createCanonicalExecutionContext,
} = require('../../../shared-backend/execution-context');
const { attachProvenanceToResult } = require('../../../shared-backend/execution-provenance');
const { writeArtifactManifest } = require('../../../shared-backend/artifact-manifest');
const { createRuntimeResourceSnapshot } = require('../../../shared-backend/runtime-resource-snapshot');
const { directoryBytes, diskSnapshot } = require('../../../shared-backend/tool-resource-sampler');
const {
  classifyToolJobFailure,
  getRetryMax,
  isRetryEnabled,
} = require('../task/tool-retry-policy');
const { activeToolJobs, notifyScheduler } = require('../task/tool-job-lifecycle-registry');
const {
  clearActiveToolJobLifecycleTimers,
  releaseActiveToolJob,
  settleConfirmedToolCancellation,
  transitionToolJobToCompleted,
} = require('./active-job');
const { resolveProducedResultDirectory } = require('./result-files');
const {
  buildCancelledToolResult,
  buildFailedToolResult,
  mergeFinalOutputMeasurement,
  parseStoredToolResult,
} = require('./tool-result-misc');

/**
 * UPG-P0-04：作业终态收尾工厂（自 tools-executor.js 迁出）。
 * 取消分类 / Artifact Truth 校验 / provenance 落盘 / 重试重排链与拆前逐行等价。
 * 闭包依赖（db、失败收敛、路径根、版本单源值）经 deps 注入。
 */
function createJobRunFinalizer(deps) {
  const {
    db,
    owner,
    jobId,
    toolId,
    cfg,
    jobDir,
    outputDir,
    stagedInputFiles,
    stagedInputSnapshots,
    buildProvenance,
    resourceStart,
    runtimeCommand,
    runtimeReady,
    hardTimeoutMs,
    markJobFailed,
    defaultLocalRoot,
    defaultCanonicalRoot,
    artifactSchemaVersion,
  } = deps;

  function canonicalizePath(localPath) {
    return createCanonicalExecutionContext({
      workDir: localPath,
      localRoot: defaultLocalRoot,
      canonicalRoot: defaultCanonicalRoot,
    }).canonicalizePath(localPath);
  }

  function createExecutionContext({
    jobDir,
    outputDir,
    resultDir,
    runtime,
    runtimeCommand,
    runtimeReady,
  }) {
    return createCanonicalExecutionContext({
      workDir: jobDir,
      outputDir,
      resultDir,
      runtime,
      runtimeCommand,
      runtimeReady,
      localRoot: defaultLocalRoot,
      canonicalRoot: defaultCanonicalRoot,
    }).context;
  }

  return async function finalizeJobRun({ err, stdout, stderr, sampledResources }) {
    try {
      const active = owner;
      clearActiveToolJobLifecycleTimers(active);
      const resourceEnd = createRuntimeResourceSnapshot({
        disk: diskSnapshot(outputDir),
        runtime: { r: cfg.lang === 'r' && runtimeReady?.ready, python: cfg.lang === 'python' && runtimeReady?.ready },
        activeJobs: Math.max(
          0,
          activeToolJobs.size - (activeToolJobs.get(jobId) === owner ? 1 : 0),
        ),
        observedAt: new Date().toISOString(),
      });
      const resourceUsage = { start: resourceStart, end: resourceEnd, ...sampledResources };
      try {
        const log = `=== STDOUT ===\n${stdout || ''}\n\n=== STDERR ===\n${stderr || ''}\n\n=== EXIT ===\n${err ? 'ERROR: ' + err.message : 'OK'}\nTimestamp: ${new Date().toISOString()}\n`;
        fs.writeFileSync(path.join(outputDir, 'run.log'), log);
      } catch (error) {
        // A1 B 类：run.log 是用户可追溯的运行产物，写失败必须留痕；
        // 保持 fail-soft 不阻断作业终态收敛（错误走既有 error-log + reasonCode）。
        logError('a1.tools.run_log_write_failed', error, {
          reasonCode: 'A1_TOOL_RUN_LOG_WRITE_FAILED',
          jobId,
          toolId,
        });
      }

      let currentJob = null;
      try {
        currentJob = await db
          .prepare('SELECT status, is_test_run, result_json FROM tool_jobs WHERE id=?')
          .get(jobId);
      } catch { /* A1 A 类：作业行读取失败按 null 处理，取消/失败收敛照常按 owner 状态推进 */ }
      const finalizeCancellation = async (recorded = null) => {
        try {
          const finalOutput = await directoryBytes(outputDir);
          mergeFinalOutputMeasurement(resourceUsage, finalOutput);
        } catch {
          // Periodic samples remain truthful when the final directory scan is unavailable.
        }
        let cancellationProvenance = recorded;
        if (!cancellationProvenance) {
          // A1 A 类：取消 provenance 是加分项，构造失败按无 provenance 收敛，不阻断取消落定。
          try { cancellationProvenance = buildProvenance(); } catch { /* provenance 降级可容忍 */ }
        }
        const cancelledResult = buildCancelledToolResult({
          existingResult: parseStoredToolResult(currentJob),
          jobId,
          resourceUsage,
          executionProvenance: cancellationProvenance?.provenance || null,
          provenanceRef: cancellationProvenance ? {
            provenanceHash: cancellationProvenance.provenance.provenanceHash,
            path: cancellationProvenance.provenancePath,
            toolJobId: jobId,
          } : null,
        });
        try {
          await settleConfirmedToolCancellation({ db, jobId, result: cancelledResult });
        } catch (error) {
          logger.warn('[tools] cancelled Job terminal persistence failed:', error.message);
        }
        logger.info('[tools] Job ' + jobId + ' cancellation confirmed by process exit');
      };
      if (active && active.cancelRequested) {
        await finalizeCancellation();
        return;
      }
      if (currentJob && currentJob.status === 'cancelled') {
        await finalizeCancellation();
        return;
      }

      const executionFailure = err || active.setupFailure;
      if (executionFailure) {
        // BLOCK-135（PL-3 二刀）：重试计数读取（列由 db/schema.js additive 迁移保证；
        // db 是 async facade（db/connection.js createAsyncDatabaseFacade），get 返回
        // Promise——漏 await 时 Promise?.retry_count 恒 undefined，retryCount 恒 0，
        // 重试预算永不耗尽。await 后查询失败才真正落 catch 按 0 处理=不重试，
        // 不阻断既有失败收敛。
        let retryCount = 0;
        try {
          retryCount =
            (await db.prepare('SELECT retry_count FROM tool_jobs WHERE id=?').get(jobId))?.retry_count ?? 0;
        } catch { /* A1 A 类：重试计数读失败按 0（不重试）保守收敛，不阻断既有失败路径 */ }
        // BLOCK-135：分析级重试——默认关闭（PETRI_TOOL_RETRY_MAX>0 才启用），加法式接入。
        // 取消与 executor setup 失败不接（确定性路径语义不变）；仅「外部 SIGKILL 且非取消
        // 请求」判瞬态（系统 OOM/资源挤占）。分类判定见 helpers/tool-retry-policy.js。
        if (!active?.setupFailure && !active?.cancelRequested && isRetryEnabled()) {
          const retryClassification = classifyToolJobFailure({
            exitCode: err?.code ?? null,
            signal: err?.signal ?? null,
            timedOut: Boolean(active?.timedOut),
            setupFailure: Boolean(active?.setupFailure),
            cancelRequested: Boolean(active?.cancelRequested),
            recoveryRequested: Boolean(active?.recoveryRequested),
          });
          const retryMax = getRetryMax();
          let retried = null;
          if (retryClassification.transient && retryCount < retryMax) {
            try {
              // is_test_run = 0：泵的候选 SELECT 同滤测试作业——测试作业重排会
              // 被泵永久忽略、搁浅在 pending 直到僵尸扫描误标 failed（并发槽
              // 同被占用）。测试作业不重排，随既有失败语义收敛。
              retried = await db
                .prepare(
                  "UPDATE tool_jobs SET status='pending', retry_count=retry_count+1, error=NULL, heartbeat_at=NULL WHERE id=? AND status='running' AND is_test_run = 0",
                )
                .run(jobId);
            } catch (error) {
              logger.warn('[tools] Job ' + jobId + ' retry requeue failed:', error.message);
            }
          }
          if (retried && retried.changes >= 1) {
            logger.info('[tools] Job ' + jobId + ' 进入重试 (' + (retryCount + 1) + '/' + retryMax + ')：瞬态原因 ' + retryClassification.reason);
            // owner 必须先于泵释放：notifyScheduler 同步直达 claimActiveToolJob，
            // 迟释放会让重跑被「already has an active execution owner」吞掉
            //（finally 的幂等 release 不受影响）。
            releaseActiveToolJob(activeToolJobs, jobId, owner);
            notifyScheduler();
            return;
          }
        }
        let failed = null;
        try {
          failed = buildProvenance();
        } catch (error) {
          logger.warn('[tools] failed Job provenance persistence failed:', error.message);
        }
        const failedResult = buildFailedToolResult({
          existingResult: parseStoredToolResult(currentJob),
          jobId,
          reason: active.setupFailure
            ? 'executor_setup_failure'
            : active?.timedOut
              ? 'hard_timeout'
              : err.killed
                ? 'terminated'
                : 'nonzero_exit',
          exitCode: err?.code ?? null,
          resourceUsage,
          executionProvenance: failed?.provenance || null,
          provenanceRef: failed ? {
            provenanceHash: failed.provenance.provenanceHash,
            path: failed.provenancePath,
            toolJobId: jobId,
          } : null,
        });
        try {
          await db
            .prepare('UPDATE tool_jobs SET result_json=? WHERE id=? AND status IN (?,?,?)')
            .run(JSON.stringify(failedResult), jobId, 'pending', 'running', 'failed');
        } catch (error) {
          logger.warn('[tools] failed Job resource summary persistence failed:', error.message);
        }
        if (active.cancelRequested) {
          await finalizeCancellation(failed);
          return;
        }
        const baseFailureMessage = active?.timedOut
          ? `任务超过最大运行预算 ${hardTimeoutMs}ms；子进程退出已确认`
          : active.setupFailure?.message || stderr || err?.message || '';
        // BLOCK-135：重试额度耗尽才走到终态收敛；经历过重试的失败消息如实注明次数。
        const failureMessage = retryCount > 0
          ? baseFailureMessage + `（已重试 ${retryCount} 次后仍失败）`
          : baseFailureMessage;
        await markJobFailed(jobId, failureMessage, 'execute');
        return;
      }

      let expectedArtifacts = [];
      try {
        const pluginLoader = require('../../plugin-loader');
        const definition = pluginLoader.getToolDefinition(toolId);
        expectedArtifacts = Array.isArray(definition && definition.outputs)
          ? definition.outputs.map((item) =>
              item && item.id === 'zip' && !item.filename && !item.name
                ? { ...item, filename: 'all_results.zip' }
                : item
            )
          : [];
      } catch { /* A1 A 类：插件定义读取失败按无预期产物降级，实际产物仍按目录真相收敛 */ }
      const produced = resolveProducedResultDirectory({ jobDir, outputDir, expectedArtifacts });
      const resultDir = produced.resultDir;
      const manifestPath = produced.manifestPath;
      const archiveArtifact = expectedArtifacts.find(
        (item) => item && item.id === 'zip' && item.required !== false
      );
      if (archiveArtifact) {
        try {
          await createResultArchive(
            resultDir,
            archiveArtifact.filename || archiveArtifact.name || 'all_results.zip'
          );
        } catch (archiveError) {
          if (active.cancelRequested) {
            await finalizeCancellation();
            return;
          }
          await markJobFailed(jobId, `Result archive failed: ${archiveError.message}`, 'postprocess');
          return;
        }
      }

      let result = {};
      if (fs.existsSync(manifestPath)) {
        try {
          const manifest = decodeRDeparseManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))); // BLOCK-133：R deparse <U+XXXX> 解码
          result = { ...manifest, manifest };
        } catch (error) {
          // A1 B 类：manifest 解析失败会让作业结果静默变空，用户无从判断——
          // 保持既有降级行为（result={}）不破坏 truth 链，但必须留痕可追。
          logError('a1.tools.manifest_parse_failed', error, {
            reasonCode: 'A1_TOOL_RESULT_MANIFEST_PARSE_FAILED',
            jobId,
            toolId,
            manifestPath,
          });
        }
      } else {
        const files = fs.existsSync(resultDir) ? fs.readdirSync(resultDir) : [];
        result.files = files.map((f) => ({
          name: f,
          type: f.endsWith('.png') ? 'plot' : f.endsWith('.csv') ? 'table' : 'file',
          url: '/api/tools/file/' + jobId + '/' + f,
        }));
      }
      const executionContext = createExecutionContext({
        jobDir,
        outputDir,
        resultDir,
        runtime: cfg.lang || null,
        runtimeCommand,
        runtimeReady,
      });
      result.toolJobId = jobId;
      result.jobDir = jobDir;
      result.outputDir = outputDir;
      result.resultDir = resultDir;
      result.canonicalJobDir = canonicalizePath(jobDir);
      result.canonicalOutputDir = canonicalizePath(outputDir);
      result.canonicalResultDir = canonicalizePath(resultDir);
      result.execution = executionContext;
      try {
        const finalOutput = await directoryBytes(resultDir);
        mergeFinalOutputMeasurement(resourceUsage, finalOutput);
      } catch {
        // Process/system samples remain valid when final output accounting is unavailable.
      }
      result.resourceUsage = resourceUsage;
      result.artifactSchemaVersion = result.artifactSchemaVersion || artifactSchemaVersion;
      if (Array.isArray(result.outputs)) {
        result.outputs = result.outputs.map((item) => {
          const name = item && (item.filename || item.name || item.path);
          if (!name) return item;
          const itemPath = item.path || path.join(resultDir, path.basename(String(name)));
          return {
            ...item,
            path: itemPath,
            canonicalPath: item.canonicalPath || canonicalizePath(itemPath),
          };
        });
      }
      if (Array.isArray(result.files)) {
        result.files = result.files.map((item) => {
          const name = item && (item.filename || item.name || item.path);
          if (!name) return item;
          const itemPath = item.path || path.join(resultDir, path.basename(String(name)));
          return {
            ...item,
            path: itemPath,
            canonicalPath: item.canonicalPath || canonicalizePath(itemPath),
          };
        });
      }
      const truth = reconcileArtifactTruth({
        result,
        resultDir,
        expectedArtifacts,
        canonicalizePath,
        excludedArtifactPaths: stagedInputFiles,
        stagedInputSnapshots,
      });
      const recorded = buildProvenance(truth.artifacts);
      result = attachProvenanceToResult(truth.result, recorded.provenance, recorded.provenancePath);
      writeArtifactManifest({
        outputDir: resultDir,
        result,
        provenance: recorded.provenance,
        plugin: recorded.pluginManifest,
      });
      if (active.cancelRequested) {
        await finalizeCancellation(recorded);
        return;
      }
      if (truth.blocking) {
        const truthError =
          truth.issues
            .filter((issue) => issue.severity === 'error')
            .map((issue) => issue.message)
            .join('; ') || 'Required result artifacts are missing.';
        await markJobFailed(jobId, truthError, 'artifact_validation');
        await db
          .prepare('UPDATE tool_jobs SET result_json=? WHERE id=? AND status=?')
          .run(JSON.stringify(result), jobId, 'failed');
        return;
      }
      const completed = await transitionToolJobToCompleted({ db, jobId, result });
      if (!completed || completed.changes < 1) {
        if (active.cancelRequested) await finalizeCancellation(recorded);
        return;
      }
      logger.info('[tools] Job ' + jobId + ' completed');

      try {
        if (currentJob && currentJob.is_test_run) {
          fs.rmSync(jobDir, { recursive: true, force: true });
          logger.info('[tools] Cleaned up test job dir: ' + jobId);
        }
      } catch (e) {
        logger.warn('[tools] cleanup error:', e.message);
      }
      } catch (callbackError) {
        logger.warn('[tools] Job ' + jobId + ' finalization failed:', callbackError.message);
        try {
          await markJobFailed(jobId, `Job finalization failed: ${callbackError.message}`, 'finalize');
        } catch (persistenceError) {
          logger.warn('[tools] Job finalization failure persistence failed:', persistenceError.message);
        }
      } finally {
        releaseActiveToolJob(activeToolJobs, jobId, owner);
      }
    };
}

module.exports = { createJobRunFinalizer };
