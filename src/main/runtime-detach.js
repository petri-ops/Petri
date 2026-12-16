// ============================================================
// RUNTIME-HOTSWAP P6 — 壳更新时的 server detach 状态与 attach 判定（纯模块）。
//
// 目的：壳（DMG/exe）更新退出时不排水杀 petri-server，让它继续持有在途 run；
// 新壳启动时按 runtime-state.json + 现有 BLOCK-457 身份探活（dataDir 同源）
// 决定 attach 还是重新 spawn。evaluateAttach 提供版本矩阵判据（壳版本 ≥
// 槽声明的 minShellVersion 才允许直接 attach）。
// ============================================================

const fs = require("fs");
const path = require("path");
const slots = require("./runtime-slots.js");

function runtimeStatePath(storeRoot) {
  return path.join(storeRoot, "runtime-state.json");
}

function writeRuntimeState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, file);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

function readRuntimeState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!state || typeof state !== "object" || Array.isArray(state)) return null;
    return state;
  } catch {
    return null;
  }
}

/**
 * attach 判定：状态在场 + 进程存活 + dataDir 同源 + 壳版本满足 minShellVersion。
 * @returns {{attach: boolean, reason: string}}
 */
function evaluateAttach({ state, ownDataDir, pidAlive, shellVersion, minShellVersion } = {}) {
  if (!state) return { attach: false, reason: "state_missing" };
  if (pidAlive !== true) return { attach: false, reason: "pid_dead" };
  if (!ownDataDir || !state.dataDir || state.dataDir !== ownDataDir) {
    return { attach: false, reason: "data_dir_mismatch" };
  }
  const minShell = minShellVersion || state.minShellVersion;
  if (minShell && slots.isValidVersion(shellVersion) && slots.isValidVersion(minShell)) {
    if (slots.compareSemver(shellVersion, minShell) < 0) {
      return { attach: false, reason: "shell_too_old" };
    }
  }
  return { attach: true, reason: "ok" };
}

module.exports = { runtimeStatePath, writeRuntimeState, readRuntimeState, evaluateAttach };
