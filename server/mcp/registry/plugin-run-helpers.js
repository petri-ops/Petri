'use strict';

/**
 * server/mcp/registry/plugin-run-helpers.js — R/Python 插件脚本执行辅助函数。
 *
 * 从 run-plugin-script.js 拆出（保持主管线 <700 行、零行为变化）：
 *   - failToolJob: 统一失败落库 + 终态事件 + plan 步骤同步（消除 6 处重复块）；
 *   - stagePluginInputsAndHelpers: params.json / 文件输入暂存 / 域校验 / 快照 / 脚本与模板拷贝；
 *   - buildFailureResult: blocked artifact-manifest 解析与结构化失败信封；
 *   - rewriteRemoteParamsForDispatch: 远程直跑前重写绝对本地路径为 bundle 文件名。
 */

const fs = require('fs');
const path = require('path');

function failToolJob({ db, plans, toolJobId, errText, resultJson = null, publishJobTerminalState, logger, logLabel = 'updateToolJob(failed)' }) {
  if (!db || !toolJobId) return;
  try {
    db.updateToolJob(toolJobId, {
      status: 'failed',
      error: errText,
      ...(resultJson ? { resultJson } : {}),
      completedAt: Date.now(),
    });
    publishJobTerminalState(toolJobId, 'failed');
    if (plans) plans.syncPlanStepStatusFromToolJob(toolJobId, 'failed', errText);
  } catch (e) {
    if (logger && typeof logger.warn === 'function') {
      logger.warn(`[mcp-registry] ${logLabel} failed:`, e && e.message ? e.message : e);
    }
  }
}

function stagePluginInputsAndHelpers({
  args,
  plugin,
  toolDef,
  scriptPath,
  jobDir,
  R_SERVER,
  _resolveStagedInputPath,
  validateDomainUploads,
  captureStagedInputSnapshots,
}) {
  // BLOCK-57：executionTargetId 为会话保留键，剥离后不进脚本参数面
  const sessionExecutionTargetId = args && typeof args.executionTargetId === 'string' && args.executionTargetId.trim()
    ? args.executionTargetId.trim()
    : null;
  const scriptParams = { ...(args || {}) };
  if (sessionExecutionTargetId) delete scriptParams.executionTargetId;
  fs.writeFileSync(path.join(jobDir, 'params.json'), JSON.stringify(scriptParams));

  const stagedInputFiles = [];
  if (toolDef && Array.isArray(toolDef.inputs)) {
    for (const inp of toolDef.inputs) {
      if (inp.type !== 'file' || !inp.id) continue;
      const srcPath = args && args[inp.id];
      if (typeof srcPath !== 'string' || !fs.existsSync(srcPath)) {
        if (inp.required) {
          const shownPath = typeof srcPath === 'string'
            ? srcPath
            : `<未提供（收到 ${srcPath === undefined ? 'undefined' : typeof srcPath} 类型）>`;
          return {
            ok: false,
            syncPlan: true,
            errText: `执行失败: 输入 ${inp.id} 路径不存在: ${shownPath}（需本地绝对路径）`,
          };
        }
        continue;
      }
      const staged = _resolveStagedInputPath(jobDir, inp.id, srcPath);
      if (!staged.ok) {
        return {
          ok: false,
          syncPlan: false,
          errText: `执行失败: 插件文件输入定义无效 (${staged.error})`,
        };
      }
      fs.copyFileSync(srcPath, staged.stagedPath);
      stagedInputFiles.push(staged.stagedPath);
    }
  }

  // BLOCK-146 B 轨：域校验主路径化（与 HTTP 上传路径同源过 validateDomainUploads）
  const domainFindings = validateDomainUploads(
    jobDir,
    stagedInputFiles.map((stagedPath) => path.basename(stagedPath)),
  ).findings;
  if (domainFindings.length > 0) {
    return {
      ok: false,
      syncPlan: true,
      errText: `执行失败: 输入数据域校验未通过（${domainFindings
        .map((finding) => `${finding.code}｜${finding.message}`)
        .join('；')}）——请修正上述输入文件后重试`,
    };
  }

  let stagedInputSnapshots;
  try {
    stagedInputSnapshots = captureStagedInputSnapshots(stagedInputFiles);
  } catch (error) {
    return {
      ok: false,
      syncPlan: false,
      errText: `执行失败: 暂存输入快照失败 (${error.message})`,
    };
  }

  const scriptExt = plugin.language === 'r' ? '.R' : '.py';
  const runScript = path.join(jobDir, 'run-script' + scriptExt);
  fs.copyFileSync(scriptPath, runScript);

  if (plugin.language === 'r') {
    const helperSearchDirs = [
      path.dirname(scriptPath),
      path.join(R_SERVER, 'tool-scripts'),
    ];
    for (const dir of helperSearchDirs) {
      const src = path.join(dir, '_petri-theme.R');
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(jobDir, '_petri-theme.R'));
        break;
      }
    }
  }

  const reportTemplate = path.join(plugin.pluginDir, plugin.id + '-report-template.html');
  if (fs.existsSync(reportTemplate)) {
    fs.copyFileSync(reportTemplate, path.join(jobDir, 'report-template.html'));
  }

  return {
    ok: true,
    sessionExecutionTargetId,
    scriptParams,
    stagedInputFiles,
    stagedInputSnapshots,
    runScript,
  };
}

