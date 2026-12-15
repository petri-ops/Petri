'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../../../shared-backend/logger');
const { artifactContentTypeHint } = require('../artifact-truth');
const {
  createVerifiedSnapshotReadStream,
  pipeVerifiedSnapshotToResponse,
  readVerifiedFileSnapshot,
} = require('../verified-file-snapshot');
const { injectReportTheme, isHtmlFile, normalizeReportTheme } = require('../artifact/report-theme');
const { materializeFinalReport } = require('../artifact/final-report');
const { createJobOutputReader } = require('../remote-execution/job-output-reader');
const { resolveProjectRunLayout } = require('../../../shared-backend/project-run-layout');
const {
  openVerifiedAuthorizedToolResultFile,
  resolveAuthorizedToolResultFile,
} = require('./result-files');
const { isManagedResultDir } = require('./tool-result-misc');

/**
 * UPG-P0-04：私有文件读/写/最终报告处理器（自 tools-executor.js 迁出，闭包依赖经 deps 注入）。
 */
function createPrivateFileHandlers({ db, dbMod, jobsDir, scriptsDir, safeJoinUnder }) {
  async function handlePrivateFileRead(req, res) {
    const job = req.toolJob;
    if (!job || String(job.id) !== String(req.params.jobId)) {
      return res.status(404).json({ error: 'job_not_found' });
    }

    // BLOCK-76 P2 — SSH 直跑作业产物读面走 Gateway（服务器 output 为真值，R3/R4）。
    // 非 ssh 作业 reader 返回 null，本地链逐字节不变（历史只读兼容）。
    const sshProjectRow = await dbMod.getAsyncDatabase()
      .prepare('SELECT id, workspace_kind, ssh_host, remote_path FROM projects WHERE id = ?')
      .get(job.project_id);
    const sshReader = createJobOutputReader({ job, project: sshProjectRow });
    const __diagMeta = (() => {
      try {
        const m = typeof job.result_json === 'string' ? JSON.parse(job.result_json) : job.result_json;
        return m ? 'ws=' + m.workspaceKind + ' op=' + (m.outputPath || '') + ' pid=' + job.project_id : 'no-meta';
      } catch { return 'parse-err'; }
    })();
    if (sshReader) {
      const filename = String(req.params.filename || '');
      try {
        const stat = await sshReader.statFile(filename);
        if (!stat) { if (process.env.PETRI_B76_DEBUG) logger.error('[b76-reader] file stat null for', filename); return res.status(404).json({ error: 'file_not_found' }); }
        const buf = await sshReader.readFile(filename);
        const theme = normalizeReportTheme(req?.query?.theme);
        if (theme && isHtmlFile(filename)) {
          return res.type('html').set('Cache-Control', 'private, no-store').send(injectReportTheme(buf.toString('utf8'), theme));
        }
        return res
          .type(artifactContentTypeHint(filename))
          .set('Cache-Control', 'private, no-store')
          .set('Content-Length', String(buf.length))
          .send(buf);
      } catch (e) {
        if (e.code === 'artifact_too_large') {
          return res.status(409).json({ error: 'artifact_too_large', size: e.size });
        }
        return res.status(404).json({ error: 'file_not_found' });
      }
    }

    let layout = null;
    if (job.project_id) {
      try {
        layout = resolveProjectRunLayout({
          projectId: job.project_id,
          toolJobId: job.id,
          db: dbMod,
          skipPermissionCheck: true,
          ensureDirs: false,
        });
      } catch (error) {
        logger.warn('[tools] Project layout resolution failed for file read:', error.message);
        return res.status(404).json({ error: 'file_not_found' });
      }
    }

    const resolved = resolveAuthorizedToolResultFile({
      job,
      filename: req.params.filename,
      layout,
      jobsDir,
    });
    if (!resolved.ok) {
      const status = resolved.error === 'bad_path'
        ? 400
        : resolved.error.startsWith('artifact_')
          ? 409
          : 404;
      return res.status(status).json({ error: resolved.error });
    }
    const opened = await openVerifiedAuthorizedToolResultFile(resolved);
    if (!opened.ok) {
      return res.status(opened.error === 'artifact_truth_drift' ? 409 : 404).json({ error: opened.error });
    }

    const theme = normalizeReportTheme(req?.query?.theme);
    if (theme && isHtmlFile(resolved.filePath)) {
      try {
        const html = await readVerifiedFileSnapshot(opened, { encoding: 'utf8' });
        return res.type('html').set('Cache-Control', 'private, no-store').send(injectReportTheme(html, theme));
      } catch {
        return res.status(404).json({ error: 'file_not_found' });
      }
    }

    // Each fixed block is hashed before the exact Buffer read from the
    // unlinked descriptor is pushed. A retained writer can therefore abort a
    // response, but cannot make the route send bytes outside Snapshot Truth.
    const stream = createVerifiedSnapshotReadStream(opened);
    stream.once('error', (error) => {
      if (!res.headersSent) {
        res.status(404).json({ error: 'file_not_found' });
      } else {
        res.destroy(error);
      }
    });
    res
      .type(artifactContentTypeHint(resolved.filePath))
      .set('Cache-Control', 'private, no-store')
      .set('Content-Length', String(opened.stat.size));
    return pipeVerifiedSnapshotToResponse(stream, req, res);
  }

  function regenerateReportForImage(jobId, toolId, filename, outputDirOverride) {
    if (!filename.endsWith('.png') || !toolId) return;
    try {
      // Phase 4: 优先用调用方解析出的 outputDir（项目沙盒），回退全局目录
      const outputDir = outputDirOverride || path.join(jobsDir, jobId, 'output');
      const templatePath = path.join(scriptsDir, toolId + '-report-template.html');
      if (!fs.existsSync(templatePath)) return;
      let html = fs.readFileSync(templatePath, 'utf-8');
      const pngs = fs.readdirSync(outputDir).filter((f) => f.endsWith('.png'));
      for (const png of pngs) {
        const pngPath = path.join(outputDir, png);
        const b64 = fs.readFileSync(pngPath).toString('base64');
        const dataUri = 'data:image/png;base64,' + b64;
        html = html.split('https://petri.com/api/r/tools/demo/' + toolId + '/' + png).join(dataUri);
        html = html
          .split('https://petri.com/api/platform/tools/demo/' + toolId + '/' + png)
          .join(dataUri);
        if (png === 'heatmap.png') {
          html = html
            .split('https://petri.com/api/r/tools/demo/' + toolId + '/heatmap_top50.png')
            .join(dataUri);
          html = html
            .split('https://petri.com/api/platform/tools/demo/' + toolId + '/heatmap_top50.png')
            .join(dataUri);
        }
      }
      fs.writeFileSync(path.join(outputDir, 'report.html'), html);
    } catch (e) {
      logger.warn('[tools] Report regen failed:', e.message);
    }
  }

  async function handlePrivateFileWrite(req, res, toolId) {
    try {
      const job =
        req.toolJob ||
        (await db.prepare('SELECT * FROM tool_jobs WHERE id=?').get(req.params.jobId));

      let filePath = null;
      let outputDir = null;

      // Phase 4: 写入项目沙盒的 output/（safeJoinUnder 强制 containment）
      if (job && job.project_id) {
        try {
          const layout = resolveProjectRunLayout({
            projectId: job.project_id,
            toolJobId: job.id,
            db: dbMod,
            skipPermissionCheck: true,
            ensureDirs: false,
          });
          outputDir = layout.outputDir;
          filePath = safeJoinUnder(outputDir, req.params.filename);
        } catch (error) {
          logger.warn('[tools] Project layout resolution failed for file write:', error.message);
        }
      }

      // 回退：全局目录（历史兼容）。仅当项目目录不存在时才回退。
      if (!filePath || !fs.existsSync(path.dirname(filePath))) {
        const globalPath = safeJoinUnder(jobsDir, req.params.jobId, 'output', req.params.filename);
        if (globalPath && fs.existsSync(path.dirname(globalPath))) {
          filePath = globalPath;
          outputDir = path.join(jobsDir, req.params.jobId, 'output');
        }
      }

      if (!filePath) return res.status(400).json({ error: 'bad_path' });
      if (!fs.existsSync(path.dirname(filePath)))
        return res.status(404).json({ error: 'job_dir_not_found' });
      fs.writeFileSync(filePath, req.body || Buffer.alloc(0));
      regenerateReportForImage(req.params.jobId, toolId, req.params.filename, outputDir);
      return res.json({ ok: true, replaced: req.params.filename });
    } catch (error) {
      return res.status(500).json({ error: 'file_write_failed', message: error.message });
    }
  }

  async function handleGenerateFinalReport(req, res) {
    try {
      const job = req.toolJob || (await db.prepare('SELECT * FROM tool_jobs WHERE id=?').get(req.params.jobId));
      if (!job) {
        return res.status(404).json({error: 'job_not_found'});
      }

      let outputDir = null;
      let projectExportsDir = null;

      // Phase 2: 尝试从项目目录读取
      if (job.project_id) {
        try {
          const layout = resolveProjectRunLayout({
            projectId: job.project_id,
            toolJobId: job.id,
            db: dbMod,
            skipPermissionCheck: true,
            ensureDirs: false,
          });
          outputDir = layout.outputDir;
          projectExportsDir = layout.exportsDir;
        } catch (error) {
          logger.warn('[tools] Project layout resolution failed for report:', error.message);
        }
      }

      // 回退：尝试全局目录
      if (!outputDir || !fs.existsSync(outputDir)) {
        outputDir = safeJoinUnder(jobsDir, req.params.jobId, 'output');
      }

      // 回退：尝试历史 result_json 路径
      const result = job && job.result_json
        ? (typeof job.result_json === 'string' ? JSON.parse(job.result_json) : job.result_json)
        : null;
      const resultDir = result && (result.resultDir || result.outputDir);
      if ((!outputDir || !fs.existsSync(outputDir)) && isManagedResultDir(resultDir, jobsDir)) {
        outputDir = path.resolve(resultDir);
      }

      // BLOCK-76 P2 — SSH 直跑作业：远端产物镜像到临时目录复用本地组装器，
      // 生成的报告写回服务器 output/（真值在服务器），url 走 tools/file ssh 读面。
      {
        const meta = result && typeof result === 'object' ? result : null;
        if (meta && meta.workspaceKind === 'ssh') {
          const sshProjectRow = await dbMod.getAsyncDatabase()
            .prepare('SELECT id, workspace_kind, ssh_host, remote_path FROM projects WHERE id = ?')
            .get(job.project_id);
          const reader = createJobOutputReader({ job, project: sshProjectRow });
          if (reader) {
            const os = require('os');
            require('../workspace-gateway');
            const outputs = await reader.list();
            const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b76-report-'));
            try {
              for (const f of outputs) {
                if (f.size > 16 * 1024 * 1024) continue; // 超预算产物不进报告，诚实省略
                const buf = await reader.readFile(f.name);
                fs.writeFileSync(path.join(tmp, f.name), buf);
              }
              const theme = normalizeReportTheme(req.body?.theme);
              const report = materializeFinalReport({
                outputDir: tmp,
                transformHtml: theme ? (html) => injectReportTheme(html, theme) : undefined,
              });
              await reader.writeFile(report.fileName, fs.readFileSync(path.join(tmp, report.fileName)));
              return res.json({
                ok: true,
                ...report,
                theme,
                url: `/api/tools/file/${encodeURIComponent(req.params.jobId)}/${report.fileName}`,
              });
            } finally {
              // A1 A 类：临时文件清理失败不影响已生成的报告响应（留待系统回收）。
              try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 清理失败不阻断报告返回 */ }
            }
          }
        }
      }
      if (!outputDir || !fs.existsSync(outputDir)) {
        return res.status(404).json({error: 'job_output_not_found'});
      }

      const theme = normalizeReportTheme(req.body?.theme);
      const report = materializeFinalReport({
        outputDir,
        transformHtml: theme ? (html) => injectReportTheme(html, theme) : undefined,
      });

      // Phase 4: 最终报告在 job 的 output/ 生成（上面已完成）；用户主动导出时，
      // 把一份自包含副本落到项目沙盒的 results/exports/，使其在项目文件树可发现。
      // 副本命名带 jobId，避免不同 job 覆盖；导出不改变 artifact truth。
      let exportRelPath = null;
      if (projectExportsDir) {
        try {
          fs.mkdirSync(projectExportsDir, { recursive: true });
          const exportName = `${req.params.jobId}-${report.fileName}`;
          const exportTarget = safeJoinUnder(projectExportsDir, exportName);
          if (exportTarget) {
            fs.copyFileSync(path.join(outputDir, report.fileName), exportTarget);
            exportRelPath = path.join('results', 'exports', exportName);
          }
        } catch (error) {
          logger.warn('[tools] Final report export copy failed:', error.message);
        }
      }

      return res.json({
        ok: true,
        ...report,
        theme,
        url: `/api/tools/file/${encodeURIComponent(req.params.jobId)}/${report.fileName}`,
        ...(exportRelPath ? { exportPath: exportRelPath } : {}),
      });
    } catch (error) {
      const code = error && error.code === 'report_source_not_found' ? 'report_source_not_found' : 'report_generation_failed';
      return res.status(code === 'report_source_not_found' ? 404 : 500).json({error: code, message: error.message});
    }
  }

  return {
    handlePrivateFileRead,
    handlePrivateFileWrite,
    handleGenerateFinalReport,
  };
}

module.exports = { createPrivateFileHandlers };
