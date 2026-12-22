'use strict';

/**
 * knowledge-space 检索原语：向量余弦、FTS 通道（trigram + 短词 LIKE 兜底）、
 * RRF 融合、规模与失配统计。由 knowledge-space.js 使用并 re-export（原导出面不变）。
 */

const dbMod = require('../../db');
const sqlite = dbMod.getDatabase();
const { EMBEDDING_MODEL } = require('../../../vendor/kernel/memory/embedding-dim-guard.js');
const { SPACE_ID, RRF_K, SCAN_WARN_THRESHOLD } = require('./knowledge-space-constants');

function vecFromBuf(buf) {
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

function cosineSim(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

// ---- FTS 通道 ----

function ftsQueryFromTokens(tokens) {
  return tokens
    .map((t) => `"${t.replace(/"/g, '""')}"`)
    .join(' OR ');
}

function isShortToken(token) {
  // trigram 下限：含 CJK 的 <3 字 token 无法命中；纯 ASCII <3 亦无法命中
  return [...token].length < 3;
}

function splitQueryTokens(query) {
  return String(query || '')
    .trim()
    .split(/[\s,，。;；!？?·、\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function ftsSearchRaw(query, limit) {
  const tokens = splitQueryTokens(query);
  const ftsTokens = tokens.filter((t) => !isShortToken(t));
  const shortTokens = tokens.filter(isShortToken);
  const hits = [];
  const seen = new Set();
  let matchFailed = false;
  const pushRows = (rows) => {
    for (const row of rows) {
      if (seen.has(row.chunk_id)) continue;
      seen.add(row.chunk_id);
      hits.push({ chunkId: row.chunk_id, text: row.fts_text, channels: { fts: hits.length + 1 } });
    }
  };
  if (ftsTokens.length) {
    try {
      const rows = sqlite
        .prepare(
          `SELECT chunk_id, text AS fts_text, bm25(knowledge_chunks_fts) AS rank
           FROM knowledge_chunks_fts WHERE knowledge_chunks_fts MATCH ?
           ORDER BY rank LIMIT ?`
        )
        .all(ftsQueryFromTokens(ftsTokens), limit);
      pushRows(rows);
    } catch {
      // MATCH 语法不可解析（纯符号等）→ 降级 LIKE；BLOCK-94 F5 起诚实标注不再静默
      matchFailed = true;
    }
  }
  if (shortTokens.length) {
    // <3 字短词 trigram 无法索引 → LIKE 子串兜底（D8：万级 chunk 内暴力扫描可接受）
    for (const token of shortTokens) {
      const like = `%${token.replace(/[%_]/g, '')}%`;
      const rows = sqlite
        .prepare(
          `SELECT f.chunk_id AS chunk_id, f.text AS fts_text
           FROM knowledge_chunks_fts f
           WHERE f.text LIKE ?
           LIMIT ?`
        )
        .all(like, limit);
      pushRows(rows);
      if (hits.length >= limit) break;
    }
  }
  return { hits: hits.slice(0, limit), matchFailed };
}

function ftsSearch(query, limit) {
  return ftsSearchRaw(query, limit).hits;
}

// ---- RRF 融合 ----

function fuseRank(vectorHits, ftsHits, topK) {
  const scores = new Map();
  const bump = (key, delta, patch) => {
    const entry = scores.get(key) || { score: 0, channels: {}, entry: patch.entry };
    entry.score += delta;
    Object.assign(entry.channels, patch.channels);
    scores.set(key, entry);
  };
  vectorHits.forEach((hit, idx) => {
    bump(hit.chunkId, 1 / (RRF_K + idx + 1), {
      entry: hit,
      channels: { vector: hit.sim },
    });
  });
  ftsHits.forEach((hit, idx) => {
    bump(hit.chunkId, 1 / (RRF_K + idx + 1), {
      entry: hit,
      channels: { fts: hit.channels ? hit.channels.fts : idx + 1 },
    });
  });
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ score, channels, entry }) => ({
      chunkId: entry.chunkId,
      docId: entry.docId,
      docName: entry.docName,
      seq: entry.seq,
      text: entry.text,
      score,
      channels,
    }));
}

// BLOCK-94 F6 规模化：规模观测指标（ready chunk 数 + 扫描警戒阈值判定）
function scaleStats(spaceId = SPACE_ID) {
  const row = sqlite
    .prepare(
      `SELECT COUNT(*) AS c FROM knowledge_chunks k
       JOIN knowledge_documents d ON d.id = k.doc_id
       WHERE k.space_id = ? AND d.status = 'ready'`
    )
    .get(spaceId);
  const readyChunks = row ? row.c : 0;
  return {
    readyChunks,
    scanWarnThreshold: SCAN_WARN_THRESHOLD,
    scanWarning: readyChunks > SCAN_WARN_THRESHOLD,
  };
}

// BLOCK-94 F1 嵌入模型一致性：向量 chunk 记录产出模型；换嵌入模型后旧向量隔离并计数暴露（提示重建）
function staleEmbeddingStats(spaceId = SPACE_ID) {
  const row = sqlite
    .prepare(
      `SELECT COUNT(*) AS chunks, COUNT(DISTINCT k.doc_id) AS docs
       FROM knowledge_chunks k
       JOIN knowledge_documents d ON d.id = k.doc_id
       WHERE k.space_id = ? AND d.status = 'ready' AND k.embedding IS NOT NULL
         AND (k.model IS NULL OR k.model != ?)`
    )
    .get(spaceId, EMBEDDING_MODEL);
  return { staleChunks: row ? row.chunks : 0, staleDocs: row ? row.docs : 0 };
}

module.exports = {
  vecFromBuf,
  cosineSim,
  splitQueryTokens,
  ftsSearchRaw,
  ftsSearch,
  fuseRank,
  scaleStats,
  staleEmbeddingStats,
};
