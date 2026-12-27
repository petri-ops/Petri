/**
 * routes/ai-conversations.js — multi-conversation support endpoints.
 * Migrated from server.js as part of MODULES_BATCH1_v1.
 *
 * Uses the Promise facade over desktop SQLite for route handlers.
 */
const express = require('express');
const dbMod = require('../db');
const adb = dbMod.getAsyncDatabase();
let _projectColumnReady = null;

function _newConvId() {
  const {v4: uuidv4} = require('uuid');
  return 'conv_' + uuidv4().slice(0, 12);
}

function _projectIdFromReq(req) {
  const raw = (req.query && req.query.project_id) || (req.body && (req.body.project_id || req.body.projectId));
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}

function ensureProjectColumn() {
  if (!_projectColumnReady) {
    _projectColumnReady = (async () => {
      try { await adb.prepare('ALTER TABLE copilot_conversations ADD COLUMN project_id TEXT').run(); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      try { await adb.prepare('ALTER TABLE copilot_conversations ADD COLUMN origin TEXT').run(); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      try { await adb.prepare('CREATE INDEX IF NOT EXISTS idx_conv_project ON copilot_conversations(user_id, project_id, status, updated_at DESC)').run(); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    })();
  }
  return _projectColumnReady;
}

module.exports = function mountConversations(app) {
  async function updateConversation(req, res) {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const row = await adb.prepare('SELECT id FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!row) return res.status(404).json({status:'error', error:'not_found'});
      const sets = []; const values = [];
      if (req.body && typeof req.body.title === 'string') { sets.push('title=?'); values.push(req.body.title.slice(0, 100)); }
      if (req.body && (req.body.status === 'active' || req.body.status === 'archived')) { sets.push('status=?'); values.push(req.body.status); }
      if (sets.length === 0) return res.status(400).json({status:'error', error:'no_updates'});
      sets.push('updated_at=?'); values.push(new Date().toISOString());
      values.push(req.params.id, userId);
      await adb.prepare(`UPDATE copilot_conversations SET ${sets.join(', ')} WHERE id=? AND user_id=?`).run(...values);
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  }

  app.get('/api/ai/conversations', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureProjectColumn();
      const status = (req.query.status === 'archived') ? 'archived' : (req.query.status === 'all' ? null : 'active');
      const projectId = _projectIdFromReq(req);
      // BLOCK-88 P2（D3）— 默认视图隔离：联邦委托会话（origin='federation-delegation'）
      // 不混入宿主默认会话列表；?includeFederated=1 显式查看（独立可见可清理）。
      // UI-813 — ?origin=voice-panel 显式读取当前作用域的独立语音会话（默认列表仍严格排除）。
      const includeFederated = req.query.includeFederated === '1';
      const voiceOnly = req.query.origin === 'voice-panel';
      const cols = 'id, title, status, last_page, project_id, message_count, created_at, updated_at, last_topic_shift_at, last_topic_shift_reason, parent_id, origin';
      const where = ['user_id=?'];
      const values = [userId];
      if (status) { where.push('status=?'); values.push(status); }
      if (projectId) { where.push('project_id=?'); values.push(projectId); }
      // BLOCK-88 P3：includeFederated=1 且未指定项目时跨项目列出（含已绑定项目的
      // 联邦委托会话——它们 project_id 非空，会被下方空项目子句挡掉）。
      else if (!includeFederated) where.push("COALESCE(project_id, '')=''");
      if (voiceOnly) where.push("origin='voice-panel'");
      else if (!includeFederated) where.push("(origin IS NULL OR origin NOT IN ('federation-delegation', 'voice-panel'))");
      // post-H9 K2 / K-01/K-11：additive hasMore/nextCursor 信封。默认仍取前 100 条，
      // 多查 1 条用于判断是否存在下一页（不额外 COUNT(*)，避免每页全表计数）。
      // `conversations` 数组形状与顺序不变，前端既有消费方忽略新增字段（向后兼容）。
      // nextCursor = 本页最后一条的 updated_at，供后续游标分页使用；服务端真分页
      // 与前端「更多」入口属 W5b 独立切片，本阶段不改默认视图语义。
      const rows = await adb.prepare(`SELECT ${cols} FROM copilot_conversations WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT 101`).all(...values);
      const hasMore = rows.length > 100;
      const page = hasMore ? rows.slice(0, 100) : rows;
      const nextCursor = hasMore && page.length ? (page[page.length - 1].updated_at || null) : null;
      res.json({status:'ok', conversations: page, hasMore, nextCursor});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/conversations', express.json({limit: '8kb'}), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      await ensureProjectColumn();
      const id = _newConvId();
      const now = new Date().toISOString();
      const title = String((req.body && req.body.title) || '新对话').slice(0, 100);
      const lastPage = (req.body && req.body.lastPage) || null;
      const projectId = _projectIdFromReq(req);
      // UI-799 — 仅白名单允许创建独立语音对话线程（隔离主会话列表与主对话上下文）。
      const origin = (req.body && req.body.origin === 'voice-panel') ? 'voice-panel' : null;
      await adb.prepare('INSERT INTO copilot_conversations(id, user_id, title, status, last_page, project_id, origin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(id, userId, title, 'active', lastPage, projectId, origin, now, now);
      res.json({status:'ok', conversation: {id, title, status:'active', last_page: lastPage, project_id: projectId, origin, message_count: 0, created_at: now, updated_at: now}});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.get('/api/ai/conversations/:id', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const row = await adb.prepare('SELECT * FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!row) return res.status(404).json({status:'error', error:'not_found'});
      res.json({status:'ok', conversation: row});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // POST update (workaround for nginx PATCH bug — same body shape as PATCH)
  app.post('/api/ai/conversations/:id/update', express.json({limit: '8kb'}), updateConversation);

  // PATCH compatibility route retained for older clients.
  app.patch('/api/ai/conversations/:id', express.json({limit: '8kb'}), updateConversation);

  app.delete('/api/ai/conversations/:id', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const row = await adb.prepare('SELECT id FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!row) return res.status(404).json({status:'error', error:'not_found'});
      try { await adb.prepare('DELETE FROM memory_vectors WHERE conversation_id=? AND user_id=?').run(req.params.id, userId); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      await adb.prepare('DELETE FROM copilot_messages WHERE conversation_id=?').run(req.params.id);
      await adb.prepare('DELETE FROM copilot_conversations WHERE id=? AND user_id=?').run(req.params.id, userId);
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.get('/api/ai/conversations/:id/messages', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const conv = await adb.prepare('SELECT id FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!conv) return res.status(404).json({status:'error', error:'not_found'});
      const limit = Math.max(1, Math.min(500, parseInt(req.query.limit) || 100));
      // BLOCK-95 A1 — 游标分页：默认返回最新 limit 条（修复旧语义「最旧 limit 条」
      // 导致长会话看不到最近消息）；?before=<rowid> 向上取更旧一页。
      // 游标用 rowid 而非 ts：fork 会话全部消息同 ts（同 now 批量插入），ts 游标会丢页。
      const before = req.query.before ? Math.max(1, parseInt(req.query.before, 10) || 0) : 0;
      // L-31 补腿（BLOCK-412）：独立 COUNT 退役——窗口列在页查询内同步计算绝对偏移
      //（_offset1 = rowid 升序 1-based 序号；rowid 语义保持 = fork 同 ts 批次安全）。
      // 20 页滚动 COUNT(*) 调用数 1→0（蓝图 L-31 验收口径），且无 rowid< 回表递增扫描。
      const pageSql = 'SELECT id, role, content, meta_json, ts, rowid AS _rid,'
        + ' COUNT(*) OVER (PARTITION BY conversation_id ORDER BY rowid ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS _offset1'
        + ' FROM copilot_messages WHERE conversation_id=?'
        + (before ? ' AND rowid < ?' : '')
        + ' ORDER BY rowid DESC LIMIT ?';
      const pageArgs = before ? [req.params.id, before, limit + 1] : [req.params.id, limit + 1];
      const rows = await adb.prepare(pageSql).all(...pageArgs);
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit);
      page.reverse(); // 展示序 = 时间升序
      let windowOffset = 0;
      let nextBefore = null;
      if (page.length > 0) {
        const minRid = page[0]._rid;
        if (hasMore) nextBefore = minRid;
        windowOffset = page[0]._offset1 - 1;
      }
      const items = page.map(r => {
        const { _rid, _offset1, ...rest } = r;
        return {...rest, meta: r.meta_json ? (() => { try { return JSON.parse(r.meta_json); } catch { return null; } })() : null};
      });
      // BLOCK-95 B2/A5 — 压缩留痕诚实可见：会话存在 compaction 记录时随信封下发，
      // 前端在信息流展示「上下文压缩视图」标记卡（DB 原文始终可见）。
      let compaction = null;
      try {
        const cRow = await adb.prepare('SELECT summary, covers_count, source_tokens, updated_at FROM conversation_compaction WHERE conversation_id=?').get(req.params.id);
        if (cRow) {
          compaction = {
            summary: cRow.summary,
            coversCount: cRow.covers_count,
            sourceTokens: cRow.source_tokens,
            updatedAt: cRow.updated_at,
          };
        }
      } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      res.json({status:'ok', messages: items, hasMore, nextBefore, windowOffset, total: windowOffset + items.length, compaction});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // UI-444 — 会话导出 Markdown：配 preload files.downloadFromUrl（静默落 Downloads，
  // 点击即下载心智）。组合逻辑单源在 helpers/ui/conversation-export.js（纯函数可测）。
  app.get('/api/ai/conversations/:id/export.md', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const conv = await adb.prepare('SELECT id, title, project_id, created_at FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!conv) return res.status(404).json({status:'error', error:'not_found'});
      // L-31 补腿（BLOCK-412）：流式分块导出——keyset（rowid>）500 行/块增量写响应，
      // 内存有界（块大小恒定，不再全量 .all 装载）；组合原语单源在 conversation-export.js。
      const { composeExportHeader, formatMessageBlock, MAX_EXPORT_MESSAGES } = require('../helpers/ui/conversation-export');
      const cnt = await adb.prepare("SELECT COUNT(*) AS c FROM copilot_messages WHERE conversation_id=? AND content IS NOT NULL AND trim(content) <> ''").get(req.params.id);
      const usableCount = cnt.c;
      const truncated = usableCount > MAX_EXPORT_MESSAGES;
      const truncatedExtra = truncated ? usableCount - MAX_EXPORT_MESSAGES : 0;
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="conversation-export.md"');
      res.status(200);
      res.write(composeExportHeader(conv, { keptCount: Math.min(usableCount, MAX_EXPORT_MESSAGES), truncatedExtra }));
      let lastRid = 0;
      let written = 0;
      const CHUNK = 500;
      for (;;) {
        const chunk = await adb.prepare('SELECT role, content, ts, rowid AS _rid FROM copilot_messages WHERE conversation_id=? AND rowid > ? ORDER BY rowid ASC LIMIT ?')
          .all(req.params.id, lastRid, CHUNK);
        if (chunk.length === 0) break;
        for (const m of chunk) {
          lastRid = m._rid;
          if (written >= MAX_EXPORT_MESSAGES) break;
          if (!(m.content && String(m.content).trim().length > 0)) continue;
          res.write(formatMessageBlock(m));
          written += 1;
        }
        if (chunk.length < CHUNK) break;
      }
      if (written === 0) res.write('\n（该会话没有可导出的消息内容。）');
      res.end();
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // BLOCK-95 B2 — 手动触发会话压缩（同步等待摘要生成；开关关时诚实 409）。
  app.post('/api/ai/conversations/:id/compact', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    const { isSessionCompactionEnabled, compactConversationNow } = require('../helpers/memory/conversation-compaction');
    if (!isSessionCompactionEnabled(process.env)) {
      return res.status(409).json({status:'error', error:'session compaction disabled'});
    }
    try {
      const conv = await adb.prepare('SELECT id FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!conv) return res.status(404).json({status:'error', error:'not_found'});
      const sqliteSync = dbMod.getDatabase();
      const result = await compactConversationNow({ userId, conversationId: req.params.id, sqlite: sqliteSync });
      if (!result.ok) {
        return res.json({status:'ok', compacted:false, reason: result.reason});
      }
      res.json({status:'ok', compacted:true, compaction: {
        summary: result.compaction.summary,
        coversCount: result.compaction.covers_count,
        sourceTokens: result.compaction.source_tokens,
        updatedAt: result.compaction.updated_at,
      }, detail: result.detail});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  app.post('/api/ai/conversations/:id/dismiss-topic-shift', async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const r = await adb.prepare('UPDATE copilot_conversations SET last_topic_shift_at=NULL, last_topic_shift_reason=NULL WHERE id=? AND user_id=?').run(req.params.id, userId);
      if (r.changes === 0) return res.status(404).json({status:'error', error:'not_found'});
      res.json({status:'ok'});
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });

  // POST /api/ai/conversations/:id/fork — create a new conversation from an existing one
  // Optional body.untilIndex: if provided (0-based), only copy messages up to that index (inclusive).
  app.post('/api/ai/conversations/:id/fork', express.json({limit: '8kb'}), async (req, res) => {
    const userId = req.user && req.user.id;
    if (!userId) return res.status(401).json({status:'error', error:'未授权'});
    try {
      const source = await adb.prepare('SELECT * FROM copilot_conversations WHERE id=? AND user_id=?').get(req.params.id, userId);
      if (!source) return res.status(404).json({status:'error', error:'not_found'});

      const forkId = _newConvId();
      const now = new Date().toISOString();
      const title = String((req.body && req.body.title) || source.title + ' (分支)').slice(0, 100);
      const lastPage = source.last_page || null;
      const projectId = source.project_id || null;
      const parentId = source.id;

      // Copy messages — optionally limited by untilIndex (0-based, inclusive).
      // When not specified, all messages are copied (existing behaviour).
      // L4-1（蓝图 L-24/BLOCK-408）：事务化 + INSERT...SELECT + LIMIT 下推——
      // 原实现全量 SELECT 进内存 + 逐条 INSERT（1000 条 = 1000 次 WAL commit/fsync
      // + 1000 次 uuid），中途失败留半截会话；现父行+消息+计数单事务，失败零残留。
      // id 形态契约保持 msg_ 前缀 12 hex（randomblob(6)）；ts 同批 now 语义保持。
      const untilIndex = (req.body && typeof req.body.untilIndex === 'number') ? Math.max(0, Math.floor(req.body.untilIndex)) : null;
      const copyLimit = untilIndex === null ? -1 : untilIndex + 1;
      let copiedCount = 0;
      await adb.transaction((tx) => {
        tx.prepare('INSERT INTO copilot_conversations(id, user_id, title, status, last_page, project_id, parent_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(forkId, userId, title, 'active', lastPage, projectId, parentId, now, now);
        if (copyLimit !== 0) {
          const ins = tx.prepare('INSERT INTO copilot_messages(id, conversation_id, role, content, meta_json, ts) SELECT \'msg_\' || lower(hex(randomblob(6))), ?, role, content, meta_json, ? FROM copilot_messages WHERE conversation_id=? ORDER BY ts ASC LIMIT ?');
          copiedCount = Number(ins.run(forkId, now, req.params.id, copyLimit).changes) || 0;
        }
        tx.prepare('UPDATE copilot_conversations SET message_count=? WHERE id=?').run(copiedCount, forkId);
      });

      res.json({
        status: 'ok',
        conversation: {
          id: forkId,
          title,
          status: 'active',
          last_page: lastPage,
          project_id: projectId,
          message_count: copiedCount,
          created_at: now,
          updated_at: now,
          parent_id: parentId,
        }
      });
    } catch (e) { res.status(500).json({status:'error', error: e.message}); }
  });
};
