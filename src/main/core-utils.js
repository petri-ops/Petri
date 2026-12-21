// ============================================================
// Core utilities: path resolution + node bin + port reservation
//
// Extracted from src/main.js by SUB-15.1 PHASE 1.
// Original locations:
//   L44         agentWorkbenchFlags
//   L60-62      runtimePathsModule
//   L67-70      isDevMode
//   L72-73      rendererDevUrl
//   L108        IS_DEV
//   L109        PROJECT_ROOT
//   L112-117    resolveCoreRoot
//   L120-125    resolveResource
//   L128-130    resolveCore
//   L139-171    resolveNodeBin
//   L172        NODE_BIN
//   L245-265    reserveAvailablePort
//
// Low-risk: utility functions. All values are derived from
// process.env / path module only. Safe for --check via lazy
// Electron access.
// ============================================================

const path = require("path");
const fs = require("fs");
const nodeNet = require("net");

// ── Runtime environment flags ───────────────────────────────────────────────

// Safe for --check: uses process.argv / env, not Electron app state.
const isDevMode =
  process.argv.includes("--dev") ||
  process.env.ELECTRON_IS_DEV === "1" ||
  process.env.NODE_ENV === "development";

// Safe for --check: plain env access.
const rendererDevUrl =
  process.env.PETRI_RENDERER_DEV_URL || "http://localhost:3000";

// ── IS_DEV / PROJECT_ROOT ─────────────────────────────────────────────────
//
// Lazy: only reads Electron app state when called (not at module load),
// so the file is safe to `node --check` without Electron running.

let _IS_DEV = null;
let _PROJECT_ROOT = null;

function _ensureElectronState() {
  if (_IS_DEV !== null) return;
  try {
    const { app } = require("electron");
    _IS_DEV = !app.isPackaged;
    // __dirname = <repo>/src/main. Two levels up lands on the repo root.
    // (The previous single ".." stopped at <repo>/src and made resolveCore()
    // / PROJECT_ROOT point one level too shallow. That was harmless while the
    // root better-sqlite3 happened to match the system Node ABI; after the
    // Electron 30 -> 41 bump the root copy carries the Electron ABI (145), so
    // the shallow root made the migration child fall back to it and crash
    // with "NODE_MODULE_VERSION 145 ... requires 137".)
    _PROJECT_ROOT = _IS_DEV ? path.join(__dirname, "..", "..") : process.resourcesPath;
  } catch {
    // Fallback for non-Electron env (e.g. `node --check`):
    _IS_DEV = process.env.NODE_ENV === "development" || process.env.ELECTRON_IS_DEV === "1";
    _PROJECT_ROOT = path.join(__dirname, "..", "..");
  }
}

const IS_DEV = (() => {
  _ensureElectronState();
  return _IS_DEV;
})();

const PROJECT_ROOT = (() => {
  _ensureElectronState();
  return _PROJECT_ROOT;
})();

// ── Path resolution helpers ────────────────────────────────────────────────

// BLOCK-353/C-48 — 第三上下文：纯 Node（无 Electron app）。
// 主进程模块图（src/ipc、src/plugin、src/database …）会被 dev 后端经
// ../../src/main 反向 require，也会被 node --test 直接加载；此时既非 dev-Electron
// 也无 process.resourcesPath（undefined），path.join 会抛 ERR_INVALID_ARG_TYPE。
// 打包 Electron 下 resourcesPath 必为字符串，此分支不可达，打包态行为不变。
function _hasPackagedResourcesPath() {
  return typeof process.resourcesPath === "string" && process.resourcesPath.length > 0;
}

// RUNTIME-HOTSWAP P2 — app 外运行时槽根覆盖（`PETRI_RUNTIME_ROOT`）。
// 槽布局见 docs/runtime-hotswap-plan-2026-12-16.md §3.1：槽内镜像 `host/` 树
// （server/shared-backend/packages）与 `frontend/dist`，因此只要把 core 根与
// 前端产物根切到槽根，petri-server 内部的 `../../packages`、`../server/libcore`
// 相对 require 会自然落在槽内。未设/无效（目录不存在或不是槽布局）→ null，
// 所有解析回落原有路径，零行为变化。
function resolveRuntimeRoot() {
  const raw = typeof process.env.PETRI_RUNTIME_ROOT === "string" ? process.env.PETRI_RUNTIME_ROOT.trim() : "";
  if (!raw) return null;
  const root = path.resolve(raw);
  try {
    // SERVER-PROMOTE：后端已提升到槽根 server/；VENDOR-LAYOUT：外部 SDK 挂载点归位 vendor/。
    // 有效槽以 server/ 在场的判据为准；旧槽仅含 host/ 视为无效，回落仓库根。
    if (!fs.statSync(path.join(root, "server")).isDirectory()) return null;
  } catch {
    return null;
  }
  return root;
}

