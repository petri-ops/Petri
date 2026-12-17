// ============================================================
// SELF-EVOLVE-RUNTIME S3 — 自进化闭环编排（纯编排，依赖注入）。
//
// 闭环：信号（incident/lesson/command）→ 隔离构建（S1 builder）→ 静态/迁移校验
//      → probe → 隔离端口健康检查 → 灰度切换 → 观察窗 → 保留或自动回滚+隔离
//      → 每步审计 evidence 落盘。
// 本模块不直接 spawn/发 HTTP/读写槽：全部经 deps 注入，便于测试与复用。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const slots = require("./runtime-slots.js");
const { checkDualPortMigrations, findFreePort } = require("./runtime-dual-port.js");

function safeReadManifest(slotDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(slotDir, "runtime.manifest.json"), "utf8"));
  } catch {
    return null;
  }
}

function createSelfEvolveOrchestrator({
  storeRoot,
  shellVersion,
  evidenceDir = null,
  deps = {},
  now = () => new Date().toISOString(),
  clock = () => Date.now(),
} = {}) {
  if (typeof storeRoot !== "string" || !storeRoot) throw new TypeError("storeRoot is required");
  const state = { running: false, lastRun: null, history: [] };
  const maxHistory = 20;

  const emit = (type, extra = {}) => {
    if (typeof deps.notify === "function") {
      try {
        deps.notify({ type, at: now(), mode: "self-evolve", ...extra });
      } catch {
        /* 通知失败不阻断闭环 */
      }
    }
  };

  function resolveEvidenceDir() {
    return evidenceDir || path.join(storeRoot, "evolution", "evidence");
  }

  function writeEvidenceRecord(record) {
    const dir = resolveEvidenceDir();
    const safeVersion = String(record.version || "unknown").replace(/[^0-9A-Za-z._-]/g, "_");
    const file = path.join(dir, `${record.id}-${safeVersion}.json`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(record, null, 2), "utf8");
      return { ok: true, path: file };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  }

  function makeId() {
    return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  }

  async function run(candidate = {}) {
    if (state.running) return { ok: false, code: "evolution_in_progress" };
    const version = candidate.version;
    if (!slots.isValidVersion(version)) return { ok: false, code: "version_invalid" };
    state.running = true;
    const startedMs = clock();
    const record = {
      schemaVersion: 1,
      kind: "petri-self-evolve-evidence",
      id: makeId(),
      version,
      shellVersion,
      signal: candidate.signal || { type: "command", reason: candidate.reason || "manual" },
      reason: candidate.reason || "manual",
      startedAt: now(),
      steps: [],
      ok: false,
      code: null,
    };
    let port = null;
    const step = async (name, fn) => {
      const t0 = clock();
      let outcome;
      try {
        outcome = await fn();
      } catch (e) {
        outcome = { ok: false, error: e && e.message ? e.message : String(e) };
      }
      record.steps.push({
        name,
        ok: !!(outcome && outcome.ok),
        durationMs: clock() - t0,
        ...(outcome && outcome.error ? { error: outcome.error } : {}),
      });
      return outcome;
    };
    const finish = (result) => {
      record.ok = !!result.ok;
      record.code = result.code || null;
      record.durationMs = clock() - startedMs;
      record.finishedAt = now();
      const written = writeEvidenceRecord(record);
      record.evidencePath = written.ok ? written.path : null;
      if (!written.ok) record.evidenceError = written.error;
      state.lastRun = { ...result, version, evidencePath: record.evidencePath, at: now() };
      state.history.push({ version, ok: !!result.ok, code: result.code || null, at: now() });
      if (state.history.length > maxHistory) state.history.splice(0, state.history.length - maxHistory);
      emit("evolution_finished", { version, ok: !!result.ok, code: result.code || null, evidencePath: record.evidencePath });
      return { ...result, evidencePath: record.evidencePath };
    };

    try {
      // 1) 隔离构建：不触碰活动槽指针（stageSlot 只落 staging→slots/<version>）
      const build = await step("build", async () => {
        if (typeof deps.buildSlot !== "function") return { ok: false, error: "build_slot_unavailable" };
        const built = await deps.buildSlot({
          version,
          runtimeRoot: storeRoot,
          sourceRoot: candidate.sourceRoot || null,
          commit: candidate.commit || null,
        });
        if (!built || !built.ok) {
          const detail = built && (built.error || (Array.isArray(built.errors) ? built.errors.join(",") : null));
          return { ok: false, error: detail || "build_failed" };
        }
        return { ok: true, slotDir: built.slotDir, digest: built.digest };
      });
      if (!build.ok) return finish({ ok: false, code: "build_failed", error: build.error });
      const slotDir = build.slotDir;
      record.digest = build.digest || null;
      const manifest = safeReadManifest(slotDir);

      // 2) 静态 + 迁移 expand-only 校验（对比当前活动槽）
      const migration = await step("migrations", async () => {
        const current = slots.resolveActiveSlot(storeRoot);
        if (!current.ok) return { ok: true, skipped: "no_active_slot" };
        const checked = checkDualPortMigrations({ fromSlotDir: current.slotDir, toSlotDir: slotDir });
        return checked.ok ? { ok: true } : { ok: false, error: checked.errors.join(",") };
      });
      if (!migration.ok) {
        slots.quarantineSlot(storeRoot, version, "migration_not_expand_only");
        return finish({ ok: false, code: "migration_not_expand_only", error: migration.error });
      }

      // 3) candidate probe（候选槽自检，fail-closed）
      const probe = await step("probe", async () => {
        if (typeof deps.probeSlot !== "function") return { ok: true };
        const probed = await deps.probeSlot(slotDir, manifest);
        return probed && probed.ok ? { ok: true } : { ok: false, error: (probed && probed.error) || "probe_failed" };
      });
      if (!probe.ok) {
        slots.quarantineSlot(storeRoot, version, "probe_failed");
        return finish({ ok: false, code: "probe_failed", error: probe.error });
      }

      // 4) 隔离端口健康检查：真实拉起候选进程并等待 /api/health
      const health = await step("health", async () => {
        if (typeof deps.startCandidate !== "function" || typeof deps.waitHealthyOn !== "function") {
          return { ok: true, skipped: "no_candidate_runner" };
        }
        port = typeof deps.allocatePort === "function" ? await deps.allocatePort() : await findFreePort();
        const started = await deps.startCandidate({ slotDir, port, manifest });
        if (!started || started.ok === false) return { ok: false, error: (started && started.error) || "candidate_spawn_failed" };
        const timeoutMs = Number.isFinite(candidate.healthTimeoutMs) ? candidate.healthTimeoutMs : 20000;
        const healthy = await deps.waitHealthyOn({ port, timeoutMs });
        return healthy ? { ok: true, port } : { ok: false, error: "candidate_unhealthy", port };
      });
      if (port && typeof deps.stopCandidate === "function") {
        try {
          await deps.stopCandidate(port);
        } catch {
          /* 候选清理 best-effort */
        }
      }
      if (!health.ok) {
        slots.quarantineSlot(storeRoot, version, "health_check_failed");
        return finish({ ok: false, code: "health_failed", error: health.error });
      }

      // 5) 可选门禁（定向测试等外部校验器）
      if (typeof deps.runGates === "function") {
        const gates = await step("gates", async () => {
          const res = await deps.runGates({ version, slotDir, manifest, candidate });
          return res && res.ok ? { ok: true } : { ok: false, error: (res && res.error) || "gates_failed" };
        });
        if (!gates.ok) {
          slots.quarantineSlot(storeRoot, version, "gates_failed");
          return finish({ ok: false, code: "gates_failed", error: gates.error });
        }
      }

      // 6) 灰度切换（默认走双端口零排队；无切换器时视为仅验证模式）
      let switched = { ok: true, skipped: "no_switcher" };
      if (typeof deps.switchCandidate === "function") {
        switched = await step("switch", async () => {
          const res = await deps.switchCandidate(version, {
            mode: candidate.mode || "dual-port",
            reason: record.reason,
            drainTimeoutMs: candidate.drainTimeoutMs,
          });
          return res && res.ok ? { ok: true, ...res } : { ok: false, error: (res && res.code) || "switch_failed" };
        });
        if (!switched.ok) {
          slots.quarantineSlot(storeRoot, version, "switch_failed");
          return finish({ ok: false, code: "switch_failed", error: switched.error });
        }
      }

      // 7) 观察窗：健康/错误率/任务失败率不达标 → 自动回滚 + 隔离候选
      let observed = { ok: true, skipped: "no_observer" };
      if (typeof deps.observe === "function" && switched.ok && !switched.skipped) {
        observed = await step("observe", async () => {
          const res = await deps.observe({
            version,
            durationMs: Number.isFinite(candidate.observationMs) ? candidate.observationMs : 0,
            intervalMs: Number.isFinite(candidate.observeIntervalMs) ? candidate.observeIntervalMs : 200,
          });
          return res && res.ok ? { ok: true, samples: res.samples } : { ok: false, error: (res && res.error) || "canary_unhealthy" };
        });
        if (!observed.ok) {
          let rolledBack = false;
          if (typeof deps.rollback === "function") {
            const rb = await step("rollback", async () => {
              const res = await deps.rollback({ reason: "canary_failed", version });
              return res && res.ok ? { ok: true } : { ok: false, error: (res && res.code) || "rollback_failed" };
            });
            rolledBack = rb.ok;
          }
          slots.quarantineSlot(storeRoot, version, "canary_failed");
          return finish({ ok: false, code: "canary_failed", rolledBack, error: observed.error });
        }
      }

      emit("evolution_switched", { version });
      return finish({ ok: true, version, digest: record.digest, switched: !switched.skipped });
    } finally {
      state.running = false;
    }
  }

  function status() {
    return {
      ok: true,
      running: state.running,
      lastRun: state.lastRun,
      history: state.history.slice(-10),
      evidenceDir: resolveEvidenceDir(),
    };
  }

  return { run, status };
}

module.exports = { createSelfEvolveOrchestrator };
