'use strict';

/**
 * helpers/memory/memory-outbound.js — 记忆相关出网审计（UPG-P1-02）。
 *
 * 目的：让记忆链路的模型/嵌入调用可查（谁、何种用途、模型、输入规模、成败），
 * 不落原文，仅记规模与元信息。隐私边界：本模块不发送任何网络请求。
 */

const _DDL_DONE = new WeakSet();

function ensureOutboundTable(sqlite) {
  if (!sqlite) return;
  if (_DDL_DONE.has(sqlite)) return;
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS memory_outbound_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      chars INTEGER NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_memory_outbound_user ON memory_outbound_audit(user_id, created_at DESC);
  `);
  _DDL_DONE.add(sqlite);
}

function getSqlite(explicit) {
  if (explicit) return explicit;
  try {
    return require('../../db').getDatabase();
  } catch {
    return null;
  }
}

/**
 * 记录一次记忆出网调用（best-effort，失败不阻断记忆主流程）。
 * @param {object|null} explicitSqlite
 * @param {{userId?:string,purpose:string,provider?:string,model?:string|null,chars?:number,count?:number,status?:string,detail?:object|string|null}} entry
 */
function logMemoryOutbound(explicitSqlite, entry) {
  const sqlite = getSqlite(explicitSqlite);
  if (!sqlite) return;
  try {
    ensureOutboundTable(sqlite);
    const e = /** @type {Record<string, any>} */ (entry || {});
    const detail = e.detail == null
      ? null
      : (typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail)).slice(0, 1000);
    sqlite.prepare(
      `INSERT INTO memory_outbound_audit
        (user_id, purpose, provider, model, chars, item_count, status, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(e.userId || ''),
      String(e.purpose || 'unknown').slice(0, 80),
      e.provider ? String(e.provider).slice(0, 80) : null,
      e.model ? String(e.model).slice(0, 120) : null,
      Math.max(0, Math.floor(Number(e.chars) || 0)),
      Math.max(0, Math.floor(Number(e.count) || 0)),
      String(e.status || 'ok').slice(0, 40),
      detail,
      new Date().toISOString(),
    );
  } catch {
    /* 审计表故障不阻断记忆主流程 */
  }
}

function listMemoryOutbound(explicitSqlite, userId, limit = 100) {
  const sqlite = getSqlite(explicitSqlite);
  if (!sqlite) return [];
  try {
    ensureOutboundTable(sqlite);
    return sqlite.prepare(
      `SELECT id, purpose, provider, model, chars, item_count AS itemCount, status, detail, created_at AS createdAt
       FROM memory_outbound_audit WHERE user_id = ? ORDER BY id DESC LIMIT ?`
    ).all(String(userId || ''), Math.max(1, Math.min(Number(limit) || 100, 500)));
  } catch {
    return [];
  }
}

module.exports = {
  ensureOutboundTable,
  logMemoryOutbound,
  listMemoryOutbound,
};