function resolveCoreRoot() {
  _ensureElectronState();
  const runtimeRoot = resolveRuntimeRoot();
  if (runtimeRoot) return path.join(runtimeRoot, "vendor");
  if (_IS_DEV || !_hasPackagedResourcesPath()) {
    return path.join(_PROJECT_ROOT, "vendor");
  }
  return path.join(process.resourcesPath, "vendor");
}

// RUNTIME-HOTSWAP P2 — 前端 SPA 产物根：活动槽带 `frontend/dist/index.html` 时
// 用槽内产物，否则回落打包/开发资源（壳自带的 preload 等仍走 resolveResource，
// 不随槽切换）。
function resolveFrontendDist() {
  const runtimeRoot = resolveRuntimeRoot();
  if (runtimeRoot) {
    const dist = path.join(runtimeRoot, "frontend", "dist");
    if (fs.existsSync(path.join(dist, "index.html"))) return dist;
  }
  return resolveResource("frontend", "dist");
}

function resolveResource(...parts) {
  _ensureElectronState();
  if (_IS_DEV || !_hasPackagedResourcesPath()) {
    return path.join(_PROJECT_ROOT, ...parts);
  }
  return path.join(process.resourcesPath, ...parts);
}

function resolveCore(...parts) {
  // SERVER-PROMOTE：后端 server/ 已提升到项目根一级（打包态 Resources/server、
  // 运行槽 <slot>/server），与 vendor（SDK 挂载）分离。首段为 server 的
  // 解析不再拼到 host/ 下，改走仓根/Resources/槽根的 server/。
  if (parts[0] === "server" || (typeof parts[0] === "string" && parts[0].startsWith("server/"))) {
    const runtimeRoot = resolveRuntimeRoot();
    if (runtimeRoot) return path.join(runtimeRoot, ...parts);
    return resolveResource(...parts);
  }
  return path.join(resolveCoreRoot(), ...parts);
}

// Petri 自有共享库根（libs/：libcore + shared-pack-assets + shared-telemetry）。
// dev=仓库根/libs，packaged=Resources/libs，运行槽=槽根/libs。
function resolveLibsRoot() {
  _ensureElectronState();
  const runtimeRoot = resolveRuntimeRoot();
  if (runtimeRoot) return path.join(runtimeRoot, "libs");
  if (_IS_DEV || !_hasPackagedResourcesPath()) {
    return path.join(_PROJECT_ROOT, "libs");
  }
  return path.join(process.resourcesPath, "libs");
}

function resolveLibs(...parts) {
  return path.join(resolveLibsRoot(), ...parts);
}

// ── Node executable resolution ─────────────────────────────────────────────

function resolveNodeBin() {
  let isDev = null;
  try {
    const { app } = require("electron");
    isDev = !app.isPackaged;
  } catch {
    isDev = process.env.NODE_ENV === "development" || process.env.ELECTRON_IS_DEV === "1";
  }
  if (!isDev) {
    if (process.platform === "darwin") {
      const helperName = `${path.basename(process.execPath)} Helper`;
      const helperBin = path.join(
        path.dirname(process.execPath),
        "..",
        "Frameworks",
        `${helperName}.app`,
        "Contents",
        "MacOS",
        helperName,
      );
      if (fs.existsSync(helperBin)) return helperBin;
    }
    return process.execPath;
  }
  try {
    const { execFileSync } = require("child_process");
    const { getNodeLocator } = require("../platform-compat");
    const locator = getNodeLocator(process.platform);
    const bin = execFileSync(locator, ["node"], {
      encoding: "utf-8",
      timeout: 3000,
    })
      .toString()
      .trim()
      .split(/\r?\n/)[0];
    if (bin && fs.existsSync(bin)) return bin;
  } catch {
    /* fallback */
  }
  return "node";
}

const NODE_BIN = resolveNodeBin();

// ── Port reservation ──────────────────────────────────────────────────────

function reserveAvailablePort(preferredPort) {
  return new Promise((resolve, reject) => {
    const tryListen = (port) => {
      const server = nodeNet.createServer();
      server.unref();
      server.once("error", (error) => {
        if (port === preferredPort && error.code === "EADDRINUSE") {
          tryListen(0);
          return;
        }
        reject(error);
      });
      server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
        const address = server.address();
        const selectedPort = typeof address === "object" && address ? address.port : port;
        server.close((error) => (error ? reject(error) : resolve(selectedPort)));
      });
    };
    tryListen(preferredPort);
  });
}

module.exports = {
  // Flags
  isDevMode,
  rendererDevUrl,
  // IS_DEV / PROJECT_ROOT — lazy (safe for --check)
  IS_DEV,
  PROJECT_ROOT,
  // Path helpers
  resolveCoreRoot,
  resolveResource,
  resolveFrontendDist,
  resolveCore,
  resolveLibs,
  // Node resolution
  resolveNodeBin,
  NODE_BIN,
  // Port
  reserveAvailablePort,
};
