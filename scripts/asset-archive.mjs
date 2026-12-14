#!/usr/bin/env node
/**
 * scripts/asset-archive.mjs — UPG-P0-03 资产减重：证据外置冷存恢复 + 资产权重门禁。
 *
 * 三种用法（npm 别名见 package.json）：
 *   node scripts/asset-archive.mjs --gate                  # 收口门禁：仓内可提交证据 ≤50MiB / 单文件 ≤3MiB / 单 PNG ≤1.5MiB；校验 manifest 转换/压缩项与归档（若外置目录在场）
 *   node scripts/asset-archive.mjs --verify                # 全量核对 manifest：转换项/压缩项/外置冷存文件 sha256+bytes（外置目录缺失时如实报错）
 *   node scripts/asset-archive.mjs --restore <path|--all>  # 从外置冷存恢复文件到原路径（校验 sha256；已存在则需 --force）
 *   node scripts/asset-archive.mjs --list-archive          # 列出外置条目
 *
 * 口径：
 *   - 仓内可提交证据 = `git ls-files acceptance` ∪ `git ls-files --others --exclude-standard acceptance`
 *     （gitignored 本地产物与受保护用户资产不计入门禁；后者由 gate:user-assets 守护）。
 *   - 外置冷存根目录来自 manifest.archive.root（相对仓库根）；CI/新检出缺该目录时门禁只记 external_absent，不判红。
 *   - manifest 是转换/压缩/外置的唯一对账清单：原/新 sha256 + bytes 双记，原字节保留在 Git 历史。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import cp from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const MANIFEST_REL = 'acceptance/upgrade-2026-12-14/UPG-P0-03-ASSET-MANIFEST.json';
export const LIMITS = {
  totalBytes: 50 * 1024 * 1024,
  maxFileBytes: 3 * 1024 * 1024,
  maxPngBytes: 1.5 * 1024 * 1024,
  repoMaxFileBytes: 5 * 1024 * 1024,
};

export function sha256File(abs) {
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

export function evaluateWeight(entries, limits = LIMITS) {
  const violations = [];
  let total = 0;
  let maxFile = { path: '', bytes: 0 };
  let maxPng = { path: '', bytes: 0 };
  for (const { path: rel, bytes } of entries) {
    total += bytes;
    if (bytes > maxFile.bytes) maxFile = { path: rel, bytes };
    if (/\.png$/i.test(rel) && bytes > maxPng.bytes) maxPng = { path: rel, bytes };
    if (bytes > limits.maxFileBytes) violations.push(`单文件超限 ${(bytes / 1048576).toFixed(2)}MiB > ${(limits.maxFileBytes / 1048576).toFixed(2)}MiB: ${rel}`);
    if (/\.png$/i.test(rel) && bytes > limits.maxPngBytes) violations.push(`PNG 超限 ${(bytes / 1048576).toFixed(2)}MiB > ${(limits.maxPngBytes / 1048576).toFixed(2)}MiB（请转 WebP/压缩或外置）: ${rel}`);
  }
  if (total > limits.totalBytes) violations.push(`仓内可提交证据合计 ${(total / 1048576).toFixed(2)}MiB > ${(limits.totalBytes / 1048576).toFixed(2)}MiB`);
  return { ok: violations.length === 0, total, maxFile, maxPng, violations };
}

export function evaluateLargeObjects(entries, limit = LIMITS.repoMaxFileBytes) {
  const violations = [];
  let max = { path: '', bytes: 0 };
  for (const { path: rel, bytes } of entries) {
    if (bytes > max.bytes) max = { path: rel, bytes };
    if (bytes > limit) violations.push(`大对象超限 ${(bytes / 1048576).toFixed(2)}MiB > ${(limit / 1048576).toFixed(2)}MiB: ${rel}`);
  }
  return { ok: violations.length === 0, max, violations };
}

export function resolveArchiveRoot(manifest, root = ROOT) {
  const rel = manifest?.archive?.root;
  if (!rel) return null;
  return path.resolve(root, rel);
}

export function verifyManifest(manifest, { root = ROOT, requireArchive = true } = {}) {
  const issues = [];
  const archiveRoot = resolveArchiveRoot(manifest, root);
  const checks = { converted: 0, compressed: 0, archived: 0, archivePresent: Boolean(archiveRoot && fs.existsSync(archiveRoot)) };
  for (const e of manifest?.conversion?.entries || []) {
    const abs = path.join(root, e.to);
    if (!fs.existsSync(abs)) { issues.push(`conversion 缺失文件：${e.to}`); continue; }
    if (sha256File(abs) !== e.sha256) issues.push(`conversion sha256 不符：${e.to}`);
    if (fs.statSync(abs).size !== e.bytes) issues.push(`conversion bytes 不符：${e.to}`);
    checks.converted += 1;
  }
  for (const e of manifest?.compressed?.entries || []) {
    const abs = path.join(root, e.to);
    if (!fs.existsSync(abs)) { issues.push(`compressed 缺失文件：${e.to}`); continue; }
    if (sha256File(abs) !== e.sha256) issues.push(`compressed sha256 不符：${e.to}`);
    if (fs.statSync(abs).size !== e.bytes) issues.push(`compressed bytes 不符：${e.to}`);
    checks.compressed += 1;
  }
  for (const e of manifest?.archive?.entries || []) {
    const abs = path.join(root, e.path);
    if (fs.existsSync(abs)) issues.push(`archive 条目仍在仓内：${e.path}`);
    if (archiveRoot) {
      const arch = path.join(archiveRoot, e.archivePath || e.path);
      if (fs.existsSync(arch)) {
        if (sha256File(arch) !== e.sha256) issues.push(`archive sha256 不符：${e.path}`);
        if (fs.statSync(arch).size !== e.bytes) issues.push(`archive bytes 不符：${e.path}`);
        checks.archived += 1;
      } else if (requireArchive) {
        issues.push(`archive 缺失文件：${e.archivePath || e.path}`);
      }
    } else if (requireArchive) {
      issues.push('archive root 缺失，无法核对归档条目');
    }
  }
  return { ok: issues.length === 0, issues, checks, archiveRoot };
}

function gitFiles(args, root) {
  return cp.execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean);
}

export function collectRepoEvidence(root = ROOT) {
  const tracked = gitFiles(['ls-files', 'acceptance'], root);
  const others = gitFiles(['ls-files', '--others', '--exclude-standard', 'acceptance'], root);
  const map = new Map();
  for (const rel of [...tracked, ...others]) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    map.set(rel, fs.statSync(abs).size);
  }
  return [...map.entries()].map(([p, bytes]) => ({ path: p, bytes })).sort((a, b) => a.path.localeCompare(b.path));
}

export function collectRepoFiles(root = ROOT) {
  const all = gitFiles(['ls-files'], root);
  const others = gitFiles(['ls-files', '--others', '--exclude-standard'], root);
  const map = new Map();
  for (const rel of [...all, ...others]) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    map.set(rel, fs.statSync(abs).size);
  }
  return [...map.entries()].map(([p, bytes]) => ({ path: p, bytes }));
}

export function workingTreeBytes(root = ROOT) {
  let total = 0;
  let files = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (fs.existsSync(p)) { total += fs.statSync(p).size; files += 1; }
    }
  };
  walk(path.join(root, 'acceptance'));
  return { total, files };
}

function runGate(root = ROOT) {
  const manifestPath = path.join(root, MANIFEST_REL);
  if (!fs.existsSync(manifestPath)) {
    console.error(`[asset-weight] FAIL：缺 manifest ${MANIFEST_REL}`);
    return 1;
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const entries = collectRepoEvidence(root);
  const weight = evaluateWeight(entries);
  const trackedRepo = collectRepoFiles(root);
  const large = evaluateLargeObjects(trackedRepo);
  const verify = verifyManifest(manifest, { root, requireArchive: false });
  const working = workingTreeBytes(root);
  console.log(`[asset-weight] 仓内可提交证据（tracked + untracked 非忽略）：${(weight.total / 1048576).toFixed(2)}MiB / limit ${(LIMITS.totalBytes / 1048576).toFixed(2)}MiB（${entries.length} 文件）`);
  console.log(`[asset-weight] 最大文件 ${(weight.maxFile.bytes / 1048576).toFixed(2)}MiB ${weight.maxFile.path}`);
  console.log(`[asset-weight] 最大 PNG ${(weight.maxPng.bytes / 1024).toFixed(0)}KiB ${weight.maxPng.path}`);
  console.log(`[asset-weight] 全仓大对象门禁：最大 ${(large.max.bytes / 1048576).toFixed(2)}MiB ${large.max.path} / limit ${(LIMITS.repoMaxFileBytes / 1048576).toFixed(2)}MiB（${trackedRepo.length} 文件）`);
  console.log(`[asset-weight] 工作树 acceptance ${(working.total / 1048576).toFixed(2)}MiB（含 gitignored 本地产物；不计入门禁）`);
  console.log(`[asset-weight] manifest：转换 ${verify.checks.converted} 校验 / 压缩 ${verify.checks.compressed} 校验 / 归档 ${verify.checks.archived} 在冷存（${verify.checks.archivePresent ? '外置目录在场' : 'external_absent：本机无冷存目录，跳过归档核对'}）`);
  for (const issue of [...weight.violations, ...large.violations, ...verify.issues].slice(0, 20)) console.error(`[asset-weight] ✖ ${issue}`);
  if (!weight.ok || !large.ok || !verify.ok) return 1;
  console.log('[asset-weight] PASS');
  return 0;
}

function runVerify(root = ROOT) {
  const manifestPath = path.join(root, MANIFEST_REL);
  if (!fs.existsSync(manifestPath)) { console.error(`缺 manifest ${MANIFEST_REL}`); return 1; }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const result = verifyManifest(manifest, { root, requireArchive: true });
  console.log(`[asset-archive] conversion ${result.checks.converted} / compressed ${result.checks.compressed} / archive ${result.checks.archived} 条核对`);
  for (const issue of result.issues.slice(0, 40)) console.error(`  ✖ ${issue}`);
  if (!result.ok) { console.error(`[asset-archive] FAIL（${result.issues.length} 项）`); return 1; }
  console.log('[asset-archive] PASS — manifest 与文件 sha256/bytes 全量一致');
  return 0;
}

function runRestore(selector, force, root = ROOT) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, MANIFEST_REL), 'utf8'));
  const archiveRoot = resolveArchiveRoot(manifest, root);
  if (!archiveRoot || !fs.existsSync(archiveRoot)) { console.error(`archive root 不存在：${archiveRoot || 'n/a'}`); return 1; }
  const entries = manifest.archive.entries || [];
  const targets = selector === '--all' ? entries : entries.filter((e) => e.path === selector);
  if (!targets.length) { console.error(`未找到归档条目：${selector}`); return 1; }
  for (const e of targets) {
    const src = path.join(archiveRoot, e.archivePath || e.path);
    const dest = path.join(root, e.path);
    if (!fs.existsSync(src)) { console.error(`冷存缺失：${e.path}`); return 1; }
    if (sha256File(src) !== e.sha256) { console.error(`冷存 sha256 不符：${e.path}`); return 1; }
    if (fs.existsSync(dest) && !force) { console.error(`目标已存在（--force 覆盖）：${e.path}`); return 1; }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    console.log(`restored ${e.path}`);
  }
  return 0;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--gate')) process.exitCode = runGate();
  else if (args.includes('--verify')) process.exitCode = runVerify();
  else if (args.includes('--list-archive')) {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
    for (const e of manifest.archive.entries || []) console.log(`${e.path}\t${e.bytes}\t${e.sha256}`);
  } else if (args.includes('--restore')) {
    const i = args.indexOf('--restore');
    const selector = args[i + 1] || '--all';
    process.exitCode = runRestore(selector, args.includes('--force'));
  } else {
    console.log('用法：node scripts/asset-archive.mjs --gate | --verify | --list-archive | --restore <path|--all> [--force]');
    process.exitCode = 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
