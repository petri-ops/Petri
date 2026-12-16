// ============================================================
// RUNTIME-HOTSWAP P4 — 切换前 SQLite 快照的校验与恢复（纯文件操作）。
// 快照由运行中的后端经 /api/_internal/snapshot 在线 backup 产出；
// 回滚到 contract 前版本时：停旧进程 → restoreSnapshotFile → 起旧槽。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SQLITE_HEADER = "SQLite format 3\u0000";

function snapshotPathFor(storeRoot, fromVersion, toVersion) {
  return path.join(storeRoot, "snapshots", `${fromVersion || "none"}-to-${toVersion}.db`);
}

/** 校验快照文件：存在、非空、SQLite 文件头；返回大小与 sha256。 */
function verifySnapshotFile(snapshotPath) {
  if (typeof snapshotPath !== "string" || !snapshotPath) return { ok: false, error: "snapshot_path_required" };
  let stat;
  try {
    stat = fs.statSync(snapshotPath);
  } catch {
    return { ok: false, error: "snapshot_missing" };
  }
  if (!stat.isFile() || stat.size < SQLITE_HEADER.length) return { ok: false, error: "snapshot_empty" };
  const content = fs.readFileSync(snapshotPath);
  if (content.subarray(0, SQLITE_HEADER.length).toString("latin1") !== SQLITE_HEADER) {
    return { ok: false, error: "snapshot_not_sqlite" };
  }
  return {
    ok: true,
    bytes: stat.size,
    sha256: crypto.createHash("sha256").update(content).digest("hex"),
  };
}

/**
 * 用快照覆盖目标库（调用方必须先停掉后端进程）。
 * 清理 -wal/-shm 侧车；先复制到临时文件再同目录 rename（原子替换）。
 */
function restoreSnapshotFile({ snapshotPath, dbPath } = {}) {
  if (typeof dbPath !== "string" || !dbPath) return { ok: false, error: "db_path_required" };
  const check = verifySnapshotFile(snapshotPath);
  if (!check.ok) return check;
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const tmp = `${dbPath}.restore-${process.pid}-${Date.now()}.tmp`;
    fs.copyFileSync(snapshotPath, tmp);
    for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
      try {
        fs.rmSync(sidecar, { force: true });
      } catch {
        /* 侧车不存在 */
      }
    }
    fs.renameSync(tmp, dbPath);
    return { ok: true, dbPath, bytes: check.bytes, sha256: check.sha256 };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

module.exports = { snapshotPathFor, verifySnapshotFile, restoreSnapshotFile };
