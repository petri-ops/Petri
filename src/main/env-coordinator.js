// ============================================================
// Desktop environment coordinator — sets all process.env
// variables the main process, child servers, and MCP need
// before backend lifecycle starts.
//
// Extracted from src/main.js by BLOCK-9.1 PHASE 3.
// Original location: src/main.js ~line 368 (setupDesktopEnv).
//
// Phases of setupDesktopEnv (716 lines originally):
//   1. ENV injection (PETRI_DESKTOP / SITE_DIR / user data dirs)
//   2. Directory creation (8 subdirectories under PETRI_LOCAL_DATA_DIR)
//   3. R/Python runtime resolution (3-tier priority)
//   4. Backend ports env injection (process.env.R_SERVER_PORT etc.)
//   5. Trusted renderer origins (CSP allowlist)
//   6. Built-in plugins dir env
//
// Required inputs:
//   - backendPorts { r, renderer }（BLOCK-30 P2：gateway/python 已摘除；
//     BLOCK-51 P3：plumber 已摘除）
//   - app.getPath (electron app)
//   - path/fs (Node core)
//   - resolveResource, resolveRuntime, _detectSystemR,
//     _detectSystemPython, getBuiltInPluginsDir (existing helpers
//     — resolved by require-from-parent because they are still
//     exported from src/main.js? No: they ARE module-internal. So
//     we re-define resolveResource here for self-containment.)
// ============================================================

const path = require("path");
const logger = require("./shell-logger");
const fs = require("fs");
const { app } = require("electron");
const { resolveLocalDirName } = require("./brand");
const { getBuiltInPluginsDir } = require("../platform-compat");

// Re-define IS_DEV locally (mirror of main.js logic)
// In main.js IS_DEV = !app.isPackaged. We keep the same rule.
function isDevModeLocal() {
  return !app.isPackaged;
}

// Re-define PROJECT_ROOT locally
function getProjectRootLocal() {
  return isDevModeLocal() ? path.join(__dirname, "..", "..") : process.resourcesPath;
}

// Re-define resolveResource locally — main.js:159-165
function resolveResource(...parts) {
  if (isDevModeLocal()) {
    return path.join(getProjectRootLocal(), ...parts);
  }
  return path.join(process.resourcesPath, ...parts);
}

// rendererDevUrl — main.js:71-72
const rendererDevUrl =
  process.env.PETRI_RENDERER_DEV_URL || "http://localhost:3000";

// Re-define runtime resolution helpers here for self-containment:
// resolveRuntime + _detectSystemR + _detectSystemPython are
// defined in main.js:337-450. They depend on getRuntimeBinCandidates
// and getPythonRuntimeExecutable (platform-compat.js), and on
// node-ffi paths. We do a light-weight re-export by re-defining
// them here using platform-compat helpers.
// The implementations are verbatim copies from main.js (PHASE 3
// extraction: same algorithms, same fallback order).

const { getRuntimeBinCandidates } = require("../platform-compat");
// BLOCK-353/C-48 — core 相对 require 双态兜底：本模块被两种上下文加载——
// dev/打包 backend 从 Resources/src（../../core 命中 Resources/core，主路有效）；
// 打包主进程从 app.asar/src 加载（asar 内无 core/，../../core 必失败）→
// 失败时落 process.resourcesPath/core（extraResources 单源）。
function _requireCore(rel) {
  try {
    return require(`../../libs/${rel}`);
  } catch {
    return require(path.join(process.resourcesPath, "libs", rel));
  }
}
const { getPythonRuntimeExecutable } = _requireCore("libcore/runtime-paths");

// L1-3（L-52）：回环 origin 谓词单源在 libs/libcore/local-request-boundary.js；
// 本模块 re-export 给 _ipc-trust / security-hardening 等不能直连 core 的 src 消费方。
function getIsLoopbackHttpOrigin() {
  try {
    return _requireCore("libcore/local-request-boundary").isLoopbackHttpOrigin;
  } catch {
    // core 库不可达（理论形态）：fail-closed——只认显式回环双变体。
    return (value) => {
      try {
        const parsed = new URL(String(value));
        return parsed.protocol === 'http:' && Boolean(parsed.port)
          && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      } catch {
        return false;
      }
    };
  }
}
/** @see libs/libcore/local-request-boundary.js isLoopbackHttpOrigin */
function isLoopbackHttpOrigin(value) {
  return getIsLoopbackHttpOrigin()(value);
}

