// ============================================================
// RUNTIME-HOTSWAP P3 — 蓝绿槽切换编排器（纯编排，依赖注入）。
//
// 状态机：idle → probing → (snapshot) → draining → activating → active
//         任一失败 → rolled_back / quarantined
// 策略 v1 = idle 边界切换（docs/runtime-hotswap-plan-2026-12-16.md §3.4）：
//   - 有在途工作（getActiveWork().total > 0）且未 force → 返回 busy，不切；
//   - 先 probe（候选槽启动自检）→ snapshot（可选，P4）→ drain 旧进程 →
//     指针原子切换 → spawn 新槽 → 等健康；
//   - 新槽不健康 → 指针回退 + 重启旧槽 + 候选槽隔离（自动回滚一次）。
//
// 本模块不直接 spawn 进程 / 不发 HTTP：这些由 main 侧 bridge 注入，便于测试。
// ============================================================

const fs = require("fs");
const path = require("path");
const slots = require("./runtime-slots.js");

const PROBE_MARKER = "__PETRI_RUNTIME_PROBE__";

/**
 * 兼容性判定：壳版本 / IPC 契约版本 / protocol schema 必须匹配。
 * @returns {{ok: boolean, errors: string[]}}
 */
function evaluateCompatibility({ manifest, shellVersion, ipcContractVersion, protocolSchemaSha256 }) {
  const errors = [];
  if (!manifest) return { ok: false, errors: ["manifest_missing"] };
  if (!slots.isValidVersion(shellVersion)) errors.push("shell_version_invalid");
  else if (!slots.isValidVersion(manifest.minShellVersion)) errors.push("min_shell_version_invalid");
  else if (slots.compareSemver(shellVersion, manifest.minShellVersion) < 0) {
    errors.push(`shell_too_old: ${shellVersion} < ${manifest.minShellVersion}`);
  }
  if (manifest.ipcContractVersion !== ipcContractVersion) {
    errors.push(`ipc_contract_mismatch: slot ${manifest.ipcContractVersion} !== shell ${ipcContractVersion}`);
  }
  if (protocolSchemaSha256 && manifest.protocolSchemaSha256 !== protocolSchemaSha256) {
    errors.push("protocol_schema_mismatch");
  }
  return { ok: errors.length === 0, errors };
}

