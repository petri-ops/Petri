// ============================================================
// RUNTIME-HOTSWAP P1 — 运行时版本槽与清单校验（纯模块，仅 Node 内建）。
//
// 职责（规划见 docs/runtime-hotswap-plan-2026-12-16.md §3.1–3.3）：
//   - app 外版本槽布局（<runtimeRoot>/slots/<version>/、deps/、staging/、
//     snapshots/、quarantine/、current.json 指针）；
//   - runtime.manifest.json schema v1 校验（字段 + 路径安全 + 槽 digest）；
//   - 逐文件 sha256 校验、未声明文件拒绝、符号链接拒绝；
//   - 暂存安装（边复制边校验，通过后同卷 rename 入槽，幂等复用）；
//   - 指针原子切换（current.json 临时文件 + rename）、回滚、坏版本隔离；
//   - resolveActiveSlot fail-closed（未校验/摘要漂移/缺失一律返回不可用）。
//
// 边界：不 spawn 进程、不碰网络、不读 env；不做数据迁移/快照（P4）；
// 不删除任何槽（GC 留后续阶段）。调用方为 main 进程与测试。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const RUNTIME_MANIFEST_SCHEMA_VERSION = 1;
const RUNTIME_MANIFEST_KIND = "petri-runtime-manifest";
const RUNTIME_MANIFEST_FILENAME = "runtime.manifest.json";
const RUNTIME_VERIFIED_FILENAME = ".verified.json";
const RUNTIME_POINTER_FILENAME = "current.json";
const RUNTIME_SHARED_NODE_MODULES = "host/server/node_modules";

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/;

/** 运行时根目录下的标准子路径。 */
function runtimePaths(runtimeRoot) {
  if (typeof runtimeRoot !== "string" || !runtimeRoot.trim()) {
    throw new TypeError("runtimePaths: runtimeRoot must be a non-empty string");
  }
  const root = path.resolve(runtimeRoot);
  return {
    root,
    slots: path.join(root, "slots"),
    deps: path.join(root, "deps"),
    staging: path.join(root, "staging"),
    snapshots: path.join(root, "snapshots"),
    quarantine: path.join(root, "quarantine"),
    pointer: path.join(root, RUNTIME_POINTER_FILENAME),
  };
}

/** 槽内文件相对路径安全判据：拒绝绝对路径 / 反斜杠 / 盘符 / `.`/`..`/空段 / NUL。 */
function isSafeRelativePath(relPath) {
  if (typeof relPath !== "string" || !relPath || relPath.includes("\0")) return false;
  if (relPath.startsWith("/") || relPath.startsWith("\\") || /^[A-Za-z]:/.test(relPath)) return false;
  if (relPath.includes("\\")) return false;
  const segments = relPath.split("/");
  return segments.every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

function parseSemver(version) {
  if (typeof version !== "string" || !SEMVER_RE.test(version)) return null;
  const withoutBuild = version.split("+")[0];
  const dash = withoutBuild.indexOf("-");
  const core = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  const prerelease = dash === -1 ? null : withoutBuild.slice(dash + 1);
  const nums = core.split(".").map((n) => Number(n));
  return { nums, prerelease };
}

/** 比较两个 semver 版本（数字段逐位比较；预发布标识存在即小于同核心版本）。 */
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) throw new TypeError(`compareSemver: invalid version (${a}, ${b})`);
  const [a0, a1, a2] = pa.nums;
  const [b0, b1, b2] = pb.nums;
  if (a0 !== b0) return a0 < b0 ? -1 : 1;
  if (a1 !== b1) return a1 < b1 ? -1 : 1;
  if (a2 !== b2) return a2 < b2 ? -1 : 1;
  if (!pa.prerelease && !pb.prerelease) return 0;
  if (!pa.prerelease) return 1;
  if (!pb.prerelease) return -1;
  return pa.prerelease < pb.prerelease ? -1 : pa.prerelease > pb.prerelease ? 1 : 0;
}

