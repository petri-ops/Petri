// ============================================================
// SELF-EVOLVE-RUNTIME S1 — 运行时槽构建器（纯模块，仅 Node 内建）。
//
// 从源码树（仓库根或打包 Resources 等价树）产出标准运行时槽：
//   host/server（排除 node_modules/test/db/map/log）
//   host/shared-backend、host/shared-packages、host/packages（解引用真实包）
//   src（后端相对 require ../../src/main/env-coordinator 所需）
//   frontend/dist
// 自动计算 protocolSchemaSha256 / depsDigest / files[] 并走 stageSlot + markVerified。
// 可选 packageSlotFeed 产出 runtime.manifest.json + runtime.tar.gz + feed.json，
// 可直接由 runtime-feed.installFromFeed 安装（P5 链路）。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const slots = require("./runtime-slots.js");

const RUNTIME_SOURCE_ROOTS = [
  { rel: "host/server", dereference: false },
  { rel: "host/shared-backend", dereference: false },
  { rel: "host/shared-packages", dereference: false },
  { rel: "host/packages", dereference: true },
  { rel: "src", dereference: false },
  { rel: "frontend/dist", dereference: false },
];

const EXCLUDED_NAMES = new Set([".DS_Store", "node_modules", "package-lock.json"]);
const EXCLUDED_SUFFIXES = [".map", ".log", ".db", ".db-wal", ".db-shm"];

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function isExcludedName(name) {
  if (EXCLUDED_NAMES.has(name)) return true;
  if (name.startsWith("test")) return true;
  return EXCLUDED_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

function walkDir(absDir, relPrefix, out, { dereference = false } = {}) {
  let entries;
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const name = entry.name;
    if (isExcludedName(name)) continue;
    const abs = path.join(absDir, name);
    const rel = relPrefix ? `${relPrefix}/${name}` : name;
    let stat;
    try {
      stat = fs.lstatSync(abs);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) {
      if (!dereference) continue;
      let real;
      try {
        real = fs.realpathSync(abs);
      } catch {
        continue;
      }
      let targetStat;
      try {
        targetStat = fs.statSync(real);
      } catch {
        continue;
      }
      if (targetStat.isDirectory()) walkDir(real, rel, out, { dereference });
      else if (targetStat.isFile()) out.push({ rel, abs: real });
      continue;
    }
    if (stat.isDirectory()) walkDir(abs, rel, out, { dereference });
    else if (stat.isFile()) out.push({ rel, abs });
  }
}

