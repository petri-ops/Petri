'use strict';

// BLOCK-92 Wave C-6 — R/Python 插件脚本执行主管线外迁（原 registry.js 679-1340，
// 纯搬运零行为变化）。db/plans 为 registry 运行时动态 require 的可空绑定，
// 经接缝参数传入（调用点同步穿参），函数体逐字未动。

const { execFile } = require('child_process');
const logger = require('../../../vendor/kernel-adapters/lib/logger.js');
const { publishJobTerminalState } = require('../../helpers/observability/job-events');
const { ARTIFACT_SCHEMA_VERSION } = require('../../../libs/libcore/schema-versions');
const { decodeRDeparseManifest } = require('../../domain/r-deparse-decode');
const {
  armActiveToolJobLifecycle,
  claimActiveToolJob,
  clearActiveToolJobLifecycleTimers,
  releaseActiveToolJob,
} = require('../../helpers/tools-executor/active-job');
const { resolveLifecycleDurations } = require('../../helpers/tools/process-lifecycle');
const { activeToolJobs, countActiveUserToolJobs, notifyScheduler } = require('../../../vendor/kernel/task/tool-job-lifecycle-registry.js');
// 装置层（心跳/硬超时）直接走 better-sqlite3 原句柄；db 参数是高层模块。
let lifecycleDb = null;
try {
  lifecycleDb = require('../../db').db || null;
} catch { /* db 模块不可用时装置退化为无心跳（硬超时仍生效，error 面已 catch） */ }
const fs = require('fs');
const path = require('path');
const {
  captureStagedInputSnapshots,
  reconcileArtifactTruth,
} = require('../../helpers/artifact/artifact-truth');
const { checkAllowedDownstream } = require('../../helpers/agent/security-boundaries'); const { childEnv } = require('../../../libs/libcore/child-env-sanitizer');
const { createResultArchive } = require('../../packs/result/result-archive');
const { validateDomainUploads } = require('../../helpers/approval/upload-domain-validation');

const { createExecutionProvenance, attachProvenanceToResult } = require('../../domain/execution-provenance');
const { collectExecutionInputs, writeArtifactManifest } = require('../../domain/artifact-manifest');
const { resolveRLibsForPlugin } = require('../../domain/r-libs-resolver');
const { ensureBundlesForPlugin, formatRequiredBundleFailure } = require('../../domain/capability-bundles');
const { R_SERVER } = require('./runtime-paths');
const { _normalizeArtifacts, _resolveStagedInputPath } = require('./artifact-normalize');
const {
  failToolJob,
  stagePluginInputsAndHelpers,
  buildFailureResult,
  rewriteRemoteParamsForDispatch,
} = require('./plugin-run-helpers');
const pluginLoader = require(path.join(R_SERVER, 'plugin-loader.js'));

