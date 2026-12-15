'use strict';
const logger = require('../../shared-backend/logger');

const { ARTIFACT_SCHEMA_VERSION } = require('../../shared-backend/schema-versions');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { spawn } = require('child_process');
const { StringDecoder } = require('node:string_decoder');
const { publishJobTerminalState } = require('./observability/job-events');
const {
  appendJobLiveLog,
  clearJobLiveLog,
  endJobLiveLog,
} = require('./observability/job-live-log');
const { captureStagedInputSnapshots } = require('./artifact-truth');
const {
  resolveProjectRunLayout,
} = require('../../shared-backend/project-run-layout');
const { resolveRLibsForPlugin } = require('../../shared-backend/r-libs-resolver');
// BLOCK-83 D10：语言描述符 SPI——宿主按描述符取扩展名/标签/命令名，不再硬编码语言分支。
const {
  scriptExtensionFor,
} = require('../../shared-backend/script-host-languages');
const { ensureBundlesForPlugin, formatRequiredBundleFailure } = require('../../shared-backend/capability-bundles');
const { createRuntimeResourceSnapshot } = require('../../shared-backend/runtime-resource-snapshot');
const {
  createToolResourceSampler,
  diskSnapshot,
} = require('../../shared-backend/tool-resource-sampler');
const { getToolDisplayName } = require('../tool-registry');
const { AGENT_SCRIPT_HASH } = require('./remote-execution/remote-job-runner');
// BLOCK-92 Wave C-2 / UPG-P0-04：helpers 外迁 tools-executor/ 子模块；私有文件面、收尾工厂、
// SSH 直跑与作业支撑拆为 deps 工厂模块，本文件保留入口状态、队列泵、executeJob、
// federation 与 handleToolRun，对外导出契约（工厂返回 6 handler + _test 26 键）不变。
const { buildJobProvenance } = require('./tools-executor/job-provenance');
const {
  buildCancelledToolResult,
  buildFailedToolResult,
  isManagedResultDir,
  mergeFinalOutputMeasurement,
} = require('./tools-executor/tool-result-misc');
const {
  armActiveToolJobLifecycle,
  persistVerifiedToolJobHeartbeat,
  canLaunchOwnedToolJob,
  claimActiveToolJob,
  clearActiveToolJobLifecycleTimers,
  handleActiveToolJobSetupFailure,
  releaseActiveToolJob,
  requestActiveToolJobCancellation,
  settleConfirmedToolCancellation,
  terminateOwnedToolJobProcess,
  transitionToolJobToCompleted,
  transitionToolJobToFailed,
} = require('./tools-executor/active-job');
const {
  hydrateExecutionJob,
  openVerifiedAuthorizedToolResultFile,
  resolveAuthorizedToolResultFile,
  resolveProducedResultDirectory,
  resolveStoredArtifactTruthBinding,
  resolveUploadedFiles,
  resolveUploadedFilePath,
  validateUploadedFiles,
  writeUploadedFiles,
} = require('./tools-executor/result-files');
const {
  evaluateRuntimePreflight,
  HEARTBEAT_INTERVAL_MS,
  TOOL_LIFECYCLE,
} = require('./tools-executor/preflight');
const { createPrivateFileHandlers } = require('./tools-executor/private-file-handlers');
const { createJobRunFinalizer } = require('./tools-executor/job-run-finalizer');
const { createSshDirectCluster } = require('./tools-executor/ssh-direct-cluster');
const { createJobSupport } = require('./tools-executor/job-support');