function isValidVersion(version) {
  return parseSemver(version) !== null;
}

/** 槽内容摘要：按 path 排序的 `path\0sha256\0size\n` 串的 sha256。 */
function computeManifestDigest(manifest) {
  if (!manifest || !Array.isArray(manifest.files)) {
    throw new TypeError("computeManifestDigest: manifest.files must be an array");
  }
  const lines = manifest.files
    .map((f) => `${f && f.path}\u0000${f && f.sha256}\u0000${f && f.size}\n`)
    .sort();
  return crypto.createHash("sha256").update(lines.join(""), "utf8").digest("hex");
}

function err(code, detail) {
  return `${code}: ${detail}`;
}

/**
 * 校验 manifest 结构（不读磁盘）。返回 { ok, errors: string[] }。
 */
function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return { ok: false, errors: [err("manifest_not_object", "manifest must be a plain object")] };
  }
  if (manifest.schemaVersion !== RUNTIME_MANIFEST_SCHEMA_VERSION) {
    errors.push(err("schema_version_unsupported", `expected ${RUNTIME_MANIFEST_SCHEMA_VERSION}, got ${manifest.schemaVersion}`));
  }
  if (manifest.kind !== RUNTIME_MANIFEST_KIND) {
    errors.push(err("kind_invalid", `expected ${RUNTIME_MANIFEST_KIND}`));
  }
  if (!isValidVersion(manifest.runtimeVersion)) {
    errors.push(err("runtime_version_invalid", "runtimeVersion must be semver"));
  }
  if (typeof manifest.protocolSchemaSha256 !== "string" || !SHA256_RE.test(manifest.protocolSchemaSha256)) {
    errors.push(err("protocol_schema_sha_invalid", "protocolSchemaSha256 must be 64 hex chars"));
  }
  if (!isValidVersion(manifest.minShellVersion)) {
    errors.push(err("min_shell_version_invalid", "minShellVersion must be semver"));
  }
  if (!Number.isInteger(manifest.ipcContractVersion) || manifest.ipcContractVersion < 1) {
    errors.push(err("ipc_contract_version_invalid", "ipcContractVersion must be a positive integer"));
  }
  if (typeof manifest.depsDigest !== "string" || !SHA256_RE.test(manifest.depsDigest)) {
    errors.push(err("deps_digest_invalid", "depsDigest must be 64 hex chars"));
  }
  if (typeof manifest.channel !== "string" || !manifest.channel.trim()) {
    errors.push(err("channel_invalid", "channel must be a non-empty string"));
  }
  if (typeof manifest.commit !== "string" || !COMMIT_RE.test(manifest.commit)) {
    errors.push(err("commit_invalid", "commit must be 7-40 lowercase hex chars"));
  }
  if (typeof manifest.builtAt !== "string" || Number.isNaN(Date.parse(manifest.builtAt))) {
    errors.push(err("built_at_invalid", "builtAt must be an ISO date string"));
  }

  const entrypoints = manifest.entrypoints;
  if (!entrypoints || typeof entrypoints !== "object" || Array.isArray(entrypoints)) {
    errors.push(err("entrypoints_invalid", "entrypoints must be an object"));
  } else {
    const serverEntry = entrypoints.server;
    const frontendDist = entrypoints.frontendDist;
    const packagesDir = entrypoints.packagesDir;
    if (!isSafeRelativePath(serverEntry)) {
      errors.push(err("entrypoint_path_unsafe", "entrypoints.server must be a safe relative path"));
    }
    if (!isSafeRelativePath(frontendDist)) {
      errors.push(err("entrypoint_path_unsafe", "entrypoints.frontendDist must be a safe relative path"));
    }
    if (!isSafeRelativePath(packagesDir)) {
      errors.push(err("entrypoint_path_unsafe", "entrypoints.packagesDir must be a safe relative path"));
    }
  }

  const files = manifest.files;
  if (!Array.isArray(files) || files.length === 0) {
    errors.push(err("files_empty", "files must be a non-empty array"));
    return { ok: errors.length === 0, errors };
  }
  const seen = new Set();
  let index = 0;
  for (const file of files) {
    const label = `files[${index}]`;
    index += 1;
    if (!file || typeof file !== "object" || Array.isArray(file)) {
      errors.push(err("file_entry_invalid", `${label} must be an object`));
      continue;
    }
    if (!isSafeRelativePath(file.path)) {
      errors.push(err("file_path_unsafe", `${label}.path must be a safe relative path`));
    } else {
      const key = file.path.toLowerCase();
      if (seen.has(key)) {
        errors.push(err("file_path_duplicate", `duplicate file path: ${file.path}`));
      }
      seen.add(key);
      if (file.path === RUNTIME_MANIFEST_FILENAME || file.path === RUNTIME_VERIFIED_FILENAME) {
        errors.push(err("file_path_reserved", `reserved path listed in files: ${file.path}`));
      }
    }
    if (typeof file.sha256 !== "string" || !SHA256_RE.test(file.sha256)) {
      errors.push(err("file_sha_invalid", `${label}.sha256 must be 64 hex chars`));
    }
    if (!Number.isInteger(file.size) || file.size < 0) {
      errors.push(err("file_size_invalid", `${label}.size must be a non-negative integer`));
    }
  }

  if (entrypoints && typeof entrypoints === "object") {
    const paths = files.filter((f) => f && typeof f.path === "string").map((f) => f.path);
    const serverEntry = entrypoints.server;
    if (isSafeRelativePath(serverEntry) && !paths.includes(serverEntry)) {
      errors.push(err("entrypoint_not_listed", `entrypoints.server not in files: ${serverEntry}`));
    }
    const distDir = entrypoints.frontendDist;
    if (isSafeRelativePath(distDir)) {
      const prefix = `${distDir.replace(/\/+$/, "")}/`;
      if (!paths.some((p) => p.startsWith(prefix))) {
        errors.push(err("entrypoint_not_listed", `no files under entrypoints.frontendDist: ${distDir}`));
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

function sha256File(absPath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(absPath));
  return hash.digest("hex");
}

function walkFiles(dir, baseDir = dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(abs, baseDir, out);
    } else {
      out.push(path.relative(baseDir, abs).split(path.sep).join("/"));
    }
  }
  return out;
}

