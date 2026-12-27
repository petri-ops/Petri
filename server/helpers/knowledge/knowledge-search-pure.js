'use strict';

/**
 * knowledge-search-pure.js — 知识空间检索纯计算原语（零 DB 副作用）。
 * 由同步路径 knowledge-space-search.js 与只读 SQLite Worker 共用（G5 单一真源）。
 */

/**
 * 将 SQLite BLOB 视图转为 Float32Array。
 * @param {Buffer | Uint8Array} buf
 * @returns {Float32Array}
 */
function vecFromBuf(buf) {
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

/**
 * 计算两向量余弦相似度。
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 * @returns {number}
 */
function cosineSim(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const av = a[i]; // eslint-disable-line security/detect-object-injection
    const bv = b[i]; // eslint-disable-line security/detect-object-injection
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/**
 * @param {string[]} tokens
 * @returns {string}
 */
function ftsQueryFromTokens(tokens) {
  return tokens
    .map((t) => `"${String(t).replace(/"/g, '""')}"`)
    .join(' OR ');
}

/**
 * trigram 下限：含 CJK 或 ASCII 的 <3 字符 token 均无法命中 trigram 索引。
 * @param {string} token
 * @returns {boolean}
 */
function isShortToken(token) {
  return [...String(token)].length < 3;
}

/**
 * @param {unknown} query
 * @returns {string[]}
 */
function splitQueryTokens(query) {
  return String(query || '')
    .trim()
    .split(/[\s,，。;；!？?·、\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

module.exports = {
  vecFromBuf,
  cosineSim,
  ftsQueryFromTokens,
  isShortToken,
  splitQueryTokens,
};
