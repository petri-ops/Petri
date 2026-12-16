// ============================================================
// RUNTIME-HOTSWAP P3 — main 侧装配：把槽控制器 + 真实后端桥 + IPC 接起来。
// main.js 只调用一行 setupRuntimeHotswap({ getMainWindow })，其余细节留在此模块。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { resolveCore, NODE_BIN } = require("./core-utils");
const { createSlotController } = require("./runtime-slot-controller");
const { createProbeRunner, createBackendBridge } = require("./runtime-backend-bridge");

/** 壳侧协议契约摘要：bundled kernel-sdk-ts/protocol.js 内容 sha256。 */
function computeProtocolDigest() {
  try {
    const file = resolveCore("packages", "kernel-sdk-ts", "protocol.js");
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

function setupRuntimeHotswap({ getMainWindow, appInstance } = {}) {
  const { app } = require("electron");
  const targetApp = appInstance || app;
  const storeRoot = process.env.PETRI_RUNTIME_STORE_ROOT || path.join(targetApp.getPath("userData"), "runtimes");
  const { rServerSupervisor, startRServer } = require("./backend-proc-manager");
  const { RUNTIME_IPC_CONTRACT_VERSION, setupHotSwapIpc } = require("../ipc/hotswap");
  const CHANNELS = require("../ipc/channels");
  const port = Number(process.env.R_SERVER_PORT) || 3001;

  const bridge = createBackendBridge({
    supervisor: rServerSupervisor,
    startRServer,
    port,
    storeRoot,
    token: process.env.PETRI_LOCAL_REQUEST_TOKEN || null,
    env: process.env,
  });
  const probeSlot = createProbeRunner({ nodeBin: NODE_BIN, env: process.env });

  const notify = (evt) => {
    try {
      if (evt && evt.type === "switched") {
        const { runtimeStatePath, writeRuntimeState } = require("./runtime-detach");
        writeRuntimeState(runtimeStatePath(storeRoot), {
          shellVersion: targetApp.getVersion(),
          port,
          dataDir: process.env.PETRI_LOCAL_DATA_DIR || null,
          slot: process.env.PETRI_RUNTIME_ROOT || null,
          updatedAt: new Date().toISOString(),
        });
      }
      const win = typeof getMainWindow === "function" ? getMainWindow() : null;
      if (!win || !win.webContents || win.webContents.isDestroyed()) return;
      win.webContents.send(CHANNELS.hotswap.event, evt);
      // 切换成功：渲染层重载接新版本（SPA 产物槽内热切换归 P3b；IPC 契约同版保证兼容）。
      if (evt && evt.type === "switched") win.webContents.reload();
    } catch {
      /* 通知失败不阻断切换 */
    }
  };

  // P4 回滚快照恢复：停旧进程后由 controller 调用（DB 路径缺失时诚实失败）。
  const restoreSnapshot = async (snapshotPath) => {
    const dbPath = process.env.PETRI_DB_PATH;
    if (!dbPath) return { ok: false, error: "db_path_unavailable" };
    const { restoreSnapshotFile } = require("./runtime-snapshot");
    return restoreSnapshotFile({ snapshotPath, dbPath });
  };

  const controller = createSlotController({
    storeRoot,
    shellVersion: targetApp.getVersion(),
    ipcContractVersion: RUNTIME_IPC_CONTRACT_VERSION,
    protocolSchemaSha256: computeProtocolDigest(),
    deps: {
      ...bridge,
      probeSlot,
      notify,
      restoreSnapshot,
    },
  });
  setupHotSwapIpc({ controller });
  try {
    const { runtimeStatePath, writeRuntimeState } = require("./runtime-detach");
    writeRuntimeState(runtimeStatePath(storeRoot), {
      shellVersion: targetApp.getVersion(),
      port,
      dataDir: process.env.PETRI_LOCAL_DATA_DIR || null,
      slot: process.env.PETRI_RUNTIME_ROOT || null,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    /* 状态文件 best-effort */
  }
  return controller;
}

module.exports = { setupRuntimeHotswap };