async function _runPluginScript(
  db,
  plans,
  plugin,
  scriptPath,
  args,
  userId = 'agent',
  projectId = null,
  existingToolJobId = null,
  resultStudioInputLineage = null,
  conversationId = null,
  seams = {}
) {
  // BLOCK-92 Wave C-6 补全（2026-09-20 Mac p4r-baseline 抓真）：拆分时
  // registry.js 私有函数未穿参，插件作业执行必 ReferenceError。
  // seam 契约=调用方（registry.js）注入；缺失即 fail-closed。
  const { resolveJobLayout, createMcpExecutionContext, runPluginToolRemote } = seams;
  // Stage 3 B2 part2: auto-provision required capability bundle(s) before
  // assembling R_LIBS_USER, so a freshly-downloaded bundle is visible to the
  // resolveRLibsForPlugin readiness check below.
  // BLOCK-146 #9：requiresBundle 声明即插件必需依赖（ensureBundlesForPlugin 语义
  // ——声明列表全量视作 required，当前无 optional 形态）。必需 bundle 未就绪
  // （unknown/unpublished/provision_failed/…）不再 warn 后裸跑 base runtime——
  // 审视发现 #9：那会让作业最终以晦涩的 R library 报错收场且无归因。改为把
  // {bundleId, status, error} + 可行动中文指引（formatRequiredBundleFailure 单源）
  // 并入 job 失败文案 fail-fast。await 必须先于 Promise 构造（executor 不可
  // async），结果经闭包传入——job 建档后立即落 failed，历史与 plan 同步可见。
  let requiredBundleFailureText = null;
  if (plugin && plugin.language === 'r' && plugin.requiresBundle) {
    try {
      const ensureResult = await ensureBundlesForPlugin(plugin);
      if (ensureResult && !ensureResult.ok) {
        requiredBundleFailureText = formatRequiredBundleFailure(plugin.id, ensureResult);
        logger.warn(
          `[mcp-registry] capability bundle(s) not ready for ${plugin.id}, failing the job:`,
          JSON.stringify(ensureResult.results)
        );
      }
    } catch (e) {
      requiredBundleFailureText = `执行失败: capability bundle 预检异常（${plugin.id}）: ${e.message}`;
      logger.warn(`[mcp-registry] ensureBundlesForPlugin failed for ${plugin.id}:`, e.message);
    }
  }
  return new Promise((resolve) => {
    // Phase 3: 先创建/准备正式 tool_job，再以 tool_job.id 创建物理目录。
    // 方案 C（agent-led Task 1）：跑前建 tool_jobs 记录，跑完更新状态。
    // user_id 用调用方传入的 userId（agent 登录态下跑 = 真实用户 id，
    // 这样用户能在 history 看到，客户端能按 jobId 加载）。
    let toolJobId = existingToolJobId || null;
    if (db) {
      // BLOCK-128：并发准入与 HTTP 路径同语义——每用户 pending+running 超上限
      // 即拒绝（429 max_concurrent 契约字样保持一致），不再绕过装置独跑。
      const maxConcurrent = Number(process.env.PETRI_TOOL_MAX_CONCURRENT || 2);
      if (Number.isFinite(maxConcurrent) && maxConcurrent > 0
        && countActiveUserToolJobs(lifecycleDb, userId) >= maxConcurrent) {
        return resolve({
          content: [{ type: 'text', text: `执行失败: 已达每用户并发上限（max_concurrent=${maxConcurrent}，pending+running 计入）。请等待在途作业完成或取消后再试。` }],
          isError: true,
        });
      }
      try {
        if (existingToolJobId) {
          const existing = typeof db.getToolJob === 'function' ? db.getToolJob(existingToolJobId) : null;
          const existingProjectId = existing && (existing.project_id || existing.projectId || null);
          const existingConversationId = existing && (existing.conversation_id || existing.conversationId || null);
          const existingUserId = existing && (existing.user_id || existing.userId || null);
          if (!existing
              || existingUserId !== userId
              || (existing.tool_id || existing.toolId) !== plugin.id
              || existingProjectId !== (projectId || null)
              || existingConversationId !== (conversationId || null)) {
            throw new Error('tool_job_identity_mismatch');
          }
        }
        const job = existingToolJobId
          ? db.prepareToolJobForRun(existingToolJobId, {
              toolName: plugin.id,
              projectId,
              conversationId,
              params: args,
              name: `${plugin.id} via agent`,
            })
          : db.createToolJob({
              toolId: plugin.id,
              userId,
              params: args,
              status: 'running',
              name: `${plugin.id} via agent`,
              projectId,
              conversationId,
            });
        if (!job || !job.id) throw new Error('tool_job_create_failed');
        toolJobId = job && job.id;
      } catch (e) {
        logger.warn('[mcp-registry] prepare/create toolJob failed:', e.message);
        const failureLabel = existingToolJobId ? '身份校验失败' : '持久化校验失败';
        return resolve({
          content: [{ type: 'text', text: `执行失败: tool_job ${failureLabel}: ${e.message}` }],
          isError: true,
          ...(existingToolJobId ? { toolJobId: existingToolJobId } : {}),
        });
      }
    }

    // BLOCK-146 #9：必需 bundle 未就绪 → 建档后立即失败，不派生脚本进程。
    if (requiredBundleFailureText) {
      failToolJob({ db, plans, toolJobId, errText: requiredBundleFailureText, publishJobTerminalState, logger });
      return resolve({
        content: [{ type: 'text', text: requiredBundleFailureText }],
        isError: true,
        toolJobId,
      });
    }

    // Phase 3: 以 tool_job.id 作为物理目录主键（项目沙盒或全局 tool-jobs）。
    let jobDir;
    let outputDir;
    try {
      if (typeof resolveJobLayout !== 'function') {
        throw new Error('mcp_job_layout_seam_missing');
      }
      const layout = resolveJobLayout({ toolJobId, projectId, userId });
      jobDir = layout.jobDir;
      outputDir = layout.outputDir;
    } catch (e) {
      const errText = `执行失败: 项目结果目录解析失败: ${e.message}`;
      logger.warn('[mcp-registry] resolveProjectRunLayout failed:', e.message);
      failToolJob({ db, plans, toolJobId, errText, publishJobTerminalState, logger });
      return resolve({
        content: [{ type: 'text', text: errText }],
        isError: true,
        toolJobId,
      });
    }

    // 1–2b. params.json / 文件输入暂存 / 域校验 / 快照 / 脚本与模板拷贝（见 plugin-run-helpers.js）
    const toolDef = pluginLoader.getToolDefinition(plugin.id);
    const staged = stagePluginInputsAndHelpers({
      args,
      plugin,
      toolDef,
      scriptPath,
      jobDir,
      R_SERVER,
      _resolveStagedInputPath,
      validateDomainUploads,
      captureStagedInputSnapshots,
    });
    if (!staged.ok) {
      failToolJob({
        db,
        plans: staged.syncPlan ? plans : null,
        toolJobId,
        errText: staged.errText,
        publishJobTerminalState,
        logger,
      });
      return resolve({
        content: [{ type: 'text', text: staged.errText }],
        isError: true,
        toolJobId,
      });
    }
    const {
      sessionExecutionTargetId,
      scriptParams,
      stagedInputFiles,
      stagedInputSnapshots,
      runScript,
    } = staged;

    // 3. 构造执行命令（local 模式）
    const { getExecutor } = require(path.join(R_SERVER, 'compat/executors'));
    const executor = getExecutor(plugin.language);
    const runtimeReady =
      executor && executor.binPath
        ? { runtime: plugin.language || null, ready: true, command: executor.binPath, reason: null }
        : {
            runtime: plugin.language || null,
            ready: false,
            command: null,
            reason: `未找到 ${plugin.language || 'unknown'} 执行器`,
          };
    const runtimeVersion = runtimeReady.ready && typeof executor.getRuntimeVersion === 'function'
      ? executor.getRuntimeVersion()
      : null;
    const { context: initialExecutionContext, canonicalizePath } = createMcpExecutionContext({
      jobDir,
      outputDir,
      runtime: plugin.language || null,
      runtimeCommand: executor && executor.binPath,
      runtimeReady,
    });
    const provenanceFor = ({ artifacts = [], command = null, startedAt: provenanceStartedAt = null, completedAt = new Date().toISOString() } = {}) => {
      const scientificTask = db && toolJobId && typeof db.getScientificTaskByToolJob === 'function'
        ? db.getScientificTaskByToolJob(toolJobId)
        : null;
      const provenance = createExecutionProvenance({
        toolJobId,
        projectId,
        scientificTask,
        plugin: pluginLoader.getPluginManifest(plugin.id) || plugin,
        params: args || {},
        inputs: collectExecutionInputs({
          inputDefinitions: toolDef && Array.isArray(toolDef.inputs) ? toolDef.inputs : [],
          params: args || {},
          jobDir,
          inputLineage: resultStudioInputLineage,
        }),
        runtime: { name: plugin.language || null, command: executor && executor.binPath, version: runtimeVersion, ready: runtimeReady.ready },
        runScriptPath: runScript,
        command,
        artifacts,
        startedAt: provenanceStartedAt,
        completedAt,
      });
      const provenancePath = path.join(jobDir, 'provenance.json');
      fs.writeFileSync(provenancePath, JSON.stringify(provenance, null, 2));
      return { provenance, provenancePath };
    };
    if (!runtimeReady.ready) {
      const errText = `执行失败: ${runtimeReady.reason}`;
      const failedProvenance = provenanceFor();
      failToolJob({
        db,
        plans,
        toolJobId,
        errText,
        resultJson: {
          toolJobId,
          jobDir,
          outputDir,
          canonicalJobDir: canonicalizePath(jobDir),
          canonicalOutputDir: canonicalizePath(outputDir),
          execution: initialExecutionContext,
          tool: {
            id: plugin.id,
            version: plugin.version || null,
            language: plugin.language || null,
          },
          failure: { phase: 'runtime', reason: runtimeReady.reason },
          executionProvenance: failedProvenance.provenance,
          provenanceRef: { provenanceHash: failedProvenance.provenance.provenanceHash, path: failedProvenance.provenancePath, toolJobId },
        },
        publishJobTerminalState,
        logger,
        logLabel: 'updateToolJob(runtime failed)',
      });
      return resolve({
        content: [{ type: 'text', text: errText }],
        isError: true,
        _jobDir: jobDir,
        toolJobId,
      });
    }
    let runCmd;
    let runEnv = childEnv(); // P0-1：默认脱敏 env，防继承未脱敏 process.env
    if (plugin.language === 'r') {
      runCmd = [executor.binPath, runScript, jobDir];
      // 插件包注入 R_LIBS_USER（provisioned bundle → pluginDir/packages/r → R home）。
      // 三段式组装逻辑抽到 server/domain/r-libs-resolver.js（与 tools-executor.js 共用）。
      const resolvedEnv = resolveRLibsForPlugin(plugin);
      if (resolvedEnv) runEnv = childEnv(resolvedEnv);
    } else {
      // Harness Python 插件与 R 插件统一使用第一个位置参数传 job_dir。
      // 旧的 --params 约定属于 FigCode/非插件执行，不得混入插件协议。
      runCmd = [executor.binPath, runScript, jobDir];
      const spawnCmd = executor.buildSpawnCommand(runScript, jobDir, args || {});
      if (spawnCmd.env) runEnv = childEnv(spawnCmd.env);
    }

    // 4. 执行 — BLOCK-10 S-001: enforce plugin → downstream side-effect
    // policy at the execFile boundary. Plugins may only spawn their
    // declared runner (Rscript / python); chaining into `shell` is
    // refused here so a malicious plugin cannot bypass commandVerdict.
    const downstream = plugin && plugin.language === 'r'
      ? 'r-runner'
      : (plugin && plugin.language === 'python') ? 'python-runner' : 'shell';
    if (!checkAllowedDownstream({ allowedDownstream: ['r-runner', 'python-runner'] }, downstream)) {
      return resolve({
        ok: false,
        error: 'policy_denied',
        message: 'Plugin execution path is not whitelisted for downstream side effects.',
      });
    }
    const startedAt = new Date().toISOString();
    // BLOCK-57：插件执行收尾统一入口——本地 execFile 与远程直跑共用同一条
    // 产物/清单/状态落库链路（Artifact Truth 单一真相）。
    const finalizePluginRun = async (err, stdout, stderr, cancelEvidence = null) => {
        // BLOCK-128-①（BLOCK-141 清尾转绿）——取消分类先于失败/artifact 校验分支。
        // 与本地执行链 finalizeJobRun 入口检查同语义（tools-executor.js:1086 flag /
        // :1090 durable）：取消击杀链（killLocalToolJob→requestActiveToolJobCancellation
        // 置位 flag→SIGTERM，active-job.js:69 为全仓唯一写入点，硬超时走 timedOut
        // 不串线）与取消路由 durable 落库（routes/tools-platform.js:97-112）之间
        // child close 先到时，finalize 按取消收敛，不再落 failed/"Required artifact"
        // 误分类（实机两种交错均出现：acceptance/block-128/acceptance-live.json 与
        // heartbeat-timeline.txt）。判据双通道 = kill 来源（release 前捕获的 flag）+
        // durable 取消标记（跨进程可见）；取消 API 语义零改动。
        let durableCancelled = false;
        if (db && toolJobId && typeof db.getToolJob === 'function') {
            try {
                const row = db.getToolJob(toolJobId);
                durableCancelled = !!(row && row.status === 'cancelled');
            } catch { /* 行读取失败按无 durable 标记处理（kill flag 通道仍在） */ }
        }
        const cancelKillConfirmed = !!(cancelEvidence && cancelEvidence.killFlag);
        if (cancelKillConfirmed || durableCancelled) {
            const cancelledResult = {
                toolJobId,
                jobDir,
                outputDir,
                tool: { id: plugin.id, version: plugin.version || null, language: plugin.language || null },
                status: 'cancelled',
                cancellation: {
                    classifiedBy: cancelKillConfirmed ? 'cancel_kill_flag' : 'durable_cancelled_mark',
                    killSignal: (err && err.signal)
                        || (cancelEvidence && cancelEvidence.terminationResult && cancelEvidence.terminationResult.signal)
                        || null,
                    exitCode: err ? (err.code ?? null) : null,
                },
                execution: initialExecutionContext,
                stdout: String(stdout || '').slice(-2000),
            };
            if (db && toolJobId) {
                try {
                    db.updateToolJob(toolJobId, {
                        status: 'cancelled',
                        resultJson: cancelledResult,
                        completedAt: Date.now(),
                    });
                    publishJobTerminalState(toolJobId, 'cancelled');
                    if (plans) plans.syncPlanStepStatusFromToolJob(toolJobId, 'cancelled');
                } catch (e) {
                    logger.warn('[mcp-registry] updateToolJob(cancelled) failed:', e.message);
                }
            }
            notifyScheduler();
            logger.info('[mcp-registry] Job ' + toolJobId + ' cancellation confirmed by finalize (kill/durable race window)');
            return resolve({
                content: [{ type: 'text', text: JSON.stringify(cancelledResult) }],
                isError: false,
                _jobDir: jobDir,
                toolJobId,
            });
        }
        if (err) {
          const { errText, failureResult } = buildFailureResult({
            outputDir,
            jobDir,
            toolJobId,
            plugin,
            err,
            stdout,
            stderr,
            runCmd,
            provenanceFor,
            logger,
          });
          failToolJob({ db, plans, toolJobId, errText, resultJson: failureResult, publishJobTerminalState, logger });
          return resolve({
            content: [{ type: 'text', text: JSON.stringify(failureResult) }],
            isError: true,
            _jobDir: jobDir,
            toolJobId,
          });
        }
        // 5. 读 manifest.json + 列输出文件。
        // 产物位置有两种约定：(a) output/ 子目录（deseq2，tools-executor 标准）
        // (b) jobDir 根（volcano-plot 等独立插件脚本，setwd(jobDir) 后直接写）。
        // 先查 output/，再查 jobDir 根。
        const manifestCandidates = [
          path.join(outputDir, 'manifest.json'),
          path.join(outputDir, 'artifact-manifest.json'),
          path.join(jobDir, 'manifest.json'),
          path.join(jobDir, 'artifact-manifest.json'),
        ];
        const manifestPath = manifestCandidates.find((candidate) => fs.existsSync(candidate)) || manifestCandidates[0];
        const resultDir = path.dirname(manifestPath);
        const runtimeToolDefinition = pluginLoader.getToolDefinition(plugin.id) || {};
        const archiveArtifact = Array.isArray(runtimeToolDefinition.outputs)
          ? runtimeToolDefinition.outputs.find((item) => item && item.id === 'zip' && item.required !== false)
          : null;
        if (archiveArtifact) {
          try {
            await createResultArchive(
              resultDir,
              archiveArtifact.filename || archiveArtifact.name || 'all_results.zip'
            );
          } catch (archiveError) {
            return resolve({
              content: [{ type: 'text', text: `执行失败: 结果归档失败: ${archiveError.message}` }],
              isError: true,
              _jobDir: jobDir,
              toolJobId,
            });
          }
        }
        let manifest = null;
        try {
          if (fs.existsSync(manifestPath)) {
            manifest = decodeRDeparseManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8'))); // BLOCK-133：R deparse <U+XXXX> 解码
          }
        } catch {}
        // manifest 有两种格式：(a) {outputs:[{id,filename,...}]} (b) {files:[{name,type,...}]}
        const manifestItems = Array.isArray(manifest?.artifacts)
          ? manifest.artifacts
          : Array.isArray(manifest?.outputs)
            ? manifest.outputs
            : Array.isArray(manifest?.files)
              ? manifest.files
              : [];
        const outFiles = fs.existsSync(resultDir)
          ? fs
              .readdirSync(resultDir, { withFileTypes: true })
              .filter(
                (entry) =>
                  entry.isFile() &&
                  ![
                    'params.json',
                    'run-script.R',
                    'run-script.py',
                    '_petri-theme.R',
                    'report-template.html',
                  ].includes(entry.name)
              )
              .map((entry) => entry.name)
          : [];
        const { context: executionContext } = createMcpExecutionContext({
          jobDir,
          outputDir,
          resultDir,
          runtime: plugin.language || null,
          runtimeCommand: executor && executor.binPath,
          runtimeReady,
        });
        const artifacts = _normalizeArtifacts({
          manifestItems,
          outFiles,
          resultDir,
          canonicalizePath,
        });
        const rawSummary = {
          toolJobId,
          jobDir,
          outputDir,
          resultDir,
          canonicalJobDir: canonicalizePath(jobDir),
          canonicalOutputDir: canonicalizePath(outputDir),
          canonicalResultDir: canonicalizePath(resultDir),
          execution: executionContext,
          tool: {
            id: plugin.id,
            version: plugin.version || null,
            language: plugin.language || null,
          },
          artifactSchemaVersion: ARTIFACT_SCHEMA_VERSION,
          artifacts,
          outputs: manifestItems.map((o) => ({
            ...o,
            path: path.join(resultDir, o.filename || o.name || ''),
            canonicalPath: canonicalizePath(path.join(resultDir, o.filename || o.name || '')),
          })),
          files: artifacts.map((artifact) => ({
            name: artifact.name,
            filename: artifact.filename,
            type: artifact.type,
            label: artifact.label,
            title: artifact.title,
            path: artifact.path,
            canonicalPath: artifact.canonicalPath,
          })),
          manifest: manifest,
          stdout: (stdout || '').slice(-2000),
        };
        const toolDefinition = runtimeToolDefinition;
        const truth = reconcileArtifactTruth({
          result: rawSummary,
          resultDir,
          expectedArtifacts: Array.isArray(toolDefinition.outputs) ? toolDefinition.outputs : [],
          canonicalizePath,
          excludedArtifactPaths: stagedInputFiles,
          stagedInputSnapshots,
        });
        const successfulProvenance = provenanceFor({
          artifacts: truth.artifacts,
          command: { executable: runCmd[0], args: runCmd.slice(1), cwd: jobDir },
          startedAt,
        });
        const provenance = successfulProvenance.provenance;
        const provenancePath = successfulProvenance.provenancePath;
        const summary = attachProvenanceToResult(truth.result, provenance, provenancePath);
        writeArtifactManifest({
          outputDir: resultDir,
          result: summary,
          provenance,
          plugin: pluginLoader.getPluginManifest(plugin.id) || plugin,
        });
        if (truth.blocking) {
          const truthError =
            truth.issues
              .filter((issue) => issue.severity === 'error')
              .map((issue) => issue.message)
              .join('; ') || 'Required result artifacts are missing.';
          failToolJob({
            db,
            plans,
            toolJobId,
            errText: truthError,
            resultJson: summary,
            publishJobTerminalState,
            logger,
            logLabel: 'updateToolJob(artifact validation failed)',
          });
          return resolve({
            content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
            isError: true,
            _jobDir: jobDir,
            toolJobId,
          });
        }
        // 成功：更新 tool_jobs 状态 + 写 result_json
        if (db && toolJobId) {
          try {
            db.updateToolJob(toolJobId, {
              status: 'completed',
              resultJson: summary,
              completedAt: Date.now(),
            });
            publishJobTerminalState(toolJobId, 'completed');
            // 同步 plan step 状态（方案 C，agent-led Task 2）
            if (plans) plans.syncPlanStepStatusFromToolJob(toolJobId, 'completed');
          } catch (e) {
            logger.warn('[mcp-registry] updateToolJob(completed) failed:', e.message);
          }
        }
        resolve({
          content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
          isError: false,
          _jobDir: jobDir,
          toolJobId,
        });
    };

    // BLOCK-57：会话执行目标 → 远程直跑。对话内插件工具的本地语义本就是同步
    // 执行（≤300s），远程沿用同一预算：提交 → 轮询节点真相 → 拉回对账 →
    // 共用收尾。超预算：尽力取消节点侧作业并诚实失败（不悬挂模型回合）。
    if (sessionExecutionTargetId) {
      return (async () => {
        rewriteRemoteParamsForDispatch({ scriptParams, jobDir, logger });
        const remoteOutcome = await runPluginToolRemote({
          sessionExecutionTargetId,
          jobDir,
          plugin,
          language: plugin.language,
          toolJobId,
          startedAt,
          budgetMs: 280000,
          resolve,
          plans,
          outputDir,
        });
        // BLOCK-76 P3 — 直跑终态：ssh 作业 result_json 直记服务器真值（已由
        // runPluginToolSshDirect 持久化），不经本地 finalizePluginRun、无拉回。
        if (remoteOutcome.directSummary) {
          if (db && toolJobId) {
            try {
              db.updateToolJob(toolJobId, {
                status: 'completed',
                resultJson: remoteOutcome.directSummary,
                completedAt: Date.now(),
              });
              publishJobTerminalState(toolJobId, 'completed');
              if (plans) plans.syncPlanStepStatusFromToolJob(toolJobId, 'completed');
            } catch (e) {
              logger.warn('[mcp-registry] direct summary persistence failed:', e.message);
            }
          }
          resolve({
            content: [{ type: 'text', text: JSON.stringify(remoteOutcome.directSummary, null, 2) }],
            isError: false,
            _jobDir: jobDir,
            toolJobId,
          });
          return undefined;
        }
        const finalizeErr = remoteOutcome.err;
        await finalizePluginRun(finalizeErr, remoteOutcome.stdout, remoteOutcome.stderr);
        if (!finalizeErr && remoteOutcome.executionTarget) {
        try {
          const provPath = path.join(jobDir, 'provenance.json');
          if (fs.existsSync(provPath)) {
            const prov = JSON.parse(fs.readFileSync(provPath, 'utf8'));
            prov.executionTarget = remoteOutcome.executionTarget;
            fs.writeFileSync(provPath, JSON.stringify(prov, null, 2));
          }
          } catch (e) {
            logger.warn('[mcp-registry] executionTarget provenance merge failed:', e.message);
          }
        }
        return undefined;
      })();
    }

    // BLOCK-128（PL-1 执行语义统一）：本地 execFile 路径并入共享 owner 装置
    // ——claim 登记进进程级 activeToolJobs（心跳/硬超时/僵尸扫描/取消链与
    // HTTP 异步路径同装置），execFile 内建 300s 退役（timeout: 0），硬预算
    // 统一走 PETRI_TOOL_HARD_TIMEOUT_MS（默认 30min）。
    const owner = claimActiveToolJob(activeToolJobs, { jobId: toolJobId, toolId: plugin.id });
    if (!owner) {
      return resolve({
        content: [{ type: 'text', text: `执行失败: tool_job ${toolJobId} 已有在途执行登记（重入拒绝）。` }],
        isError: true,
        toolJobId,
      });
    }
    const child = execFile(
      runCmd[0],
      runCmd.slice(1),
      { timeout: 0, maxBuffer: 10 * 1024 * 1024, env: runEnv },
      async (err, stdout, stderr) => {
        // BLOCK-141：release 前捕获取消击杀证据——cancelRequested 挂在共享装置的
        // owner 上，release 后即不可达；finalize 据此做取消分类（见 finalizePluginRun
        // 入口注释）。硬超时（timedOut）/外部击杀不置此 flag，分类不受影响。
        const cancelEvidence = {
          killFlag: owner.cancelRequested === true,
          terminationResult: owner.lastTerminationResult || null,
        };
        clearActiveToolJobLifecycleTimers(owner);
        releaseActiveToolJob(activeToolJobs, toolJobId, owner);
        await finalizePluginRun(err, stdout, stderr, cancelEvidence);
      }
    );
    owner.process = child;
    const { hardTimeoutMs, heartbeatIntervalMs } = resolveLifecycleDurations();
    armActiveToolJobLifecycle({
      active: owner,
      jobId: toolJobId,
      db: lifecycleDb,
      heartbeatIntervalMs,
      hardTimeoutMs,
    });
  });
}

/**
 * BLOCK-57 — 插件工具远程直跑（同步预算内）：部署 agent → 探测运行时 →
 * 上传 bundle → detached start → 轮询节点真相 → 拉回产物 + sha256 对账。
 * 返回与本地 execFile 同形的 (err, stdout, stderr) 三元组，交由共用收尾。
 */

module.exports = { _runPluginScript };