function _detectSystemRLocal() {
  const { execFileSync } = require("child_process");
  try {
    const candidates = getRuntimeBinCandidates("r", process.platform);
    for (const cmd of candidates) {
      try {
        const rHome = execFileSync(cmd, ["-e", "cat(R.home())"], {
          encoding: "utf-8",
          timeout: 5000,
        }).trim();
        if (rHome && fs.existsSync(rHome)) return rHome;
      } catch { /* fail-soft: R 运行时路径探测失败继续下一候选 */ }
    }
  } catch { /* fail-soft: R 运行时目录枚举失败忽略 */ }
  const commonPaths =
    process.platform === "win32"
      ? ["C:\\Program Files\\R", "C:\\Program Files (x86)\\R"]
      : [
          "/Library/Frameworks/R.framework/Resources",
          "/usr/local/lib/R",
          "/opt/homebrew/lib/R",
        ];
  for (const p of commonPaths) {
    const binName = process.platform === "win32" ? "Rscript.exe" : "Rscript";
    if (fs.existsSync(path.join(p, "bin", binName))) return p;
    if (process.platform === "win32" && fs.existsSync(p)) {
      try {
        for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const candidate = path.join(p, entry.name);
          if (fs.existsSync(path.join(candidate, "bin", binName))) return candidate;
        }
      } catch { /* fail-soft: 运行时 bin 探测失败继续下一候选 */ }
    }
  }
  return null;
}

function _detectSystemPythonLocal() {
  const { execFileSync } = require("child_process");
  try {
    const candidates = getRuntimeBinCandidates("python", process.platform);
    for (const cmd of candidates) {
      try {
        const pyHome = execFileSync(
          cmd,
          ["-c", "import sys; print(sys.prefix)"],
          {
            encoding: "utf-8",
            timeout: 5000,
          },
        ).trim();
        if (pyHome && getPythonRuntimeExecutable(pyHome, process.platform))
          return pyHome;
      } catch { /* fail-soft: Python 运行时探测失败继续下一候选 */ }
    }
  } catch { /* fail-soft: Python 运行时目录枚举失败忽略 */ }
  return null;
}

function resolveRuntimeLocal(lang, userDataDir) {
  const runtimeName = lang === "r" ? "R" : "Python";
  const userRuntime = path.join(userDataDir, "runtimes", runtimeName);

  if (lang === "python") {
    if (getPythonRuntimeExecutable(userRuntime, process.platform)) {
      return userRuntime;
    }
  } else if (
    getRuntimeBinCandidates(lang, process.platform).some((candidate) =>
      fs.existsSync(path.join(userRuntime, "bin", candidate)),
    )
  ) {
    return userRuntime;
  }

  if (isDevModeLocal()) {
    if (lang === "r") {
      const sysR = _detectSystemRLocal();
      if (sysR) return sysR;
    } else {
      const sysPy = _detectSystemPythonLocal();
      if (sysPy) return sysPy;
    }
  }

  return null;
}

// ============================================================
// A-009 single source of truth for backend ports.
//
// All port fallback values used to be scattered across:
//   server/server.js:130            (R_SERVER_PORT || 3003)
//   server/config.js:23             (R_SERVER_PORT || '3003')
//   src/preload.js:67-68                   (R_SERVER_PORT || 3001；PY_SERVER_PORT 随 BLOCK-30 摘除)
//   src/backend-health.js:13-16            (4 separate defaults)
//
// These four sites all encode the same fact — the localhost port for
// a given backend role — but with three different defaults (3001 vs
// 3003 vs 3005). When the Electron main process is running,
// setupDesktopEnv() sets R_SERVER_PORT（BLOCK-30 起 py-server/gateway 已摘除，
// BLOCK-51 P3 起 plumber 已摘除）on process.env before any of these modules reads
// it, so the fallback is unreachable. When the petri-server / py-server
// is launched as a standalone child process (without Electron's main),
// env-coordinator is *not* running and the fallback kicks in.
//
// Centralising the fallback here lets the four readers stay
// behaviour-identical (PHASE 1.2 invariant: 100% backward compatible)
// while collapsing 4 files × 5 default values into one place. The
// defaults match what each file used to ship:
//   r       → 3001  (matches preload.js / backend-health.js historical default)
//   python  → 3004  (matches preload.js / backend-health.js historical default)
//
// 3003 was the legacy petri-server default (server.js / config.js); the
// Electron main process always overwrites R_SERVER_PORT before these
// readers execute, so the historical 3003 was never reachable in dev
// Electron. The new canonical default is 3001, which matches what
// preload.js + backend-health.js already shipped. server.js + config.js
// also fall through to 3001 now — behaviour-equivalent for the
// standalone-child-process path because Electron was never involved.
//
// Note: setupDesktopEnv() below still owns the *authoritative* env write
// (process.env.R_SERVER_PORT = String(backendPorts.r)). getBackendPort()
// is read-only and never mutates process.env. Callers that need the
// resolved value should call getBackendPort() instead of reading
// process.env directly. ============================================================
function getBackendPort(role, fallback) {
  if (role === 'r') {
    if (process.env.R_SERVER_PORT) return parseInt(process.env.R_SERVER_PORT, 10);
    return fallback != null ? fallback : 3001;
  }
  throw new Error(`getBackendPort: unknown role ${JSON.stringify(role)}`);
}

