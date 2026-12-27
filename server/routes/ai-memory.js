/**
 * routes/ai-memory.js — facts / summary / memories / vectors / wipe.
 * Migrated from server.js as part of MODULES_BATCH1_v1.
 *
 * Uses the Promise facade over desktop SQLite for consistent async handlers.
 */
const express = require('express');
const memoryPolicy = require('../helpers/config/memory-policy');
const dbMod = require('../db');
const adb = dbMod.getAsyncDatabase();
const sqlite = dbMod.getDatabase();
const memoryGuard = require('../../vendor/kernel/memory/memory-guard.js');
const localRetrieval = require('../../vendor/kernel/memory/local-retrieval.js');
const memoryOutbound = require('../helpers/memory/memory-outbound');
const ALLOWED_FACT_CATEGORIES = ['research_focus', 'preference', 'entity', 'task_state', 'note', 'learning_state'];

// BLOCK-434 W3（M5 接线）：迁移期 DDL 经单一入口执行——按 ddlOutcome 分类，
// 「列已存在」记 suppressed，「磁盘/权限/语法故障」结构化可见（不静默吞、也不阻断启动）。
const { applyDdlStatements } = require('../helpers/storage/ddl-migrate');

const migration = applyDdlStatements({
  exec: (sql) => sqlite.exec(sql),
  statements: [
    { sql: 'ALTER TABLE user_facts ADD COLUMN project_id TEXT', operation: 'add_user_facts_project_id' },
    { sql: 'ALTER TABLE memory_vectors ADD COLUMN project_id TEXT', operation: 'add_memory_vectors_project_id' },
    {
      sql: 'CREATE INDEX IF NOT EXISTS idx_user_facts_project ON user_facts(user_id, project_id, pinned DESC, updated_at DESC)',
      operation: 'index_user_facts_project',
    },
    {
      sql: 'CREATE INDEX IF NOT EXISTS idx_memvec_project ON memory_vectors(user_id, project_id, ts DESC)',
      operation: 'index_memory_vectors_project',
    },
    {
      sql: `
    UPDATE memory_vectors
    SET project_id = (
      SELECT c.project_id FROM copilot_conversations c
      WHERE c.id = memory_vectors.conversation_id
    )
    WHERE project_id IS NULL
      AND conversation_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM copilot_conversations c
        WHERE c.id = memory_vectors.conversation_id
          AND c.project_id IS NOT NULL
      )
  `,
      operation: 'backfill_memory_vectors_project_id',
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS project_chat_summaries (
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL,
    msg_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id)
  )`,
      operation: 'create_project_chat_summaries',
    },
  ],
});

// BLOCK-436（实测发现）：全新库上 facts / memory-stats 会 500（no such table: user_facts）。
// user_facts 建表是惰性的（user-facts._ensureTable），memory_vectors 由模块加载建表；
// 这里在读路径前一次性保证两表存在（幂等、失败不阻塞读，仍走既有错误信封）。
let _memorySchemaReady = null;
function ensureMemorySchema() {
  if (!_memorySchemaReady) {
    _memorySchemaReady = (async () => {
      try {
        await require('../helpers/memory/user-facts').ensureUserFactsTable();
      } catch { /* owner 模块建表失败不阻塞读路径，由下游查询返回既有错误信封 */ }
      try {
        require('../helpers/memory/memory-vectors'); // 模块加载即幂等建 memory_vectors 表
      } catch { /* 同上 */ }
    })();
  }
  return _memorySchemaReady;
}

function _projectIdFromReq(req) {
  const raw = (req.query && (req.query.project_id || req.query.projectId))
    || (req.body && (req.body.project_id || req.body.projectId));
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 120) : null;
}

function _allScopeRequested(req) {
  const q = req.query || {};
  const b = req.body || {};
  const raw = q.scope ?? b.scope ?? q.all ?? b.all;
  return raw === 'all' || raw === true || raw === 1 || raw === '1' || raw === 'true';
}

function _scope(projectId, all = false) {
  if (all) return { clause: '1=1', values: [], key: '*' };
  return projectId
    ? { clause: 'project_id=?', values: [projectId], key: projectId }
    : { clause: "COALESCE(project_id, '')=''", values: [], key: '' };
}

module.exports = function mountMemory(app) {

  // -------- facts (Layer 3a) --------
  app.get('/api/ai/facts', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureMemorySchema();
      // BLOCK-182 — 惰性衰减顺带触发（读路径顺手扫，同 BLOCK-180 TTL 模式）。
      try { require('../helpers/memory/memory-lifecycle').lazyDecayFacts(sqlite, userId); } catch { /* 衰减失败不阻塞 */ }
      const projectId = _projectIdFromReq(req);
      const scope = _scope(projectId, _allScopeRequested(req));
      const rows = await adb.prepare(`SELECT id, category, content, pinned, source, project_id, status, superseded_by, created_at, updated_at FROM user_facts WHERE user_id=? AND ${scope.clause} ORDER BY pinned DESC, updated_at DESC`).all(userId, ...scope.values);
      res.json({status:'ok', facts: rows.map(r => ({...r, pinned: !!r.pinned}))});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/facts', express.json({limit: '8kb'}), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      // BLOCK-443（P1 实机）：全新库上写路径同样需要先建表——此前只有读路径 ensure，
      // 首次 POST 会 500 no such table: user_facts（实测复现）。
      await ensureMemorySchema();
      const {v4: uuidv4} = require('uuid');
      const {category, content, pinned, source} = req.body || {};
      const projectId = _projectIdFromReq(req);
      if (!ALLOWED_FACT_CATEGORIES.includes(category)) return res.status(400).json({status:'error', error:'invalid_category'});
      if (!content || typeof content !== 'string') return res.status(400).json({status:'error', error:'missing_content'});
      const sourceVal = source || 'manual';
      const guard = memoryGuard.checkFactCandidate({ category, content, source: sourceVal });
      if (!guard.ok) return res.status(400).json({status:'error', error:'memory_guard_rejected', reason: guard.reason});
      const id = 'fact_' + uuidv4().slice(0, 12);
      const now = new Date().toISOString();
      await adb.prepare('INSERT INTO user_facts(id, user_id, category, content, pinned, source, project_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(id, userId, category, guard.content.slice(0, 1000), pinned ? 1 : 0, sourceVal, projectId, now, now);
      const fact = await adb.prepare('SELECT id, category, content, pinned, source, project_id, created_at, updated_at FROM user_facts WHERE id=?').get(id);
      res.json({status:'ok', fact: {...fact, pinned: !!fact.pinned}});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.put('/api/ai/facts/:id', express.json({limit: '8kb'}), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureMemorySchema();
      const lifecycle = require('../helpers/memory/memory-lifecycle');
      const projectId = _projectIdFromReq(req);
      const scope = _scope(projectId, _allScopeRequested(req));
      const row = await adb.prepare(`SELECT * FROM user_facts WHERE id=? AND user_id=? AND ${scope.clause}`).get(req.params.id, userId, ...scope.values);
      if (!row) return res.status(404).json({status:'error', error:'not_found'});
      const {content, pinned, category} = req.body || {};
      if (typeof category === 'string' && !ALLOWED_FACT_CATEGORIES.includes(category)) {
        return res.status(400).json({status:'error', error:'invalid_category'});
      }
      // BLOCK-182 纠错流（免费直生效）：内容变化=旧事实 superseded 替代链+修正行插入，
      // 不原地覆盖丢历史；pin/category 微调维持原地更新。
      if (typeof content === 'string' && String(row.content || '').trim() !== content.trim()) {
        if (!content.trim()) return res.status(400).json({status:'error', error:'missing_content'});
        const guard = memoryGuard.checkFactCandidate({ category: typeof category === 'string' ? category : row.category, content, source: 'manual' });
        if (!guard.ok) return res.status(400).json({status:'error', error:'memory_guard_rejected', reason: guard.reason});
        const finalCategory = typeof category === 'string' ? category : row.category;
        const newId = lifecycle.supersedeWithCorrection(sqlite, {
          userId, oldFactId: row.id, category: finalCategory, content: guard.content.slice(0, 1000), projectId: row.project_id,
        });
        if (typeof pinned === 'boolean' && pinned) {
          await adb.prepare('UPDATE user_facts SET pinned=1 WHERE id=?').run(newId);
        }
        const fact = await adb.prepare('SELECT id, category, content, pinned, source, project_id, status, superseded_by, created_at, updated_at FROM user_facts WHERE id=?').get(newId);
        return res.json({status:'ok', fact: {...fact, pinned: !!fact.pinned, correctedFrom: row.id}});
      }
      const sets = []; const values = [];
      if (typeof pinned === 'boolean') { sets.push('pinned=?'); values.push(pinned ? 1 : 0); }
      if (typeof category === 'string') { sets.push('category=?'); values.push(category); }
      if (sets.length === 0) return res.status(400).json({status:'error', error:'no_updates'});
      sets.push('updated_at=?'); values.push(new Date().toISOString());
      values.push(req.params.id, userId, ...scope.values);
      await adb.prepare(`UPDATE user_facts SET ${sets.join(', ')} WHERE id=? AND user_id=? AND ${scope.clause}`).run(...values);
      const fact = await adb.prepare('SELECT id, category, content, pinned, source, project_id, status, superseded_by, created_at, updated_at FROM user_facts WHERE id=?').get(req.params.id);
      res.json({status:'ok', fact: {...fact, pinned: !!fact.pinned}});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.delete('/api/ai/facts/:id', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureMemorySchema();
      const scope = _scope(_projectIdFromReq(req), _allScopeRequested(req));
      const r = await adb.prepare(`DELETE FROM user_facts WHERE id=? AND user_id=? AND ${scope.clause}`).run(req.params.id, userId, ...scope.values);
      if (r.changes === 0) return res.status(404).json({status:'error', error:'not_found'});
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.delete('/api/ai/facts', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureMemorySchema();
      const scope = _scope(_projectIdFromReq(req), _allScopeRequested(req));
      await adb.prepare(`DELETE FROM user_facts WHERE user_id=? AND ${scope.clause}`).run(userId, ...scope.values);
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // -------- BLOCK-182 记忆全链审计 --------
  app.get('/api/ai/memory-audit', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const lifecycle = require('../helpers/memory/memory-lifecycle');
      lifecycle.ensureLifecycleColumns(sqlite);
      const limit = Math.max(1, Math.min(Number(req.query.limit) || 100, 500));
      res.json({status:'ok', events: lifecycle.listAudit(sqlite, userId, limit)});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // -------- summary (Layer 2) --------
  app.get('/api/ai/summary', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const projectId = _projectIdFromReq(req);
      if (_allScopeRequested(req)) {
        const rows = await adb.prepare('SELECT project_id, summary, msg_count, updated_at FROM project_chat_summaries WHERE user_id=? ORDER BY updated_at DESC').all(userId);
        const first = rows[0] || null;
        return res.json({
          status: 'ok',
          summary: first ? first.summary : null,
          msgCount: first ? first.msg_count : 0,
          updatedAt: first ? first.updated_at : null,
          summaries: rows.map((r) => ({ projectId: r.project_id, summary: r.summary, msgCount: r.msg_count, updatedAt: r.updated_at })),
        });
      }
      const row = await adb.prepare('SELECT summary, msg_count, updated_at FROM project_chat_summaries WHERE user_id=? AND project_id=?').get(userId, _scope(projectId).key);
      res.json({status:'ok', summary: row ? row.summary : null, msgCount: row ? row.msg_count : 0, updatedAt: row ? row.updated_at : null});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.delete('/api/ai/summary', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      if (_allScopeRequested(req)) {
        await adb.prepare('DELETE FROM project_chat_summaries WHERE user_id=?').run(userId);
        return res.json({status:'ok'});
      }
      const projectId = _projectIdFromReq(req);
      await adb.prepare('DELETE FROM project_chat_summaries WHERE user_id=? AND project_id=?').run(userId, _scope(projectId).key);
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // -------- memories (Layer 3b vector store) --------
  app.get('/api/ai/memories', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const scope = _scope(_projectIdFromReq(req), _allScopeRequested(req));
      const totalRow = await adb.prepare(`SELECT COUNT(*) AS c FROM memory_vectors WHERE user_id=? AND ${scope.clause}`).get(userId, ...scope.values);
      const rows = await adb.prepare(`SELECT id, kind, page, page_title, content, ts, ref_id, project_id FROM memory_vectors WHERE user_id=? AND ${scope.clause} ORDER BY ts DESC LIMIT 50`).all(userId, ...scope.values);
      res.json({status:'ok', memories: rows, total: totalRow.c});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/memories/search', express.json({limit: '8kb'}), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const q = String((req.body && req.body.q) || '').trim();
      if (q.length < 3) return res.status(400).json({status:'error', error:'query_too_short'});
      const projectId = _projectIdFromReq(req);
      const all = _allScopeRequested(req);
      const scope = _scope(projectId, all);
      const vectors = require('../helpers/memory/memory-vectors');
      const dashscopeEmbed = (globalThis._petri && globalThis._petri.dashscopeEmbed) || vectors.dashscopeEmbed;
      const cosineSim = (globalThis._petri && globalThis._petri.cosineSim) || vectors.cosineSim;
      let semanticHits = [];
      let semanticError = null;
      try {
        const vecs = await dashscopeEmbed([q], {userId, kind: 'memory_search_embedding'});
        if (vecs && vecs[0]) {
          const queryVec = vecs[0];
          const rows = await adb.prepare(`SELECT id, kind, page, page_title, content, embedding, ts, ref_id FROM memory_vectors WHERE user_id=? AND ${scope.clause} ORDER BY ts DESC LIMIT 1000`).all(userId, ...scope.values);
          for (const r of rows) {
            if (!r.embedding) continue;
            const v = new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4);
            semanticHits.push({id: r.id, kind: r.kind, page: r.page, page_title: r.page_title, content: r.content, ts: r.ts, ref_id: r.ref_id, sim: cosineSim(queryVec, v), source: 'semantic'});
          }
          semanticHits.sort((a, b) => b.sim - a.sim);
        } else {
          semanticError = 'embedding_unavailable';
        }
      } catch (e) {
        semanticError = String((e && e.message) || e).slice(0, 120);
      }
      // 本地词汇检索增强/降级：不依赖嵌入渠道，合并去重（语义在前）。
      let localHits = [];
      try {
        const local = localRetrieval.searchLocalMemories(sqlite, { userId, query: q, projectId, all, limit: 30 });
        localHits = local.map((h) => {
          const hit = /** @type {any} */ (h);
          return {
            id: hit.id, kind: hit.kind, page: hit.page, page_title: hit.page_title, content: hit.content,
            ts: hit.ts, ref_id: hit.projectId || null, sim: Math.min(0.99, (hit.score || 0) / 10), source: `local:${hit.source}`,
          };
        });
      } catch { localHits = []; }
      const merged = [];
      const seen = new Set();
      for (const hit of [...semanticHits, ...localHits]) {
        const key = `${hit.source.startsWith('local') ? 'local' : 'semantic'}|${hit.id}|${String(hit.content || '').slice(0, 80)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(hit);
        if (merged.length >= 30) break;
      }
      res.json({
        status: 'ok',
        hits: merged,
        mode: semanticHits.length > 0 ? (localHits.length > 0 ? 'semantic+local' : 'semantic') : 'local',
        ...(semanticError ? { semanticError } : {}),
      });
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.delete('/api/ai/memories/:id', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const scope = _scope(_projectIdFromReq(req), _allScopeRequested(req));
      const r = await adb.prepare(`DELETE FROM memory_vectors WHERE id=? AND user_id=? AND ${scope.clause}`).run(req.params.id, userId, ...scope.values);
      if (r.changes === 0) return res.status(404).json({status:'error', error:'not_found'});
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.delete('/api/ai/memories', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const scope = _scope(_projectIdFromReq(req), _allScopeRequested(req));
      await adb.prepare(`DELETE FROM memory_vectors WHERE user_id=? AND ${scope.clause}`).run(userId, ...scope.values);
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // -------- aggregate stats + wipe --------
  app.get('/api/ai/memory-stats', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureMemorySchema();
      const projectId = _projectIdFromReq(req);
      const all = _allScopeRequested(req);
      const scope = _scope(projectId, all);
      const factsRow = await adb.prepare(`SELECT COUNT(*) AS c FROM user_facts WHERE user_id=? AND ${scope.clause}`).get(userId, ...scope.values);
      const hasSummary = all
        ? Boolean((await adb.prepare('SELECT 1 AS x FROM project_chat_summaries WHERE user_id=? LIMIT 1').get(userId)))
        : Boolean((await adb.prepare('SELECT 1 AS x FROM project_chat_summaries WHERE user_id=? AND project_id=?').get(userId, scope.key)));
      const vectorsRow = await adb.prepare(`SELECT COUNT(*) AS c FROM memory_vectors WHERE user_id=? AND ${scope.clause}`).get(userId, ...scope.values);
      let sessions = 0;
      try {
        const sRow = all
          ? await adb.prepare('SELECT COUNT(*) AS n FROM conversation_compaction WHERE user_id=?').get(userId)
          : await adb.prepare(`SELECT COUNT(*) AS n FROM conversation_compaction cc WHERE cc.user_id=?${projectId ? ' AND cc.conversation_id IN (SELECT id FROM copilot_conversations WHERE project_id=?)' : " AND cc.conversation_id IN (SELECT id FROM copilot_conversations WHERE COALESCE(project_id,'')='')"}`).get(userId, ...(projectId ? [projectId] : []));
        sessions = (sRow && sRow.n) || 0;
      } catch { sessions = 0; }
      const outbound = memoryOutbound.listMemoryOutbound(sqlite, userId, 1).length > 0
        ? (() => { try { return sqlite.prepare('SELECT COUNT(*) AS n FROM memory_outbound_audit WHERE user_id=?').get(userId).n; } catch { return 0; } })()
        : 0;
      res.json({ status: 'ok', facts: factsRow.c, memories: vectorsRow.c, hasSummary, vectors: vectorsRow.c, sessions, outbound });
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/memory-wipe', express.json({ limit: '8kb' }), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const projectId = _projectIdFromReq(req);
    const all = _allScopeRequested(req);
    const scope = _scope(projectId, all);
    let removed = 0;
    try { removed += (await adb.prepare(`DELETE FROM user_facts WHERE user_id=? AND ${scope.clause}`).run(userId, ...scope.values)).changes; } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    try {
      if (all) removed += (await adb.prepare('DELETE FROM project_chat_summaries WHERE user_id=?').run(userId)).changes;
      else removed += (await adb.prepare('DELETE FROM project_chat_summaries WHERE user_id=? AND project_id=?').run(userId, scope.key)).changes;
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    try { removed += (await adb.prepare(`DELETE FROM memory_vectors WHERE user_id=? AND ${scope.clause}`).run(userId, ...scope.values)).changes; } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    try {
      if (all) {
        removed += (await adb.prepare('DELETE FROM conversation_compaction WHERE user_id=?').run(userId)).changes;
      } else {
        const compSql = projectId
          ? 'DELETE FROM conversation_compaction WHERE user_id=? AND conversation_id IN (SELECT id FROM copilot_conversations WHERE project_id=?)'
          : "DELETE FROM conversation_compaction WHERE user_id=? AND conversation_id IN (SELECT id FROM copilot_conversations WHERE COALESCE(project_id,'')='')";
        removed += (await adb.prepare(compSql).run(userId, ...(projectId ? [projectId] : []))).changes;
      }
    } catch { /* 表不存在时清空降级 */ }
    res.json({status:'ok', removed});
  });

  // 记忆相关出网审计（只读，不落原文；元信息可查）
  app.get('/api/ai/memory-outbound', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const limit = Math.max(1, Math.min(Number(req.query.limit) || 100, 500));
      res.json({ status: 'ok', events: memoryOutbound.listMemoryOutbound(sqlite, userId, limit) });
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // BLOCK-205（W6）— 记忆与压缩策略面（v1 无设置页，API 为唯一写面；漂移门按 NO_UI_FAMILIES 登记）
  app.get('/api/ai/memory-policy', (_req, res) => {
    const snapshot = memoryPolicy.effectiveSnapshot();
    res.json({
      status: 'ok',
      path: snapshot.path,
      values: snapshot.values,
      sources: snapshot.sources,
      defaults: { ...memoryPolicy.DEFAULTS },
      readonlyKeys: ['embeddingModel'],
    });
  });

  app.put('/api/ai/memory-policy', express.json(), (req, res) => {
    const result = memoryPolicy.writeStore(req.body || {});
    if (!result.ok) {
      return res.status(400).json({ status: 'error', error: 'memory_policy_rejected', diagnostics: result.diagnostics });
    }
    const snapshot = memoryPolicy.effectiveSnapshot();
    return res.json({ status: 'ok', values: snapshot.values, sources: snapshot.sources });
  });
};

// BLOCK-434 W3：迁移结果对外只读暴露（健康面/测试可读；不参与路由语义）。
module.exports.ddlMigration = migration;
