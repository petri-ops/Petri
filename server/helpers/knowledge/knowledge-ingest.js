/**
 * helpers/knowledge-ingest.js — BLOCK-69 P1 文本族摄取管道
 *
 * D2 文档状态机：uploaded → parsing → chunking → embedding → ready | failed(+error)
 * - 解析：knowledge-parsers 按扩展名路由（fail-closed）
 * - 分块：knowledge-space.chunkText（结构感知 + 尺寸上限）
 * - 嵌入：memory-vectors 通道批量编码（DashScope text-embedding-v3，batch≤10）
 * - 落库：chunks + FTS 行单事务写入，失败不落半索引（fail-closed，文档转 failed）
 * - 队列：进程内串行（P1 单机桌面场景，D8）
 *
 * Public API:
 *   createDocument({ name, buffer, size, mime }) → doc row（落原始文件 + 入队摄取）
 *   ingestDocument(docId, { embed } ) → doc row（状态机全程；embed 可注入供测试）
 *   reindexDocument(docId) → doc row（清旧块重跑管道）
 *   ingestQueueDepth()
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const ks = require('../knowledge-space');
const logger = require('../../logger');
const { parseDocument, checkSupported } = require('./knowledge-parsers');
// BLOCK-454 P3 — 扫描件（无文本层）PDF 的 OCR 补解析（云 adapter，默认关；见 ocr-config）。
const ocrProvider = require('../media/ocr-provider');
// BLOCK-454 P4 — Files API 窄口 + file_id 归属注册表（显式动作，不自动触发）。
const filesProvider = require('../model/files-provider');
const filesRegistry = require('../model/files-registry');

const sqlite = require('../../db').getDatabase();

const EMBED_BATCH_SIZE = 10;
const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024; // P1 文本族 50MB 上限（原始大媒体文件属 P3/P4）
const MIN_CHUNK_FOR_EMBED = 1;

// 进程内串行摄取队列：promise 链即队列，reject 不断链
let _queue = Promise.resolve();
let _queueDepth = 0;

function enqueueIngest(docId, { embed } = {}) {
  _queueDepth += 1;
  _queue = _queue
    .then(() => ingestDocument(docId, { embed }))
    .catch((e) => {
      logger.warn('[knowledge-ingest] queue item failed', { docId, error: e && e.message });
    })
    .finally(() => {
      _queueDepth = Math.max(0, _queueDepth - 1);
    });
  return _queue;
}

function ingestQueueDepth() {
  return _queueDepth;
}

// ---- BLOCK-454 P3 — 扫描件（无文本层）PDF 的 OCR 补解析 ----

/**
 * 对「文本提取为空的 PDF」尝试 OCR（云 adapter，默认关）。
 * 开关/渠道来自 ocr-config（enabled 默认 false——云调用=付费副作用，P5-a 知情权）；
 * key 走凭据族（'deepseek'，与对话共用）。可注入 ocrFn/ocrConfig 供测试。
 *
 * 成功：产物落 `ocr.json` artifact（provider/pages/cost 可审计，X1 全链留痕），
 * 返回 { attempted:true, ok:true, text, note }；失败（含未启用）：
 * { attempted:true, ok:false, error }——调用方诚实 failed，绝不静默空索引。
 */
async function attemptOcrParse(buffer, filename, docId, { ocrFn, ocrConfig } = {}) {
  const invoke = ocrFn || ocrProvider.ocrDocument;
  const config = ocrConfig
    || (() => {
      try {
         
        const { getEffectiveConfig } = require('../media/ocr-config');
        return getEffectiveConfig();
      } catch {
        return { enabled: false, provider: 'none', purpose: 'rich_layout_recognition', timeoutMs: 60000 };
      }
    })();
  const result = await invoke({ buffer, filename, config });
  if (!result || !result.ok) {
    const code = result && result.code ? result.code : 'ocr_failed';
    const detail = result && result.message ? result.message : 'OCR 调用失败';
    return {
      attempted: true,
      ok: false,
      error: `knowledge_ocr_${code}（扫描件 OCR 未能完成：${detail}）`,
    };
  }
  // artifact 留痕：docDir/ocr.json——OCR 是外部云调用，产物与成本必须可追溯（X1）。
  try {
    const artifact = {
      createdAt: new Date().toISOString(),
      kind: 'knowledge_ocr',
      docId,
      filename,
      provider: result.provider,
      purpose: result.purpose,
      layoutMarkers: result.layoutMarkers === true,
      pageCount: Array.isArray(result.pages) ? result.pages.length : 0,
      pages: result.pages || [],
      cost: result.cost || null,
    };
    fs.writeFileSync(path.join(ks.docDir(docId), 'ocr.json'), JSON.stringify(artifact, null, 2));
  } catch (e) {
    logger.warn('[knowledge-ingest] ocr artifact write failed (non-fatal)', { docId, error: e && e.message });
  }
  return {
    attempted: true,
    ok: true,
    text: result.text || '',
    note: `ocr:${result.provider}:pages=${Array.isArray(result.pages) ? result.pages.length : 0}`,
  };
}

