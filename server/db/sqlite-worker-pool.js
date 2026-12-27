'use strict';

/**
 * sqlite-worker-pool.js — 按 dbPath 惰性维护 writer + reader 两个 SQLite Worker（M3-PERF-ISOLATION）。
 * - writer 线程严格 FIFO 串行，消除写锁抖动与主事件循环批量事务阻塞；
 * - reader 线程只读执行余弦向量扫描 + FTS5/LIKE；
 * - 空闲态自动 worker.unref()，确保脚本/测试进程不会挂起；
 * - 支持环境变量 PETRI_SQLITE_WORKER=0 一键禁用回落同步路径。
 */

const path = require('node:path');
const { Worker } = require('node:worker_threads');

const WORKER_SCRIPT = path.join(__dirname, 'sqlite-worker.js');
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const CLOSE_TIMEOUT_MS = 1_500;

/**
 * @typedef {{ id: number, op: string, payload: any, resolve: (v: any) => void, reject: (e: Error) => void, timer: NodeJS.Timeout | null }} PendingJob
 * @typedef {{ worker: Worker, role: 'writer' | 'reader', dbPath: string, pending: Map<number, PendingJob>, queue: PendingJob[], active: PendingJob | null, closed: boolean }} WorkerSlot
 */

/** @type {Map<string, WorkerSlot>} */
const slots = new Map();
let seq = 1;
const stats = {
  writerDispatches: 0,
  readerDispatches: 0,
  workerRestarts: 0,
  workerErrors: 0,
};

/**
 * 判断当前 DB 实例或路径是否允许走 SQLite Worker。
 * @param {any} dbOrPath
 * @returns {boolean}
 */
function isSqliteWorkerEnabled(dbOrPath) {
  if (process.env.PETRI_SQLITE_WORKER === '0') return false;
  const dbPath = typeof dbOrPath === 'string'
    ? dbOrPath
    : (dbOrPath && typeof dbOrPath.name === 'string' ? dbOrPath.name : '');
  return Boolean(dbPath && dbPath !== ':memory:' && !dbPath.startsWith('file::memory:'));
}

/**
 * @param {any} dbOrPath
 * @returns {string}
 */
function resolvePathArg(dbOrPath) {
  return typeof dbOrPath === 'string'
    ? dbOrPath
    : (dbOrPath && typeof dbOrPath.name === 'string' ? dbOrPath.name : '');
}

/**
 * @param {'writer' | 'reader'} role
 * @param {string} dbPath
 * @returns {string}
 */
function slotKey(role, dbPath) {
  return `${role}:${path.resolve(dbPath)}`;
}

/**
 * @param {WorkerSlot} slot
 */
function updateRefState(slot) {
  if (slot.closed) return;
  const busy = slot.pending.size > 0 || slot.active !== null || slot.queue.length > 0;
  try {
    if (busy) slot.worker.ref();
    else slot.worker.unref();
  } catch {
    // Worker 退出途中 ref/unref 不可用属预期
  }
}

/**
 * @param {WorkerSlot} slot
 * @param {Error} err
 */
function failAll(slot, err) {
  for (const job of slot.pending.values()) {
    if (job.timer) clearTimeout(job.timer);
    job.reject(err);
  }
  slot.pending.clear();
  for (const job of slot.queue) {
    if (job.timer) clearTimeout(job.timer);
    job.reject(err);
  }
  slot.queue.length = 0;
  slot.active = null;
}

/**
 * @param {WorkerSlot} slot
 */
function pumpWriterQueue(slot) {
  if (slot.role !== 'writer' || slot.closed || slot.active || slot.queue.length === 0) return;
  const job = slot.queue.shift();
  if (!job) return;
  slot.active = job;
  slot.pending.set(job.id, job);
  updateRefState(slot);
  slot.worker.postMessage({ id: job.id, op: job.op, payload: job.payload });
}

/**
 * @param {'writer' | 'reader'} role
 * @param {string} dbPath
 * @returns {WorkerSlot}
 */
function getOrCreateSlot(role, dbPath) {
  const resolved = path.resolve(dbPath);
  const key = slotKey(role, resolved);
  const existing = slots.get(key);
  if (existing && !existing.closed) return existing;
  if (existing) stats.workerRestarts += 1;

  const worker = new Worker(WORKER_SCRIPT, {
    workerData: { dbPath: resolved, role },
  });
  /** @type {WorkerSlot} */
  const slot = {
    worker,
    role,
    dbPath: resolved,
    pending: new Map(),
    queue: [],
    active: null,
    closed: false,
  };
  worker.unref();

  worker.on('message', (msg) => {
    if (!msg || typeof msg.id !== 'number') return;
    const job = slot.pending.get(msg.id);
    if (!job) return;
    slot.pending.delete(msg.id);
    if (slot.active && slot.active.id === msg.id) slot.active = null;
    if (job.timer) clearTimeout(job.timer);
    if (msg.ok) job.resolve(msg.result);
    else job.reject(new Error(msg.error || 'sqlite_worker_failed'));
    pumpWriterQueue(slot);
    updateRefState(slot);
  });

  worker.on('error', (err) => {
    stats.workerErrors += 1;
    slot.closed = true;
    slots.delete(key);
    failAll(slot, err instanceof Error ? err : new Error(String(err)));
  });

  worker.on('exit', (code) => {
    const wasClosed = slot.closed;
    slot.closed = true;
    if (slots.get(key) === slot) slots.delete(key);
    if (!wasClosed && code !== 0) {
      stats.workerErrors += 1;
    }
    failAll(slot, new Error(`sqlite_worker_exited:${code}`));
  });

  slots.set(key, slot);
  return slot;
}