function getBackendPorts() {
  return {
    r: getBackendPort('r'),
  };
}

/**
 * 计算注入给子进程（petri-server）的 PETRI_TRUSTED_DESKTOP_ORIGINS 白名单。
 *
 * 这个集合是后端的 CORS / untrusted-origin 判据（消费方：
 * libs/libcore/local-request-boundary.js）。CORS 按精确 origin 匹配，
 * 因此渲染页面实际所在 origin 必须逐字命中，否则后端返回的 200 会被浏览器
 * 按同源策略丢弃 —— 渲染进程只看到 `TypeError: Failed to fetch`，而上游
 * 代码往往把这个失败吞成"资源不存在"，最终给用户一个与真实原因无关的错误屏。
 *
 * 必须把 dev URL 的 localhost / 127.0.0.1 两个变体都写入：
 *   - dev 模式 backendPorts.renderer 恒为 null（见 _backend-ports.js：dev 不起
 *     :3002 渲染服务器，页面由 Vite dev server 提供），所以 dev 白名单只能由
 *     rendererDevUrl 推导，没有第二条补录路径；
 *   - Vite 监听地址随配置漂移（vite.config.ts 显式 host:'127.0.0.1' 时页面就
 *     可能落在 127.0.0.1:<port>），只写 localhost 变体会让 127.0.0.1 页面静默
 *     失联（2026-09-12 BLOCK-84 P2 实机抓真：页面跑在 127.0.0.1:3000，
 *     后端只信 localhost:3000 → 商店页显示「项目不存在或无权访问」）。
 *
 * @param {{existing?: string, isDev?: boolean, rendererDevUrl?: string, rendererPort?: number|null}} input
 * @returns {Set<string>}
 */
function computeTrustedRendererOrigins({ existing, isDev, rendererDevUrl, rendererPort } = {}) {
  // L1-3（蓝图 L-52）：env 注入源（existing）与 dev URL 一律过回环谓词——
  // 能写启动 env 不再等价于「把任意外部 origin 加进三道门」。
  const isLoopback = getIsLoopbackHttpOrigin();
  const trusted = new Set(
    String(existing || "")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value && isLoopback(value)),
  );
  if (isDev) {
    try {
      const devOrigin = new URL(rendererDevUrl);
      if (isLoopback(devOrigin.origin)) trusted.add(devOrigin.origin);
      const port = devOrigin.port || (devOrigin.protocol === 'https:' ? '443' : '80');
      for (const host of ['localhost', '127.0.0.1']) {
        trusted.add(`http://${host}:${port}`);
      }
    } catch { /* fail-soft: 受信 origin 探测尽力而为 */ }
  }
  if (rendererPort) {
    trusted.add(`http://localhost:${rendererPort}`);
    trusted.add(`http://127.0.0.1:${rendererPort}`);
  }
  return trusted;
}

// BLOCK-457 P3 — 本实例数据根单源（attach 身份判据）。setupDesktopEnv 与
// main.js 的 selectBackendPorts 探活共用同一表达式，防两处漂移。
function resolveLocalDataDir(appLike) {
  return (
    process.env.PETRI_LOCAL_DATA_DIR ||
    path.join(appLike.getPath("documents"), resolveLocalDirName(appLike))
  );
}

// 本地内核协议配置（默认云端执行后端）：<PETRI_LOCAL_DATA_DIR>/kernel-protocol.env（0600，gitignore 外）。
// 只接受 PETRI_KERNEL_* / KERNEL_PROTOCOL_* 键；已有环境变量优先，不覆盖显式注入。
function loadKernelProtocolEnvFile(userDataDir) {
  const file = path.join(userDataDir, "kernel-protocol.env");
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^(PETRI_KERNEL_[A-Z0-9_]+|KERNEL_PROTOCOL_[A-Z0-9_]+)$/.test(key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (Reflect.get(process.env, key) !== undefined && Reflect.get(process.env, key) !== "") continue;
    Reflect.set(process.env, key, value);
  }
}

