'use strict';

/**
 * git-scan-client.js — 主进程侧 Git 只读扫描 Worker 客户端（M3-PERF-ISOLATION）。
 * - 经 resolveCore 定位 extraResources 解包目录内的 git-scan-worker.js；
 * - 同参并发请求自动 single-flight 合并（避免多面板同时刷新重复 fork git）；
 * - 空闲态 worker.unref()，退出前 close()；
 * - Worker 不可用或 PETRI_GIT_SCAN_WORKER=0 时自动回落同步 fallbackFn。
 */

const { Worker } = require('node:worker_threads');

const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * 惰性解析默认 worker 路径与 GitAdapterError 构造器（测试无 Electron 时可经 options 注入）。
 */
function resolveDefaults() {
  const { resolveCore } = require('../../main/core-utils');
  const workerPath = resolveCore('server/domain/git-adapter/git-scan-worker.js');
  const { GitAdapterError } = require(resolveCore('server/domain/git-adapter'));
  return { workerPath, GitAdapterError };
}

/**
 * 构建可独立实例化的 Git 扫描 Worker 客户端（便于隔离单测与主进程单例复用）。
 * @param {{ workerPath?: string, GitAdapterError?: any, timeoutMs?: number }} [options]
 */
function createGitScanClient(options = {}) {
  let worker = null;
  let seq = 1;
  let closed = false;
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, timer: NodeJS.Timeout | null }>} */
  const pending = new Map();
  /** @type {Map<string, Promise<any>>} */
  const inFlight = new Map();
  const stats = {
    dispatches: 0,
    coalescedHits: 0,
    fallbacks: 0,
    workerRestarts: 0,
  };

  function getErrorCtor() {
    if (options.GitAdapterError) return options.GitAdapterError;
    return resolveDefaults().GitAdapterError;
  }

  function getWorkerPath() {
    if (options.workerPath) return options.workerPath;
    return resolveDefaults().workerPath;
  }

  function updateRef() {
    if (!worker || closed) return;
    try {
      if (pending.size > 0) worker.ref();
      else worker.unref();
    } catch {
      // Worker 退出阶段 ref/unref 不可用属预期
    }
  }

  function failAll(err) {
    for (const entry of pending.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(err);
    }
    pending.clear();
  }

  function ensureWorker() {
    if (worker && !closed) return worker;
    if (closed) {
      closed = false;
      stats.workerRestarts += 1;
    }
    const w = new Worker(getWorkerPath());
    w.unref();
    w.on('message', (msg) => {
      if (!msg || typeof msg.id !== 'number') return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (entry.timer) clearTimeout(entry.timer);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else if (msg.isGitAdapterError) {
        const ErrCtor = getErrorCtor();
        entry.reject(new ErrCtor(msg.code || 'git_error', msg.message || 'git error', msg.detail || null));
      } else {
        entry.reject(new Error(msg.message || 'git_scan_worker_failed'));
      }
      updateRef();
    });
    w.on('error', (err) => {
      if (worker === w) worker = null;
      failAll(err instanceof Error ? err : new Error(String(err)));
    });
    w.on('exit', (code) => {
      if (worker === w) worker = null;
      failAll(new Error(`git_scan_worker_exited:${code}`));
    });
    worker = w;
    return w;
  }

  function makeFlightKey(op, target, args) {
    const alias = target && target.remoteSsh && target.remoteSsh.alias ? target.remoteSsh.alias : '';
    return `${op}|${target.gitDir}|${target.workTree}|${alias}|${JSON.stringify(args || null)}`;
  }

  function runViaWorker(op, target, args, fallbackFn) {
    if (process.env.PETRI_GIT_SCAN_WORKER === '0') {
      stats.fallbacks += 1;
      return Promise.resolve().then(fallbackFn);
    }
    const key = makeFlightKey(op, target, args);
    const existing = inFlight.get(key);
    if (existing) {
      stats.coalescedHits += 1;
      return existing;
    }
    stats.dispatches += 1;
    const promise = (async () => {
      let w;
      try {
        w = ensureWorker();
      } catch {
        // Worker 脚本不可达时透明回落同步路径
        stats.fallbacks += 1;
        return fallbackFn();
      }
      const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS;
      return new Promise((resolve, reject) => {
        const id = seq++;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`git_scan_worker_timeout:${op}`));
          updateRef();
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
        pending.set(id, { resolve, reject, timer });
        updateRef();
        w.postMessage({ id, op, target, args });
      });
    })().catch((err) => {
      const ErrCtor = getErrorCtor();
      if (err instanceof ErrCtor) throw err;
      stats.fallbacks += 1;
      return fallbackFn();
    }).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, promise);
    return promise;
  }

  function close() {
    const w = worker;
    worker = null;
    closed = true;
    failAll(new Error('git_scan_worker_closed'));
    inFlight.clear();
    if (!w) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(undefined);
      };
      try {
        w.ref();
      } catch {
        // Worker 退出途中无需 ref
      }
      const timer = setTimeout(() => {
        void w.terminate().finally(done);
      }, 1000);
      if (typeof timer.unref === 'function') timer.unref();
      w.once('exit', done);
      try {
        w.postMessage({ id: seq++, type: 'close' });
      } catch {
        void w.terminate().finally(done);
      }
    });
  }

  return {
    scanWorkingTreeStatus: (target, args, fallbackFn) => runViaWorker('workingTreeStatus', target, args, fallbackFn),
    scanWorkingTreeShortstat: (target, fallbackFn) => runViaWorker('workingTreeShortstat', target, null, fallbackFn),
    scanWorkingTreeDiff: (target, args, fallbackFn) => runViaWorker('workingTreeDiff', target, args, fallbackFn),
    getStats: () => ({ active: Boolean(worker), inFlight: inFlight.size, ...stats }),
    close,
  };
}

const defaultClient = createGitScanClient();

module.exports = {
  createGitScanClient,
  scanWorkingTreeStatus: defaultClient.scanWorkingTreeStatus,
  scanWorkingTreeShortstat: defaultClient.scanWorkingTreeShortstat,
  scanWorkingTreeDiff: defaultClient.scanWorkingTreeDiff,
  getGitScanWorkerStats: defaultClient.getStats,
  closeGitScanWorker: defaultClient.close,
};
