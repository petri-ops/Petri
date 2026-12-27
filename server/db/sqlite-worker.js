'use strict';

/**
 * sqlite-worker.js — SQLite 专职 Worker 线程（M3-PERF-ISOLATION）。
 * - role === 'writer'：串行执行知识库批量落库（chunks + FTS5 单事务）与受限批量写事务。
 * - role === 'reader'：只读连接执行余弦向量扫描 + FTS5 trigram MATCH + 短词 LIKE 兜底。
 * 复用 libcore/db-connection-policy 与 knowledge-search-pure 单一真源，零第二套逻辑。
 */

const { parentPort, workerData } = require('node:worker_threads');
const Database = require('better-sqlite3');
const { openDatabase } = require('../../libs/libcore/db-connection-policy');
const {
  vecFromBuf,
  cosineSim,
  splitQueryTokens,
  isShortToken,
  ftsQueryFromTokens,
} = require('../helpers/knowledge/knowledge-search-pure');

const WRITE_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;

/** @type {{ dbPath: string, role: 'writer' | 'reader' }} */
const config = workerData || { dbPath: '', role: 'reader' };

/**
 * 打开 Worker 独占的 SQLite 连接。
 * @param {string} dbPath
 * @param {'writer' | 'reader'} role
 */
function openWorkerDatabase(dbPath, role) {
  if (role === 'reader') {
    const readerDb = new Database(dbPath, { readonly: true, fileMustExist: true });
    readerDb.pragma('busy_timeout = 10000');
    readerDb.pragma('mmap_size = 67108864');
    readerDb.pragma('query_only = ON');
    return readerDb;
  }
  return openDatabase(dbPath, { busyTimeoutMs: 10000, ctor: Database });
}

const db = openWorkerDatabase(config.dbPath, config.role);

/**
 * 在单事务内重写文档 chunks 与 FTS5 trigram 索引（与 knowledge-ingest.js 同语义）。
 * @param {{ docId: string, spaceId: string, model: string | null, chunks: Array<{ chunkId: string, seq: number, text: string, embeddingBytes?: Uint8Array | Buffer | null, dim?: number | null }> }} payload
 */