function setupDesktopEnv(backendPorts) {
  process.env.PETRI_DESKTOP = "1";
  // RESULT-CORE-ORGANIZE 抽仓：shared-backend 真源在独立仓，其宿主路径假设（resources/skills、
  // host/petri-server/R、governance-packs、主仓 version）改由宿主根注入；开发=主仓根，打包=resources。
  process.env.PETRI_HOST_ROOT = getProjectRootLocal();
  process.env.PETRI_SITE_DIR = resolveResource("build");

  // 用户数据目录（先确定，resolveRuntime 要用）
  const userDataDir = resolveLocalDataDir(app);
  process.env.PETRI_LOCAL_DATA_DIR = userDataDir;
  loadKernelProtocolEnvFile(userDataDir);
  process.env.PETRI_LOCAL_RESULTS_DIR = path.join(userDataDir, "results");
  process.env.PETRI_LOCAL_UPLOADS_DIR = path.join(userDataDir, "uploads");
  process.env.PETRI_TEMP_DIR = path.join(userDataDir, "tmp");
  process.env.PETRI_PY_TEMP_DIR = path.join(userDataDir, "tmp", "py");
  process.env.PETRI_DB_PATH = path.join(userDataDir, "petri.db");

  // 确保目录存在
  for (const dir of [
    userDataDir,
    process.env.PETRI_LOCAL_RESULTS_DIR,
    process.env.PETRI_LOCAL_UPLOADS_DIR,
    process.env.PETRI_TEMP_DIR,
    process.env.PETRI_PY_TEMP_DIR,
    path.join(userDataDir, "plugins"),
    path.join(userDataDir, "runtimes"),
    path.join(userDataDir, "logs"),
  ]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch { /* fail-soft: 数据目录预建尽力而为 */ }
  }

  // R/Python Runtime 解析（三级优先）
  // BLOCK-86 P2 — 领域感知：只有已装领域包契约声明运行时，缺失才提示「去商店装」；
  // 无包时纯通用态根本无运行时消费者（backend-proc-manager 无 R 照常启动），
  // 提示降到中性 debug，不再制造「缺了东西」的心理暗示。
  const packRequiresRuntimes = (() => {
    try {
      const packRegistry = _requireCore("domain/pack-registry");
      return packRegistry
        .readInstalledPacks(userDataDir)
        .some((p) => Array.isArray(p.requiresRuntimes) && p.requiresRuntimes.length > 0);
    } catch {
      return false;
    }
  })();
  const rHome = resolveRuntimeLocal("r", userDataDir);
  if (rHome) {
    process.env.PETRI_R_HOME = rHome;
    logger.info("[desktop] R runtime", { rHome });
  } else if (packRequiresRuntimes) {
    logger.warn(
      '[desktop] R runtime not installed — install "R 运行时" from plugin store',
    );
  } else {
    logger.info("[desktop] R runtime not present (no installed domain pack requires it)");
  }

  const pyHome = resolveRuntimeLocal("python", userDataDir);
  if (pyHome) {
    process.env.PETRI_PY_HOME = pyHome;
    logger.info("[desktop] Python runtime", { pyHome });
  } else if (packRequiresRuntimes) {
    logger.warn(
      '[desktop] Python runtime not installed — install "Python 运行时" from plugin store',
    );
  } else {
    logger.info("[desktop] Python runtime not present (no installed domain pack requires it)");
  }

  process.env.R_SERVER_PORT = String(backendPorts.r);
  process.env.R_SERVER_URL = `http://127.0.0.1:${backendPorts.r}`;
  if (backendPorts.renderer) {
    process.env.PETRI_RENDERER_PORT = String(backendPorts.renderer);
    process.env.PETRI_RENDERER_ORIGIN = `http://localhost:${backendPorts.renderer}`;
  }
  const trustedRendererOrigins = computeTrustedRendererOrigins({
    existing: process.env.PETRI_TRUSTED_DESKTOP_ORIGINS,
    isDev: isDevModeLocal(),
    rendererDevUrl,
    rendererPort: backendPorts.renderer,
  });
  process.env.PETRI_TRUSTED_DESKTOP_ORIGINS = [...trustedRendererOrigins].join(",");
  // Child servers run in separate Node processes and cannot see Electron's
  // in-memory plugin registry. Give them the exact packaged/dev built-in root
  process.env.PETRI_BUILT_IN_PLUGINS_DIR = getBuiltInPluginsDir({
    isPackaged: !isDevModeLocal(),
    projectRoot: getProjectRootLocal(),
    resourcesPath: process.resourcesPath,
  });
}

module.exports = {
  setupDesktopEnv,
  getBackendPort,
  getBackendPorts,
  computeTrustedRendererOrigins,
  isLoopbackHttpOrigin,
  resolveLocalDataDir,
};
