'use strict';

/**
 * helpers/memory/local-retrieval.js — 本地词汇检索（UPG-P1-02）。
 *
 * 不依赖嵌入模型/外部网络：对已本地存储的事实、项目摘要、会话压缩摘要、
 * 向量记忆正文做确定性关键词打分。用途：
 *   ① 嵌入渠道不可用/失败时的检索降级（不静默外发、不返回空）；
 *   ② 管理面搜索的本地增强（混合语义检索结果）。
 * 作用域与既有记忆隔离一致：projectId 给定时精确匹配 project_id；缺省匹配全局
 * （COALESCE(project_id,'')=''）——管理面 `all=true` 才跨项目（显式用户动作）。
 */

function tokenize(text) {
  const s = String(text || '').toLowerCase();
  const terms = new Set();
  for (const word of s.match(/[a-z0-9_]{2,}/g) || []) terms.add(word);
  const cjkRuns = s.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    if (run.length === 1) terms.add(run);
    for (let i = 0; i < run.length - 1; i++) terms.add(run.slice(i, i + 2));
  }
  return [...terms];
}

function scoreText(text, queryTerms) {
  const lower = String(text || '').toLowerCase();
  if (!lower || queryTerms.length === 0) return 0;
  let score = 0;
  for (const term of queryTerms) {
    if (lower.includes(term)) score += term.length >= 4 ? 2 : 1;
  }
  return score;
}

function safetyScope({ projectId, all }) {
  if (all) return { clause: '1=1', values: [] };
  if (projectId) return { clause: 'project_id = ?', values: [String(projectId)] };
  return { clause: "COALESCE(project_id, '') = ''", values: [] };
}

function safeRows(sqlite, sql, args) {
  try { return sqlite.prepare(sql).all(...args) || []; } catch { return []; }
}

/**
 * @param {object} sqlite better-sqlite3 Database
 * @param {{userId:string, query:string, projectId?:string|null, all?:boolean, limit?:number}} opts
 * @returns {Array<{source:string,id:string,kind:string,content:string,score:number,ts:string|null,projectId:string|null,title?:string|null}>}
 */
function searchLocalMemories(sqlite, opts = {}) {
  const userId = String(opts.userId || '');
  const query = String(opts.query || '').trim();
  if (!sqlite || !userId || !query) return [];
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0) return [];
  const scope = safetyScope({ projectId: opts.projectId, all: opts.all });
  const hits = [];

  // ① 结构化事实（active）
  const facts = safeRows(
    sqlite,
    `SELECT id, category, content, project_id, status, updated_at FROM user_facts
     WHERE user_id = ? AND ${scope.clause} AND COALESCE(status, 'active') = 'active'`,
    [userId, ...scope.values],
  );
  for (const row of facts) {
    if (row.status && row.status !== 'active') continue;
    const score = scoreText(`${row.category || ''} ${row.content}`, queryTerms);
    if (score <= 0) continue;
    hits.push({
      source: 'fact', id: row.id, kind: 'fact', page: null, page_title: null,
      content: row.content, score, ts: row.updated_at || null, projectId: row.project_id || null,
    });
  }

  // ② 项目摘要
  const summaries = safeRows(
    sqlite,
    `SELECT user_id, project_id, summary, updated_at FROM project_chat_summaries WHERE user_id = ?${opts.all ? '' : (opts.projectId ? ' AND project_id = ?' : " AND COALESCE(project_id, '') = ''")}`,
    opts.all ? [userId] : (opts.projectId ? [userId, String(opts.projectId)] : [userId]),
  );
  for (const row of summaries) {
    const score = scoreText(row.summary, queryTerms);
    if (score <= 0) continue;
    hits.push({
      source: 'summary', id: `summary:${row.project_id || ''}`, kind: 'project_summary',
      page: null, page_title: null, content: String(row.summary || '').slice(0, 1200),
      score, ts: row.updated_at || null, projectId: row.project_id || null,
    });
  }

  // ③ 会话压缩摘要（跨会话可按关键词回查）
  const compactions = safeRows(
    sqlite,
    `SELECT cc.conversation_id, cc.summary, cc.updated_at, c.project_id
       FROM conversation_compaction cc
       LEFT JOIN copilot_conversations c ON c.id = cc.conversation_id
      WHERE cc.user_id = ?${opts.all ? '' : (opts.projectId ? ' AND c.project_id = ?' : " AND COALESCE(c.project_id, '') = ''")}`,
    opts.all ? [userId] : (opts.projectId ? [userId, String(opts.projectId)] : [userId]),
  );
  for (const row of compactions) {
    const score = scoreText(row.summary, queryTerms);
    if (score <= 0) continue;
    hits.push({
      source: 'session', id: `session:${row.conversation_id}`, kind: 'session_compaction',
      page: null, page_title: null, content: String(row.summary || '').slice(0, 1200),
      score, ts: row.updated_at || null, projectId: row.project_id || null,
    });
  }

  // ④ 向量记忆正文（不依赖 embedding，仅用已存内容做 lexical 匹配）
  const vectors = safeRows(
    sqlite,
    `SELECT id, kind, page, page_title, content, ts, project_id FROM memory_vectors
     WHERE user_id = ? AND ${scope.clause}`,
    [userId, ...scope.values],
  );
  for (const row of vectors) {
    const score = scoreText(`${row.page_title || ''} ${row.content}`, queryTerms);
    if (score <= 0) continue;
    hits.push({
      source: 'memory', id: row.id, kind: row.kind || 'chat_turn', page: row.page,
      page_title: row.page_title, content: row.content, score,
      ts: row.ts || null, projectId: row.project_id || null,
    });
  }

  hits.sort((a, b) => (b.score - a.score) || String(b.ts || '').localeCompare(String(a.ts || '')));
  const limit = Math.max(1, Math.min(Number(opts.limit) || 10, 50));
  return hits.slice(0, limit);
}

function buildLocalRetrievalBlock(hits) {
  if (!Array.isArray(hits) || hits.length === 0) return '';
  const label = (h) => h.source === 'fact' ? '已知事实'
    : h.source === 'summary' ? '项目摘要'
      : h.source === 'session' ? '会话摘要' : '历史对话';
  let out = '';
  let used = 0;
  for (const h of hits) {
    const head = `\n— [本地检索·${label(h)}]${h.ts ? ` (${String(h.ts).slice(0, 10)})` : ''}\n`;
    const body = String(h.content || '').slice(0, 500);
    if (used + head.length + body.length > 1500) break;
    out += head + body;
    used += head.length + body.length;
  }
  return out;
}

module.exports = {
  tokenize,
  scoreText,
  searchLocalMemories,
  buildLocalRetrievalBlock,
};