/**
 * 逐文件校验槽：存在 / 非符号链接 / 大小 / sha256；并拒绝未声明文件。
 * 允许的额外项：runtime.manifest.json、.verified.json、共享 node_modules 链接。
 */
function verifySlotFiles(slotDir, manifest) {
  const errors = [];
  const slotRoot = path.resolve(slotDir);
  const checked = [];
  const declared = new Set();
  const files = manifest && Array.isArray(manifest.files) ? manifest.files : [];
  for (const file of files) {
    if (!file || !isSafeRelativePath(file.path)) {
      errors.push(err("file_path_unsafe", `unsafe file path: ${file && file.path}`));
      continue;
    }
    declared.add(file.path);
    const abs = path.resolve(slotRoot, file.path);
    if (!abs.startsWith(slotRoot + path.sep)) {
      errors.push(err("file_path_escape", `file escapes slot root: ${file.path}`));
      continue;
    }
    let stat;
    try {
      stat = fs.lstatSync(abs);
    } catch {
      errors.push(err("file_missing", `missing file: ${file.path}`));
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      errors.push(err("file_not_regular", `not a regular file: ${file.path}`));
      continue;
    }
    if (stat.size !== file.size) {
      errors.push(err("file_size_mismatch", `${file.path}: expected ${file.size}, got ${stat.size}`));
      continue;
    }
    const digest = sha256File(abs);
    if (digest !== file.sha256) {
      errors.push(err("file_sha_mismatch", `${file.path}: expected ${file.sha256}, got ${digest}`));
      continue;
    }
    checked.push(file.path);
  }

  for (const rel of walkFiles(slotRoot)) {
    if (rel === RUNTIME_MANIFEST_FILENAME || rel === RUNTIME_VERIFIED_FILENAME) continue;
    if (rel === RUNTIME_SHARED_NODE_MODULES) continue;
    if (!declared.has(rel)) {
      errors.push(err("undeclared_file", `file not declared in manifest: ${rel}`));
    }
  }
  return { ok: errors.length === 0, errors, checked };
}

