// ============================================================
// RUNTIME-HOTSWAP P3 — IPC：hotswap:status / hotswap:switch / hotswap:rollback
// （事件 hotswap:event 由 wiring 的 notify 广播到主窗口）。
// ============================================================

const { ipcMain } = require("electron");
const CHANNELS = require("./channels");

// preload 通道契约版本（与 runtime.manifest.json 的 ipcContractVersion 对账）。
const RUNTIME_IPC_CONTRACT_VERSION = 1;

function setupHotSwapIpc({ controller } = {}) {
  if (!controller) throw new TypeError("setupHotSwapIpc: controller is required");

  ipcMain.handle(CHANNELS.hotswap.status, async () => {
    try {
      return await controller.status();
    } catch (e) {
      return { ok: false, error: e && e.message };
    }
  });

  ipcMain.handle(CHANNELS.hotswap.switch, async (_event, version, options) => {
    if (typeof version !== "string" || !version) return { ok: false, code: "version_required" };
    try {
      return await controller.switchTo(version, options && typeof options === "object" ? options : {});
    } catch (e) {
      return { ok: false, code: "switch_failed", error: e && e.message };
    }
  });

  ipcMain.handle(CHANNELS.hotswap.rollback, async (_event, options) => {
    try {
      return await controller.rollback(options && typeof options === "object" ? options : {});
    } catch (e) {
      return { ok: false, code: "rollback_failed", error: e && e.message };
    }
  });

  return { contractVersion: RUNTIME_IPC_CONTRACT_VERSION };
}

module.exports = { setupHotSwapIpc, RUNTIME_IPC_CONTRACT_VERSION };