function handleIngestKnowledgeChunks(payload) {
  if (!payload || typeof payload.docId !== 'string' || !Array.isArray(payload.chunks)) {
    throw new Error('sqlite_worker_invalid_ingest_payload');
  }
  const { docId, spaceId, model, chunks } = payload;
  const tx = db.transaction(() => {
    db.prepare(
      'DELETE FROM knowledge_chunks_fts WHERE chunk_id IN (SELECT id FROM knowledge_chunks WHERE doc_id = ?)'
    ).run(docId);
    db.prepare('DELETE FROM knowledge_chunks WHERE doc_id = ?').run(docId);
    const insertChunk = db.prepare(
      `INSERT INTO knowledge_chunks (id, doc_id, space_id, seq, text, embedding, dim, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertFts = db.prepare(
      'INSERT INTO knowledge_chunks_fts (chunk_id, text) VALUES (?, ?)'
    );
    const nowTs = new Date().toISOString();
    for (const chunk of chunks) {
      const hasBytes = chunk.embeddingBytes && chunk.embeddingBytes.byteLength > 0;
      const blob = hasBytes
        ? Buffer.from(
            chunk.embeddingBytes.buffer,
            chunk.embeddingBytes.byteOffset,
            chunk.embeddingBytes.byteLength
          )
        : null;
      insertChunk.run(
        chunk.chunkId,
        docId,
        spaceId,
        chunk.seq,
        chunk.text,
        blob,
        hasBytes ? (chunk.dim || blob.byteLength / 4) : null,
        hasBytes ? (model || null) : null,
        nowTs
      );
      insertFts.run(chunk.chunkId, chunk.text);
    }
    db.prepare('UPDATE knowledge_documents SET chunk_count = ?, updated_at = ? WHERE id = ?')
      .run(chunks.length, new Date().toISOString(), docId);
  });
  tx();
  return { chunkCount: chunks.length };
}

/**
 * 串行批量执行写 SQL（仅放行 INSERT/UPDATE/DELETE/REPLACE）。
 * @param {{ statements: Array<{ sql: string, params?: unknown[] }> }} payload
 */
function handleRunWriteBatch(payload) {
  const statements = payload && Array.isArray(payload.statements) ? payload.statements : null;
  if (!statements || statements.length === 0) {
    throw new Error('sqlite_worker_invalid_write_batch');
  }
  const results = [];
  const tx = db.transaction(() => {
    for (const entry of statements) {
      const sql = entry && typeof entry.sql === 'string' ? entry.sql : '';
      if (!WRITE_SQL_RE.test(sql)) {
        throw new Error('sqlite_worker_disallowed_sql');
      }
      const params = Array.isArray(entry.params) ? entry.params : [];
      const info = db.prepare(sql).run(...params);
      results.push({ changes: Number(info && info.changes) || 0 });
    }
  });
  tx();
  return { results };
}

/**
 * 只读扫描向量余弦 + FTS5 trigram + 短词 LIKE，并关联 ready 文档元数据。
 * @param {{ spaceId: string, docId?: string | null, query: string, queryVec?: ArrayLike<number> | null, activeEmbedModel?: string | null, vectorThreshold: number, vectorTopK: number, ftsTopK: number }} payload
 */
function handleKnowledgeSearchScan(payload) {
  const spaceId = payload.spaceId;
  const docId = payload.docId ? String(payload.docId) : null;
  const docFilter = docId ? ' AND k.doc_id = ?' : '';
  const docParams = docId ? [docId] : [];
  const query = String(payload.query || '');
  const vectorThreshold = Number(payload.vectorThreshold);
  const vectorTopK = Math.max(1, Number(payload.vectorTopK) || 20);
  const ftsTopK = Math.max(1, Number(payload.ftsTopK) || 20);

  /** @type {Array<{ chunkId: string, docId: string, docName: string, seq: number, text: string, sim: number }>} */
  let vectorHits = [];
  if (payload.queryVec && payload.queryVec.length > 0 && payload.activeEmbedModel) {
    const qVec = payload.queryVec instanceof Float32Array ? payload.queryVec : Float32Array.from(payload.queryVec);
    const rows = db.prepare(
      `SELECT k.id AS chunkId, k.doc_id AS docId, k.seq AS seq, k.text AS text, k.embedding AS embedding,
              d.name AS docName
       FROM knowledge_chunks k
       JOIN knowledge_documents d ON d.id = k.doc_id
       WHERE k.space_id = ? AND d.status = 'ready' AND k.embedding IS NOT NULL AND k.model = ?${docFilter}`
    ).all(spaceId, payload.activeEmbedModel, ...docParams);
    vectorHits = rows
      .map((row) => ({
        chunkId: row.chunkId,
        docId: row.docId,
        docName: row.docName,
        seq: row.seq,
        text: row.text,
        sim: cosineSim(qVec, vecFromBuf(row.embedding)),
      }))
      .filter((hit) => hit.sim >= vectorThreshold)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, vectorTopK);
  }

  const tokens = splitQueryTokens(query);
  const ftsTokens = tokens.filter((t) => !isShortToken(t));
  const shortTokens = tokens.filter(isShortToken);
  /** @type {Array<{ chunkId: string, text: string, rank: number }>} */
  const rawHits = [];
  const seen = new Set();
  let matchFailed = false;
  const pushRows = (rows) => {
    for (const row of rows) {
      if (seen.has(row.chunk_id)) continue;
      seen.add(row.chunk_id);
      rawHits.push({ chunkId: row.chunk_id, text: row.fts_text, rank: rawHits.length + 1 });
    }
  };
  if (ftsTokens.length) {
    try {
      const rows = db.prepare(
        `SELECT chunk_id, text AS fts_text, bm25(knowledge_chunks_fts) AS rank
         FROM knowledge_chunks_fts WHERE knowledge_chunks_fts MATCH ?
         ORDER BY rank LIMIT ?`
      ).all(ftsQueryFromTokens(ftsTokens), ftsTopK);
      pushRows(rows);
    } catch {
      // MATCH 语法不可解析（纯符号等）→ 标记 matchFailed 交上层诚实降级
      matchFailed = true;
    }
  }
  if (shortTokens.length) {
    const likeStmt = db.prepare(
      `SELECT f.chunk_id AS chunk_id, f.text AS fts_text
       FROM knowledge_chunks_fts f
       WHERE f.text LIKE ?
       LIMIT ?`
    );
    for (const token of shortTokens) {
      const like = `%${token.replace(/[%_]/g, '')}%`;
      const rows = likeStmt.all(like, ftsTopK);
      pushRows(rows);
      if (rawHits.length >= ftsTopK) break;
    }
  }

  const metaStmt = db.prepare(
    `SELECT k.id AS chunkId, k.doc_id AS docId, k.seq AS seq, k.text AS text, d.name AS docName
     FROM knowledge_chunks k
     JOIN knowledge_documents d ON d.id = k.doc_id
     WHERE k.id = ? AND k.space_id = ? AND d.status = 'ready'${docFilter}`
  );
  const ftsHits = [];
  for (const hit of rawHits.slice(0, ftsTopK)) {
    const row = metaStmt.get(hit.chunkId, spaceId, ...docParams);
    if (row) {
      ftsHits.push({
        chunkId: row.chunkId,
        docId: row.docId,
        docName: row.docName,
        seq: row.seq,
        text: row.text,
        channels: { fts: hit.rank },
      });
    }
  }
  return { vectorHits, ftsHits, matchFailed };
}

/**
 * 统一分发 Worker 操作。
 * @param {string} op
 * @param {any} payload
 */
function dispatch(op, payload) {
  if (op === 'ingestKnowledgeChunks') {
    if (config.role !== 'writer') throw new Error('sqlite_worker_writer_required');
    return handleIngestKnowledgeChunks(payload);
  }
  if (op === 'runWriteBatch') {
    if (config.role !== 'writer') throw new Error('sqlite_worker_writer_required');
    return handleRunWriteBatch(payload);
  }
  if (op === 'knowledgeSearchScan') {
    return handleKnowledgeSearchScan(payload);
  }
  throw new Error(`sqlite_worker_unknown_op:${String(op)}`);
}

if (parentPort) {
  parentPort.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'close') {
      try {
        db.close();
      } catch {
        // 关闭阶段尽力释放句柄，避免阻止进程退出
      }
      parentPort.postMessage({ id: msg.id, ok: true });
      process.exit(0);
    }
    try {
      const result = dispatch(msg.op, msg.payload);
      parentPort.postMessage({ id: msg.id, ok: true, result });
    } catch (err) {
      parentPort.postMessage({
        id: msg.id,
        ok: false,
        error: err && err.message ? err.message : String(err),
      });
    }
  });
}
