// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：Electron app / env / resolveCore / nodeBin / spawn / keychainBridge / traceRid / env 键名。
const { app } = require("electron");
const { spawn } = require("child_process");
const { resolveLocalDirName } = require("./brand");
const { resolveCore, NODE_BIN } = require("./core-utils");
const { createBackendProcManager } = require("../../host/packages/electron-backend/src/backend-proc-manager.js");

const manager = createBackendProcManager({
  app,
  env: process.env,
  resolveLocalDirName,
  resolveCore,
  nodeBin: NODE_BIN,
  spawn,
  name: "petri-server",
  envKeys: {
    localDataDir: "PETRI_LOCAL_DATA_DIR",
    localRequestToken: "PETRI_LOCAL_REQUEST_TOKEN",
    localRequestTokenHeader: "x-petri-local-request-token",
    userDataDir: "PETRI_USER_DATA_DIR",
    traceRid: "PETRI_TRACE_RID",
    rHome: "PETRI_R_HOME",
  },
  loadKeychainBridge: () => require(resolveCore("shared-backend", "core/keychain-crypto-bridge.js")),
  newTraceRid: () => require(resolveCore("shared-backend", "core/ipc-trace.js")).newRid(),
});

module.exports = manager;
