/**
 * routes/ai-misc.js — misc small AI endpoints (settings, audit, undo,
 * docs-index, site-snapshot, health, usage-mine).
 * Migrated from server.js as part of MODULES_BATCH2_v1.
 *
 * DB access goes through the shared desktop SQLite handle.
 */
const express = require('express');
const dbMod = require('../db');
const adb = dbMod.getAsyncDatabase();
const { recordPanelUsage } = require('../helpers/ui/panel-usage');

module.exports = function mountMisc(app) {

  // 右栏裁决④（owner msg_44b2179358ea）：面板使用埋点（best-effort、本机台账、零外发）
  app.post('/api/ai/panel-usage', express.json({ limit: '2kb' }), (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    void recordPanelUsage({
      panelId: body.panelId,
      action: body.action,
      projectId: body.projectId,
      conversationId: body.conversationId,
    });
    res.json({ status: 'ok' });
  });

  app.get('/api/ai/health', (req, res) => {
    res.json({status: 'ok', timestamp: new Date().toISOString()});
  });

  app.get('/api/ai/agent-audit', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const rows = await adb.prepare('SELECT id, undo_token, action, args, result, ts, undone FROM agent_audit WHERE user_id=? ORDER BY ts DESC LIMIT 50').all(userId);
      res.json({status:'ok', items: rows.map(r => ({...r, args: _safeJSON(r.args), result: _safeJSON(r.result)}))});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/agent-undo/:token', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const undoFn = globalThis._petri && globalThis._petri.undoAgentAct;
    if (!undoFn) return res.status(500).json({status:'error', error:'helper_missing'});
    const result = await undoFn(userId, req.params.token);
    res.json({status: result.ok ? 'ok' : 'error', ...result});
  });

  app.get('/api/ai/agent-settings', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const row = await adb.prepare('SELECT agent_paused FROM copilot_settings WHERE user_id=?').get(userId);
      res.json({status:'ok', agentPaused: row ? !!row.agent_paused : false});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/agent-settings', express.json({limit:'4kb'}), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const paused = !!(req.body && req.body.agentPaused);
      const now = new Date().toISOString();
      await adb.prepare(`INSERT INTO copilot_settings(user_id, agent_paused, updated_at) VALUES (?,?,?)
                  ON CONFLICT(user_id) DO UPDATE SET agent_paused=excluded.agent_paused, updated_at=excluded.updated_at`)
        .run(userId, paused ? 1 : 0, now);
      res.json({status:'ok', agentPaused: paused});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.get('/api/ai/usage-mine', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const days = Math.max(1, Math.min(60, parseInt(req.query.days) || 30));
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    try {
      const total = await adb.prepare(`SELECT COUNT(*) AS calls, SUM(prompt_tokens) AS prompt_tokens, SUM(completion_tokens) AS completion_tokens, SUM(COALESCE(cache_read_tokens,0)) AS cache_read_tokens, SUM(COALESCE(cache_creation_tokens,0)) AS cache_creation_tokens, SUM(COALESCE(cost_cny,0)) AS estimated_cost_cny, SUM(CASE WHEN COALESCE(cost_status,'unknown')='unknown' THEN 1 ELSE 0 END) AS unknown_cost_calls, AVG(latency_ms) AS avg_latency FROM ai_usage WHERE user_id=? AND ts >= ?`).get(userId, cutoff);
      total.cache_hit_rate = Number(total.prompt_tokens) > 0 ? Number(total.cache_read_tokens || 0) / Number(total.prompt_tokens) : 0;
      total.cost_status = Number(total.unknown_cost_calls || 0) > 0 ? 'partial' : 'estimated';
      // BLOCK-79 P2 — 按供应商的输出速率分组（端到端平均输出速率口径；embedding
      // 排除；completion=0 的渠道 measurable=false 前端显「不可算」）。
      const providers = require('../helpers/model/ai-usage').summarizeProviderUsage({ userId, since: cutoff });
      // BLOCK-163 W3 P9（MDL-4）— 按模型聚合（成本面板数据源；additive 字段）
      const models = adb.prepare(`SELECT COALESCE(model,'(unknown)') AS model, COUNT(*) AS calls,
        SUM(prompt_tokens) AS prompt_tokens, SUM(completion_tokens) AS completion_tokens,
        SUM(COALESCE(cost_cny,0)) AS estimated_cost_cny
        FROM ai_usage WHERE user_id=? AND ts >= ? GROUP BY COALESCE(model,'(unknown)')
        ORDER BY estimated_cost_cny DESC, calls DESC LIMIT 20`).all(userId, cutoff);
      // UPG-P1-04 — 任务级成本账本（最近 10 个有 task_id 归因的任务，只读聚合）。
      const tasks = require('../helpers/model/ai-usage').listRecentTaskUsage({ userId, limit: 10 });
      res.json({status:'ok', days, ...total, providers, models, tasks});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // BLOCK-78 P2-② — 项目级用量/成本聚合（摘要卡「项目」节消费）。
  // ai_usage 经 conversation_id JOIN copilot_conversations.project_id 归因；
  // 只读聚合，零新账本。按 user_id 过滤保持与 usage-mine 同一所有权口径。
  app.get('/api/ai/usage-project', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const projectId = String((req.query && req.query.projectId) || '').trim();
    if (!projectId) return res.status(400).json({status:'error', error:'projectId 不能为空'});
    try {
      const usage = require('../helpers/model/ai-usage').summarizeProjectUsage({ projectId, userId });
      res.json({status:'ok', projectId, ...usage});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // UI-523 — 会话级用量聚合（composer 运行计量条消费；只读投影，零新账本）。
  // 所有权=user_id + conversation_id 双过滤：他人会话查到全 0，不 404（不泄漏存在性）。
  app.get('/api/ai/usage-conversation', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const conversationId = String((req.query && req.query.conversationId) || '').trim();
    if (!conversationId) return res.status(400).json({status:'error', error:'conversationId 不能为空'});
    try {
      const usage = require('../helpers/model/ai-usage').summarizeConversationUsage({ conversationId, userId });
      res.json({status:'ok', conversationId, ...usage});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // item88 工作台：子任务粒度计量（ai_usage task_id 聚合 + task_events 轮数），只读投影。
  app.get('/api/ai/usage-task', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const taskId = String((req.query && req.query.taskId) || '').trim();
    if (!taskId) return res.status(400).json({status:'error', error:'taskId 不能为空'});
    try {
      const usage = require('../helpers/model/ai-usage').summarizeTaskUsage({ taskId, userId });
      const db = require('../db').getDatabase();
      const roundsRow = db.prepare("SELECT COUNT(*) AS n FROM task_events WHERE task_id = ? AND event_type LIKE '%iter%'").get(taskId);
      res.json({ status: 'ok', taskId, ...usage, rounds: roundsRow ? roundsRow.n : 0 });
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.get('/api/ai/site-snapshot', (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const buildSnap = globalThis._petri && globalThis._petri.buildSiteSnapshot;
    if (!buildSnap) return res.status(500).json({status:'error', error:'helper_missing'});
    res.json({status: 'ok', snapshot: buildSnap(userId)});
  });

  app.get('/api/ai/docs-index', (req, res) => {
    const cache = globalThis._petri && globalThis._petri.docsIndexCache && globalThis._petri.docsIndexCache();
    if (cache) return res.json({status:'ok', index: cache});
    const fetchIdx = globalThis._petri && globalThis._petri.fetchDocsIndex;
    if (!fetchIdx) return res.status(500).json({status:'error', error:'helper_missing'});
    fetchIdx().then(idx => idx ? res.json({status:'ok', index: idx}) : res.status(500).json({status:'error', error:'failed_to_load'}));
  });
};

function _safeJSON(s) { try { return JSON.parse(s || '{}'); } catch { return null; } }