function buildFailureResult({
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
}) {
  const errText = `执行失败: ${err.killed ? '超时（>300s）' : stderr || err.message}\n\nSTDOUT:\n${stdout || ''}`;
  const blockedManifestPath = [
    path.join(outputDir, 'artifact-manifest.json'),
    path.join(jobDir, 'artifact-manifest.json'),
  ].find((candidate) => fs.existsSync(candidate));
  let blockedManifest = null;
  if (blockedManifestPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(blockedManifestPath, 'utf8'));
      if (parsed && parsed.status === 'blocked') blockedManifest = parsed;
    } catch (manifestError) {
      logger.warn('[mcp-registry] blocked artifact manifest parse failed:', manifestError.message);
    }
  }
  const failedProvenance = provenanceFor({
    command: { executable: runCmd[0], args: runCmd.slice(1), cwd: jobDir },
  });
  const structuredFailureMode = blockedManifest?.failureMode || null;
  const failureResult = {
    toolJobId,
    jobDir,
    outputDir,
    tool: { id: plugin.id, version: plugin.version || null, language: plugin.language || null },
    status: blockedManifest ? 'blocked' : 'failed',
    failureMode: structuredFailureMode,
    manifest: blockedManifest,
    failure: {
      phase: blockedManifest ? 'plugin_validation' : 'execution',
      reason: structuredFailureMode || (err.killed ? 'timeout' : 'nonzero_exit'),
      exitCode: err.code ?? null,
      stderr: String(stderr || '').slice(-2000),
      stdout: String(stdout || '').slice(-2000),
    },
    executionProvenance: failedProvenance.provenance,
    provenanceRef: {
      provenanceHash: failedProvenance.provenance.provenanceHash,
      path: failedProvenance.provenancePath,
      toolJobId,
    },
  };
  return { errText, failureResult };
}

function rewriteRemoteParamsForDispatch({ scriptParams, jobDir, logger }) {
  try {
    const rewritten = { ...scriptParams };
    for (const [key, value] of Object.entries(rewritten)) {
      if (typeof value === 'string' && value.trim()) {
        try {
          if (path.isAbsolute(value) && fs.existsSync(value) && fs.statSync(value).isFile()) {
            rewritten[key] = key + path.extname(value);
          }
        } catch (statErr) {
          logger.warn('[mcp-registry] remote input stat skipped:', key, statErr && statErr.message ? statErr.message : statErr);
        }
      }
    }
    fs.writeFileSync(path.join(jobDir, 'params.json'), JSON.stringify(rewritten));
  } catch (e) {
    logger.warn('[mcp-registry] remote file-input rewrite failed:', e.message);
  }
}

module.exports = {
  failToolJob,
  stagePluginInputsAndHelpers,
  buildFailureResult,
  rewriteRemoteParamsForDispatch,
};