/**
 * @param {'writer' | 'reader'} role
 * @param {string} dbPath
 * @param {string} op
 * @param {any} payload
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
function dispatchToSlot(role, dbPath, op, payload, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const slot = getOrCreateSlot(role, dbPath);
  if (role === 'writer') stats.writerDispatches += 1;
  else stats.readerDispatches += 1;

  return new Promise((resolve, reject) => {
    const id = seq++;
    /** @type {PendingJob} */
    const job = { id, op, payload, resolve, reject, timer: null };
    job.timer = setTimeout(() => {
      slot.pending.delete(id);
      const qIdx = slot.queue.indexOf(job);
      if (qIdx >= 0) slot.queue.splice(qIdx, 1);
      if (slot.active && slot.active.id === id) slot.active = null;
      reject(new Error(`sqlite_worker_timeout:${op}`));
      pumpWriterQueue(slot);
      updateRefState(slot);
    }, timeoutMs);
    if (typeof job.timer.unref === 'function') job.timer.unref();

    if (role === 'writer') {
      slot.queue.push(job);
      pumpWriterQueue(slot);
      updateRefState(slot);
      return;
    }
    slot.pending.set(id, job);
    updateRefState(slot);
    slot.worker.postMessage({ id, op, payload });
  });
}

/**
 * @param {{ dbPath?: string, db?: any, docId: string, spaceId: string, model: string | null, chunks: Array<{ chunkId: string, seq: number, text: string, embeddingBytes?: Uint8Array | Buffer | null, dim?: number | null }>, timeoutMs?: number }} params
 */
function ingestKnowledgeChunksWorker(params) {
  const dbPath = params.dbPath || resolvePathArg(params.db);
  return dispatchToSlot('writer', dbPath, 'ingestKnowledgeChunks', {
    docId: params.docId,
    spaceId: params.spaceId,
    model: params.model,
    chunks: params.chunks,
  }, params.timeoutMs);
}

/**
 * @param {string | any} dbOrPath
 * @param {Array<{ sql: string, params?: unknown[] }>} statements
 * @param {{ timeoutMs?: number }} [options]
 */
function runSerializedWriteBatch(dbOrPath, statements, options) {
  const dbPath = resolvePathArg(dbOrPath);
  return dispatchToSlot('writer', dbPath, 'runWriteBatch', { statements }, options && options.timeoutMs);
}

/**
 * @param {{ dbPath?: string, db?: any, spaceId: string, docId?: string | null, query: string, queryVec?: ArrayLike<number> | null, activeEmbedModel?: string | null, vectorThreshold: number, vectorTopK: number, ftsTopK: number, timeoutMs?: number }} params
 */
function knowledgeSearchScanWorker(params) {
  const dbPath = params.dbPath || resolvePathArg(params.db);
  return dispatchToSlot('reader', dbPath, 'knowledgeSearchScan', {
    spaceId: params.spaceId,
    docId: params.docId || null,
    query: params.query,
    queryVec: params.queryVec
      ? (params.queryVec instanceof Float32Array ? params.queryVec : Float32Array.from(params.queryVec))
      : null,
    activeEmbedModel: params.activeEmbedModel || null,
    vectorThreshold: params.vectorThreshold,
    vectorTopK: params.vectorTopK,
    ftsTopK: params.ftsTopK,
  }, params.timeoutMs);
}

/**
 * 返回当前 Worker 池运行观测快照。
 */
function getSqliteWorkerStats() {
  return {
    activeWorkers: slots.size,
    writerDispatches: stats.writerDispatches,
    readerDispatches: stats.readerDispatches,
    workerRestarts: stats.workerRestarts,
    workerErrors: stats.workerErrors,
  };
}

/**
 * 优雅关闭全部 SQLite Worker（发送 close → 等待退出 → 超时兜底 terminate）。
 * @returns {Promise<void>}
 */
async function closeSqliteWorkers() {
  const activeSlots = [...slots.values()];
  slots.clear();
  await Promise.all(activeSlots.map((slot) => new Promise((resolve) => {
    if (slot.closed) {
      resolve(undefined);
      return;
    }
    slot.closed = true;
    const id = seq++;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(undefined);
    };
    try {
      slot.worker.ref();
    } catch {
      // Worker 退出途中无需 ref
    }
    const timer = setTimeout(() => {
      void slot.worker.terminate().finally(done);
    }, CLOSE_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();
    slot.worker.once('exit', done);
    try {
      slot.worker.postMessage({ id, type: 'close' });
    } catch {
      void slot.worker.terminate().finally(done);
    }
  })));
}

/**
 * 同步尽力终止全部 SQLite Worker（用于 closeDatabase() 等同步释放钩子）。
 */
function terminateSqliteWorkersSync() {
  const activeSlots = [...slots.values()];
  slots.clear();
  for (const slot of activeSlots) {
    slot.closed = true;
    failAll(slot, new Error('sqlite_worker_terminated'));
    try {
      void slot.worker.terminate();
    } catch {
      // 同步退出阶段尽力 terminate，避免残留句柄
    }
  }
}

module.exports = {
  isSqliteWorkerEnabled,
  ingestKnowledgeChunksWorker,
  runSerializedWriteBatch,
  knowledgeSearchScanWorker,
  getSqliteWorkerStats,
  closeSqliteWorkers,
  terminateSqliteWorkersSync,
};
