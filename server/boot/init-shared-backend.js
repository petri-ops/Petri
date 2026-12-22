/**
 * server/boot/init-shared-backend.js — 桌面版启动时注册所有执行器和存储适配器
 *
 * S-06（2026-12-19）：由 libs/libcore/init.js 迁入 server/boot——libs 为纯共享层，
 * 不得反向依赖 server/；本模块注册 server/compat/executors 的 R/Python 执行器 +
 * libs/libcore/storage 的本地存储适配器。
 *
 * 调用方（幂等）：
 *   - server/server-main.js（后端进程启动）
 *   - server/mcp/registry.js（MCP stdio 子进程）
 *   - src/plugin/paths.js（Electron 主进程装包/校验运行时）
 */

// 执行器注册表
const { registerExecutor } = require('../compat/executors');
const logger = require('../logger');

// 存储注册表（libs 共享层）
const { registerStorage, setActiveStorage, declareStorageCapabilities } = require('../../libs/libcore/storage');

let _initialized = false;

function initSharedBackend() {
  if (_initialized) return;
  _initialized = true;

  // ── 注册执行器 ──────────────────────────────────────────────
  try {
    const { RExecutor } = require('../compat/executors/r-executor');
    registerExecutor(new RExecutor());
  } catch (e) {
    logger.warn('[init] R executor registration failed', { error: e.message });
  }

  try {
    const { PythonExecutor } = require('../compat/executors/py-executor');
    registerExecutor(new PythonExecutor());
  } catch (e) {
    logger.warn('[init] Python executor registration failed', { error: e.message });
  }

  // ── 注册并激活本地存储适配器 ────────────────────────────────
  try {
    const { LocalFileStorage, LocalFileStorageCapabilities } = require('../../libs/libcore/storage/local-storage');
    registerStorage('local', new LocalFileStorage());
    declareStorageCapabilities('local', LocalFileStorageCapabilities);
    setActiveStorage('local');
  } catch (e) {
    logger.warn('[init] Local storage registration failed', { error: e.message });
  }
}

module.exports = { initSharedBackend };
