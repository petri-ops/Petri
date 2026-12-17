// ============================================================
// Backend process manager — central registry for the backend
// child process (petri-server；BLOCK-30 P1 起 py-server 已摘除，
// BLOCK-51 P3 起 plumber 空壳已清理——R 为 tools-executor 单轨)
// plus its log streams and supervisor.
//
// Extracted from src/main.js by BLOCK-9.1 PHASE 4.
// Original location: src/main.js ~lines 96-139 (log streams),
// ~lines 320-428 (startGateway / startRServer；gateway 部分随 BLOCK-30 P2 摘除), ~lines 430-613
// (startPyServer / stopPyServer +
//  idle timer helpers + rServerSupervisor).
//
// Design rationale:
//   - The backend procs are module-level `let ChildProc`
//     variables in main.js that are shared across:
//       * startup functions (startRServer / ...)
//       * setupRuntimeIpc / setupTerminalIpc / setupDiagnosticIpc
//         (IPC handlers that read procs for status snapshots)
//       * before-quit / app lifecycle hooks
//   - Centralizing them in backend-proc-manager.js means IPC
//     modules import them via `getProcs()` or accept them as
//     parameters from main.js's setup* call sites.
//   - The log stream registry (_logStreams) is similarly shared
//     between startup hooks and setupDiagnosticIpc, so it lives
//     here too (worker report recommendation §5.3 option B).
//
// Exports:
//   - module-level start/stop functions (consumed by main.js
//     at boot, and by tests)
//   - getProcs() — returns a snapshot { rServerProc }
//     for IPC snapshot handlers
//   - getLogDir() / flushLogs() / readLogTail() — for
//     setupDiagnosticIpc / setupTerminalIpc
//
// The backend proc remains a mutable `let` variable here so
// the .on("exit") handlers can null it out as before. IPC
// handlers that need a snapshot call getProcs() at handler
// invocation time.
// ============================================================

const fs = require("fs");
const path = require("path");
const { resolveLocalDirName } = require("./brand");
const { spawn } = require("child_process");
const { app } = require("electron");
const { createOwnedBackendSupervisor } = require("../owned-backend-supervisor");

// ── Path resolution（L5-1/L-38：resolveCore / NODE_BIN 统一单源 core-utils）──
// L5-1：NODE_BIN 单源，平台分支不再在 proc manager 内镜像（与 main.js 共用一份）。
const { resolveCore, NODE_BIN } = require("./core-utils");

// ── Log streams registry (mirror of main.js:94-139) ───────────
const _logStreams = {};

function getLogDir() {
  const dir = process.env.PETRI_LOCAL_DATA_DIR
    ? path.join(process.env.PETRI_LOCAL_DATA_DIR, "logs")
    : path.join(app.getPath("documents"), resolveLocalDirName(app), "logs");
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {}
  return dir;
}

function _createLogStream(name) {
  // 重启会再次走到这里：先关掉上一代 stream，避免同名流反复覆盖导致 FD 泄漏。
  const previous = _logStreams[name];
  if (previous && typeof previous.end === "function") {
    try {
      previous.end();
    } catch { /* 尽力收尾：上一代流的 end() 失败不得阻断新流创建（下一行无条件新建并覆盖登记） */ }
  }
  const dir = getLogDir();
  const file = path.join(dir, `${name}.log`);
  const stream = fs.createWriteStream(file, { flags: "a" });
  _logStreams[name] = stream;
  stream.write(`\n=== ${new Date().toISOString()} — session start ===\n`);
  return stream;
}

function _writeLog(name, text) {
  const stream = _logStreams[name];
  if (stream) {
    try {
      stream.write(text + "\n");
    } catch {}
  }
}

