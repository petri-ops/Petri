'use strict';

/**
 * boot/exit-lifecycle.js — 后端退出生命周期（HOST-REMAINING-REFACTOR H2 从 server-main.js 抽出）。
 *
 * 行为与原文一致：SIGINT/SIGTERM/SIGHUP 关库 → 移除本监听 → 关闭 httpServer → 2000ms 兜底退出；
 * beforeExit/exit 同步关库（best-effort）。支持注入 processRef/getHttpServer/exit 以便特征化测试。
 */

const logger = require('../../vendor/kernel-adapters/lib/logger.js');

const defaultState = { installed: false };

function installBackendExitLifecycle({
  db,
  getHttpServer = () => undefined,
  onShutdown = null,
  log = logger.info,
  logWarn = logger.warn,
  processRef = process,
  state = defaultState,
  scheduleTimeout = setTimeout,
  exit = (code) => process.exit(code),
} = {}) {
  if (state.installed && typeof state.shutdown === 'function') {
    return { shutdown: state.shutdown };
  }
  state.installed = true;

  const closeDb = (reason) => {
    if (!db) return;
    if (typeof db.pragma === 'function') {
      try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* checkpoint 失败不阻断退出 */ }
    }
    if (typeof db.close === 'function') {
      try {
        db.close();
        log(`[lifecycle] db closed on ${reason}`);
      } catch (e) {
        logWarn(`[lifecycle] db.close failed on ${reason}: ${e && e.message ? e.message : e}`);
      }
    }
  };

  let shuttingDown = false;
  // P0-3 有序关停：停接/排水 httpServer → onShutdown(杀后台进程 + MCP closeAll) → checkpoint & db.close → exit(0)
  const shutdown = (reason = 'manual') => {
    if (shuttingDown) return;
    shuttingDown = true;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      closeDb(reason);
      exit(0);
    };
    const afterHttpClosed = () => {
      if (typeof onShutdown !== 'function') {
        finish();
        return;
      }
      Promise.resolve()
        .then(() => onShutdown(reason))
        .catch((e) => logWarn(`[lifecycle] onShutdown failed on ${reason}: ${e && e.message ? e.message : e}`))
        .finally(finish);
    };
    let httpClosing = false;
    try {
      const httpServer = getHttpServer();
      if (typeof httpServer !== 'undefined' && httpServer && typeof httpServer.close === 'function') {
        httpClosing = true;
        httpServer.close(afterHttpClosed);
        if (typeof httpServer.closeIdleConnections === 'function') {
          try { httpServer.closeIdleConnections(); } catch { /* best-effort */ }
        }
      }
    } catch (e) {
      logWarn(`[lifecycle] server.close failed on ${reason}: ${e && e.message ? e.message : e}`);
    }
    if (!httpClosing) afterHttpClosed();
    scheduleTimeout(finish, 2000).unref();
  };
  state.shutdown = shutdown;

  const teardown = (signal) => {
    const handler = () => {
      try {
        processRef.removeListener(signal, handler);
      } catch (e) {
        logWarn(`[lifecycle] removeListener failed on ${signal}: ${e && e.message ? e.message : e}`);
      }
      shutdown(signal);
    };
    return handler;
  };

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    try {
      const handler = teardown(signal);
      processRef.on(signal, handler);
    } catch (e) {
      logWarn(`[lifecycle] cannot install ${signal}: ${e && e.message ? e.message : e}`);
    }
  }

  const beforeExitHandler = () => {
    try {
      if (db && typeof db.close === 'function') {
        try { db.close(); } catch { /* 退出路径 best-effort 收尾：失败无处置意义（silent-catch 豁免留痕） */ }
      }
    } finally {
      try { processRef.removeListener('beforeExit', beforeExitHandler); } catch { /* 退出路径 best-effort 收尾：失败无处置意义（silent-catch 豁免留痕） */ }
    }
  };
  const exitHandler = () => {
    try {
      if (db && typeof db.close === 'function') {
        try { db.close(); } catch { /* 退出路径 best-effort 收尾：失败无处置意义（silent-catch 豁免留痕） */ }
      }
    } finally {
      try { processRef.removeListener('exit', exitHandler); } catch { /* 退出路径 best-effort 收尾：失败无处置意义（silent-catch 豁免留痕） */ }
    }
  };
  processRef.on('beforeExit', beforeExitHandler);
  processRef.on('exit', exitHandler);
  return { shutdown };
}

module.exports = { installBackendExitLifecycle };
