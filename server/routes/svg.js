'use strict';

/**
 * routes/svg.js — BLOCK-342 W1：SVG 编辑器 REST 面（受治理编辑桥的前端入口）。
 *
 * 与 model3d/scene/apply 同形（projectId + path + ops + expectedHash），差异只有载体：
 *   - 真值 = 工作区 .svg 文件本身（span 改写引擎，零操作零 diff）；
 *   - 冲突 = svg_hash_mismatch（409），人的修正天然不被覆盖；
 *   - 审计快照 = .petri/svg-revisions/（非第二真值）。
 *
 * 路由只做鉴权/本地项目前置/错误码→HTTP 语义映射，业务全在 agent-tools/svg-tools（与 agent 同一套实现）。
 */

const db = require('../db');
const { authorizeProject } = require('../helpers/agent/workspace-tools-internals');
const { tool_svg_inspect, tool_svg_edit, tool_svg_revisions, tool_svg_revision, tool_svg_inkscape } = require('../packs/svg/svg-tools');
const inkscape = require('../packs/svg/inkscape');

const PATH_REJECT_ERRORS = ['sensitive_path', 'path_escape', 'symlink_escape', 'workspace_unavailable'];

/** 工具错误码 → HTTP 状态（404/409/413/403 各归其类，其余 400）。 */
function statusForError(error) {
  if (error === 'file_not_found' || error === 'project_not_found') return 404;
  if (error === 'svg_hash_mismatch') return 409;
  if (error === 'file_too_large') return 413;
  if (PATH_REJECT_ERRORS.includes(error)) return 403;
  if (error === 'project_required') return 400;
  return 400;
}

function requestUserId(req) {
  return req.userId || (req.user && req.user.id) || null;
}

/** 本地项目授权前置（ssh 工作区不支持：编辑器在本机文件上工作）。 */
function loadLocalProject(req, res, projectId) {
  const id = String(projectId || '');
  if (!id) {
    res.status(400).json({ ok: false, error: 'project_id_required', message: '需要 projectId' });
    return null;
  }
  const project = db.getProject(id);
  if (!project) {
    res.status(404).json({ ok: false, error: 'project_not_found', message: '项目不存在' });
    return null;
  }
  const userId = requestUserId(req);
  try {
    authorizeProject(project, userId, db);
  } catch (error) {
    res.status(error.code === 'unauthorized' ? 401 : 403)
      .json({ ok: false, error: error.code || 'permission_denied', message: error.message });
    return null;
  }
  if (project.workspace_kind === 'ssh') {
    res.status(400).json({
      ok: false,
      error: 'local_project_required',
      message: 'SVG 编辑器在本机文件上工作，仅支持本地项目工作区。',
    });
    return null;
  }
  return { project, userId };
}

/** 工具结果 → HTTP 响应（成功透传，失败按 error 码映射状态并附 requireAck）。 */
function respondTool(res, result) {
  if (result && result.ok) return res.json(result);
  const error = (result && result.error) || 'svg_error';
  const status = statusForError(error);
  return res.status(status).json({ ok: false, ...result, error });
}

module.exports = function registerSvgRoutes(app) {
  // 只读结构清单（编辑器打开时 + agent 编辑前摸结构）
  app.post('/api/svg/inspect', (req, res) => {
    const auth = loadLocalProject(req, res, req.body && req.body.projectId);
    if (!auth) return;
    const result = tool_svg_inspect({
      filePath: req.body.path,
      target: req.body.target,
      tag: req.body.tag,
      limit: req.body.limit,
    }, { projectId: auth.project.id });
    return respondTool(res, result);
  });

  // 修订快照历史（只读）
  app.get('/api/svg/revisions', (req, res) => {
    const auth = loadLocalProject(req, res, req.query && req.query.projectId);
    if (!auth) return;
    const result = tool_svg_revisions({
      filePath: req.query && req.query.path,
      limit: req.query && req.query.limit ? Number(req.query.limit) : undefined,
    }, { projectId: auth.project.id });
    return respondTool(res, result);
  });

  // 单个快照内容（只读，供历史预览）
  app.get('/api/svg/revision', (req, res) => {
    const auth = loadLocalProject(req, res, req.query && req.query.projectId);
    if (!auth) return;
    const result = tool_svg_revision({
      filePath: req.query && req.query.path,
      revision: req.query && req.query.revision,
    }, { projectId: auth.project.id });
    return respondTool(res, result);
  });

  // 切片5 — Inkscape 协处理器：探针（缺席诚实）+ 动作（缺席 503 inkscape_unavailable）
  app.get('/api/svg/inkscape-status', (req, res) => {
    const auth = loadLocalProject(req, res, req.query && req.query.projectId);
    if (!auth) return;
    const status = inkscape.inkscapeStatus();
    res.json({ ok: true, ...status });
  });

  app.post('/api/svg/inkscape', (req, res) => {
    const auth = loadLocalProject(req, res, req.body && req.body.projectId);
    if (!auth) return;
    const result = tool_svg_inkscape({
      filePath: req.body.path,
      action: req.body.action,
      beforeSha256: req.body.beforeSha256,
    }, { projectId: auth.project.id }, (done) => {
      if (done && done.error === 'inkscape_unavailable') {
        res.status(503).json({ ok: false, ...done });
        return;
      }
      respondTool(res, done);
    });
    void result;
  });

  // 白名单 op：apply 缺省 false = 只校验（propose）；apply:true 须带 beforeSha256
  app.post('/api/svg/edit', (req, res) => {
    const auth = loadLocalProject(req, res, req.body && req.body.projectId);
    if (!auth) return;
    const result = tool_svg_edit({
      filePath: req.body.path,
      ops: req.body.ops,
      apply: req.body.apply === true,
      beforeSha256: req.body.beforeSha256,
    }, { projectId: auth.project.id });
    return respondTool(res, result);
  });
};