// W8-17 — 真 flush：WriteStream 的内部缓冲先 drain，再对 fd 做 fsync。
// 调用方 src/ipc/diagnostic.js 的 diagnostic:export 是 async，可 await。
async function flushLogs() {
  const fs = require('fs');
  for (const s of Object.values(_logStreams)) {
    try {
      if (s.writableLength > 0) await new Promise((resolve) => s.once('drain', resolve));
      if (Number.isInteger(s.fd) && s.fd >= 0) fs.fsyncSync(s.fd);
    } catch { /* flush 失败不阻断诊断导出（best-effort 留痕） */ }
  }
}

function readLogTail(filePath, maxLines = 120) {
  try {
    if (!fs.existsSync(filePath)) return "";
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);
    return lines
      .slice(Math.max(0, lines.length - maxLines))
      .join("\n")
      .trim();
  } catch {
    return "";
  }
}

// ── Backend procs (1 child process; BLOCK-30 P1 removed py-server,
//    BLOCK-51 P3 removed plumber shell) ──
// Mutable let variables — the .on("exit") handlers null them
// out, same behavior as before.
let rServerProc = null;
// 最近一次由 supervisor 拉起的后端端口：双端口切换会改写 process.env.R_SERVER_PORT
// 指向候选端口，排水/关停必须仍打到 supervisor 实际持有的那个进程端口。
let rServerSpawnPort = null;

function getProcs() {
  return { rServerProc };
}

// BLOCK-100 P1 — 测试实例 attach 模式：后端进程由主 dev 栈持有，本实例不 spawn。
// 登记 attached 桩（backend-health.isProcAlive = !!proc && !proc.killed → 视为
// 存活），使 backend:status 走真实 HTTP health 探测，而非因缺子进程误报
// 「本地分析服务未运行，正在重启…」。桩无 exit 事件 → 不会触发 supervisor 重启。
function markBackendAttached(port) {
  rServerProc = { attached: true, killed: false, exitCode: null };
  console.log(`[desktop] test instance: backend attached at :${port} (no local spawn)`);
}