function writeJsonAtomic(target, value) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, target);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function slotDirOf(runtimeRoot, version) {
  if (!isValidVersion(version)) throw new TypeError(`invalid slot version: ${version}`);
  return path.join(runtimePaths(runtimeRoot).slots, version);
}

function slotDigest(runtimeRoot, version) {
  const manifest = readJson(path.join(slotDirOf(runtimeRoot, version), RUNTIME_MANIFEST_FILENAME));
  if (!manifest || !validateManifest(manifest).ok) return null;
  return computeManifestDigest(manifest);
}

/**
 * 暂存安装：从 sourceDir 复制 manifest 声明的文件到 staging，边复制边校验 sha256/size，
 * 写入 manifest 后同卷 rename 入槽。目标槽已存在且摘要一致 → 幂等复用；摘要不同 → 拒绝。
 */
function stageSlot(runtimeRoot, { version, manifest, sourceDir }) {
  const validation = validateManifest(manifest);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  if (manifest.runtimeVersion !== version) {
    return { ok: false, errors: [err("version_mismatch", `manifest runtimeVersion ${manifest.runtimeVersion} !== ${version}`)] };
  }
  if (typeof sourceDir !== "string" || !sourceDir) {
    return { ok: false, errors: [err("source_dir_invalid", "sourceDir is required")] };
  }
  const paths = runtimePaths(runtimeRoot);
  const digest = computeManifestDigest(manifest);
  const targetDir = path.join(paths.slots, version);
  const existingDigest = fs.existsSync(targetDir) ? slotDigest(runtimeRoot, version) : null;
  if (existingDigest) {
    if (existingDigest === digest) return { ok: true, slotDir: targetDir, digest, reused: true, errors: [] };
    return { ok: false, errors: [err("slot_exists_different_digest", `slot ${version} exists with digest ${existingDigest}`)] };
  }

  fs.mkdirSync(paths.slots, { recursive: true });
  fs.mkdirSync(paths.staging, { recursive: true });
  const stagingDir = fs.mkdtempSync(path.join(paths.staging, `${version}-`));
  const errors = [];
  try {
    for (const file of manifest.files) {
      const src = path.resolve(sourceDir, file.path);
      const dst = path.resolve(stagingDir, file.path);
      if (!dst.startsWith(path.resolve(stagingDir) + path.sep)) {
        errors.push(err("file_path_escape", `file escapes staging root: ${file.path}`));
        break;
      }
      let stat;
      try {
        stat = fs.lstatSync(src);
      } catch {
        errors.push(err("source_file_missing", `missing source file: ${file.path}`));
        break;
      }
      if (stat.isSymbolicLink() || !stat.isFile()) {
        errors.push(err("source_not_regular", `source not a regular file: ${file.path}`));
        break;
      }
      const content = fs.readFileSync(src);
      if (content.length !== file.size) {
        errors.push(err("source_size_mismatch", `${file.path}: expected ${file.size}, got ${content.length}`));
        break;
      }
      const digestOfFile = crypto.createHash("sha256").update(content).digest("hex");
      if (digestOfFile !== file.sha256) {
        errors.push(err("source_sha_mismatch", `${file.path}: expected ${file.sha256}, got ${digestOfFile}`));
        break;
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, content);
    }
    if (errors.length > 0) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      return { ok: false, errors };
    }
    fs.writeFileSync(path.join(stagingDir, RUNTIME_MANIFEST_FILENAME), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    const verified = verifySlotFiles(stagingDir, manifest);
    if (!verified.ok) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      return { ok: false, errors: verified.errors };
    }
    fs.mkdirSync(paths.slots, { recursive: true });
    if (fs.existsSync(targetDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      return { ok: false, errors: [err("slot_exists_different_digest", `slot ${version} appeared during staging`)] };
    }
    fs.renameSync(stagingDir, targetDir);
    return { ok: true, slotDir: targetDir, digest, reused: false, errors: [] };
  } catch (e) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    return { ok: false, errors: [err("stage_failed", e && e.message ? e.message : String(e))] };
  }
}

