/**
 * shared-backend/init.js — 桌面版启动时注册所有执行器和存储适配器
 *
 * petri-server 启动时 require 本模块，自动注册：
 *   - R 执行器（RExecutor）
 *   - Python 执行器（PyExecutor）
 *   - 本地存储适配器（LocalFileStorage）
 *
 * 桌面版只用本地文件存储。
 */

// 执行器注册表
const { registerExecutor } = require('../../../host/server/compat/executors');

// 存储注册表
const { registerStorage, setActiveStorage, declareStorageCapabilities } = require('./storage');

let _initialized = false;

function initSharedBackend() {
  if (_initialized) return;
  _initialized = true;

  // ── 注册执行器 ──────────────────────────────────────────────
  try {
    const { RExecutor } = require('../../../host/server/compat/executors/r-executor');
    registerExecutor(new RExecutor());
  } catch (e) {
    console.warn('[init] R executor registration failed:', e.message);
  }

  try {
    const { PythonExecutor } = require('../../../host/server/compat/executors/py-executor');
    registerExecutor(new PythonExecutor());
  } catch (e) {
    console.warn('[init] Python executor registration failed:', e.message);
  }

  // ── 注册并激活本地存储适配器 ────────────────────────────────
  try {
    const { LocalFileStorage, LocalFileStorageCapabilities } = require('./storage/local-storage');
    registerStorage('local', new LocalFileStorage());
    declareStorageCapabilities('local', LocalFileStorageCapabilities);
    setActiveStorage('local');
  } catch (e) {
    console.warn('[init] Local storage registration failed:', e.message);
  }
}

module.exports = { initSharedBackend };