// ── startRServer (with supervisor) ─────────────────────────────
const rServerSupervisor = createOwnedBackendSupervisor({
  name: "petri-server",
  // W5-12（repair-roadmap-2026-12-07）关停排水：shutdown 先调后端排水端点
  //（checkpoint+close 再自退，Windows 上不再被 TerminateProcess 硬杀跳过收尾），
  // drainTimeoutMs 后仍存活才回退 kill。端点缺席（旧版后端）→ drain 失败即走 kill。
  // 无 Origin 的变更动词必须携带本机随机 token（bootstrap L1-3 契约，header 契约值）。
  drainFn: async () => {
    const port = rServerSpawnPort || Number(process.env.R_SERVER_PORT) || 3001;
    const headers = {};
    if (process.env.PETRI_LOCAL_REQUEST_TOKEN) {
      headers["x-petri-local-request-token"] = process.env.PETRI_LOCAL_REQUEST_TOKEN;
    }
    await fetch(`http://127.0.0.1:${port}/api/_internal/shutdown`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(2000),
    });
  },
  drainTimeoutMs: 4000,
  // BLOCK-457 P2 — 77 = port-guard 的 PORT_IN_USE_EXIT_CODE（host/server/
  // port-guard.js 契约值；不在 src 引 core——R5 主进程禁引后端，以数字+注释对账，
  // test/block457-bind-first.test.mjs C1 双向钉住该值）。
  noRetryExitCodes: [77],
  spawnProcess: () => {
    const rServerPath = resolveCore("server", "server.js");
    // L1-3（蓝图 L-52）：每 boot 随机本机请求 token——无 Origin 的变更动词请求必须携带
    // （curl/脚本类本地调用方经 <dataDir>/local-request-token 0600 文件读取；浏览器请求
    // 走回环 origin 门，不需要它）。
    if (!process.env.PETRI_LOCAL_REQUEST_TOKEN) {
      process.env.PETRI_LOCAL_REQUEST_TOKEN = require("crypto").randomBytes(32).toString("hex");
    }
    // W7-09 — safeStorage 托管 AES key：主进程解出后仅在本子进程 env 注入，
    // 明文不落盘（blob 由 OS 凭据保护）；不可用时空洞降级、backend 走原文件。
    const keyBridge = require(resolveCore("shared-backend", "keychain-crypto-bridge.js"));
    const wrappedKeyHex = keyBridge.loadOrCreateWrappedKeyHex();
    if (wrappedKeyHex) process.env[keyBridge.ENV_KEY_NAME] = wrappedKeyHex;
    rServerSpawnPort = Number(process.env.R_SERVER_PORT) || 3001;
    const child = spawn(NODE_BIN, [rServerPath], {
      // BLOCK-16 PHASE 3: 把 Electron userData 路径显式注入给 petri-server subprocess，
      // 让 system-prompt 能读 working-tree-review/rejects/（30 天 TTL 拒绝清单）。
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        PETRI_USER_DATA_DIR: app.getPath("userData"),
        // BLOCK-520 P1 OB-002：后端进程带主进程 trace 会话 rid，诊断包可把后端
        // 日志与同批 IPC 时间轴关联（rid 为观测元数据，不改变任何后端行为）。
        PETRI_TRACE_RID: require(resolveCore("shared-backend", "ipc-trace.js")).newRid(),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    _createLogStream("petri-server");
    child.stdout.on("data", (d) => {
      const text = d.toString().trim();
      if (text) {
        console.log(`[petri-server] ${text}`);
        _writeLog("petri-server", `[petri-server] ${text}`);
      }
    });
    child.stderr.on("data", (d) => {
      const text = d.toString().trim();
      if (text) {
        console.error(`[petri-server] ${text}`);
        _writeLog("petri-server", `[petri-server:ERR] ${text}`);
      }
    });
    return child;
  },
  onProcessChange: (child) => {
    rServerProc = child;
  },
  log: console.log,
  warn: console.warn,
});

function startRServer(reason = "boot") {
  // BLOCK-66 P1 — R 硬门摘除：petri-server 是纯 Node 进程，不依赖 R；
  // R 缺失照常启动，R 类插件执行时由 tools-executor runtime preflight
  // 诚实失败 + 商店指引（详见 docs/block-66-runtime-decouple-plan.md）。
  // 函数名 startRServer 为历史遗留（plumber/py-server 时代），保留以减 diff。
  if (!process.env.PETRI_R_HOME) {
    console.log(
      "[desktop] petri-server starting without R runtime — R analysis features unavailable until installed",
    );
  }

  const rServerPath = resolveCore("server", "server.js");
  if (!fs.existsSync(rServerPath)) {
    console.error("[desktop] petri-server not found:", rServerPath);
    return { ok: false, error: "petri-server script not found" };
  }

  const result = rServerSupervisor.start(reason);

  if (result.ok && !result.alreadyRunning) {
    console.log(
      `[desktop] petri-server spawned (pid=${result.pid}) on :${process.env.R_SERVER_PORT} — reason=${reason}`,
    );
  }
  return result;
}

// ── startPyServer / stopPyServer ───────────────────────────────
// BLOCK-30 P1: removed with the py-server HTTP service. Python tool
// execution runs inside petri-server via the shared-backend executor
// registry (spawn 内嵌 python)，无需独立 Python 后端进程。
//
// ── startPlumber / stopPlumber ─────────────────────────────────
// BLOCK-51 P3: removed with the plumber shell. replot.R 从未存在于
// git 历史，plumber 进程从未启动；R 实际单轨 = tools-executor 每任务
// 独立 Rscript 子进程。交互式重绘已由 Result Studio 版本化编辑取代。

module.exports = {
  // procs / logs
  getProcs,
  markBackendAttached,
  getLogDir,
  flushLogs,
  readLogTail,
  // lifecycle
  startRServer,
  // supervisor (for before-quit shutdown in main.js)
  rServerSupervisor,
};
