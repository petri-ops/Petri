'use strict';

/**
 * routes/kernel-protocol.js — petri-server 本地内核协议入口。
 *
 * GET  /api/kernel-protocol/status        后端配置 + 上游探测（不返回 token/CA 内容）
 * GET  /api/kernel-protocol/describe      云端 protocol describe
 * GET  /api/kernel-protocol/capabilities  云端 protocol capabilities
 * GET  /api/kernel-protocol/state         export_state（任务/状态查询）
 * POST /api/kernel-protocol/tasks         run_task + SSE（默认 JSON；Accept: text/event-stream 流式）
 */

const { createKernelProtocolService } = require('../kernel-protocol/service');

const ERROR_HTTP_STATUS = new Map([
  ['kernel_protocol_backend_local', 503],
  ['kernel_protocol_config_invalid', 503],
  ['ca_file_unreadable', 503],
  ['unauthorized', 401],
  ['request_timeout', 504],
  ['event_stream_timeout', 504],
  ['event_stream_disconnected', 504],
  ['invalid_task_payload', 400],
  ['invalid_task', 400],
]);

function safeErrorPayload(error, service) {
  const code = error && error.code ? String(error.code) : 'kernel_protocol_error';
  const config = typeof service.getConfig === 'function' ? service.getConfig() : null;
  let message = String(error && error.message ? error.message : code);
  if (config && config.token) message = message.split(config.token).join('[REDACTED]');
  const payload = { ok: false, error: code, message };
  if (error && error.details && Array.isArray(error.details.issues)) {
    payload.issues = error.details.issues;
  }
  return payload;
}

function sendError(res, error, service) {
  const code = error && error.code ? String(error.code) : 'kernel_protocol_error';
  const status = ERROR_HTTP_STATUS.get(code) || 502;
  return res.status(status).json(safeErrorPayload(error, service));
}