function safeDocFilename(originalName) {
  const basename = path.basename(String(originalName || '').normalize('NFKC'));
  const ext = path.extname(basename).toLowerCase();
  const stem = path.basename(basename, path.extname(basename))
    .replace(/[^\p{L}\p{N}._-]+/gu, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return `${stem || 'document'}${ext}`;
}

/**
 * 创建文档：写原始文件 + 建行（uploaded）+ 入队摄取。
 * autoIngest=false 仅供测试/迁移工具落行不排程。
 * 解析器不支持的扩展名在此 fail-closed（不建行不入队）。
 */
async function createDocument({ name, buffer, mime, autoIngest = true, spaceId }) {
  if (!name || !Buffer.isBuffer(buffer)) throw new Error('knowledge_document_fields_required');
  if (buffer.length > MAX_DOCUMENT_BYTES) throw new Error('knowledge_document_too_large');
  checkSupported(name);
  // BLOCK-99 G1 — 目标空间（缺省 ks_default；未知 fail-closed）
  const targetSpace = ks.resolveSpaceId(spaceId);
  const docId = `kdoc_${uuidv4().slice(0, 12)}`;
  const dir = ks.docDir(docId);
  fs.mkdirSync(dir, { recursive: true });
  const safeName = safeDocFilename(name);
  const rawPath = path.join(dir, safeName);
  fs.writeFileSync(rawPath, buffer);
  const ts = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO knowledge_documents (id, space_id, name, kind, mime, size, status, raw_path, created_at, updated_at)
       VALUES (?, ?, ?, 'text', ?, ?, 'uploaded', ?, ?, ?)`
    )
    .run(docId, targetSpace, safeName, mime || null, buffer.length, rawPath, ts, ts);
  if (autoIngest) enqueueIngest(docId);
  return ks.getDocument(docId);
}

/**
 * 摄取状态机全程。embed / ocrFn / ocrConfig 可注入（测试）。任何一步失败 → failed(+error)，不落半索引。
 */
async function ingestDocument(docId, { embed, ocrFn, ocrConfig } = {}) {
  const doc = ks.getDocument(docId);
  if (!doc) throw new Error('knowledge_document_not_found');

  try {
    // parsing：读原始文件 + 解析器路由（BLOCK-94 F2 起 PDF 等异步解析器，await 兼容同步解析器）
    ks.setDocumentStatus(docId, 'parsing');
    const rawPath = doc.raw_path || path.join(ks.docDir(docId), doc.name);
    const buffer = fs.readFileSync(rawPath);
    const parsed = await parseDocument(buffer, doc.name);
    // BLOCK-454 P3 — PDF 无文本层（扫描件）：文本提取为空时尝试 OCR（默认关；产物 artifact 留痕）。
    if (parsed.kind === 'pdf' && !String(parsed.text || '').trim()) {
      const ocr = await attemptOcrParse(buffer, doc.name, docId, { ocrFn, ocrConfig });
      if (!ocr.ok) {
        throw new Error(
          `knowledge_chunk_empty（PDF 无文本层——扫描件）。${ocr.error} `
          + '可在 ocr-config（ocr.json）置 {enabled:true, provider:"deepseek"}（需 DeepSeek API key，云渠道按量计费）后重建索引。'
        );
      }
      parsed.text = ocr.text;
      parsed.note = ocr.note;
    }
    if (parsed.kind && parsed.kind !== doc.kind) {
      sqlite.prepare('UPDATE knowledge_documents SET kind = ? WHERE id = ?').run(parsed.kind, docId);
    }

    // chunking：结构感知分块
    ks.setDocumentStatus(docId, 'chunking');
    const chunks = ks.chunkText(parsed.text);
    if (chunks.length === 0) {
      throw new Error('knowledge_chunk_empty（文档无有效文本内容）');
    }

    // embedding：批量编码；无 key / 失败 → failed（D7 不静默降级为无向量索引）
    ks.setDocumentStatus(docId, 'embedding');
    const embedFn = embed || ks.embedTexts;
    const texts = chunks.map((c) => c.text.slice(0, 1500));
    const vectors = new Array(chunks.length).fill(null);
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
      const vecs = await embedFn(batch, { kind: 'knowledge_ingest', docId });
      if (!Array.isArray(vecs)) {
        throw new Error('knowledge_embed_unavailable（嵌入模型不可用：请先在设置中配置 DashScope key）');
      }
      vecs.forEach((vec, j) => {
        if (vec) vectors[i + j] = vec;
      });
    }
    const embeddedCount = vectors.filter(Boolean).length;
    if (embeddedCount < Math.min(MIN_CHUNK_FOR_EMBED, chunks.length)) {
      throw new Error('knowledge_embed_failed（所有分块嵌入失败）');
    }

    // 落库：chunks + FTS 单事务（ready 才对外可见——searchKnowledge 只扫 ready 文档）
    // M3-PERF-ISOLATION：优先经 SQLite 专职 writer Worker 串行落盘，不阻塞主事件循环；
    // 内存库 / PETRI_SQLITE_WORKER=0 / Worker 异常时自动回落既有同步事务。
    const nowTs = new Date().toISOString();
    const preparedChunks = chunks.map((chunk, idx) => {
      const vec = vectors[idx];
      return {
        chunkId: `${docId}_c${chunk.seq}`,
        seq: chunk.seq,
        text: chunk.text,
        embeddingBytes: vec ? new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength) : null,
        dim: vec ? vec.length : null,
      };
    });
    const workerPool = require('../../db/sqlite-worker-pool');
    let wroteViaWorker = false;
    if (workerPool.isSqliteWorkerEnabled(sqlite)) {
      try {
        await workerPool.ingestKnowledgeChunksWorker({
          db: sqlite,
          docId,
          spaceId: doc.space_id, // BLOCK-99 G1 — 按文档归属空间落块
          model: ks.EMBEDDING_MODEL,
          chunks: preparedChunks,
        });
        wroteViaWorker = true;
      } catch (workerErr) {
        logger.warn('[knowledge-ingest] sqlite writer worker failed, falling back to sync tx', {
          docId,
          error: workerErr && workerErr.message ? workerErr.message : String(workerErr),
        });
      }
    }
    if (!wroteViaWorker) {
      const tx = sqlite.transaction(() => {
        // trigram FTS5 陷阱：对 UNINDEXED 列的 LIKE/GLOB 谓词会被 trigram-LIKE 优化劫持
        // 且错误恒返回空（SELECT/DELETE 皆然）——重建删除必须走等值 IN 子查询
        sqlite
          .prepare('DELETE FROM knowledge_chunks_fts WHERE chunk_id IN (SELECT id FROM knowledge_chunks WHERE doc_id = ?)')
          .run(docId);
        sqlite.prepare('DELETE FROM knowledge_chunks WHERE doc_id = ?').run(docId);
        const insertChunk = sqlite.prepare(
          `INSERT INTO knowledge_chunks (id, doc_id, space_id, seq, text, embedding, dim, model, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insertFts = sqlite.prepare(
          'INSERT INTO knowledge_chunks_fts (chunk_id, text) VALUES (?, ?)'
        );
        preparedChunks.forEach((item) => {
          const blob = item.embeddingBytes
            ? Buffer.from(item.embeddingBytes.buffer, item.embeddingBytes.byteOffset, item.embeddingBytes.byteLength)
            : null;
          insertChunk.run(
            item.chunkId,
            docId,
            doc.space_id,
            item.seq,
            item.text,
            blob,
            blob ? item.dim : null,
            blob ? ks.EMBEDDING_MODEL : null,
            nowTs
          );
          insertFts.run(item.chunkId, item.text);
        });
        sqlite
          .prepare('UPDATE knowledge_documents SET chunk_count = ?, updated_at = ? WHERE id = ?')
          .run(preparedChunks.length, new Date().toISOString(), docId);
      });
      tx();
    }
    return ks.setDocumentStatus(docId, 'ready');
  } catch (e) {
    const message = e && e.message ? e.message : String(e);
    logger.warn('[knowledge-ingest] failed', { docId, error: message });
    return ks.setDocumentStatus(docId, 'failed', { error: message });
  }
}

