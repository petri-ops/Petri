'use strict';

/**
 * routes/ai-agent/trust.js — UPG-P1-05 信任产品化只读面。
 *
 * GET  /api/ai/agent/task/:taskId/provenance   任务/产物可读来源链（输入/命令/模型/审批/diff/验证）
 * GET  /api/ai/agent/provenance?conversationId=&taskId=&path=  同上（会话→最新主任务）
 * GET  /api/ai/agent/task/:taskId/evidence-bundle  导出可离线校验的证据包
 * GET  /api/ai/agent/evidence-bundle?conversationId=&taskId=&path= 同上
 * POST /api/ai/evidence-bundle/verify          离线校验证据包（纯计算，无 DB/FS/网络）
 * GET  /api/ai/trust/overview                  出网记录/凭据状态/权限与沙箱说明（无密钥）
 */

const express = require('express');
const agentTaskStore = require('../../agent-task-store');
const { buildTaskProvenance } = require('../../helpers/trust/artifact-provenance');
const { createEvidenceBundle, verifyEvidenceBundle } = require('../../helpers/trust/evidence-bundle');
const { buildTrustOverview } = require('../../helpers/trust/trust-overview');

function resolveTask(req, userId) {
  const taskId = String((req.params && req.params.taskId) || (req.query && req.query.taskId) || '').trim();
  if (taskId) {
    const task = agentTaskStore.getAgentTask(taskId);
    if (!task) return { status: 404, error: 'not_found' };
    if (task.user_id && task.user_id !== userId) return { status: 403, error: 'forbidden' };
    return { task };
  }
  const conversationId = String((req.query && req.query.conversationId) || '').trim();
  if (conversationId) {
    const task = agentTaskStore.getLatestPrimaryTaskForConversation(userId, conversationId);
    if (!task) return { status: 404, error: 'not_found' };
    return { task };
  }
  return { status: 400, error: 'task_or_conversation_required' };
}

function errorStatus(result) {
  if (result && result.error === 'forbidden') return 403;
  if (result && result.error === 'not_found') return 404;
  if (result && result.error === 'task_or_conversation_required') return 400;
  return 500;
}

module.exports = {
  register(app) {
    app.get('/api/ai/agent/task/:taskId/provenance', (req, res) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      const resolved = resolveTask(req, userId);
      if (!resolved.task) return res.status(errorStatus(resolved.error)).json({ ok: false, error: resolved.error });
      const path = req.query && typeof req.query.path === 'string' && req.query.path.trim() ? req.query.path.trim() : null;
      const result = buildTaskProvenance({ taskId: resolved.task.taskId, userId, artifactPath: path });
      if (!result.ok) return res.status(errorStatus(result.error)).json(result);
      return res.json(result);
    });

    app.get('/api/ai/agent/provenance', (req, res) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      const taskId = req.query && typeof req.query.taskId === 'string' && req.query.taskId.trim() ? req.query.taskId.trim() : null;
      const conversationId = req.query && typeof req.query.conversationId === 'string' && req.query.conversationId.trim()
        ? req.query.conversationId.trim() : null;
      if (!taskId && !conversationId) return res.status(400).json({ ok: false, error: 'task_or_conversation_required' });
      const path = req.query && typeof req.query.path === 'string' && req.query.path.trim() ? req.query.path.trim() : null;
      const result = buildTaskProvenance({ taskId, conversationId, userId, artifactPath: path });
      if (!result.ok) return res.status(errorStatus(result.error)).json(result);
      return res.json(result);
    });

    const bundleHandler = (req, res, resolved) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      const path = req.query && typeof req.query.path === 'string' && req.query.path.trim() ? req.query.path.trim() : null;
      try {
        const bundle = createEvidenceBundle({ taskId: resolved.task.taskId, userId, artifactPath: path });
        if (bundle && bundle.error) return res.status(errorStatus(bundle.error)).json({ ok: false, error: bundle.error });
        return res.json({ ok: true, bundle });
      } catch (error) {
        return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
      }
    };

    app.get('/api/ai/agent/task/:taskId/evidence-bundle', (req, res) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      const resolved = resolveTask(req, userId);
      if (!resolved.task) return res.status(errorStatus(resolved.error)).json({ ok: false, error: resolved.error });
      return bundleHandler(req, res, resolved);
    });

    app.get('/api/ai/agent/evidence-bundle', (req, res) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      const resolved = resolveTask(req, userId);
      if (!resolved.task) return res.status(errorStatus(resolved.error)).json({ ok: false, error: resolved.error });
      return bundleHandler(req, res, resolved);
    });

    app.post('/api/ai/evidence-bundle/verify', express.json({ limit: '4mb' }), (req, res) => {
      const body = req.body || {};
      const bundle = body && typeof body === 'object' && body.bundle && typeof body.bundle === 'object' ? body.bundle : body;
      try {
        return res.json({ ok: true, verification: verifyEvidenceBundle(bundle) });
      } catch (error) {
        return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
      }
    });

    app.get('/api/ai/trust/overview', (req, res) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      try {
        return res.json(buildTrustOverview({ userId }));
      } catch (error) {
        return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
      }
    });
  },
};
