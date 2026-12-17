// ============================================================
// SELF-EVOLVE-RUNTIME S2 — 双端口零排队切换（原 RUNTIME-HOTSWAP P3b）。
//
// 与 idle 边界切换（runtime-slot-controller）的差异：
//   - 不要求旧进程空闲：候选槽在备用端口拉起并健康检查，旧进程继续服务既有会话；
//   - 指针切换 + activePort 切到新端口后，新会话立即进新进程（旧窗口保持旧端口）；
//   - 旧主端口按在途计数等待空闲（或 drainTimeoutMs 上限）后排水退役；
//   - 切换前校验迁移 expand-only：禁止改写已应用迁移/新增破坏性迁移。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");
const slots = require("./runtime-slots.js");
const { evaluateCompatibility } = require("./runtime-slot-controller.js");
const trust = require("./runtime-trust.js");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DESTRUCTIVE_SQL = /\b(DROP\s+TABLE|DROP\s+COLUMN|ALTER\s+TABLE\s+\w+\s+RENAME|RENAME\s+TO|DELETE\s+FROM|TRUNCATE)\b/i;

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      const port = typeof address === "object" && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function listMigrations(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
  } catch {
    return [];
  }
}

/** 双端口切换迁移门禁：已应用迁移不可改写/删除；新增迁移只允许 expand-only（无破坏性语句/contract-phase）。 */
function checkDualPortMigrations({ fromSlotDir, toSlotDir } = {}) {
  if (!fromSlotDir || !toSlotDir) return { ok: false, errors: ["slot_dir_required"] };
  const fromDir = path.join(fromSlotDir, "src", "migrations");
  const toDir = path.join(toSlotDir, "src", "migrations");
  const fromFiles = listMigrations(fromDir);
  const toFiles = listMigrations(toDir);
  const errors = [];
  for (const name of fromFiles) {
    const target = path.join(toDir, name);
    if (!fs.existsSync(target)) {
      errors.push(`migration_removed:${name}`);
      continue;
    }
    if (sha256File(path.join(fromDir, name)) !== sha256File(target)) {
      errors.push(`migration_rewritten:${name}`);
    }
  }
  for (const name of toFiles) {
    if (fromFiles.includes(name)) continue;
    let sql = "";
    try {
      sql = fs.readFileSync(path.join(toDir, name), "utf8");
    } catch {
      errors.push(`migration_unreadable:${name}`);
      continue;
    }
    if (DESTRUCTIVE_SQL.test(sql) || /--\s*contract-phase:/i.test(sql)) {
      errors.push(`migration_not_expand_only:${name}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function readManifest(slotDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(slotDir, "runtime.manifest.json"), "utf8"));
  } catch {
    return null;
  }
}

function createDualPortSwitcher({
  storeRoot,
  shellVersion,
  ipcContractVersion,
  protocolSchemaSha256,
  deps = {},
  now = () => new Date().toISOString(),
} = {}) {
  if (typeof storeRoot !== "string" || !storeRoot) throw new TypeError("storeRoot is required");
  const state = { switching: false, lastSwitch: null, lastError: null };

  const emit = (type, extra = {}) => {
    if (typeof deps.notify === "function") {
      try {
        deps.notify({ type, at: now(), mode: "dual-port", ...extra });
      } catch {
        /* 通知失败不阻断编排 */
      }
    }
  };
  const fail = (code, extra = {}) => {
    state.lastError = { code, at: now(), ...extra };
    return { ok: false, code, ...extra };
  };

  async function retireOld({ port, drainTimeoutMs, pollIntervalMs }) {
    if (!port || typeof deps.drainOldPrimary !== "function") return { drained: false, timedOut: false };
    const deadline = Date.now() + drainTimeoutMs;
    let timedOut = false;
    if (typeof deps.getActiveWorkOn === "function") {
      for (;;) {
        let total = 0;
        try {
          const work = await deps.getActiveWorkOn(port);
          total = Number(work && work.total) || 0;
        } catch {
          break; // 端点不可达 → 视为已空闲，直接排水
        }
        if (total === 0) break;
        if (Date.now() >= deadline) {
          timedOut = true;
          break;
        }
        await sleep(pollIntervalMs);
      }
    }
    await deps.drainOldPrimary(port);
    return { drained: true, timedOut };
  }

  async function switchDual(version, options = {}) {
    if (state.switching) return { ok: false, code: "switch_in_progress" };
    state.switching = true;
    const healthTimeoutMs = Number.isFinite(options.healthTimeoutMs) ? options.healthTimeoutMs : 30000;
    const drainTimeoutMs = Number.isFinite(options.drainTimeoutMs) ? options.drainTimeoutMs : 120000;
    const pollIntervalMs = Number.isFinite(options.pollIntervalMs) ? options.pollIntervalMs : 200;
    try {
      const target = slots.listSlots(storeRoot).find((s) => s.version === version);
      if (!target) return fail("slot_not_found", { version });
      if (!target.verified) return fail("slot_not_verified", { version });
      const current = slots.resolveActiveSlot(storeRoot);
      if (current.ok && current.version === version) return { ok: true, noop: true, version };
      const slotDir = path.join(slots.runtimePaths(storeRoot).slots, version);
      const manifest = readManifest(slotDir);
      if (deps.trustStore) {
        const sig = trust.verifyManifestSignature({ manifest, trustStore: deps.trustStore });
        if (!sig.ok) return fail("signature_invalid", { version, errors: sig.errors });
      }
      const compat = evaluateCompatibility({ manifest, shellVersion, ipcContractVersion, protocolSchemaSha256 });
      if (!compat.ok) return fail("incompatible", { errors: compat.errors });
      if (current.ok) {
        const migrationCheck = checkDualPortMigrations({ fromSlotDir: current.slotDir, toSlotDir: slotDir });
        if (!migrationCheck.ok) return fail("migration_not_expand_only", { errors: migrationCheck.errors });
      }

      emit("probing", { version });
      const probe = typeof deps.probeSlot === "function" ? await deps.probeSlot(slotDir, manifest) : { ok: true };
      if (!probe || !probe.ok) {
        slots.quarantineSlot(storeRoot, version, "probe_failed");
        emit("probe_failed", { version, error: probe && probe.error });
        return fail("probe_failed", { version, error: probe && probe.error });
      }

      if (current.ok && typeof deps.snapshot === "function") {
        const snap = await deps.snapshot({ fromVersion: current.version, toVersion: version });
        if (!snap || snap.ok === false) return fail("snapshot_failed", { error: snap && snap.error });
      }

      const candidatePort = options.candidatePort || (typeof deps.allocatePort === "function" ? await deps.allocatePort() : null);
      if (!candidatePort) return fail("candidate_port_unavailable");
      const oldPort = typeof deps.getActivePort === "function" ? deps.getActivePort() : null;
      emit("activating_dual", { version, candidatePort, oldPort });
      let healthy = false;
      try {
        await deps.spawnCandidate({ slotDir, port: candidatePort, manifest });
        healthy = await deps.waitHealthyOn({ port: candidatePort, timeoutMs: healthTimeoutMs });
      } catch (e) {
        state.lastError = { code: "spawn_failed", detail: e && e.message };
      }
      if (!healthy) {
        try {
          if (typeof deps.drainCandidate === "function") await deps.drainCandidate(candidatePort);
        } catch {
          /* 候选清理 best-effort */
        }
        slots.quarantineSlot(storeRoot, version, "health_check_failed");
        emit("rolled_back", { version, pointerUnchanged: true });
        return fail("health_failed", { version, candidatePort, rolledBack: false, pointerUnchanged: true });
      }

      const activated = slots.activateSlot(storeRoot, version, { digest: target.digest });
      if (!activated.ok) {
        try {
          if (typeof deps.drainCandidate === "function") await deps.drainCandidate(candidatePort);
        } catch {
          /* best-effort */
        }
        return fail("activate_failed", { errors: activated.errors });
      }
      if (typeof deps.setActivePort === "function") deps.setActivePort(candidatePort);
      const previous = current.ok ? current.version : null;
      emit("dual_active", { version, previous, fromPort: oldPort, toPort: candidatePort });
      emit("switched", { version, previous, dualPort: true, fromPort: oldPort, toPort: candidatePort });

      let oldDrained = false;
      let oldDrainTimedOut = false;
      if (oldPort && typeof deps.drainOldPrimary === "function") {
        const retired = await retireOld({ port: oldPort, drainTimeoutMs, pollIntervalMs });
        oldDrained = retired.drained;
        oldDrainTimedOut = retired.timedOut;
        emit("old_drained", { port: oldPort, drained: oldDrained, timedOut: oldDrainTimedOut });
      }
      state.lastSwitch = {
        version,
        previous,
        at: now(),
        reason: options.reason || "manual",
        mode: "dual-port",
        fromPort: oldPort,
        toPort: candidatePort,
        oldDrained,
        oldDrainTimedOut,
      };
      state.lastError = null;
      return { ok: true, version, previous, fromPort: oldPort, toPort: candidatePort, oldDrained, oldDrainTimedOut };
    } finally {
      state.switching = false;
    }
  }

  function status() {
    return {
      ok: true,
      mode: "dual-port",
      switching: state.switching,
      lastSwitch: state.lastSwitch,
      lastError: state.lastError,
      activePort: typeof deps.getActivePort === "function" ? deps.getActivePort() : null,
    };
  }

  return { switchDual, status };
}

module.exports = { createDualPortSwitcher, checkDualPortMigrations, findFreePort };