/** 重建索引：清旧块（含 FTS）后重跑管道。原始文件缺失 → failed。 */
async function reindexDocument(docId) {
  const doc = ks.getDocument(docId);
  if (!doc) throw new Error('knowledge_document_not_found');
  const rawPath = doc.raw_path || path.join(ks.docDir(docId), doc.name);
  if (!fs.existsSync(rawPath)) {
    return ks.setDocumentStatus(docId, 'failed', { error: 'knowledge_raw_file_missing（原始文件已不在，无法重建）' });
  }
  enqueueIngest(docId);
  return ks.getDocument(docId);
}

/**
 * BLOCK-454 P4 — knowledge 文档 → Files API 上传（对话 file_id 引用链的第一步）。
 *
 * **显式动作**（P5-a 付费知情）：解析类 purpose 按页一次性计费；知识摄取管道
 * **不**自动上传云端，只有调用方（路由/工具）显式请求才发生。file_id 归属登记进
 * files-registry（docId 维度），引用时 assertFileUsable fail-closed 校验（BLOCK-196
 * 教训：归属校验不空转）。uploadFn 可注入（测试）。
 * @param {{purpose?:string, registryPath?:string, uploadFn?:Function}} opts
 */
async function uploadKnowledgeDocumentForChat(docId, opts = {}) {
  const doc = ks.getDocument(docId);
  if (!doc) {
    return { ok: false, code: 'knowledge_document_not_found', message: `知识文档不存在: ${docId}` };
  }
  const rawPath = doc.raw_path || path.join(ks.docDir(docId), doc.name);
  if (!fs.existsSync(rawPath)) {
    return { ok: false, code: 'knowledge_raw_file_missing', message: '原始文件已不在，无法上传。' };
  }
  const buffer = fs.readFileSync(rawPath);
  const upload = opts.uploadFn || filesProvider.uploadFile;
  const result = await upload({
    buffer,
    filename: doc.name,
    purpose: opts.purpose || 'text_recognition',
    ...(opts.config ? { config: opts.config } : {}),
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  });
  if (!result || !result.ok) {
    return {
      ok: false,
      code: result && result.code ? `files_${result.code}`.replace('files_files_', 'files_') : 'files_failed',
      message: result && result.message ? result.message : 'Files API 上传失败',
      ...(result && Number.isFinite(result.status) ? { status: result.status } : {}),
    };
  }
  const recorded = filesRegistry.recordUploadedFile({
    storePath: opts.registryPath,
    entry: {
      fileId: result.fileId,
      docId,
      purpose: result.purpose,
      filename: doc.name,
      bytes: result.bytes,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    },
  });
  if (!recorded.ok) {
    return { ok: false, code: recorded.code, message: recorded.message || 'file_id 归属登记失败' };
  }
  return {
    ok: true,
    fileId: result.fileId,
    docId,
    filename: doc.name,
    purpose: result.purpose,
    // 下游按协议取引用块：Chat {type:'file'}/Responses {type:'input_file'}/Messages document
    contentBlock: filesProvider.fileContentBlockForProtocol(result.fileId, opts.protocol || 'chat'),
  };
}

