// ============================================================
// RUNTIME-HOTSWAP P3 — 真实后端桥接（probe 子进程 / 槽进程 spawn / 排水 /
// 健康等待 / 在途计数 / 快照）。供 runtime-hotswap-wiring 注入控制器；
// 纯 Node 内建，不 require electron（可单测）。
// ============================================================

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { parseProbeOutput } = require("./runtime-slot-controller.js");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 候选槽 probe：执行 `<slotDir>/host/server/runtime-probe.js`，解析标记行 JSON。 */
function createProbeRunner({ nodeBin, spawnImpl = spawn, timeoutMs = 15000, env = process.env } = {}) {
  if (!nodeBin) throw new TypeError("createProbeRunner: nodeBin is required");
  return function probeSlot(slotDir) {
    return new Promise((resolve) => {
      const script = path.join(slotDir, "host", "server", "runtime-probe.js");
      if (!fs.existsSync(script)) {
        resolve({ ok: false, error: "probe_script_missing" });
        return;
      }
      let settled = false;
      let timer = null;
      let child;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        try {
          if (child && typeof child.kill === "function") child.kill();
        } catch {
          /* 已退出 */
        }
        resolve(result);
      };
      try {
        child = spawnImpl(nodeBin, [script], {
          env: { ...env, ELECTRON_RUN_AS_NODE: "1", PETRI_RUNTIME_ROOT: slotDir },
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (e) {
        resolve({ ok: false, error: "probe_spawn_error", detail: e && e.message });
        return;
      }
      let stdout = "";
      let stderr = "";
      timer = setTimeout(() => finish({ ok: false, error: "probe_timeout" }), timeoutMs);
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      child.on("error", (e) => finish({ ok: false, error: "probe_spawn_error", detail: e && e.message }));
      child.on("exit", (code) => {
        const parsed = parseProbeOutput(stdout);
        if (code === 0 && parsed.ok) {
          finish({ ok: true, packages: parsed.packages, protocolVersion: parsed.protocolVersion });
          return;
        }
        finish({
          ok: false,
          error: parsed.error || "probe_failed",
          detail: parsed.detail || stderr.slice(-500),
          code,
        });
      });
    });
  };
}

/**
 * 后端桥：supervisor（排水/重启）+ 本地 HTTP（health / activity / snapshot）。
 * @param {object} opts
 * @param {object} opts.supervisor   owned-backend-supervisor 实例（需含 shutdown/resume/getProcess）
 * @param {function} opts.startRServer  backend-proc-manager.startRServer
 * @param {number} opts.port         后端端口
 * @param {string} opts.storeRoot    运行时槽根（snapshots 落此处）
 */
function createBackendBridge({
  supervisor,
  startRServer,
  port,
  storeRoot,
  token = null,
  fetchImpl = fetch,
  env = process.env,
  pollIntervalMs = 100,
  drainWaitMs = 8000,
  nodeBin = process.execPath,
  spawnImpl = spawn,
} = {}) {
  if (!supervisor || typeof startRServer !== "function") {
    throw new TypeError("createBackendBridge: supervisor and startRServer are required");
  }
  let activePort = port;
  const dualChildren = new Map();
  const baseUrl = (p = activePort) => `http://127.0.0.1:${p}`;
  const authHeaders = (extra = {}) =>
    token ? { ...extra, "x-petri-local-request-token": token } : extra;

  async function waitDown(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!supervisor.getProcess()) return true;
      await sleep(pollIntervalMs);
    }
    return !supervisor.getProcess();
  }

  async function shutdownHttp(targetPort) {
    try {
      await fetchImpl(`${baseUrl(targetPort)}/api/_internal/shutdown`, {
        method: "POST",
        headers: authHeaders(),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      /* 端点缺席/已退出：由后续 kill/wait 兜底 */
    }
  }

  async function waitHealthDown(targetPort, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const resp = await fetchImpl(`${baseUrl(targetPort)}/api/health`, { signal: AbortSignal.timeout(800) });
        if (!resp.ok) return true;
      } catch {
        return true;
      }
      await sleep(pollIntervalMs);
    }
    return false;
  }

  async function drainPort(targetPort = activePort, { viaSupervisor = false } = {}) {
    if (viaSupervisor) {
      supervisor.shutdown("runtime-switch");
      await waitDown(drainWaitMs);
      return;
    }
    await shutdownHttp(targetPort);
    const child = dualChildren.get(targetPort);
    if (child && !child.killed) {
      try {
        child.kill();
      } catch {
        /* 已退出 */
      }
    }
    dualChildren.delete(targetPort);
    await waitHealthDown(targetPort, drainWaitMs);
  }

  return {
    /**
     * 切到槽：默认走 supervisor 重新拉起（主端口）；options.dualPort + options.port
     * 时在备用端口直接拉起候选进程（旧进程继续服务，实现双端口零排队）。
     */
    async spawnSlot(slotDir, _manifest, options = {}) {
      env.PETRI_RUNTIME_ROOT = slotDir;
      if (options && options.dualPort && options.port) {
        const targetPort = Number(options.port);
        const serverPath = path.join(slotDir, "host", "server", "server.js");
        const childEnv = {
          ...env,
          ELECTRON_RUN_AS_NODE: "1",
          PETRI_RUNTIME_ROOT: slotDir,
          R_SERVER_PORT: String(targetPort),
        };
        if (token) childEnv.PETRI_LOCAL_REQUEST_TOKEN = token;
        const child = spawnImpl(nodeBin, [serverPath], { env: childEnv, stdio: ["ignore", "ignore", "ignore"] });
        dualChildren.set(targetPort, child);
        return { ok: true, pid: child.pid, port: targetPort };
      }
      env.R_SERVER_PORT = String(port);
      activePort = port;
      if (typeof supervisor.resume === "function") supervisor.resume();
      const result = startRServer("runtime-switch");
      if (result && result.ok === false) throw new Error(result.error || "spawn_failed");
      return result;
    },
    /** 排空当前活动进程：双端口候选直接关停；主端口走 supervisor 排水。 */
    async drainActive() {
      if (activePort !== port || dualChildren.has(activePort)) {
        await drainPort(activePort);
        return;
      }
      supervisor.shutdown("runtime-switch");
      await waitDown(drainWaitMs);
    },
    drainPort,
    /** 双端口切换后退役原主端口进程（supervisor 排水并置 shuttingDown 防自动重启）。 */
    async retirePrimary() {
      supervisor.shutdown("dual-port-retire");
      await waitDown(drainWaitMs);
      await waitHealthDown(port, 2000);
      return { ok: !supervisor.getProcess() };
    },
    /** 轮询 /api/health 直到就绪或超时（可指定 port）。 */
    async waitHealthy({ timeoutMs = 20000, port: targetPort } = {}) {
      const p = targetPort || activePort;
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          const resp = await fetchImpl(`${baseUrl(p)}/api/health`, { signal: AbortSignal.timeout(1500) });
          if (resp.ok) {
            const body = await resp.json().catch(() => null);
            const failures = body && Array.isArray(body.route_load_failures) ? body.route_load_failures : [];
            if (body && body.status === "ok" && body.db_ok === true && failures.length === 0 && body.readiness !== false) {
              return true;
            }
          }
        } catch {
          /* 尚未就绪 */
        }
        await sleep(pollIntervalMs);
      }
      return false;
    },
    /** 在途工作计数（idle 边界切换判据）：/api/_internal/activity（可指定 port）。 */
    async getActiveWork({ port: targetPort } = {}) {
      const p = targetPort || activePort;
      const resp = await fetchImpl(`${baseUrl(p)}/api/_internal/activity`, {
        headers: authHeaders(),
        signal: AbortSignal.timeout(3000),
      });
      if (!resp.ok) throw new Error(`activity_http_${resp.status}`);
      const body = await resp.json();
      if (!body || body.ok !== true) throw new Error("activity_unavailable");
      return { total: Number(body.total) || 0, counts: body.counts || {} };
    },
    /** 切换前快照：请求后端 SQLite 在线 backup 到 storeRoot/snapshots/（可指定 port）。 */
    async snapshot({ fromVersion, toVersion, port: targetPort } = {}) {
      const p = targetPort || activePort;
      const target = path.join(storeRoot, "snapshots", `${fromVersion || "none"}-to-${toVersion}.db`);
      const resp = await fetchImpl(`${baseUrl(p)}/api/_internal/snapshot`, {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetPath: target }),
        signal: AbortSignal.timeout(30000),
      });
      const body = await resp.json().catch(() => null);
      if (!resp.ok || !body || body.ok !== true) {
        return { ok: false, error: (body && body.error) || `snapshot_http_${resp.status}` };
      }
      return { ok: true, path: body.path, bytes: body.bytes };
    },
    setActivePort(nextPort) {
      activePort = Number(nextPort);
      env.R_SERVER_PORT = String(activePort);
    },
    getActivePort() {
      return activePort;
    },
    getActivePid() {
      const child = dualChildren.get(activePort);
      if (child && Number.isInteger(child.pid)) return child.pid;
      const proc = typeof supervisor.getProcess === "function" ? supervisor.getProcess() : null;
      return proc && Number.isInteger(proc.pid) ? proc.pid : null;
    },
    getDualPorts() {
      return [...dualChildren.keys()];
    },
    shutdownAll() {
      for (const [targetPort, child] of dualChildren.entries()) {
        try {
          if (child && typeof child.kill === "function" && !child.killed) child.kill();
        } catch {
          /* 已退出 */
        }
        dualChildren.delete(targetPort);
      }
    },
  };
}

module.exports = { createProbeRunner, createBackendBridge };
