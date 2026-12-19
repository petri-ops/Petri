// ============================================================
// RUNTIME-HOTSWAP P3 — main 侧装配：把槽控制器 + 真实后端桥 + IPC 接起来。
// main.js 只调用一行 setupRuntimeHotswap({ getMainWindow })，其余细节留在此模块。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { resolveCoreRoot, NODE_BIN } = require("./core-utils");
const { loadRuntimeKitModule } = require("./runtime-kit-loader");
const { createSlotController } = require("./runtime-slot-controller");
const { createProbeRunner, createBackendBridge } = require("./runtime-backend-bridge");
const slots = require("./runtime-slots");
const { createDualPortSwitcher, findFreePort } = require("./runtime-dual-port");
const { createSelfEvolveOrchestrator } = require("./runtime-self-evolve");

/** 壳侧协议契约摘要：按 runtime-kit 宿主契约 layout.protocolFile 读协议契约文件算 sha256。 */
function computeProtocolDigest() {
  try {
    const { DEFAULT_LAYOUT } = loadRuntimeKitModule("defaults.js");
    const protocolFile = DEFAULT_LAYOUT && DEFAULT_LAYOUT.protocolFile;
    if (!protocolFile) return null;
    const root = path.dirname(resolveCoreRoot());
    const file = path.join(root, protocolFile);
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

  // P6 — runtime-state.json：detach 后新壳 attach 判据（pid 存活 + dataDir 同源 +
  // 壳版本 ≥ 活动槽 minShellVersion）。启动与每次切换成功后各写一次。
  const writeRuntimeStateNow = () => {
    try {
      const { runtimeStatePath, writeRuntimeState } = require("./runtime-detach");
      const current = slots.readCurrent(storeRoot);
      let minShellVersion = null;
      if (current) {
        try {
          const manifest = JSON.parse(
            fs.readFileSync(path.join(slots.runtimePaths(storeRoot).slots, current.version, "runtime.manifest.json"), "utf8"),
          );
          minShellVersion = manifest.minShellVersion || null;
        } catch {
          minShellVersion = null;
        }
      }
      const activePid = typeof bridge.getActivePid === "function" ? bridge.getActivePid() : null;
      writeRuntimeState(runtimeStatePath(storeRoot), {
        shellVersion: targetApp.getVersion(),
        version: current ? current.version : null,
        minShellVersion,
        pid: activePid,
        port: typeof bridge.getActivePort === "function" ? bridge.getActivePort() : port,
        dataDir: process.env.PETRI_LOCAL_DATA_DIR || null,
        slot: process.env.PETRI_RUNTIME_ROOT || null,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      /* 状态文件 best-effort */
    }
  };

  const notify = (evt) => {
    try {
      if (evt && (evt.type === "switched" || evt.type === "old_drained")) writeRuntimeStateNow();
      const win = typeof getMainWindow === "function" ? getMainWindow() : null;
      if (!win || !win.webContents || win.webContents.isDestroyed()) return;
      win.webContents.send(CHANNELS.hotswap.event, evt);
      // idle 切换成功：渲染层重载接新版本；双端口模式旧窗口保持旧端口直到自然结束，
      // 不强制 reload（新会话由新端口进程服务，旧进程在途排空后退役）。
      if (evt && evt.type === "switched" && !evt.dualPort) win.webContents.reload();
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

  const shellVersion = targetApp.getVersion();
  const protocolSchemaSha256 = computeProtocolDigest();
  const controller = createSlotController({
    storeRoot,
    shellVersion,
    ipcContractVersion: RUNTIME_IPC_CONTRACT_VERSION,
    protocolSchemaSha256,
    deps: {
      ...bridge,
      probeSlot,
      notify,
      restoreSnapshot,
    },
  });

  // S2 — 双端口零排队切换：候选槽在备用端口拉起并健康检查，旧主端口在途排空后退役。
  const dualSwitcher = createDualPortSwitcher({
    storeRoot,
    shellVersion,
    ipcContractVersion: RUNTIME_IPC_CONTRACT_VERSION,
    protocolSchemaSha256,
    deps: {
      probeSlot,
      snapshot: (opts) => bridge.snapshot({ ...opts, port: bridge.getActivePort() }),
      spawnCandidate: ({ slotDir, port: candidatePort, manifest }) =>
        bridge.spawnSlot(slotDir, manifest, { dualPort: true, port: candidatePort }),
      waitHealthyOn: ({ port: candidatePort, timeoutMs }) => bridge.waitHealthy({ port: candidatePort, timeoutMs }),
      getActiveWorkOn: (targetPort) => bridge.getActiveWork({ port: targetPort }),
      drainCandidate: (targetPort) => bridge.drainPort(targetPort),
      drainOldPrimary: (targetPort) =>
        targetPort === port && bridge.getActivePort() !== targetPort
          ? bridge.retirePrimary()
          : bridge.drainPort(targetPort),
      getActivePort: () => bridge.getActivePort(),
      setActivePort: (nextPort) => bridge.setActivePort(nextPort),
      allocatePort: findFreePort,
      notify,
    },
  });
  // S3 — 自进化闭环编排：隔离构建（S1 builder）→ 校验 → probe → 健康 → 灰度 → 观察窗 → 回滚。
  const defaultSourceRoot =
    process.env.PETRI_EVOLVE_SOURCE_ROOT ||
    (targetApp.isPackaged ? process.resourcesPath : path.join(__dirname, "..", ".."));
  const orchestrator = createSelfEvolveOrchestrator({
    storeRoot,
    shellVersion,
    ipcContractVersion: RUNTIME_IPC_CONTRACT_VERSION,
    protocolSchemaSha256,
    deps: {
      buildSlot: (input) => {
        const { buildSlot } = require("./runtime-slot-builder");
        return buildSlot({
          sourceRoot: input.sourceRoot || defaultSourceRoot,
          runtimeRoot: input.runtimeRoot,
          version: input.version,
          commit: input.commit || "0000000",
        });
      },
      probeSlot,
      startCandidate: ({ slotDir, port: candidatePort, manifest }) =>
        bridge.spawnSlot(slotDir, manifest, { dualPort: true, port: candidatePort }),
      waitHealthyOn: ({ port: candidatePort, timeoutMs }) => bridge.waitHealthy({ port: candidatePort, timeoutMs }),
      stopCandidate: (targetPort) => bridge.drainPort(targetPort),
      switchCandidate: (version, opts) =>
        opts && opts.mode === "idle" ? controller.switchTo(version, opts) : dualSwitcher.switchDual(version, opts),
      rollback: (opts) => controller.rollback(opts),
      observe: async ({ durationMs, intervalMs }) => {
        const targetPort = bridge.getActivePort();
        const deadline = Date.now() + Math.max(0, Number(durationMs) || 0);
        let samples = 0;
        for (;;) {
          const healthy = await bridge.waitHealthy({ port: targetPort, timeoutMs: Math.max(500, intervalMs * 3) });
          if (!healthy) return { ok: false, error: "health_degraded", samples };
          samples += 1;
          if (Date.now() >= deadline) break;
          await new Promise((resolve) => setTimeout(resolve, Math.max(1, Math.min(intervalMs, deadline - Date.now()))));
        }
        return { ok: true, samples };
      },
      notify,
    },
  });
  setupHotSwapIpc({ controller, dualSwitcher, orchestrator });
  // 双端口候选子进程不在 supervisor 名下：壳退出时兜底回收，避免孤儿后端。
  if (typeof targetApp.on === "function") {
    targetApp.on("before-quit", () => {
      try {
        if (typeof bridge.shutdownAll === "function") bridge.shutdownAll();
      } catch {
        /* 退出清理 best-effort */
      }
    });
  }
  writeRuntimeStateNow();
  return controller;
}

module.exports = { setupRuntimeHotswap, computeProtocolDigest };