function registerKernelProtocolRoutes(app, options = {}) {
  const service = options.service || createKernelProtocolService();

  function requireLocalUser(req, res, next) {
    if (!(req.user && req.user.id)) return res.status(401).json({ ok: false, error: 'unauthorized' });
    return next();
  }

  app.get('/api/kernel-protocol/status', requireLocalUser, async (req, res) => {
    try {
      const probe = req.query.probe !== '0';
      const result = await service.status({ probe });
      res.json(result);
    } catch (error) {
      sendError(res, error, service);
    }
  });

  app.get('/api/kernel-protocol/describe', requireLocalUser, async (_req, res) => {
    try {
      res.json({ ok: true, result: await service.describe() });
    } catch (error) {
      sendError(res, error, service);
    }
  });

  app.get('/api/kernel-protocol/capabilities', requireLocalUser, async (_req, res) => {
    try {
      res.json({ ok: true, result: await service.capabilities() });
    } catch (error) {
      sendError(res, error, service);
    }
  });

  app.get('/api/kernel-protocol/state', requireLocalUser, async (_req, res) => {
    try {
      res.json({ ok: true, result: await service.exportState() });
    } catch (error) {
      sendError(res, error, service);
    }
  });

  function approvalServiceOf() {
    return service && service.approval && typeof service.approval.list === 'function' ? service.approval : null;
  }

  app.get('/api/kernel-protocol/approvals', requireLocalUser, async (req, res) => {
    const approvals = approvalServiceOf();
    if (!approvals) return res.status(503).json({ ok: false, error: 'approval_service_unavailable', message: '审批服务不可用' });
    try {
      const status = String(req.query.status || 'pending');
      const taskId = req.query.taskId ? String(req.query.taskId) : null;
      const limit = Number.parseInt(String(req.query.limit || '50'), 10);
      res.json({ ok: true, approvals: approvals.list({ taskId, status, limit: Number.isFinite(limit) ? limit : 50 }) });
    } catch (error) {
      return sendError(res, error, service);
    }
    return undefined;
  });

  app.get('/api/kernel-protocol/approvals/:requestId', requireLocalUser, async (req, res) => {
    const approvals = approvalServiceOf();
    if (!approvals) return res.status(503).json({ ok: false, error: 'approval_service_unavailable', message: '审批服务不可用' });
    try {
      const request = approvals.get(req.params.requestId);
      if (!request) return res.status(404).json({ ok: false, error: 'approval_not_found', message: '审批请求不存在' });
      res.json({ ok: true, approval: approvals.publicView ? approvals.publicView(request) : request });
    } catch (error) {
      return sendError(res, error, service);
    }
    return undefined;
  });

  app.post('/api/kernel-protocol/approvals/:requestId/decide', requireLocalUser, async (req, res) => {
    const approvals = approvalServiceOf();
    if (!approvals) return res.status(503).json({ ok: false, error: 'approval_service_unavailable', message: '审批服务不可用' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.updatedInput !== undefined && body.updatedInput !== null) {
      return res.status(400).json({ ok: false, error: 'approval_updated_input_not_allowed', message: '协议模式不支持编辑审批参数' });
    }
    try {
      const decision = String(body.decision || '').trim();
      const reason = body.reason === undefined || body.reason === null ? null : String(body.reason);
      const actor = req.user && req.user.id ? String(req.user.id) : 'local-user';
      const outcome = approvals.decide({ requestId: req.params.requestId, decision, reason, actor });
      if (!outcome.ok) {
        const status = outcome.error === 'approval_not_found'
          ? 404
          : ['approval_expired', 'approval_already_decided'].includes(outcome.error)
            ? 409
            : 400;
        return res.status(status).json({ ok: false, ...outcome });
      }
      res.json({ ok: true, approval: approvals.publicView ? approvals.publicView(outcome.request) : outcome.request });
    } catch (error) {
      return sendError(res, error, service);
    }
    return undefined;
  });

  app.post('/api/kernel-protocol/tasks', requireLocalUser, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const task = body.task;
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      return res.status(400).json({
        ok: false,
        error: 'invalid_task_payload',
        message: 'body.task object is required',
      });
    }
    const context = body.context && typeof body.context === 'object' ? body.context : {};
    const wantsSse = String(req.headers.accept || '').includes('text/event-stream') || body.stream === true;
    const controller = new AbortController();
    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
        controller.abort();
      }
    });

    if (wantsSse) {
      let preflight;
      try {
        preflight = await service.status({ probe: false });
      } catch (error) {
        return sendError(res, error, service);
      }
      if (preflight.backend !== 'protocol' || preflight.upstream.enabled !== true) {
        return res.status(503).json({
          ok: false,
          error: preflight.backend !== 'protocol' ? 'kernel_protocol_backend_local' : 'kernel_protocol_config_invalid',
          message: 'Kernel protocol backend unavailable',
        });
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      const sendFrame = (eventName, data) => {
        if (closed) return;
        try {
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
        } catch { /* client closed */ }
      };
      const heartbeat = setInterval(() => {
        if (closed) return;
        try { res.write(': ping\n\n'); } catch { /* closed */ }
      }, 15000);
      if (typeof heartbeat.unref === 'function') heartbeat.unref();
      try {
        const run = await service.runTask({
          task,
          context,
          signal: controller.signal,
          onEvent: (event) => sendFrame('kernel_event', event),
        });
        sendFrame('done', run);
        try { res.write('data: [DONE]\n\n'); } catch { /* closed */ }
      } catch (error) {
        if (!closed && !(error && error.code === 'aborted')) {
          sendFrame('error', safeErrorPayload(error, service));
        }
      } finally {
        clearInterval(heartbeat);
        try { if (!res.writableEnded) res.end(); } catch { /* closed */ }
      }
      return undefined;
    }

    try {
      const run = await service.runTask({ task, context, signal: controller.signal });
      res.json({ ok: true, result: run });
    } catch (error) {
      if (!closed) sendError(res, error, service);
    }
    return undefined;
  });
}

module.exports = function registerKernelProtocol(app) {
  registerKernelProtocolRoutes(app);
};
module.exports.registerKernelProtocolRoutes = registerKernelProtocolRoutes;
