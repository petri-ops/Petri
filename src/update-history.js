"use strict";

// 更新包历史与回滚：只认「下载时已通过清单 SHA-512 校验并落盘」的安装包；
// 回滚打开前再次校验摘要与路径边界，旧包缺失/被篡改即拒绝并提示，不静默打开。

const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { pipeline } = require("stream/promises");

const HISTORY_FILE = ".petri-update-history.json";
const MAX_ENTRIES = 10;

function historyPath(downloadsDir) {
  return path.join(downloadsDir, HISTORY_FILE);
}

function emptyState() {
  return { schemaVersion: 1, entries: [] };
}

function readHistory(downloadsDir) {
  try {
    const raw = fs.readFileSync(historyPath(downloadsDir), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries)) return emptyState();
    return { schemaVersion: 1, entries: parsed.entries };
  } catch {
    // 历史缺失/损坏按空历史处理（回滚入口隐藏，不阻塞更新主流程）
    return emptyState();
  }
}

function writeHistory(downloadsDir, state) {
  fs.mkdirSync(downloadsDir, { recursive: true });
  const target = historyPath(downloadsDir);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, target);
}

function normalizeEntry(entry, downloadsDir) {
  if (!entry || typeof entry !== "object") return null;
  const version = String(entry.version || "").trim();
  const rawPath = String(entry.path || "").trim();
  const digest = String(entry.sha512 || "").trim();
  const size = Number(entry.size);
  if (!version || !rawPath || !digest || !Number.isFinite(size) || size < 0) return null;
  const resolved = path.resolve(rawPath);
  const root = path.resolve(downloadsDir);
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  if (!/\.(dmg|exe)$/i.test(path.basename(resolved))) return null;
  return {
    version,
    path: resolved,
    sha512: digest,
    size,
    arch: typeof entry.arch === "string" ? entry.arch : "",
    downloadedAt: typeof entry.downloadedAt === "string" ? entry.downloadedAt : new Date(0).toISOString(),
  };
}

function recordVerifiedDownload(downloadsDir, entry) {
  const normalized = normalizeEntry(entry, downloadsDir);
  if (!normalized) return null;
  const state = readHistory(downloadsDir);
  const kept = state.entries
    .map((item) => normalizeEntry(item, downloadsDir))
    .filter(Boolean)
    .filter((item) => !(item.version === normalized.version && item.path === normalized.path));
  kept.push(normalized);
  kept.sort((a, b) => Date.parse(b.downloadedAt) - Date.parse(a.downloadedAt));
  writeHistory(downloadsDir, { schemaVersion: 1, entries: kept.slice(0, MAX_ENTRIES) });
  return normalized;
}

function rollbackCandidate(downloadsDir, currentVersion, compareVersions) {
  const state = readHistory(downloadsDir);
  const candidates = state.entries
    .map((item) => normalizeEntry(item, downloadsDir))
    .filter(Boolean)
    .filter((item) => compareVersions(item.version, currentVersion) < 0)
    .filter((item) => fs.existsSync(item.path))
    .sort((a, b) => (
      compareVersions(b.version, a.version)
      || Date.parse(b.downloadedAt) - Date.parse(a.downloadedAt)
    ));
  return candidates.length ? candidates[0] : null;
}

function rollbackInfo(downloadsDir, currentVersion, compareVersions) {
  const candidate = rollbackCandidate(downloadsDir, currentVersion, compareVersions);
  if (!candidate) return { available: false };
  return {
    available: true,
    version: candidate.version,
    path: candidate.path,
    downloadedAt: candidate.downloadedAt,
  };
}

function dropEntry(downloadsDir, targetPath) {
  const state = readHistory(downloadsDir);
  const entries = state.entries
    .map((item) => normalizeEntry(item, downloadsDir))
    .filter((item) => item && item.path !== targetPath);
  writeHistory(downloadsDir, { schemaVersion: 1, entries });
}

async function rollbackToPrevious({ downloadsDir, currentVersion, compareVersions, openPath }) {
  const candidate = rollbackCandidate(downloadsDir, currentVersion, compareVersions);
  if (!candidate) return { ok: false, error: "没有可回滚的已验证旧版安装包" };
  const hash = createHash("sha512");
  try {
    await pipeline(fs.createReadStream(candidate.path), hash);
  } catch {
    // 旧包读取失败（被移动/权限）→ 从历史移除并如实报错
    dropEntry(downloadsDir, candidate.path);
    return { ok: false, error: "旧版安装包读取失败，已从回滚历史移除" };
  }
  if (hash.digest("base64") !== candidate.sha512) {
    dropEntry(downloadsDir, candidate.path);
    return { ok: false, error: "旧版安装包校验失败，已拒绝打开" };
  }
  const error = await openPath(candidate.path);
  if (error) return { ok: false, error: String(error) };
  return { ok: true, version: candidate.version, path: candidate.path };
}

module.exports = {
  historyPath,
  readHistory,
  recordVerifiedDownload,
  rollbackCandidate,
  rollbackInfo,
  rollbackToPrevious,
};
