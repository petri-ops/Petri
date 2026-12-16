"use strict";

const DEFAULT_RESTART_DELAYS_MS = Object.freeze([
  500,
  1_000,
  2_000,
  5_000,
  10_000,
  30_000,
]);

function createOwnedBackendSupervisor({
  name,
  spawnProcess,
  onProcessChange = () => {},
  log = () => {},
  warn = () => {},
  schedule = setTimeout,
  cancel = clearTimeout,
  restartDelaysMs = DEFAULT_RESTART_DELAYS_MS,
  stableAfterMs = 30_000,
  // BLOCK-457 P2 — 不可重试退出码：绑定类永久失败（port-guard exit 77）重试也是
  // 同样结果，重试链只会产出 30s 噪音循环（实机 749 次 boot）。命中名单 → 不排程
  // 重启，单行诚实日志。未传名单时行为逐字不变（旧调用方零漂移）。
  noRetryExitCodes,
  // W5-11（repair-roadmap-2026-12-07）— 崩溃循环熔断：退避封顶后此前无限重启。
  // 时间窗（默认 120s）内崩溃次数超阈值（默认 5）即熔断：停止排程重启、error 留痕
  // 并触发 onCrashLoop 通知回调；stableAfterMs 稳定期清空窗口（恢复自动重启）。
  crashWindowMs = 120_000,
  maxCrashesInWindow = 5,
  onCrashLoop = null,
  // W5-12（repair-roadmap-2026-12-07）— 关停排水：shutdown 先调 drainFn（后端排水
  // 端点做 checkpoint+close 再自退），drainTimeoutMs 后仍存活才回退 kill——
  // Windows 上 child.kill() 即 TerminateProcess，收尾（WAL checkpoint）会被跳过。
  drainFn = null,
  drainTimeoutMs = 4000,
}) {
  if (!name || typeof spawnProcess !== "function") {
    throw new TypeError("name and spawnProcess are required");
  }
  const noRetrySet = new Set(noRetryExitCodes ?? []);

  let processHandle = null;
  let restartTimer = null;
  let stableTimer = null;
  let restartAttempt = 0;
  let shuttingDown = false;
  // W5-11 熔断状态：崩溃时间戳窗口 + 熔断开启标志。
  let crashTimes = [];
  let circuitOpen = false;

  const clearTimer = (timer) => {
    if (timer !== null) cancel(timer);
    return null;
  };

  const publishProcess = (nextProcess) => {
    processHandle = nextProcess;
    onProcessChange(nextProcess);
  };

  const restartDelay = () => {
    const index = Math.min(restartAttempt, restartDelaysMs.length - 1);
    return restartDelaysMs[index];
  };

  const scheduleRestart = (detail) => {
    if (shuttingDown || restartTimer !== null) return;
    const now = Date.now();
    // W5-11：滚动窗口计数崩溃；超阈值即熔断（不再排程重启）。
    crashTimes = crashTimes.filter((t) => now - t < crashWindowMs);
    crashTimes.push(now);
    if (crashTimes.length > maxCrashesInWindow) {
      circuitOpen = true;
      restartAttempt += 1;
      const message =
        `[desktop] ${name} crash loop detected: ${crashTimes.length} exits within ` +
        `${crashWindowMs}ms — circuit breaker OPEN, no further auto-restart. ` +
        `Last exit: ${detail}. Restart the app (or fix the underlying failure) to clear.`;
      warn(message);
      if (typeof onCrashLoop === "function") {
        try { onCrashLoop({ name, crashes: crashTimes.length, windowMs: crashWindowMs, lastDetail: detail }); } catch { /* 通知失败不阻断熔断 */ }
      }
      return;
    }
    const delayMs = restartDelay();
    restartAttempt += 1;
    warn(`[desktop] ${name} stopped unexpectedly (${detail}); restarting in ${delayMs}ms`);
    restartTimer = schedule(() => {
      restartTimer = null;
      start("unexpected-exit");
    }, delayMs);
  };

  function start(reason = "boot") {
    if (shuttingDown) return { ok: false, error: "supervisor_shutting_down" };
    if (processHandle && !processHandle.killed) {
      return { ok: true, alreadyRunning: true, pid: processHandle.pid };
    }

    let child;
    try {
      child = spawnProcess(reason);
      if (!child || typeof child.once !== "function") {
        throw new TypeError("spawnProcess must return a ChildProcess-like object");
      }
    } catch (error) {
      scheduleRestart(`spawn error: ${error.message}`);
      return { ok: false, error: error.message };
    }

    publishProcess(child);
    let stopped = false;
    const handleStopped = (detail) => {
      if (stopped) return;
      stopped = true;
      stableTimer = clearTimer(stableTimer);
      if (processHandle === child) publishProcess(null);
      log(`[desktop] ${name} exited: ${detail}`);
      scheduleRestart(detail);
    };
    child.once("exit", (code, signal) => {
      // BLOCK-457 P2 — 不可重试退出码：单行诚实日志后直接收桩（publishProcess(null)
      // 照旧，进程句柄不悬挂），绝不 scheduleRestart。
      if (typeof code === "number" && noRetrySet.has(code)) {
        stopped = true;
        stableTimer = clearTimer(stableTimer);
        if (processHandle === child) publishProcess(null);
        warn(
          `[desktop] ${name} exited with code=${code} (no-retry exit code) — won't restart; ` +
            `likely a permanent condition (e.g. port already in use by another instance)`,
        );
        return;
      }
      handleStopped(`code=${code ?? "null"}, signal=${signal || "none"}`);
    });
    child.once("error", (error) => {
      handleStopped(`error=${error.message}`);
    });

    stableTimer = clearTimer(stableTimer);
    stableTimer = schedule(() => {
      stableTimer = null;
      if (processHandle === child && !child.killed) {
        restartAttempt = 0;
        // W5-11：稳定期（30s 存活）同时清空崩溃窗口；若曾熔断则自动恢复排程能力。
        crashTimes = [];
        if (circuitOpen) {
          circuitOpen = false;
          log(`[desktop] ${name} stable for ${stableAfterMs}ms — crash-loop circuit reset, auto-restart re-enabled`);
        }
      }
    }, stableAfterMs);

    return { ok: true, pid: child.pid };
  }

  function shutdown(reason = "shutdown") {
    shuttingDown = true;
    restartTimer = clearTimer(restartTimer);
    stableTimer = clearTimer(stableTimer);
    const child = processHandle;
    if (typeof drainFn === "function" && child && !child.killed) {
      // W5-12：排水优先——drainFn（POST 排水端点）触发后端自行收敛退出；
      // drainTimeoutMs 后仍存活才回退硬杀（端点缺席/超时也兜底）。
      warn(`[desktop] ${name} draining before stop (${reason})`);
      Promise.resolve()
        .then(() => drainFn())
        .catch(() => {});
      schedule(() => {
        const still = processHandle;
        if (still && !still.killed) {
          try {
            still.kill();
          } catch (error) {
            warn(`[desktop] ${name} stop failed (${reason}): ${error.message}`);
          }
        }
      }, drainTimeoutMs);
      return;
    }
    if (child && !child.killed) {
      try {
        child.kill();
      } catch (error) {
        warn(`[desktop] ${name} stop failed (${reason}): ${error.message}`);
      }
    }
  }

  // RUNTIME-HOTSWAP P3 — 排水关停后允许同一 supervisor 重新接管新进程（槽切换）：
  // 清掉 shuttingDown 与崩溃窗口状态，随后 start() 以新 spawnProcess 结果启动。
  function resume() {
    shuttingDown = false;
    restartAttempt = 0;
    crashTimes = [];
    circuitOpen = false;
    restartTimer = clearTimer(restartTimer);
    stableTimer = clearTimer(stableTimer);
  }

  return {
    start,
    shutdown,
    resume,
    getProcess: () => processHandle,
    getState: () => ({
      restartAttempt,
      restartScheduled: restartTimer !== null,
      shuttingDown,
      // W5-11：熔断面进 supervisor 快照（harness-a5 supervisorHealthShape 可观测）。
      circuitOpen,
      crashesInWindow: crashTimes.length,
    }),
  };
}

module.exports = {
  createOwnedBackendSupervisor,
};
