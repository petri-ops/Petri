'use strict';

/**
 * knowledge-space 检索内核常量（单源定义；knowledge-space.js 统一 re-export）。
 */

const SPACE_ID = 'ks_default';
// D4 轻按需：向量通道沿用 memory-vectors 0.55 阈值先例；注入上限 ≤3 块
const VECTOR_THRESHOLD = 0.55;
const VECTOR_TOPK = 6;
const FTS_TOPK = 6;
const INJECT_TOPK = 3;
const INJECT_MAX_CHARS = 1800;
// RRF 融合常数（标准 k=60）
const RRF_K = 60;
// D3 分块：结构感知 + 尺寸上限（~800 token ≈ 1600 字符混合中英），少量重叠
const CHUNK_MAX_CHARS = 1600;
const CHUNK_OVERLAP_CHARS = 120;
const CHUNK_MIN_CHARS = 40;
// 短于该长度的查询不做检索（省一次无效 embedding）
const QUERY_MIN_CHARS = 2;
// BLOCK-94 F6 规模化：向量通道为暴力全表扫描（JS cosine），chunk 数观测警戒阈值。
// 超阈值只告警不阻断（诚实观测）；sqlite-vec/ANN 引入与否属依赖裁决（plan §8 评估报告）。
const SCAN_WARN_THRESHOLD = 50000;

const DOC_STATUS = ['uploaded', 'parsing', 'chunking', 'embedding', 'ready', 'failed'];

module.exports = {
  SPACE_ID,
  VECTOR_THRESHOLD,
  VECTOR_TOPK,
  FTS_TOPK,
  INJECT_TOPK,
  INJECT_MAX_CHARS,
  RRF_K,
  CHUNK_MAX_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_MIN_CHARS,
  QUERY_MIN_CHARS,
  SCAN_WARN_THRESHOLD,
  DOC_STATUS,
};
