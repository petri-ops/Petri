// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：trace / metrics（resolveCore 单源）+ rid 字段名 __petriRid（preload 契约）。
const { installGlobalIpcTrace: install } = require("../../host/packages/electron-security/src/ipc-trace.js");

function installGlobalIpcTrace(ipcMain, { trace, metrics } = {}) {
  const { resolveLibs } = require("../main/core-utils");
  return install(ipcMain, {
    trace: trace || require(resolveLibs("libcore/ipc-trace.js")),
    metrics: metrics || require(resolveLibs("libcore/metrics.js")),
    ridField: "__petriRid",
  });
}

module.exports = { installGlobalIpcTrace };