function createToolsExecutor({
  db,
  dbMod,
  config,
  notify,
  jobsDir,
  scriptsDir,
  publicDemoJobIds,
  safeJoinUnder,
  getUserId,
  isSmokeTestRequest,
}) {
  // BLOCK-128：activeToolJobs 改用进程级共享登记表——agent/MCP 同步路径
  //（run-plugin-script）与 HTTP 异步路径共用同一 owner 装置（心跳/硬超时/
  // 僵尸扫描/取消链对两条路径同等生效）。生产单进程单 executor，语义等价。
  const { activeToolJobs, setSchedulerPump } = require('./task/tool-job-lifecycle-registry');
  // BLOCK-76 P5 — 直跑作业取消登记：jobId → { runner, pid }（killLocalToolJob 对账用）
  const activeDirectJobs = new Map();
  const defaultLocalRoot =
    process.env.PETRI_HARNESS_LOCAL_ROOT ||
    process.env.PETRI_LOCAL_ROOT ||
    config.localResultsDir ||
    path.dirname(jobsDir);
  const defaultCanonicalRoot =
    process.env.PETRI_HARNESS_CANONICAL_ROOT || process.env.PETRI_CANONICAL_ROOT || '/work/petri';

  function forwardedToolRunUserId(req) {
    if (!req.isInternal) return getUserId(req);
    const raw = req.headers['x-petri-user-id'];
    const uid = Array.isArray(raw) ? raw[0] : raw;
    return uid ? String(uid).trim() : null;
  }

  function killLocalToolJob(jobId) {
    // BLOCK-76 P5 — 直跑作业取消：本地 durable 取消态照常落定；activeDirectJobs
    // 登记的节点侧进程组由直跑轮询循环对账收敛为 cancelled（节点真相胜出）。
    void (async () => {
      const direct = activeDirectJobs.get(jobId);
      if (direct) {
        // A1 A 类：取消是 best-effort 信号投递，durable 取消态由 job 表/owner 对账收敛，
        // 节点侧已退出时 cancel 失败属预期，不应影响 cancel 请求返回。
        await direct.runner.cancel({ pid: direct.pid }).catch(() => { /* A1 A 类：best-effort 取消 */ });
      }
    })();
    return requestActiveToolJobCancellation(activeToolJobs, jobId);
  }

  async function cleanupLocalToolJobDir(jobId) {
    if (publicDemoJobIds.has(jobId)) {
      return { removed: false, protected: true, reason: 'public_demo_asset' };
    }

    // Phase 2: 尝试从数据库读取 job 的项目关联
    let jobDir = null;
    try {
      const job = await db.prepare('SELECT project_id FROM tool_jobs WHERE id=?').get(jobId);
      if (job && job.project_id) {
        const layout = resolveProjectRunLayout({
          projectId: job.project_id,
          toolJobId: jobId,
          db: dbMod,
          skipPermissionCheck: true,
          ensureDirs: false,
        });
        jobDir = layout.jobRoot;
      }
    } catch (error) {
      logger.warn('[tools] Failed to resolve project layout for cleanup:', error.message);
    }

    // 回退到全局目录
    if (!jobDir) {
      jobDir = safeJoinUnder(jobsDir, jobId);
    }

    if (!jobDir) return { removed: false, error: 'bad_path' };
    const existed = fs.existsSync(jobDir);
    try {
      fs.rmSync(jobDir, { recursive: true, force: true });
      return { removed: existed, existed };
    } catch (e) {
      return { removed: false, existed, error: e.message };
    }
  }


  // UPG-P0-04：拆分后的 deps 工厂装配（拆前均为本闭包内函数/常量，装配顺序与语义不变）。
  const jobSupport = createJobSupport({ db, notify });
  const { markJobFailed, getToolConfig, startZombieRecovery } = jobSupport;
  const sshDirectCluster = createSshDirectCluster({
    db,
    dbMod,
    markJobFailed,
    activeDirectJobs,
  });
  const {
    targetRegistry,
    resolveRemoteTargetForJob,
    runSshDirectToolJob,
    adoptSshDirectJob,
  } = sshDirectCluster;
  const {
    handlePrivateFileRead,
    handlePrivateFileWrite,
    handleGenerateFinalReport,
  } = createPrivateFileHandlers({ db, dbMod, jobsDir, scriptsDir, safeJoinUnder });

  // BLOCK-130（PL-3 队列化）：终态调度泵——槽位释放后按创建序拉起排队的
  // pending 作业。一次泵只拉一个（executeJob 的 CAS 起跑是异步的，连续
  // 拉起会基于陈旧计数超发；每个终态都会触发泵，多释放=多泵消化）。
  function resolveQueuedJobRoot(row) {
    if (row.project_id) {
      try {
        return resolveProjectRunLayout({
          projectId: row.project_id,
          toolJobId: row.id,
          db: dbMod,
          skipPermissionCheck: true,
          ensureDirs: false,
        }).jobRoot;
      } catch { return null; }
    }
    return path.join(jobsDir, row.id);
  }

  async function pumpQueuedToolJobs() {
    const maxConcurrent = Number(process.env.PETRI_TOOL_MAX_CONCURRENT || 2);
    // db 是 async facade（db/connection.js）：all()/get() 返回 Promise，必须 await——
    // 漏 await 时 rows 是 Promise，for-of 直接 TypeError 且被注册处 .catch 静默吞掉，
    // 泵整体假死（BLOCK-135 复核发现：BLOCK-130 既有缺陷，重试闭环依赖此泵）。
    const rows = await db
      .prepare("SELECT id, user_id, tool_id, project_id FROM tool_jobs WHERE status = 'pending' AND is_test_run = 0 ORDER BY created_at ASC LIMIT 50")
      .all();
    for (const row of rows) {
      // C-23（BLOCK-144 行为测暴露，HK-01 红转绿）：占用计数只算 running。
      // 旧计数 `status IN ('pending','running')` 把候选行自身与其它排队行也算进
      // 并发占用：A/B 运行 + C/D 排队时，A 完成后 C 的计数=B+C+D=3≥max 跳过，
      // B 完成后仍=C+D=2≥max 跳过——队列永久搁浅（zombie 扫描只会把搁浅行标
      // failed，无重跑），违背本泵「槽位释放后按创建序拉起」的自述契约。
      // pending 是排队深度不是执行占用；超发防护仍由「一次泵只拉一个 +
      // executeJob 的 pending→running CAS」（本函数头注）承担。
      const active = await db
        .prepare("SELECT COUNT(*) AS n FROM tool_jobs WHERE user_id = ? AND status = 'running' AND is_test_run = 0")
        .get(row.user_id);
      if (!active || active.n >= maxConcurrent) continue;
      const jobRoot = resolveQueuedJobRoot(row);
      if (!jobRoot || !fs.existsSync(jobRoot)) continue;
      // staged 输入重建：入队时 jobDir 顶层只有上传件（脚本复制发生在
      // executeJob 内部），按文件枚举即恢复 staged 列表（重启安全）。
      const staged = fs.readdirSync(jobRoot)
        .filter((name) => { try { return fs.statSync(path.join(jobRoot, name)).isFile(); } catch { return false; } })
        .map((name) => path.join(jobRoot, name));
      logger.info('[tools] Queue pump starting job ' + row.id + ' (user=' + row.user_id + ')');
      void executeJob(row.id, row.tool_id, jobRoot, staged)
        .catch((error) => handleActiveToolJobSetupFailure({ activeToolJobs, jobId: row.id, error, markFailed: markJobFailed }))
        .catch((error) => logger.warn('[tools] Queue pump start failed for job ' + row.id + ':', error.message));
      return;
    }
  }

  setSchedulerPump(() => {
    void pumpQueuedToolJobs().catch((error) => {
      // 泵故障不阻断终态收敛（下一终态再触发），但不许静默——漏 await 的
      // TypeError 长期假死正是被这里的空 catch 吞掉（BLOCK-135 复核发现）。
      logger.warn('[tools] queue pump failed:', error.message);
    });
  });

  async function executeJob(jobId, toolId, jobDir, stagedInputFiles = [], sshContext = null) {
    const owner = claimActiveToolJob(activeToolJobs, { jobId, toolId });
    if (!owner) {
      logger.warn('[tools] Job ' + jobId + ' already has an active execution owner');
      return;
    }
    const started = await db
      .prepare('UPDATE tool_jobs SET status = ? WHERE id = ? AND status = ?')
      .run('running', jobId, 'pending');
    if (!started || started.changes < 1) {
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      logger.info('[tools] Job ' + jobId + ' not started because it is no longer pending');
      return;
    }
    const job = hydrateExecutionJob(
      await db.prepare('SELECT * FROM tool_jobs WHERE id = ?').get(jobId)
    );
    if (!job) {
      await markJobFailed(jobId, 'Tool job disappeared before execution.', 'setup');
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    let stagedInputSnapshots;
    try {
      stagedInputSnapshots = captureStagedInputSnapshots(stagedInputFiles);
    } catch (error) {
      await markJobFailed(jobId, `Staged input snapshot failed: ${error.message}`, 'setup');
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }
    const outputDir = path.join(jobDir, 'output');
    config.mkdirSandbox(outputDir);

    const cfg = getToolConfig(toolId);
    if (!cfg) {
      await markJobFailed(jobId, 'Unknown tool: ' + toolId, 'config');
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }

    // 插件脚本：cfg.script 已是绝对路径；内置工具：拼 scriptsDir
    const scriptSrc = cfg._isPlugin ? cfg.script : path.join(scriptsDir, cfg.script);
    if (!fs.existsSync(scriptSrc)) {
      await markJobFailed(jobId, 'Script not found: ' + cfg.script, 'config');
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }

    const scriptPath = path.join(jobDir, 'run-script.' + scriptExtensionFor(cfg.lang));

    try {
      fs.copyFileSync(
        scriptSrc,
        path.join(jobDir, 'run-script.' + scriptExtensionFor(cfg.lang))
      );
      // 报告模板：插件自带模板优先；内置插件可复用 petri-server 旧模板。
      const templateCandidates = cfg._isPlugin
        ? [
            path.join(cfg.pluginDir, toolId + '-report-template.html'),
            path.join(scriptsDir, toolId + '-report-template.html'),
          ]
        : [path.join(scriptsDir, toolId + '-report-template.html')];
      const templateSrc = templateCandidates.find((candidate) => fs.existsSync(candidate));
      if (templateSrc) {
        fs.copyFileSync(templateSrc, path.join(jobDir, 'report-template.html'));
      }
      if (cfg.lang === 'r') {
        const sharedHelpers = ['_petri-theme.R'];
        // 插件脚本目录优先（build-plugin.sh 已把 _petri-theme.R 复制进去），其次 scriptsDir
        const helperSearchDirs = cfg._isPlugin
          ? [path.dirname(scriptSrc), scriptsDir]
          : [scriptsDir];
        for (const h of sharedHelpers) {
          for (const dir of helperSearchDirs) {
            const src = path.join(dir, h);
            if (fs.existsSync(src)) {
              fs.copyFileSync(src, path.join(jobDir, h));
              break;
            }
          }
        }
      }
    } catch (e) {
      await markJobFailed(jobId, 'Copy failed: ' + e.message, 'setup');
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }

    // 本地执行：直接调内嵌 Rscript/python3。
    let runCmd;
    let runEnv = undefined;
    let runtimeReady = null;
    let runtimeCommand = null;
    let runtimeVersion = null;

    // BLOCK-57：作业级 ExecutionTarget 分派。execution_target_id 为 NULL 走
    // 本地路径（逐字节不变）；非 NULL 走远程（节点探测 → 语言运行时解析）。
    // 远程作业不做本地 BLOCK-58 依赖检查与本地 binPath 检查——节点侧运行时
    // 以 agent probe 为准，缺失走 stage=runtime 诚实失败。
    let remoteDispatch = null;
    if (job.execution_target_id) {
      remoteDispatch = await resolveRemoteTargetForJob({ jobId, cfg, targetId: job.execution_target_id });
      if (remoteDispatch.error) {
        await markJobFailed(jobId, remoteDispatch.message, remoteDispatch.stage);
        releaseActiveToolJob(activeToolJobs, jobId, owner);
        return;
      }
      runtimeReady = { runtime: cfg.lang || null, ready: true, command: remoteDispatch.runtime.runtimeBin, reason: null };
      runtimeCommand = remoteDispatch.runtime.runtimeBin;
      runtimeVersion = remoteDispatch.runtime.version;
      const remoteScriptBase = 'run-script.' + scriptExtensionFor(cfg.lang);
      // BLOCK-76 P5 — 旧作业链 runCmd（remoteJobDirPath 参数形态）随机制拆除退役；
      // 直跑链由 ssh-direct-runner 自行构造服务器侧命令。
      runCmd = [remoteDispatch.runtime.runtimeBin, remoteScriptBase];
    }
    if (!remoteDispatch) {
      const { getExecutor } = require('../../shared-backend/executors');
      const executor = getExecutor(cfg.lang);
      runtimeCommand = executor && executor.binPath;
      // BLOCK-66 P1 — runtime preflight：binPath 是路径字符串（executor 解析
      // 失败会回退 PATH 搜索仍返回字符串），必须 existsSync 校验；R/Python
      // 运行时未安装时诚实失败 + 商店指引（而非裸 spawn ENOENT）。
      runtimeReady = evaluateRuntimePreflight(executor, cfg.lang);
      runtimeVersion = runtimeReady.ready && typeof executor.getRuntimeVersion === 'function'
        ? executor.getRuntimeVersion()
        : null;
      if (!runtimeReady.ready) {
        await markJobFailed(jobId, runtimeReady.reason, 'runtime');
        releaseActiveToolJob(activeToolJobs, jobId, owner);
        return;
      }
      if (cfg.lang === 'r') {
        // BLOCK-58 — 内置 R 工具脚本执行前毫秒级依赖检查（读 _dependencies.json，
        // executor.checkPackageInstalled 查 R_HOME/library 目录存在性）：缺包直接
        // fail-fast 拒绝派生进程（脚本内亦有 MISSING_R_PACKAGES 兜底，分析路径零联网安装）。
        // 插件脚本（_isPlugin）走 manifest packages + 预编译包通道，不在此管。
        if (!cfg._isPlugin) {
          const { checkToolDependencies, missingPackagesMessage } = require('./tool-dependencies');
          const depCheck = checkToolDependencies(executor, cfg.script);
          if (depCheck.checked && depCheck.missing.length > 0) {
            await markJobFailed(jobId, missingPackagesMessage(toolId, depCheck.missing), 'dependencies');
            releaseActiveToolJob(activeToolJobs, jobId, owner);
            return;
          }
        }
        // R 工具脚本约定：commandArgs(trailingOnly=TRUE)[1] = job_dir
        //（deseq2.R: `args <- commandArgs(trailingOnly=TRUE); job_dir <- args[1]`）
        // 不能用 buildSpawnCommand（它加 --args params.json，是 figcode 脚本约定，
        // 会让 args[1]="--args"，R 脚本 source(file.path("--args",...)) 找不到文件）
        runCmd = [executor.binPath, scriptPath, jobDir];
        // 插件脚本：注入插件自带的预编译包目录到 R 库搜索路径，
        // 让 library(DESeq2) 等从 pluginDir/packages/r 加载，不污染基础 runtime library。
        // R_LIBS_USER 会被追加到默认 .libPaths() 之后，runtime 基础包仍可用。
        // 三段式组装逻辑抽到 shared-backend/r-libs-resolver.js（与 mcp/registry.js 共用）。
        if (cfg._isPlugin) {
          // Stage 3 B2 part2：在组装 R_LIBS_USER 之前，先确保插件声明的 capability
          // bundle 已就绪（缺则按需下载）。await 确保已下载的 bundle 能被随后的
          // resolveRLibsForPlugin → checkCapabilityReady 命中。
          // BLOCK-146 #9：requiresBundle 声明即插件必需依赖（ensureBundlesForPlugin
          // 语义——声明列表全量视作 required，当前无 optional 形态）。必需 bundle
          // 未就绪不再 warn 后裸跑 base runtime（审视发现 #9：最终以晦涩的 R
          // library 报错收场、无归因），改为 markJobFailed('dependencies') 携带
          // {bundleId, status, error} + 可行动中文指引（对照 tool-dependencies.js
          // missingPackagesMessage 范式；文案单源 formatRequiredBundleFailure）。
          // 预检抛错（装置层意外）同样按从紧原则失败，不静默回退。
          if (cfg.requiresBundle) {
            let ensured = null;
            try {
              ensured = await ensureBundlesForPlugin(cfg);
            } catch (e) {
              await markJobFailed(jobId, `执行失败: capability bundle 预检异常: ${e.message}`, 'dependencies');
              releaseActiveToolJob(activeToolJobs, jobId, owner);
              return;
            }
            if (ensured && !ensured.ok) {
              logger.warn(
                '[tools] capability bundle(s) not ready for',
                toolId,
                '— failing the job:',
                JSON.stringify(ensured.results)
              );
              await markJobFailed(jobId, formatRequiredBundleFailure(toolId, ensured), 'dependencies');
              releaseActiveToolJob(activeToolJobs, jobId, owner);
              return;
            }
          }
          const resolvedEnv = resolveRLibsForPlugin(cfg);
          if (resolvedEnv) runEnv = resolvedEnv;
        }
      } else {
        const spawnCmd = executor.buildSpawnCommand(scriptPath, jobDir, {});
        if (cfg._isPlugin) {
          runCmd = [executor.binPath, scriptPath, jobDir];
        } else {
          runCmd = [spawnCmd.cmd, ...spawnCmd.args];
        }
        if (spawnCmd.env) runEnv = spawnCmd.env;
      }
    }

    if (!await canLaunchOwnedToolJob({ activeToolJobs, db, jobId, owner })) {
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      logger.info('[tools] Job ' + jobId + ' launch suppressed by durable cancellation state');
      // BLOCK-57：远程分派窗口长（探测+上传需数秒），durable cancel 抑制启动后
      // 必须行级收敛为 cancelled——与 cancel 路由的行级 UPDATE 同语义，防作业行滞留 running。
      try {
        const settledCancel = await db
          .prepare(
            'UPDATE tool_jobs SET status=?, error=NULL, completed_at=?, process_pid=NULL, heartbeat_at=NULL '
            + 'WHERE id=? AND status IN (?,?,?)'
          )
          .run('cancelled', Date.now(), jobId, 'pending', 'running', 'cancelled');
        if (settledCancel && settledCancel.changes >= 1) {
          publishJobTerminalState(jobId, 'cancelled');
        }
      } catch (error) {
        logger.warn('[tools] suppressed-launch cancellation convergence failed:', error.message);
      }
      return;
    }

    const startedAt = new Date().toISOString();
    const resourceStart = createRuntimeResourceSnapshot({
      disk: diskSnapshot(outputDir),
      runtime: { r: cfg.lang === 'r' && runtimeReady?.ready, python: cfg.lang === 'python' && runtimeReady?.ready },
      activeJobs: activeToolJobs.size,
      observedAt: startedAt,
    });
    const buildProvenance = (artifacts = []) => buildJobProvenance({
      jobId,
      job,
      toolId,
      cfg,
      jobDir,
      runtimeCommand,
      runtimeReady,
      runtimeVersion,
      runCmd,
      startedAt,
      artifacts,
      executionTarget: remoteDispatch ? {
        kind: sshContext ? 'ssh-native' : 'ssh-direct',
        targetId: remoteDispatch.target.id,
        alias: remoteDispatch.target.alias,
        nodeOs: remoteDispatch.probeInfo.os || null,
        runtime: { name: cfg.lang || null, version: runtimeVersion, command: runtimeCommand },
        remoteJobDir: sshContext ? `results/jobs/${jobId}` : null,
        argmode: remoteDispatch.argmode,
        agentVersion: AGENT_SCRIPT_HASH,
        transport: sshContext ? 'gateway-ssh-direct' : 'tar-over-ssh',
      } : null,
    });
    const hardTimeoutMs = TOOL_LIFECYCLE.hardTimeoutMs;
    let resourceSampler = null;
    const collectSampledResources = async () => {
      try {
        return resourceSampler
          ? await resourceSampler.stop()
          : {
            peak: {},
            sampling: { status: 'unavailable', sampleCount: null, reason: 'process_sampler_unavailable' },
            peakStatus: 'unavailable',
          };
      } catch {
        return {
          peak: {},
          sampling: { status: 'unavailable', sampleCount: null, reason: 'process_sampler_failed' },
          peakStatus: 'unavailable',
        };
      }
    };
    // BLOCK-57：终态收尾统一入口（工厂实现见 createJobRunFinalizer）——本地 execFile
    // 回调与远程执行路径共用，保证 provenance/校验/落库链路与 Artifact Truth 同构。
    const finalizeJobRun = createJobRunFinalizer({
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
      artifactSchemaVersion: ARTIFACT_SCHEMA_VERSION,
    });

    // BLOCK-57：远程执行路径——提交 + 日志流 + 节点真相轮询 + 产物拉回对账，
    // 终态后与本地路径共用同一条 finalizeJobRun 链。
    // BLOCK-76 P1：SSH 项目的直跑分支优先——产物留服务器、不走作业上传/拉回。
    if (remoteDispatch && sshContext) {
      await runSshDirectToolJob({
        owner,
        jobId,
        jobDir,
        cfg,
        sshContext,
        remoteDispatch,
        markFailed: markJobFailed,
      });
      return;
    }
    if (remoteDispatch) {
      // BLOCK-76 P5 — BLOCK-57 作业上传/拉回机制已拆除：执行目标仅服务 SSH 项目钉定（D7）。
      await markJobFailed(jobId, '本地项目的远程执行目标已退役（BLOCK-76）：远程算力请创建 SSH 项目，执行面自动钉定节点', 'dispatch');
      releaseActiveToolJob(activeToolJobs, jobId, owner);
      return;
    }

    // BLOCK-126 P2：execFile → spawn——stdout/stderr 逐块收集（全量供 finalize 原
    // API）并喂运行期日志行缓冲（日志端点运行中返回 live 尾部）。行为等价钉住：
    // maxBuffer 10MB 超限同语义失败、err.code/err.killed 契约保持、
    // owner.process/child.pid/生命周期链零适配（ChildProcess 同接口）。
    const child = spawn(
      runCmd[0],
      runCmd.slice(1),
      { env: runEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const MAX_SPAWN_BUFFER = 10 * 1024 * 1024;
    const outDecoder = new StringDecoder('utf8');
    const errDecoder = new StringDecoder('utf8');
    let stdoutAll = '';
    let stderrAll = '';
    let spawnSettled = false;
    const settleSpawn = (err) => {
      if (spawnSettled) return;
      spawnSettled = true;
      stdoutAll += outDecoder.end();
      stderrAll += errDecoder.end();
      endJobLiveLog(jobId);
      void (async () => {
        try {
          await finalizeJobRun({ err, stdout: stdoutAll, stderr: stderrAll, sampledResources: await collectSampledResources() });
        } catch (finalizeError) {
          logger.warn('[tools] Job ' + jobId + ' finalize after spawn failed:', finalizeError.message);
        } finally {
          clearJobLiveLog(jobId);
        }
      })();
    };
    const enforceSpawnBuffer = (stream) => {
      if (stdoutAll.length <= MAX_SPAWN_BUFFER && stderrAll.length <= MAX_SPAWN_BUFFER) return;
      const exceeded = new Error(`spawn ${stream}/maxBuffer exceeded`);
      exceeded.code = 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
      try { child.kill('SIGKILL'); } catch { /* close 事件兜底 */ }
      settleSpawn(exceeded);
    };
    child.stdout.on('data', (chunk) => {
      stdoutAll += outDecoder.write(chunk);
      appendJobLiveLog(jobId, 'stdout', chunk);
      enforceSpawnBuffer('stdout');
    });
    child.stderr.on('data', (chunk) => {
      stderrAll += errDecoder.write(chunk);
      appendJobLiveLog(jobId, 'stderr', chunk);
      enforceSpawnBuffer('stderr');
    });
    child.on('error', (err) => settleSpawn(err));
    child.on('close', (code, signal) => {
      if (code === 0) return settleSpawn(null);
      const exitError = new Error(`Process exited with ${signal ? `signal ${signal}` : `code ${code}`}`);
      exitError.code = code ?? null;
      exitError.signal = signal ?? null;
      exitError.killed = Boolean(signal);
      settleSpawn(exitError);
    });
    owner.process = child;
    owner.phase = 'running';
    owner.lastHeartbeatAt = Date.now();
    armActiveToolJobLifecycle({
      active: owner,
      jobId,
      db,
      heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
      hardTimeoutMs,
    });
    resourceSampler = createToolResourceSampler({
      pid: child.pid,
      jobDir: outputDir,
      activeJobs: () => activeToolJobs.size,
    });
    resourceSampler.start();
    const ownership = await db
      .prepare('UPDATE tool_jobs SET process_pid=?, heartbeat_at=? WHERE id=? AND status=?')
      .run(child.pid || null, Date.now(), jobId, 'running');
    if (!ownership || ownership.changes < 1) {
      throw new Error('tool_job_process_ownership_persistence_rejected');
    }
    if (activeToolJobs.get(jobId) !== owner) {
      throw new Error('active_tool_job_owner_lost_after_spawn');
    }
  }


  // BLOCK-85 P2.5 — 格物联邦作业分派（executionTargetId=`fed:<peerId>`）。
  // 对端以它自己的本地身份跑（它的 LOCAL_USER、它的执行器、它的 Artifact 真值）；
  // 本端返回对端 job 投影（federated:true + peerId/peerName），真值不在本端。
  function resolveFederationDataDir() {
    return process.env.PETRI_LOCAL_DATA_DIR
      || process.env.LOCAL_DATA_DIR
      || path.join(require('os').homedir(), 'Documents', 'Petri-Local');
  }

  async function federatedToolRun(req, res, { toolId, files, projectId, params, peerId }) {
    const federation = require('../../shared-backend/federation-peers');
    const peer = federation.getPeer(resolveFederationDataDir(), peerId);
    if (!peer) {
      return res.status(400).json({
        ok: false,
        error: 'unknown_federation_peer',
        message: '协作节点不存在或已移除：' + peerId,
      });
    }
    const token = federation.getPeerToken(resolveFederationDataDir(), peerId) || '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    try {
      const upstream = await fetch(`${peer.baseUrl}/api/tools/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ toolId, files, projectId, params }),
        signal: controller.signal,
      });
      const data = await upstream.json().catch(() => ({}));
      if (upstream.status === 401) {
        return res.status(409).json({
          ok: false,
          error: 'federation_session_invalid',
          message: `协作节点「${peer.name}」的会话已失效，请重新配对`,
          peerId,
        });
      }
      if (upstream.status !== 200) {
        return res.status(502).json({
          ok: false,
          error: 'federation_run_failed',
          message: `协作节点「${peer.name}」执行失败（${upstream.status}）`,
          peerError: data,
        });
      }
      return res.json({ ok: true, federated: true, peerId, peerName: peer.name, job: data });
    } catch (error) {
      const offline = error.name === 'AbortError';
      return res.status(504).json({
        ok: false,
        error: offline ? 'federation_timeout' : 'federation_unreachable',
        message: offline ? `协作节点「${peer.name}」作业提交超时` : `无法连接协作节点「${peer.name}」`,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function handleToolRun(req, res) {
    const uid = forwardedToolRunUserId(req);
    if (!uid) return res.status(401).json({ error: 'login_required' });
    const { toolId, files, projectId } = req.body || {};
    if (!toolId) return res.status(400).json({ error: 'missing_tool_id' });
    const isTest = isSmokeTestRequest(req);
    // BLOCK-130：满载入队标志（准入分支置位；入队=建行 pending 不立即执行）。
    let shouldQueue = false;

    // BLOCK-57：executionTargetId 为 params 保留键——作业级 ExecutionTarget，
    // 服务端剥离后不入 params.json（脚本参数面零污染）；未知目标 fail-closed。
    let executionTargetId = null;
    let params = (req.body && req.body.params) || {};
    if (params && typeof params === 'object' && 'executionTargetId' in params) {
      const raw = params.executionTargetId;
      const rest = { ...params };
      delete rest.executionTargetId;
      params = rest;
      executionTargetId = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    }
    // BLOCK-85 P2.5：`fed:<peerId>` 前缀 = 格物联邦节点——作业转发对端，
    // 对端以它自己的本地身份跑（D3：真值在对端，指挥席拿到对端 job 投影）。
    if (executionTargetId && executionTargetId.startsWith('fed:')) {
      const peerId = executionTargetId.slice(4);
      return federatedToolRun(req, res, { toolId, files, projectId, params, peerId });
    }
    if (executionTargetId && !(await targetRegistry.getById({ id: executionTargetId }))) {
      return res.status(400).json({
        ok: false,
        error: 'unknown_execution_target',
        message: '执行目标不存在：' + executionTargetId,
      });
    }

    // BLOCK-67 D7：SSH 远程项目的作业默认执行面 = 项目自身 host（防 BLOCK-30 双模式
    // 回潮：显式传了别的目标也一律钉回项目 host，不叠加 composer 分派）。
    // 目标别名未注册时按 alias 注册（unprobed，探测随首次作业引导）。
    let sshContext = null;
    if (projectId) {
      let sshProjectRow = null;
      try {
        const sshProject = await dbMod.getAsyncDatabase()
          .prepare('SELECT id, workspace_kind, ssh_host, remote_path FROM projects WHERE id = ?')
          .get(projectId);
        if (sshProject && sshProject.workspace_kind === 'ssh' && sshProject.ssh_host) {
          sshProjectRow = sshProject;
          let hostTarget = await targetRegistry.getByAlias({ alias: sshProject.ssh_host });
          if (!hostTarget) {
            const registered = await targetRegistry.register({
              alias: sshProject.ssh_host,
              label: `BLOCK-67 SSH 项目默认目标（${projectId}）`,
            });
            if (registered.ok) hostTarget = await targetRegistry.getById({ id: registered.id });
          }
          if (hostTarget) {
            executionTargetId = hostTarget.id;
          } else {
            return res.status(400).json({
              ok: false,
              error: 'ssh_project_target_unavailable',
              message: `远程项目默认执行目标（${sshProject.ssh_host}）注册失败`,
            });
          }
        }
      } catch (e) {
        logger.warn('[tools] BLOCK-67 ssh default target resolution failed:', e.message);
      }
      // BLOCK-76 P1：SSH 项目的作业执行链 = SSH 直跑（gateway 写编排面 + exec_bg 后台直跑，
      // 产物留服务器 results/jobs/<jobId>/），不再走 BLOCK-57 作业上传/拉回链。
      if (sshProjectRow) {
        sshContext = { project: sshProjectRow };
      }
    }

    const jobId = 'job_' + uuidv4().replace(/-/g, '').slice(0, 16);

    // Phase 2: 使用项目目录解析器，或兜底到全局目录（历史兼容）
    let jobDir;
    let layout = null;
    if (projectId) {
      try {
        layout = resolveProjectRunLayout({
          projectId,
          toolJobId: jobId,
          db: dbMod,
          userId: uid,
          skipPermissionCheck: false,
          ensureDirs: true,
        });
        jobDir = layout.jobRoot;
      } catch (error) {
        logger.warn('[tools] Failed to resolve project layout:', error.message);
        return res.status(400).json({
          error: 'project_layout_failed',
          message: error.message
        });
      }
    } else {
      // 兜底到全局目录（历史兼容，未来可移除）
      logger.warn('[tools] No projectId provided, using legacy global directory');
      jobDir = path.join(jobsDir, jobId);
      config.mkdirSandbox(jobDir);
    }

    const uploadResult = writeUploadedFiles(jobDir, files);
    if (!uploadResult.ok) {
      try {
        fs.rmSync(jobDir, { recursive: true, force: true });
      } catch { /* A1 A 类：校验失败已返回明确错误，临时目录清理失败不覆盖原错误 */ }
      return res.status(400).json({ ok: false, error: uploadResult.error });
    }

    fs.writeFileSync(path.join(jobDir, 'params.json'), JSON.stringify(params || {}));

    const validationError = validateUploadedFiles(toolId, jobDir, files);
    if (validationError) {
      try {
        fs.rmSync(jobDir, { recursive: true, force: true });
      } catch { /* A1 A 类：校验失败已返回明确错误，临时目录清理失败不覆盖原错误 */ }
      return res.status(400).json({ ok: false, error: validationError });
    }

    // BLOCK-131（BIO-5 P1）：域级校验执行化——counts 矩阵/样本元数据的
    // 值级规则（非负整数/唯一标识/样本对齐）在提交前 fail-closed，消息
    // 可操作（点名重复值/违规值/未对齐样本）。
    const { validateDomainUploads } = require('./approval/upload-domain-validation');
    const domain = validateDomainUploads(jobDir, Object.keys(files || {}));
    if (domain.findings.length > 0) {
      try {
        fs.rmSync(jobDir, { recursive: true, force: true });
      } catch { /* A1 A 类：域校验失败已带 findings 返回，临时目录清理失败不覆盖原错误 */ }
      return res.status(400).json({
        ok: false,
        error: 'domain_validation_failed',
        findings: domain.findings,
        message: domain.findings.map((f) => f.message).join('；'),
      });
    }

    if (!isTest) {
      const running = await db
        .prepare(
          "SELECT COUNT(*) as cnt FROM tool_jobs WHERE user_id = ? AND status IN ('pending','running') AND is_test_run = 0"
        )
        .get(uid);
      if (running && running.cnt >= 2) {
        // BLOCK-130（PL-3 队列化）：满载不再直接拒绝——入队（建行 pending、
        // 不立即执行，终态泵拉起）。只有排队深度也达上限才 429（防无界）。
        const queuedCount = await db
          .prepare(
            "SELECT COUNT(*) as cnt FROM tool_jobs WHERE user_id = ? AND status = 'pending' AND is_test_run = 0"
          )
          .get(uid);
        const depthLimit = Number(process.env.PETRI_TOOL_QUEUE_DEPTH_LIMIT || 50);
        if (queuedCount && queuedCount.cnt >= depthLimit)
          return res.status(429).json({
            error: 'max_concurrent',
            message: `并发与排队均已满（在途 2 + 排队 ${depthLimit}），请等待队列消化后再试`,
          });
        shouldQueue = true;
      }
    }

    const existCount = await db
      .prepare('SELECT COUNT(*) as cnt FROM tool_jobs WHERE user_id = ? AND tool_id = ?')
      .get(uid, toolId);
    const labelPrefix = isTest ? '🧪 ' : '';
    const jobName =
      labelPrefix + getToolDisplayName(toolId) + ' #' + ((existCount ? existCount.cnt : 0) + 1);

    await db
      .prepare(
        'INSERT INTO tool_jobs (id,user_id,tool_id,params_json,status,created_at,name,is_test_run,project_id,execution_target_id) VALUES (?,?,?,?,?,?,?,?,?,?)'
      )
      .run(
        jobId,
        uid,
        toolId,
        JSON.stringify(params || {}),
        'pending',
        Date.now(),
        jobName,
        isTest ? 1 : 0,
        projectId || null,
        executionTargetId
      );
    if (shouldQueue) {
      // BLOCK-130（PL-3）：入队——不启动，等终态泵；返回队列位置（同用户
      // 在我之前排队的数量+1）。staged 文件路径不依赖内存：jobDir 顶层
      // 上传件即 staged 输入（泵拉起时按此重建）。
      const ahead = await db
        .prepare(
          "SELECT COUNT(*) as cnt FROM tool_jobs WHERE user_id = ? AND status = 'pending' AND is_test_run = 0 AND created_at < ?"
        )
        .get(uid, Date.now());
      const queuePosition = (ahead && ahead.cnt ? ahead.cnt : 0) + 1;
      logger.info(
        `[tools] Job ${jobId} queued (tool=${toolId} rid=${req.requestId} user=${uid} position=${queuePosition})`
      );
      return res.json({ ok: true, jobId, status: 'pending', queued: true, queuePosition, isTestRun: isTest, requestId: req.requestId });
    }
    void executeJob(jobId, toolId, jobDir, uploadResult.entries.map((entry) => entry.filePath), sshContext)
      .catch((error) => handleActiveToolJobSetupFailure({
        activeToolJobs,
        jobId,
        error,
        markFailed: markJobFailed,
      }))
      .catch((error) => {
        logger.warn('[tools] Job ' + jobId + ' setup failure handling failed:', error.message);
      });
    logger.info(
      `[tools] Job ${jobId} submitted (tool=${toolId} rid=${req.requestId} user=${uid} test=${isTest})`
    );
    res.json({ ok: true, jobId, status: 'pending', isTestRun: isTest, requestId: req.requestId });
  }

  startZombieRecovery({ adoptSshDirectJob });

  return {
    handleToolRun,
    handlePrivateFileRead,
    handlePrivateFileWrite,
    handleGenerateFinalReport,
    killLocalToolJob,
    cleanupLocalToolJobDir,
  };
}


module.exports = {
  createToolsExecutor,
  _test: {
    isManagedResultDir,
    evaluateRuntimePreflight,
    resolveUploadedFilePath,
    resolveUploadedFiles,
    writeUploadedFiles,
    validateUploadedFiles,
    hydrateExecutionJob,
    resolveProducedResultDirectory,
    resolveAuthorizedToolResultFile,
    resolveStoredArtifactTruthBinding,
    openVerifiedAuthorizedToolResultFile,
    mergeFinalOutputMeasurement,
    buildCancelledToolResult,
    buildFailedToolResult,
    claimActiveToolJob,
    releaseActiveToolJob,
    terminateOwnedToolJobProcess,
    requestActiveToolJobCancellation,
    canLaunchOwnedToolJob,
    persistVerifiedToolJobHeartbeat,
    armActiveToolJobLifecycle,
    clearActiveToolJobLifecycleTimers,
    transitionToolJobToFailed,
    transitionToolJobToCompleted,
    settleConfirmedToolCancellation,
    handleActiveToolJobSetupFailure,
  },
};