/** 解析 probe 子进程 stdout 的标记行。 */
function parseProbeOutput(stdout) {
  const text = typeof stdout === "string" ? stdout : "";
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${PROBE_MARKER} `));
  if (!line) return { ok: false, error: "probe_marker_missing" };
  try {
    const payload = JSON.parse(line.slice(PROBE_MARKER.length + 1));
    return payload && typeof payload === "object" ? payload : { ok: false, error: "probe_payload_invalid" };
  } catch (e) {
    return { ok: false, error: "probe_payload_invalid", detail: e && e.message };
  }
}

function createSlotController({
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
        deps.notify({ type, at: now(), ...extra });
      } catch {
        /* 通知失败不阻断编排 */
      }
    }
  };

  const fail = (code, extra = {}) => {
    state.lastError = { code, at: now(), ...extra };
    return { ok: false, code, ...extra };
  };

  async function status() {
    const current = slots.readCurrent(storeRoot);
    const active = slots.resolveActiveSlot(storeRoot);
    return {
      ok: true,
      storeRoot,
      shellVersion,
      ipcContractVersion,
      current,
      activeSlot: active.ok ? { version: active.version, digest: active.digest } : null,
      slots: slots.listSlots(storeRoot),
      switching: state.switching,
      lastSwitch: state.lastSwitch,
      lastError: state.lastError,
    };
  }

  async function readManifestOf(slotDir) {
    try {
      return JSON.parse(fs.readFileSync(path.join(slotDir, "runtime.manifest.json"), "utf8"));
    } catch {
      return null;
    }
  }

  async function switchTo(version, options = {}) {
    if (state.switching) return { ok: false, code: "switch_in_progress" };
    state.switching = true;
    const healthTimeoutMs = Number.isFinite(options.healthTimeoutMs) ? options.healthTimeoutMs : 20000;
    try {
      const target = slots.listSlots(storeRoot).find((s) => s.version === version);
      if (!target) return fail("slot_not_found", { version });
      if (!target.verified) return fail("slot_not_verified", { version });
      const current = slots.resolveActiveSlot(storeRoot);
      if (current.ok && current.version === version) return { ok: true, noop: true, version };

      const slotDir = path.join(slots.runtimePaths(storeRoot).slots, version);
      const manifest = await readManifestOf(slotDir);
      const compat = evaluateCompatibility({ manifest, shellVersion, ipcContractVersion, protocolSchemaSha256 });
      if (!compat.ok) return fail("incompatible", { errors: compat.errors });

      // 在途工作判定只在已有活动槽时进行（首次接管：无旧槽可切，直接探测/切换）
      if (current.ok && !options.force && typeof deps.getActiveWork === "function") {
        let work = null;
        try {
          work = await deps.getActiveWork();
        } catch (e) {
          return fail("active_work_probe_failed", { error: e && e.message });
        }
        if (work && Number(work.total) > 0) {
          return { ok: false, code: "busy", activeWork: work, version };
        }
      }

      emit("probing", { version });
      const probe = typeof deps.probeSlot === "function" ? await deps.probeSlot(slotDir, manifest) : { ok: true };
      if (!probe || !probe.ok) {
        slots.quarantineSlot(storeRoot, version, "probe_failed");
        emit("probe_failed", { version, error: probe && probe.error });
        return fail("probe_failed", { version, error: probe && probe.error });
      }

      if (typeof deps.snapshot === "function") {
        const snap = await deps.snapshot({ fromVersion: current.ok ? current.version : null, toVersion: version });
        if (!snap || snap.ok === false) return fail("snapshot_failed", { error: snap && snap.error });
      }

      emit("draining", { version });
      if (typeof deps.drainActive === "function") await deps.drainActive();

      const activated = slots.activateSlot(storeRoot, version, { digest: target.digest });
      if (!activated.ok) return fail("activate_failed", { errors: activated.errors });

      emit("activating", { version });
      let healthy = false;
      try {
        await deps.spawnSlot(slotDir, manifest);
        healthy = await deps.waitHealthy({ timeoutMs: healthTimeoutMs });
      } catch (e) {
        state.lastError = { code: "spawn_failed", detail: e && e.message };
      }

      if (!healthy) {
        emit("rolling_back", { version });
        const rolled = slots.rollbackPointer(storeRoot);
        let restored = false;
        if (rolled.ok) {
          try {
            if (typeof deps.drainActive === "function") await deps.drainActive();
            const prevSlotDir = path.join(slots.runtimePaths(storeRoot).slots, rolled.pointer.version);
            await deps.spawnSlot(prevSlotDir, await readManifestOf(prevSlotDir));
            restored = await deps.waitHealthy({ timeoutMs: healthTimeoutMs });
          } catch {
            restored = false;
          }
        }
        slots.quarantineSlot(storeRoot, version, "health_check_failed");
        emit("rolled_back", { version, restored });
        return fail("health_failed", { version, rolledBack: rolled.ok, restored });
      }

      const previous = current.ok ? current.version : null;
      state.lastSwitch = { version, previous, at: now(), reason: options.reason || "manual" };
      state.lastError = null;
      emit("switched", { version, previous });
      return { ok: true, version, previous };
    } finally {
      state.switching = false;
    }
  }

  async function rollback(options = {}) {
    if (state.switching) return { ok: false, code: "switch_in_progress" };
    state.switching = true;
    const healthTimeoutMs = Number.isFinite(options.healthTimeoutMs) ? options.healthTimeoutMs : 20000;
    try {
      const current = slots.readCurrent(storeRoot);
      if (!current) return fail("pointer_missing");
      if (!current.previous) return fail("no_previous");
      emit("rolling_back", { version: current.previous });
      if (typeof deps.drainActive === "function") await deps.drainActive();
      if (options.restoreSnapshot) {
        if (typeof deps.restoreSnapshot !== "function") return fail("restore_unavailable");
        const snapPath = path.join(slots.runtimePaths(storeRoot).snapshots, `${current.previous}-to-${current.version}.db`);
        const restored = await deps.restoreSnapshot(snapPath);
        if (!restored || restored.ok === false) {
          return fail("restore_failed", { error: restored && restored.error });
        }
      }
      const rolled = slots.rollbackPointer(storeRoot);
      if (!rolled.ok) return fail("rollback_failed", { errors: rolled.errors });
      const prevSlotDir = path.join(slots.runtimePaths(storeRoot).slots, rolled.pointer.version);
      let healthy = false;
      try {
        await deps.spawnSlot(prevSlotDir, await readManifestOf(prevSlotDir));
        healthy = await deps.waitHealthy({ timeoutMs: healthTimeoutMs });
      } catch (e) {
        state.lastError = { code: "spawn_failed", detail: e && e.message };
      }
      if (!healthy) {
        emit("failed", { code: "rollback_health_failed", version: rolled.pointer.version });
        return fail("rollback_health_failed", { version: rolled.pointer.version });
      }
      emit("rolled_back", { version: rolled.pointer.version, restored: true });
      return { ok: true, version: rolled.pointer.version, rolledBackFrom: rolled.pointer.rolledBackFrom };
    } finally {
      state.switching = false;
    }
  }

  return { status, switchTo, rollback, evaluateCompatibility, parseProbeOutput };
}

module.exports = {
  evaluateCompatibility,
  parseProbeOutput,
  createSlotController,
};
