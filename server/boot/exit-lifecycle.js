'use strict';

/**
 * boot/exit-lifecycle.js — 后端退出生命周期（HOST-REMAINING-REFACTOR H2 从 server-main.js 抽出）。
 *
 * 行为与原文一致：SIGINT/SIGTERM/SIGHUP 关库 → 移除本监听 → 关闭 httpServer → 2000ms 兜底退出；
 * beforeExit/exit 同步关库（best-effort）。支持注入 processRef/getHttpServer/exit 以便特征化测试。
 */

const logger = require('../../host/packages/kernel-adapters/lib/logger.js');

const defaultState = { installed: false };

function installBackendExitLifecycle({
  db,
  getHttpServer = () => undefined,
  log = logger.info,
  logWarn = logger.warn,
  processRef = process,
  state = defaultState,
  scheduleTimeout = setTimeout,
  exit = (code) => process.exit(code),
} = {}) {
  if (state.installed) return;
  state.installed = true;

  const teardown = (signal) => {
    const handler = () => {
      try {
        if (db && typeof db.close === 'function') {
          try {
            db.close();
            log(`[lifecycle] db closed on ${signal}`);
          } catch (e) {
            logWarn(`[lifecycle] db.close failed on ${signal}: ${e && e.message ? e.message : e}`);
          }
        }
      } finally {
        // Remove this very listener so a re-entrant signal does not loop.
        try {
          processRef.removeListener(signal, handler);
        } catch (e) {
          logWarn(`[lifecycle] removeListener failed on ${signal}: ${e && e.message ? e.message : e}`);
        }
        // BLOCK-326 — 关库之后必须真正退出：HTTP server 仍监听会让 owned-backend
        // supervisor 的 SIGTERM 停不掉进程（2026-11-01 🟡 实机抓真：dev 栈残留孤儿持续
        // 持有 DB/端口）。server.close 等在途请求排空，2000ms 超时兜底强退。
        try {
          const httpServer = getHttpServer();
          if (typeof httpServer !== 'undefined' && httpServer && typeof httpServer.close === 'function') {
            httpServer.close(() => exit(0));
          }
        } catch (e) {
          logWarn(`[lifecycle] server.close failed on ${signal}: ${e && e.message ? e.message : e}`);
        }
        scheduleTimeout(() => exit(0), 2000).unref();
      }
    };
    return handler;
  };

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    try {
      const handler = teardown(signal);
      processRef.on(signal, handler);
    } catch (e) {
      // Some signals are not listenable on every platform; ignore silently.
      logWarn(`[lifecycle] cannot install ${signal}: ${e && e.message ? e.message : e}`);
    }
  }

  // beforeExit / exit run synchronously after Node decides to leave. close
  // the db if it is still open. Note: 'exit' cannot await, so we only do
  // the synchronous db.close().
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
}

module.exports = { installBackendExitLifecycle };