// ---- BLOCK-94 F1 可靠底盘：启动恢复 + 失败批量重试 ----

// 队列为进程内 promise 链：重启后 uploaded/parsing/chunking/embedding 中间态文档会永久卡住。
// 服务启动时（mountKnowledge）调用：中间态文档按 updated_at 升序（先来先摄）自动重排入队。
// 原始文件缺失的会在管道内诚实转 failed（knowledge_raw_file_missing / 读文件失败）。
// BLOCK-99 G6 — 恢复覆盖全部空间（曾写死 ks_default，多空间下 B 空间中间态文档重启即永久卡死）。
function recoverInterruptedIngest({ embed } = {}) {
  const rows = sqlite
    .prepare(
      `SELECT id FROM knowledge_documents
       WHERE status IN ('uploaded', 'parsing', 'chunking', 'embedding')
       ORDER BY updated_at ASC`
    )
    .all();
  for (const row of rows) enqueueIngest(row.id, { embed });
  if (rows.length > 0) {
    logger.info(`[knowledge-ingest] boot recovery: requeued ${rows.length} interrupted document(s) across all spaces`);
  }
  return { requeued: rows.length, docIds: rows.map((r) => r.id), settled: _queue };
}

// failed 文档批量重试（含解析器就绪后的 PDF 等历史失败）。原始文件缺失的逐项诚实跳过。
// BLOCK-99 G6 — 重试同样覆盖全部空间（曾写死 ks_default，B 空间失败文档不可批量重试）。
function retryFailedDocuments({ embed } = {}) {
  const rows = sqlite
    .prepare(`SELECT id FROM knowledge_documents WHERE status = 'failed' ORDER BY updated_at ASC`)
    .all();
  const skipped = [];
  let requeued = 0;
  for (const row of rows) {
    const doc = ks.getDocument(row.id);
    const rawPath = doc ? doc.raw_path || path.join(ks.docDir(row.id), doc.name) : null;
    if (!rawPath || !fs.existsSync(rawPath)) {
      skipped.push({ id: row.id, reason: 'knowledge_raw_file_missing' });
      continue;
    }
    enqueueIngest(row.id, { embed });
    requeued += 1;
  }
  return { requeued, skipped, settled: _queue };
}

module.exports = {
  EMBED_BATCH_SIZE,
  MAX_DOCUMENT_BYTES,
  createDocument,
  ingestDocument,
  reindexDocument,
  enqueueIngest,
  ingestQueueDepth,
  recoverInterruptedIngest,
  retryFailedDocuments,
  safeDocFilename,
  uploadKnowledgeDocumentForChat,
};
