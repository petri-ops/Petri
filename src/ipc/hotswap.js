// ============================================================
// RUNTIME-HOTSWAP P3 — IPC：hotswap:status / hotswap:switch / hotswap:rollback
// （事件 hotswap:event 由 wiring 的 notify 广播到主窗口）。
// ============================================================

const { ipcMain } = require("electron");
const CHANNELS = require("./channels");

// preload 通道契约版本（与 runtime.manifest.json 的 ipcContractVersion 对账）。
const RUNTIME_IPC_CONTRACT_VERSION = 1;

function setupHotSwapIpc({ controller, dualSwitcher, orchestrator } = {}) {
  if (!controller) throw new TypeError("setupHotSwapIpc: controller is required");

  ipcMain.handle(CHANNELS.hotswap.status, async () => {
    try {
      const status = await controller.status();
      if (dualSwitcher && typeof dualSwitcher.status === "function") {
        return { ...status, dualPort: dualSwitcher.status() };
      }
      return status;
    } catch (e) {
      return { ok: false, error: e && e.message };
    }
  });

  ipcMain.handle(CHANNELS.hotswap.switch, async (_event, version, options) => {
    if (typeof version !== "string" || !version) return { ok: false, code: "version_required" };
    try {
      const opts = options && typeof options === "object" ? options : {};
      if (opts.mode === "dual-port" && dualSwitcher && typeof dualSwitcher.switchDual === "function") {
        return await dualSwitcher.switchDual(version, opts);
      }
      return await controller.switchTo(version, opts);
    } catch (e) {
      return { ok: false, code: "switch_failed", error: e && e.message };
    }
  });

  ipcMain.handle(CHANNELS.hotswap.evolveStatus, async () => {
    try {
      if (!orchestrator || typeof orchestrator.status !== 'function') return { ok: false, error: 'orchestrator_unavailable' };
      return await orchestrator.status();
    } catch (e) {
      return { ok: false, error: e && e.message };
    }
  });

  ipcMain.handle(CHANNELS.hotswap.evolveRun, async (_event, candidate) => {
    try {
      if (!orchestrator || typeof orchestrator.run !== 'function') return { ok: false, code: 'orchestrator_unavailable' };
      const input = candidate && typeof candidate === 'object' ? candidate : {};
      return await orchestrator.run(input);
    } catch (e) {
      return { ok: false, code: 'evolve_failed', error: e && e.message };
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