/** 写入校验通过标记（含 digest/时间）。 */
function markVerified(runtimeRoot, version, digest) {
  const paths = runtimePaths(runtimeRoot);
  const slotDir = path.join(paths.slots, version);
  if (!fs.existsSync(slotDir)) return { ok: false, errors: [err("slot_missing", `slot ${version} not found`)] };
  const actual = slotDigest(runtimeRoot, version);
  if (!actual || actual !== digest) {
    return { ok: false, errors: [err("digest_mismatch", `slot ${version} digest ${actual} !== ${digest}`)] };
  }
  const record = { version, digest, verifiedAt: new Date().toISOString() };
  writeJsonAtomic(path.join(slotDir, RUNTIME_VERIFIED_FILENAME), record);
  return { ok: true, record, errors: [] };
}

function readVerified(runtimeRoot, version) {
  const record = readJson(path.join(slotDirOf(runtimeRoot, version), RUNTIME_VERIFIED_FILENAME));
  if (!record || record.version !== version || typeof record.digest !== "string") return null;
  return record;
}

function readCurrent(runtimeRoot) {
  const pointer = readJson(runtimePaths(runtimeRoot).pointer);
  if (!pointer || typeof pointer.version !== "string" || !isValidVersion(pointer.version)) return null;
  return pointer;
}