/** 收集运行时槽文件清单（按 rel 排序，host/packages 解引用符号链接）。 */
function collectRuntimeFiles(sourceRoot) {
  const root = path.resolve(sourceRoot);
  const out = [];
  for (const spec of RUNTIME_SOURCE_ROOTS) {
    walkDir(path.join(root, spec.rel), spec.rel, out, { dereference: spec.dereference });
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** 依赖摘要：两棵依赖树顶层包名+版本（稳定排序后 sha256）。 */
function computeDepsDigest({ sourceRoot } = {}) {
  const root = path.resolve(sourceRoot || "");
  const trees = [path.join(root, "host", "server", "node_modules"), path.join(root, "node_modules")];
  const parts = [];
  for (const tree of trees) {
    let names = [];
    try {
      names = fs
        .readdirSync(tree, { withFileTypes: true })
        .map((d) => d.name)
        .filter((n) => !n.startsWith(".") && n !== ".DS_Store")
        .sort();
    } catch {
      names = [];
    }
    for (const name of names) {
      const pkg = readJsonSafe(path.join(tree, name, "package.json"));
      parts.push(`${tree}:${name}:${pkg && pkg.name ? pkg.name : name}@${pkg && pkg.version ? pkg.version : "0"}`);
    }
  }
  return sha256Buffer(Buffer.from(parts.join("\n"), "utf8"));
}

function resolveFile(sourceRoot, files, rel) {
  const hit = files.find((f) => f.rel === rel);
  return hit ? hit.abs : null;
}

function buildManifestFromFiles({
  sourceRoot,
  files,
  version,
  channel = "local",
  commit = "0000000",
  minShellVersion,
  protocolSchemaSha256,
  depsDigest,
  builtAt,
}) {
  const rootPkg = readJsonSafe(path.join(path.resolve(sourceRoot), "package.json"));
  const minShell = minShellVersion || (rootPkg && rootPkg.version) || "0.0.7";
  const protocolFile = resolveFile(sourceRoot, files, "host/packages/kernel-sdk-ts/protocol.js");
  const protocolSha = protocolSchemaSha256 || (protocolFile ? sha256Buffer(fs.readFileSync(protocolFile)) : null);
  const deps = depsDigest || computeDepsDigest({ sourceRoot });
  const manifestFiles = files.map((f) => {
    const content = fs.readFileSync(f.abs);
    return { path: f.rel, sha256: sha256Buffer(content), size: content.length };
  });
  return {
    schemaVersion: 1,
    kind: "petri-runtime-manifest",
    runtimeVersion: version,
    protocolSchemaSha256: protocolSha,
    minShellVersion: minShell,
    ipcContractVersion: 1,
    depsDigest: deps,
    entrypoints: {
      server: "host/server/server.js",
      frontendDist: "frontend/dist",
      packagesDir: "host/packages",
    },
    files: manifestFiles,
    builtAt: builtAt || new Date().toISOString(),
    channel,
    commit,
  };
}

function materializeSourceDir(files, tempRoot) {
  for (const file of files) {
    const dst = path.join(tempRoot, file.rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(file.abs, dst);
  }
}

/** 准备共享依赖树：deps/<digest>/node_modules 逐项链接 + runtimeRoot/node_modules 链接。 */
function prepareDepsTree({ runtimeRoot, depsDigest, sourceTrees = [] }) {
  const root = path.resolve(runtimeRoot);
  const depsDir = path.join(root, "deps", depsDigest);
  const depsModules = path.join(depsDir, "node_modules");
  fs.mkdirSync(depsModules, { recursive: true });
  for (const tree of sourceTrees) {
    if (!tree || !fs.existsSync(tree)) continue;
    for (const entry of fs.readdirSync(tree)) {
      if (entry.startsWith(".") || entry === ".DS_Store") continue;
      const dst = path.join(depsModules, entry);
      if (fs.existsSync(dst)) continue;
      const src = path.join(tree, entry);
      let stat;
      try {
        stat = fs.statSync(src);
      } catch {
        continue;
      }
      try {
        fs.symlinkSync(src, dst, stat.isDirectory() ? "dir" : "file");
      } catch {
        /* 并发创建或已存在 */
      }
    }
  }
  const rootModules = path.join(root, "node_modules");
  if (!fs.existsSync(rootModules)) {
    fs.symlinkSync(path.join("deps", depsDigest, "node_modules"), rootModules, "dir");
  }
  return { depsDir, depsModules };
}

function linkSlotNodeModules(slotDir, depsDigest) {
  const linkPath = path.join(slotDir, "host", "server", "node_modules");
  if (fs.existsSync(linkPath)) return linkPath;
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  fs.symlinkSync(path.join("..", "..", "..", "..", "deps", depsDigest, "node_modules"), linkPath, "dir");
  return linkPath;
}

/**
 * 构建并安装一个运行时槽。
 * @returns {{ok:boolean, version?:string, slotDir?:string, digest?:string, manifest?:object, fileCount?:number, depsDigest?:string, reused?:boolean, errors?:string[]}}
 */
function buildSlot({
  sourceRoot,
  runtimeRoot,
  version,
  channel = "local",
  commit = "0000000",
  minShellVersion,
  protocolSchemaSha256,
  depsDigest,
  builtAt,
  depsSourceTrees,
} = {}) {
  if (!sourceRoot || !runtimeRoot || !version) {
    return { ok: false, errors: ["sourceRoot, runtimeRoot and version are required"] };
  }
  const root = path.resolve(sourceRoot);
  const files = collectRuntimeFiles(root);
  if (!resolveFile(root, files, "host/server/server.js")) {
    return { ok: false, errors: ["source_missing: host/server/server.js"] };
  }
  if (!resolveFile(root, files, "frontend/dist/index.html")) {
    return { ok: false, errors: ["source_missing: frontend/dist/index.html"] };
  }
  const manifest = buildManifestFromFiles({
    sourceRoot: root,
    files,
    version,
    channel,
    commit,
    minShellVersion,
    protocolSchemaSha256,
    depsDigest,
    builtAt,
  });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "petri-runtime-build-"));
  try {
    materializeSourceDir(files, tempDir);
    const staged = slots.stageSlot(runtimeRoot, { version, manifest, sourceDir: tempDir });
    if (!staged.ok) return { ok: false, errors: staged.errors };
    if (!staged.reused) {
      const verified = slots.markVerified(runtimeRoot, version, staged.digest);
      if (!verified.ok) return { ok: false, errors: verified.errors };
    }
    const trees = depsSourceTrees || [path.join(root, "host", "server", "node_modules"), path.join(root, "node_modules")];
    prepareDepsTree({ runtimeRoot, depsDigest: manifest.depsDigest, sourceTrees: trees });
    linkSlotNodeModules(staged.slotDir, manifest.depsDigest);
    return {
      ok: true,
      version,
      slotDir: staged.slotDir,
      digest: staged.digest,
      manifest,
      fileCount: files.length,
      depsDigest: manifest.depsDigest,
      reused: staged.reused,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

/** 产出可分发 feed 包：<outDir>/<version>/{runtime.manifest.json,runtime.tar.gz,feed.json}。 */
function packageSlotFeed({
  sourceRoot,
  outDir,
  version,
  channel = "local",
  commit = "0000000",
  minShellVersion,
  protocolSchemaSha256,
  depsDigest,
  builtAt,
  feedBaseUrl = "",
  tarBin = "tar",
} = {}) {
  if (!sourceRoot || !outDir || !version) {
    return { ok: false, errors: ["sourceRoot, outDir and version are required"] };
  }
  const root = path.resolve(sourceRoot);
  const files = collectRuntimeFiles(root);
  if (!resolveFile(root, files, "host/server/server.js")) {
    return { ok: false, errors: ["source_missing: host/server/server.js"] };
  }
  const manifest = buildManifestFromFiles({
    sourceRoot: root,
    files,
    version,
    channel,
    commit,
    minShellVersion,
    protocolSchemaSha256,
    depsDigest,
    builtAt,
  });
  const versionDir = path.join(path.resolve(outDir), version);
  fs.mkdirSync(versionDir, { recursive: true });
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestPath = path.join(versionDir, "runtime.manifest.json");
  fs.writeFileSync(manifestPath, manifestText, "utf8");
  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "petri-runtime-feed-"));
  const artifactPath = path.join(versionDir, "runtime.tar.gz");
  try {
    materializeSourceDir(files, stagingDir);
    const tar = spawnSync(tarBin, ["-czf", artifactPath, "-C", stagingDir, "."], { encoding: "utf8" });
    if (tar.error || tar.status !== 0) {
      return { ok: false, errors: [`tar_failed: ${(tar.error && tar.error.message) || tar.stderr || tar.status}`] };
    }
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  const artifactBuf = fs.readFileSync(artifactPath);
  const base = feedBaseUrl.replace(/\/+$/, "");
  const feed = {
    schemaVersion: 1,
    kind: "petri-runtime-feed",
    runtimeVersion: version,
    channel,
    manifestUrl: `${base}/${version}/runtime.manifest.json`,
    manifestSha256: sha256Buffer(Buffer.from(manifestText, "utf8")),
    artifactUrl: `${base}/${version}/runtime.tar.gz`,
    artifactSha256: sha256Buffer(artifactBuf),
    artifactSize: artifactBuf.length,
  };
  const feedPath = path.join(versionDir, "feed.json");
  fs.writeFileSync(feedPath, `${JSON.stringify(feed, null, 2)}\n`, "utf8");
  return {
    ok: true,
    version,
    manifest,
    digest: slots.computeManifestDigest(manifest),
    manifestPath,
    manifestSha256: feed.manifestSha256,
    artifactPath,
    artifactSha256: feed.artifactSha256,
    artifactSize: feed.artifactSize,
    feedPath,
    feed,
    fileCount: files.length,
  };
}

module.exports = { buildSlot, packageSlotFeed };
