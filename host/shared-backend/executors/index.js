// MAIN-REPO-EXTRACT E4：兼容 adapter — 源码真源在本地独立仓 ../petri-host-sdk 的
// @petri/host-executors（pin 见 host-sdk-repo.pin.json）；宿主注入见 executors-config.js。
// 显式命名导出：保证 ESM 动态 import 可静态识别命名导出（cjs-module-lexer）。
const kit = require('./executors-config');
const { registerExecutor, getExecutor, hasExecutor, listExecutors } = kit;

module.exports = {
  registerExecutor,
  getExecutor,
  hasExecutor,
  listExecutors,
};