/** 指针原子切换：current = {version,digest,previous,activatedAt}。 */
function activateSlot(runtimeRoot, version, { digest } = {}) {
  const paths = runtimePaths(runtimeRoot);
  const slotDir = path.join(paths.slots, version);
  if (!fs.existsSync(slotDir)) return { ok: false, errors: [err("slot_missing", `slot ${version} not found`)] };
  const manifest = readJson(path.join(slotDir, RUNTIME_MANIFEST_FILENAME));
  const validation = validateManifest(manifest);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  const actualDigest = computeManifestDigest(manifest);
  if (digest && digest !== actualDigest) {
    return { ok: false, errors: [err("digest_mismatch", `expected ${digest}, got ${actualDigest}`)] };
  }
  const verified = readVerified(runtimeRoot, version);
  if (!verified || verified.digest !== actualDigest) {
    return { ok: false, errors: [err("slot_not_verified", `slot ${version} has no matching .verified.json`)] };
  }
  const previous = readCurrent(runtimeRoot);
  const next = {
    version,
    digest: actualDigest,
    previous: previous && previous.version !== version ? previous.version : null,
    activatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(paths.pointer, next);
  return { ok: true, pointer: next, errors: [] };
}

/** 回滚指针：current 回到 previous；previous 清空并记录 rolledBackFrom 防自动来回。 */
function rollbackPointer(runtimeRoot) {
  const paths = runtimePaths(runtimeRoot);
  const current = readCurrent(runtimeRoot);
  if (!current) return { ok: false, errors: [err("pointer_missing", "no current pointer")] };
  if (!current.previous) return { ok: false, errors: [err("no_previous", "current pointer has no previous version")] };
  const target = current.previous;
  const digest = slotDigest(runtimeRoot, target);
  if (!digest) return { ok: false, errors: [err("previous_slot_invalid", `previous slot ${target} invalid or missing`)] };
  const next = {
    version: target,
    digest,
    previous: null,
    rolledBackFrom: current.version,
    activatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(paths.pointer, next);
  return { ok: true, pointer: next, errors: [] };
}

/** fail-closed 解析当前活动槽：指针 + manifest + 摘要 + .verified.json 全部一致才返回。 */
function resolveActiveSlot(runtimeRoot) {
  const current = readCurrent(runtimeRoot);
  if (!current) return { ok: false, error: "pointer_missing" };
  const slotDir = slotDirOf(runtimeRoot, current.version);
  const manifest = readJson(path.join(slotDir, RUNTIME_MANIFEST_FILENAME));
  if (!manifest) return { ok: false, error: "manifest_missing" };
  const validation = validateManifest(manifest);
  if (!validation.ok) return { ok: false, error: "manifest_invalid", errors: validation.errors };
  const digest = computeManifestDigest(manifest);
  if (digest !== current.digest) return { ok: false, error: "digest_mismatch" };
  const verified = readVerified(runtimeRoot, current.version);
  if (!verified || verified.digest !== digest) return { ok: false, error: "slot_not_verified" };
  return { ok: true, version: current.version, slotDir, manifest, digest };
}

/** 列出所有槽（semver 降序）；标注 active/previous/verified。 */
function listSlots(runtimeRoot) {
  const paths = runtimePaths(runtimeRoot);
  let names = [];
  try {
    names = fs.readdirSync(paths.slots, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const current = readCurrent(runtimeRoot);
  const rows = [];
  for (const version of names) {
    if (!isValidVersion(version)) continue;
    const digest = slotDigest(runtimeRoot, version);
    const verified = readVerified(runtimeRoot, version);
    rows.push({
      version,
      digest,
      verified: Boolean(verified && digest && verified.digest === digest),
      active: Boolean(current && current.version === version),
      previous: Boolean(current && current.previous === version),
    });
  }
  rows.sort((a, b) => compareSemver(b.version, a.version));
  return rows;
}

/** 坏版本隔离：slots/<version> 移到 quarantine/<version>-<ts>/ 并写原因。 */
function quarantineSlot(runtimeRoot, version, reason) {
  const paths = runtimePaths(runtimeRoot);
  const slotDir = slotDirOf(runtimeRoot, version);
  if (!fs.existsSync(slotDir)) return { ok: false, errors: [err("slot_missing", `slot ${version} not found`)] };
  const current = readCurrent(runtimeRoot);
  if (current && current.version === version) {
    return { ok: false, errors: [err("slot_active", `refuse to quarantine active slot ${version}`)] };
  }
  fs.mkdirSync(paths.quarantine, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(paths.quarantine, `${version}-${stamp}`);
  fs.renameSync(slotDir, target);
  writeJsonAtomic(path.join(target, "quarantine.json"), {
    version,
    reason: typeof reason === "string" ? reason : "",
    quarantinedAt: new Date().toISOString(),
  });
  return { ok: true, quarantineDir: target, errors: [] };
}

module.exports = {
  RUNTIME_MANIFEST_SCHEMA_VERSION,
  RUNTIME_MANIFEST_KIND,
  RUNTIME_MANIFEST_FILENAME,
  RUNTIME_VERIFIED_FILENAME,
  RUNTIME_POINTER_FILENAME,
  runtimePaths,
  isSafeRelativePath,
  isValidVersion,
  compareSemver,
  computeManifestDigest,
  validateManifest,
  verifySlotFiles,
  stageSlot,
  markVerified,
  readVerified,
  readCurrent,
  activateSlot,
  rollbackPointer,
  resolveActiveSlot,
  listSlots,
  quarantineSlot,
  slotDigest,
};
