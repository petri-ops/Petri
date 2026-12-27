#!/usr/bin/env node
/**
 * scripts/asset-archive.mjs — UPG-P0-03 资产减重：证据外置冷存恢复 + 资产权重门禁。
 *
 * 四种用法（npm 别名见 package.json）：
 *   node scripts/asset-archive.mjs --gate                                            # 收口门禁：仓内可提交证据 ≤50MiB / 单文件 ≤3MiB / 单 PNG ≤1.5MiB；校验 manifest 转换/压缩项与归档（若外置目录在场）
 *   node scripts/asset-archive.mjs --verify                                          # 全量核对 manifest：转换项/压缩项/外置冷存文件 sha256+bytes（外置目录缺失时如实报错）
 *   node scripts/asset-archive.mjs --archive [--apply] [--keep-latest <dir>] [--webp-threshold-kb <N>] [--convert-dirs <csv>]  # 保留最近收口+未收口进行中+门禁/测试强依赖基线，其余已收口历史冷存外置，超限 PNG 转 WebP
 *   node scripts/asset-archive.mjs --restore <path|--all> [--force]                  # 从外置冷存恢复文件到原路径（校验 sha256；已存在则需 --force）
 *   node scripts/asset-archive.mjs --list-archive                                    # 列出外置条目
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
export const PROTECTED_RAW_PNG_PREFIX = 'acceptance/cultural-watermark/design-concepts/';
export const CORE_GOVERNANCE_DIRS = Object.freeze([
  'acceptance/g1-execution-plan-2026-11-24',
  'acceptance/capability-intake',
  'acceptance/project-governance',
  'acceptance/block-92',
  'acceptance/block-351',
  'acceptance/upgrade-2026-12-14',
  'acceptance/panoramic-remediation-2026-11-24',
]);
export const PRUNE_KEEP_DIRS = Object.freeze([
  'acceptance/g1-execution-plan-2026-11-24',
  'acceptance/capability-intake',
  'acceptance/block-92',
  'acceptance/block-109',
  'acceptance/block-332',
  'acceptance/block-351',
  'acceptance/block-352',
  'acceptance/functional-audit-2026-11-04',
  'acceptance/panoramic-remediation-2026-11-24',
  'acceptance/post-h9-2026-11-10',
  'acceptance/post-s7-2026-11-09',
  'acceptance/post-s7-2026-11-10',
  'acceptance/a0-identity-translation',
  'acceptance/ui-visual-upgrade-2026-11-20',
  'acceptance/v1u-accent-semantics',
]);
const CI_EVIDENCE = new Set([
  'acceptance/upgrade-2026-12-14/UPG-P1-04-MODEL-ROUTING-COST.json',
  'acceptance/block-119/corpus-judge-fit.json',
  'acceptance/upgrade-2026-12-14/baseline.json',
  'acceptance/upgrade-2026-12-14/UPG-P0-02-RULE-PARITY.md',
  // CI 的材料消费测试必须能脱离冷仓运行。
  'acceptance/a4-harmony-preview/CRITERIA.md',
  'acceptance/a4-harmony-preview/round1/a4-harmony-preview-live-darwin.json',
  'acceptance/u-skeleton-per-accent/RULING.md',
  'acceptance/u-skeleton-per-accent/U-DECISION-MATERIAL.md',
  'acceptance/upgrade-2026-12-14/UPG-P1-01-HARNESS-V2.json',
]);
const PRUNE_EXACT_PIN_FILES = Object.freeze([
  ...CI_EVIDENCE,
  MANIFEST_REL,
  'acceptance/upgrade-2026-12-14/docs-touch-report.json',
  'acceptance/upgrade-2026-12-14/docs-touch-history.jsonl',
  'acceptance/upgrade-2026-12-14/ledger-summary.json',
]);
const PRUNE_EXACT_PIN_SOURCES = Object.freeze([
  'server/helpers/decision/decision-thresholds.js',
  'test/block118-doc-suggest.test.mjs',
  'server/governance/g0/baseline-manifest.json',
  'server/governance/g0/baseline-registry.json',
  'server/governance/g0/support-matrix.json',
]);
const SKIP_RETENTION_SCAN = new Set(['scripts/secret-scan.mjs', 'scripts/asset-archive.mjs']);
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
  const verifyDerived = (entries, label, counterKey) => {
    for (const e of entries || []) {
      const abs = path.join(root, e.to);
      if (e.archived) {
        if (fs.existsSync(abs)) issues.push(`${label} 已归档条目仍在仓内：${e.to}`);
        if (archiveRoot) {
          const arch = path.join(archiveRoot, e.archivePath || e.to);
          if (fs.existsSync(arch)) {
            if (sha256File(arch) !== e.sha256) issues.push(`${label} 归档 sha256 不符：${e.to}`);
            if (fs.statSync(arch).size !== e.bytes) issues.push(`${label} 归档 bytes 不符：${e.to}`);
            checks.archived += 1;
          } else if (requireArchive) {
            issues.push(`${label} 归档缺失文件：${e.archivePath || e.to}`);
          }
        } else if (requireArchive) {
          issues.push(`archive root 缺失，无法核对已归档 ${label} 条目`);
        }
        if (counterKey === 'converted') checks.converted += 1;
        else checks.compressed += 1;
        continue;
      }
      if (!fs.existsSync(abs)) { issues.push(`${label} 缺失文件：${e.to}`); continue; }
      if (sha256File(abs) !== e.sha256) issues.push(`${label} sha256 不符：${e.to}`);
      if (fs.statSync(abs).size !== e.bytes) issues.push(`${label} bytes 不符：${e.to}`);
      if (counterKey === 'converted') checks.converted += 1;
      else checks.compressed += 1;
    }
  };
  verifyDerived(manifest?.conversion?.entries, 'conversion', 'converted');
  verifyDerived(manifest?.compressed?.entries, 'compressed', 'compressed');
  for (const e of manifest?.archive?.entries || []) {
    const abs = path.join(root, e.path);
    if (CI_EVIDENCE.has(e.path)) {
      if (!fs.existsSync(abs)) issues.push(`CI 证据缺失：${e.path}`);
      else if (fs.statSync(abs).size !== e.bytes || sha256File(abs) !== e.sha256) {
        issues.push(`CI 证据与归档不一致：${e.path}`);
      }
    } else if (fs.existsSync(abs)) issues.push(`archive 条目仍在仓内：${e.path}`);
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

const evidenceCache = new Map();

export function clearEvidenceCache() {
  evidenceCache.clear();
}

function normalizeEvidenceRel(relPath, root = ROOT) {
  let rel = String(relPath || '').replaceAll('\\', '/');
  if (path.isAbsolute(rel)) rel = path.relative(root, rel).replaceAll('\\', '/');
  rel = rel.replace(/^\.\//, '').replace(/\/+$/, '');
  return rel;
}

function loadEvidenceIndex(root = ROOT) {
  const key = path.resolve(root);
  const cached = evidenceCache.get(key);
  if (cached) return cached;
  const manifestPath = path.join(key, MANIFEST_REL);
  const fileMap = new Map();
  const dirPrefixes = new Set();
  const conversionMap = new Map();
  let archiveRoot = null;
  let archivePresent = false;
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    archiveRoot = resolveArchiveRoot(manifest, key);
    archivePresent = Boolean(archiveRoot && fs.existsSync(archiveRoot));
    const addArchived = (rel, archivePath, sha256, bytes) => {
      const norm = normalizeEvidenceRel(rel, key);
      fileMap.set(norm, { archivePath: archivePath || norm, sha256, bytes });
      const parts = norm.split('/');
      for (let i = 1; i < parts.length; i += 1) dirPrefixes.add(parts.slice(0, i).join('/'));
    };
    for (const e of manifest?.archive?.entries || []) addArchived(e.path, e.archivePath, e.sha256, e.bytes);
    for (const e of manifest?.conversion?.entries || []) {
      const fromNorm = normalizeEvidenceRel(e.from, key);
      const toNorm = normalizeEvidenceRel(e.to, key);
      conversionMap.set(fromNorm, { to: toNorm, archived: Boolean(e.archived), archivePath: e.archivePath || toNorm });
      if (e.archived) addArchived(toNorm, e.archivePath || toNorm, e.sha256, e.bytes);
    }
    for (const e of manifest?.compressed?.entries || []) {
      if (e.archived) addArchived(e.to, e.archivePath || e.to, e.sha256, e.bytes);
    }
  }
  const index = { root: key, archiveRoot, archivePresent, fileMap, dirPrefixes, conversionMap };
  evidenceCache.set(key, index);
  return index;
}

export function resolveEvidencePath(relPath, root = ROOT) {
  const index = loadEvidenceIndex(root);
  const rel = normalizeEvidenceRel(relPath, index.root);
  const local = path.join(index.root, rel);
  if (fs.existsSync(local)) return local;
  const conv = index.conversionMap.get(rel);
  if (conv) {
    const convLocal = path.join(index.root, conv.to);
    if (fs.existsSync(convLocal)) return convLocal;
    if (conv.archived && index.archivePresent && index.archiveRoot) {
      const convArch = path.join(index.archiveRoot, conv.archivePath);
      if (fs.existsSync(convArch)) return convArch;
    }
  }
  const archived = index.fileMap.get(rel);
  if (archived && index.archivePresent && index.archiveRoot) {
    const arch = path.join(index.archiveRoot, archived.archivePath);
    if (fs.existsSync(arch)) return arch;
  }
  if (index.dirPrefixes.has(rel) && index.archivePresent && index.archiveRoot) {
    const archDir = path.join(index.archiveRoot, rel);
    if (fs.existsSync(archDir)) return archDir;
  }
  return null;
}

export function hasEvidence(relPath, root = ROOT) {
  const index = loadEvidenceIndex(root);
  const rel = normalizeEvidenceRel(relPath, index.root);
  if (fs.existsSync(path.join(index.root, rel))) return true;
  const conv = index.conversionMap.get(rel);
  if (conv) {
    if (fs.existsSync(path.join(index.root, conv.to))) return true;
    if (conv.archived) {
      if (!index.archivePresent || !index.archiveRoot) return true;
      if (fs.existsSync(path.join(index.archiveRoot, conv.archivePath))) return true;
    }
  }
  const archived = index.fileMap.get(rel);
  if (archived) {
    if (!index.archivePresent || !index.archiveRoot) return true;
    return fs.existsSync(path.join(index.archiveRoot, archived.archivePath));
  }
  if (index.dirPrefixes.has(rel)) {
    if (!index.archivePresent || !index.archiveRoot) return true;
    return fs.existsSync(path.join(index.archiveRoot, rel));
  }
  return false;
}

export function readEvidenceBuffer(relPath, root = ROOT) {
  const abs = resolveEvidencePath(relPath, root);
  if (abs) return fs.readFileSync(abs);
  if (hasEvidence(relPath, root)) return null;
  const err = new Error(`ENOENT: evidence not found: ${relPath}`);
  err.code = 'ENOENT';
  throw err;
}

export function readEvidenceText(relPath, root = ROOT) {
  const buf = readEvidenceBuffer(relPath, root);
  return buf === null ? null : buf.toString('utf8');
}

export function listEvidenceFiles(dirRel, root = ROOT) {
  const index = loadEvidenceIndex(root);
  const dir = normalizeEvidenceRel(dirRel, index.root);
  const found = new Set();
  const localDir = path.join(index.root, dir);
  const walk = (abs) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const child = path.join(abs, entry.name);
      if (entry.isDirectory()) walk(child);
      else found.add(path.relative(index.root, child).replaceAll('\\', '/'));
    }
  };
  if (fs.existsSync(localDir) && fs.statSync(localDir).isDirectory()) walk(localDir);
  const prefix = `${dir}/`;
  for (const rel of index.fileMap.keys()) {
    if (rel.startsWith(prefix)) found.add(rel);
  }
  return [...found].sort();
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

function collectRestorableEntries(manifest) {
  return [
    ...(manifest?.archive?.entries || []).map((e) => ({ path: e.path, archivePath: e.archivePath || e.path, sha256: e.sha256 })),
    ...(manifest?.conversion?.entries || []).filter((e) => e.archived).map((e) => ({ path: e.to, archivePath: e.archivePath || e.to, sha256: e.sha256 })),
    ...(manifest?.compressed?.entries || []).filter((e) => e.archived).map((e) => ({ path: e.to, archivePath: e.archivePath || e.to, sha256: e.sha256 })),
  ];
}

function runRestore(selector, force, root = ROOT) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, MANIFEST_REL), 'utf8'));
  const archiveRoot = resolveArchiveRoot(manifest, root);
  if (!archiveRoot || !fs.existsSync(archiveRoot)) { console.error(`archive root 不存在：${archiveRoot || 'n/a'}`); return 1; }
  const entries = collectRestorableEntries(manifest);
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

function topAcceptanceDir(rel) {
  const parts = String(rel || '').split('/');
  if (parts.length < 2 || parts[0] !== 'acceptance') return '';
  return `${parts[0]}/${parts[1]}`;
}

export function planRetention({
  files,
  manifest,
  keepLatest = '',
  webpThresholdBytes = LIMITS.maxPngBytes,
  convertDirs = [],
  pinnedDirs = [],
  pinnedFiles = [],
  inProgressDirs = [],
  activePlanDirs = [],
  pruneHistorical = false,
  exactPinnedFiles = [],
  keepDirs = [],
} = {}) {
  const lockedFiles = pruneHistorical
    ? new Set([MANIFEST_REL, ...exactPinnedFiles])
    : new Set([
      MANIFEST_REL,
      ...(manifest?.conversion?.entries || []).filter((e) => !e.archived).map((e) => e.to),
      ...(manifest?.compressed?.entries || []).filter((e) => !e.archived).map((e) => e.to),
      ...pinnedFiles,
    ]);
  const existingWebpTargets = new Set((manifest?.conversion?.entries || []).map((e) => e.to));
  const pinnedDirSet = pruneHistorical
    ? new Set(keepDirs)
    : new Set([...CORE_GOVERNANCE_DIRS, ...pinnedDirs]);
  const inProgressDirSet = new Set(inProgressDirs);
  const activePlanDirSet = new Set(activePlanDirs);
  const convertDirSet = new Set(convertDirs.map((d) => d.replace(/\/+$/, '')));

  const keepPinned = [];
  const keepLatestList = [];
  const keepInProgress = [];
  const archive = [];
  const convertWebp = [];

  for (const item of files || []) {
    const rel = item.path;
    const bytes = Number(item.bytes || 0);
    const dir = topAcceptanceDir(rel);
    let bucket;
    let reason;

    if (lockedFiles.has(rel)) {
      bucket = 'keepPinned';
      reason = pruneHistorical ? 'exact-pin' : 'manifest-or-knip-locked';
    } else if (dir && pinnedDirSet.has(dir)) {
      bucket = 'keepPinned';
      reason = pruneHistorical ? 'active-gate-dir' : 'pinned-dir';
    } else if (keepLatest && dir === keepLatest) {
      bucket = 'keepLatest';
      reason = 'latest-closeout';
    } else if (dir && inProgressDirSet.has(dir)) {
      bucket = 'keepInProgress';
      reason = 'in-progress-ui';
    } else if (dir && activePlanDirSet.has(dir)) {
      bucket = 'keepInProgress';
      reason = 'active-plan-ref';
    } else {
      bucket = 'archive';
      reason = pruneHistorical ? 'historical-prune-cold-archive' : 'closed-out-retention';
    }

    const entry = { path: rel, bytes, reason };
    if (bucket === 'keepPinned') keepPinned.push(entry);
    else if (bucket === 'keepLatest') keepLatestList.push(entry);
    else if (bucket === 'keepInProgress') keepInProgress.push(entry);
    else archive.push(entry);

    if (bucket !== 'archive' && /\.png$/i.test(rel) && !rel.startsWith(PROTECTED_RAW_PNG_PREFIX)) {
      const webpRel = rel.replace(/\.png$/i, '.webp');
      const inConvertDir = Boolean(dir && convertDirSet.has(dir));
      const overThreshold = (bucket === 'keepLatest' || bucket === 'keepInProgress') && bytes > webpThresholdBytes;
      const overHardLimit = bytes > LIMITS.maxPngBytes;
      if (!existingWebpTargets.has(webpRel) && (inConvertDir || overThreshold || overHardLimit)) {
        convertWebp.push({
          path: rel,
          to: webpRel,
          bytes,
          reason: inConvertDir ? 'convert-dir' : (overHardLimit ? 'over-max-png' : 'over-webp-threshold'),
        });
      }
    }
  }

  const sumBytes = (list) => list.reduce((acc, e) => acc + e.bytes, 0);
  return {
    keepPinned,
    keepLatest: keepLatestList,
    keepInProgress,
    archive,
    convertWebp,
    stats: {
      totalFiles: (files || []).length,
      totalBytes: sumBytes(files || []),
      keepPinnedBytes: sumBytes(keepPinned),
      keepLatestBytes: sumBytes(keepLatestList),
      keepInProgressBytes: sumBytes(keepInProgress),
      archiveBytes: sumBytes(archive),
      archiveDirs: new Set(archive.map((e) => topAcceptanceDir(e.path)).filter(Boolean)).size,
      convertWebpBytes: sumBytes(convertWebp),
      remainingRawBytes: sumBytes(keepPinned) + sumBytes(keepLatestList) + sumBytes(keepInProgress),
    },
  };
}

function collectTextFiles(dir, out, excludeSet) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTextFiles(abs, out, excludeSet);
    else if (/\.(?:[cm]?js|tsx?|jsx?|json)$/i.test(entry.name)) {
      const rel = path.relative(ROOT, abs).replaceAll(path.sep, '/');
      if (!excludeSet.has(rel)) out.push(abs);
    }
  }
}

function stripCommentsForScan(txt, filePath) {
  if (filePath.endsWith('.json')) return txt;
  return txt
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function extractAcceptanceDirsFromFile(abs, outSet) {
  const rel = path.relative(ROOT, abs).replaceAll(path.sep, '/');
  if (SKIP_RETENTION_SCAN.has(rel)) return;
  const txt = stripCommentsForScan(fs.readFileSync(abs, 'utf8'), rel);
  for (const m of txt.matchAll(/acceptance\/([A-Za-z0-9_.-]+)/g)) outSet.add(`acceptance/${m[1]}`);
  for (const m of txt.matchAll(/['"]acceptance['"]\s*,\s*['"]([A-Za-z0-9_.-]+)['"]/g)) outSet.add(`acceptance/${m[1]}`);
}

function collectExactPinnedFiles(root) {
  const exact = new Set(PRUNE_EXACT_PIN_FILES);
  const rawDir = path.join(root, PROTECTED_RAW_PNG_PREFIX);
  if (fs.existsSync(rawDir)) {
    for (const entry of fs.readdirSync(rawDir, { withFileTypes: true })) {
      if (entry.isFile()) exact.add(`${PROTECTED_RAW_PNG_PREFIX}${entry.name}`);
    }
  }
  for (const srcRel of PRUNE_EXACT_PIN_SOURCES) {
    const abs = path.join(root, srcRel);
    if (!fs.existsSync(abs)) continue;
    const txt = stripCommentsForScan(fs.readFileSync(abs, 'utf8'), srcRel);
    for (const m of txt.matchAll(/acceptance\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+/g)) {
      exact.add(m[0]);
    }
  }
  return [...exact];
}

function collectRetentionContext(root, files, explicitKeepLatest) {
  const pinnedDirs = new Set(CORE_GOVERNANCE_DIRS);
  const pinnedFiles = new Set([MANIFEST_REL]);
  const inProgressDirs = new Set();
  const activePlanDirs = new Set();
  const knownDirs = new Set(files.map((f) => topAcceptanceDir(f.path)).filter(Boolean));

  const excludeSet = new Set(['test/impact-map.json', 'test/knip-baseline.json']);
  const codeFiles = [];
  for (const base of ['test', 'src', 'server', 'frontend/src', 'scripts/lib']) {
    collectTextFiles(path.join(root, base), codeFiles, excludeSet);
  }
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    for (const cmd of Object.values(pkg.scripts || {})) {
      for (const m of String(cmd).matchAll(/(scripts\/[A-Za-z0-9_./-]+\.[cm]?js)/g)) {
        const scriptAbs = path.join(root, m[1]);
        if (fs.existsSync(scriptAbs)) codeFiles.push(scriptAbs);
      }
    }
  }
  for (const abs of codeFiles) extractAcceptanceDirsFromFile(abs, pinnedDirs);

  const knipPath = path.join(root, 'test', 'knip-baseline.json');
  if (fs.existsSync(knipPath)) {
    const knip = JSON.parse(fs.readFileSync(knipPath, 'utf8'));
    for (const key of knip.keys || []) {
      const m = String(key).match(/^files::(acceptance\/.+)$/);
      if (m) pinnedFiles.add(m[1]);
    }
  }

  let keepLatest = explicitKeepLatest ? explicitKeepLatest.replace(/\/+$/, '') : '';
  const auditPath = path.join(root, 'docs', 'ui-productization-audit.md');
  if (fs.existsSync(auditPath)) {
    const lines = fs.readFileSync(auditPath, 'utf8').split(/\r?\n/);
    const inProgressIds = new Set();
    for (const line of lines) {
      const ip = line.match(/^>\s*\*\*UI-(\d+)\b[^*]*状态：`in_progress`/) || line.match(/^\|\s*UI-(\d+)\s*\|.*`in_progress`/);
      if (ip) {
        inProgressIds.add(ip[1]);
        for (const dm of line.matchAll(/acceptance\/([A-Za-z0-9_.-]+)/g)) {
          inProgressDirs.add(`acceptance/${dm[1]}`);
        }
      }
      if (!keepLatest) {
        const vf = line.match(/^>\s*\*\*UI-(\d+)\b[^*]*状态：`verified`/);
        if (vf) {
          for (const dm of line.matchAll(/acceptance\/([A-Za-z0-9_.-]+)/g)) {
            const candidate = `acceptance/${dm[1]}`;
            if (knownDirs.has(candidate)) { keepLatest = candidate; break; }
          }
        }
      }
    }
    for (const dir of knownDirs) {
      const m = dir.match(/^acceptance\/ui-(\d+)(?:-|$)/);
      if (m && inProgressIds.has(m[1])) inProgressDirs.add(dir);
    }
  }

  const registryPath = path.join(root, 'docs', 'DOC-REGISTRY.json');
  if (fs.existsSync(registryPath)) {
    const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    for (const doc of registry.documents || []) {
      if (doc.status !== 'active') continue;
      for (const ref of doc.acceptanceRefs || []) {
        const dir = topAcceptanceDir(String(ref).replace(/\/+$/, ''));
        if (dir) activePlanDirs.add(dir);
      }
    }
  }

  return {
    keepLatest,
    pinnedDirs: [...pinnedDirs],
    pinnedFiles: [...pinnedFiles],
    inProgressDirs: [...inProgressDirs],
    activePlanDirs: [...activePlanDirs],
  };
}

function findCwebpBinary() {
  for (const candidate of ['cwebp', '/opt/homebrew/bin/cwebp', '/usr/local/bin/cwebp']) {
    try {
      cp.execFileSync(candidate, ['-version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      /* try next */
    }
  }
  return null;
}

function pruneEmptyDirs(rootDir) {
  if (!fs.existsSync(rootDir)) return 0;
  let removed = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
    }
    if (dir !== rootDir && fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
      removed += 1;
    }
  };
  walk(rootDir);
  return removed;
}

function parseFlagValue(args, flag) {
  const i = args.indexOf(flag);
  if (i === -1) return '';
  return args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : '';
}

function runArchive(args, root = ROOT) {
  const apply = args.includes('--apply');
  const pruneHistorical = args.includes('--prune-historical');
  const explicitKeepLatest = parseFlagValue(args, '--keep-latest');
  const convertDirsRaw = parseFlagValue(args, '--convert-dirs');
  const convertDirs = convertDirsRaw ? convertDirsRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const thresholdKbRaw = parseFlagValue(args, '--webp-threshold-kb');
  const webpThresholdBytes = thresholdKbRaw ? Number(thresholdKbRaw) * 1024 : LIMITS.maxPngBytes;
  if (!Number.isFinite(webpThresholdBytes) || webpThresholdBytes < 0) {
    console.error(`[asset-archive] 无效 --webp-threshold-kb: ${thresholdKbRaw}`);
    return 2;
  }

  const manifestPath = path.join(root, MANIFEST_REL);
  if (!fs.existsSync(manifestPath)) {
    console.error(`[asset-archive] FAIL：缺 manifest ${MANIFEST_REL}`);
    return 1;
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const archiveRoot = resolveArchiveRoot(manifest, root);
  if (!archiveRoot) {
    console.error('[asset-archive] FAIL：manifest 缺 archive.root');
    return 1;
  }

  // Only inspect tracked files; untracked WIP is never touched.
  const trackedFiles = gitFiles(['ls-files', 'acceptance'], root)
    .map((rel) => {
      const abs = path.join(root, rel);
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? { path: rel, bytes: fs.statSync(abs).size } : null;
    })
    .filter(Boolean);

  const ctx = collectRetentionContext(root, trackedFiles, explicitKeepLatest);
  const exactPinnedFiles = pruneHistorical ? collectExactPinnedFiles(root) : [];
  const plan = planRetention({
    files: trackedFiles,
    manifest,
    keepLatest: ctx.keepLatest,
    webpThresholdBytes,
    convertDirs,
    pinnedDirs: ctx.pinnedDirs,
    pinnedFiles: ctx.pinnedFiles,
    inProgressDirs: ctx.inProgressDirs,
    activePlanDirs: ctx.activePlanDirs,
    pruneHistorical,
    exactPinnedFiles,
    keepDirs: pruneHistorical ? PRUNE_KEEP_DIRS : [],
  });

  const mib = (b) => `${(b / 1048576).toFixed(2)}MiB`;
  console.log(`[asset-archive] 模式：${apply ? 'APPLY（实际写入）' : 'DRY-RUN（仅预览）'}${pruneHistorical ? ' · PRUNE-HISTORICAL' : ''}`);
  console.log(`[asset-archive] 冷存根：${archiveRoot}`);
  console.log(`[asset-archive] keep_latest：${ctx.keepLatest || '(none)'}`);
  console.log(`[asset-archive] 保留 pinned：${plan.keepPinned.length} 文件 / ${mib(plan.stats.keepPinnedBytes)}`);
  console.log(`[asset-archive] 保留 latest：${plan.keepLatest.length} 文件 / ${mib(plan.stats.keepLatestBytes)}`);
  console.log(`[asset-archive] 保留 in_progress：${plan.keepInProgress.length} 文件 / ${mib(plan.stats.keepInProgressBytes)}`);
  console.log(`[asset-archive] 待冷存归档：${plan.archive.length} 文件（${plan.stats.archiveDirs} 目录）/ ${mib(plan.stats.archiveBytes)}`);
  console.log(`[asset-archive] 待转 WebP：${plan.convertWebp.length} 张 PNG / 原体积 ${mib(plan.stats.convertWebpBytes)}`);
  console.log(`[asset-archive] 预计归档后（转 WebP 前）：${mib(plan.stats.remainingRawBytes)} / limit ${mib(LIMITS.totalBytes)}`);
  console.log(`[asset-archive] 预计归档+转 WebP 后（按原 PNG ~12% 估算）：${mib(plan.stats.remainingRawBytes - plan.stats.convertWebpBytes * 0.88)} / limit ${mib(LIMITS.totalBytes)}`);

  if (!apply) {
    const sampleArchive = [...new Set(plan.archive.map((e) => topAcceptanceDir(e.path)).filter(Boolean))].sort().slice(0, 20);
    if (sampleArchive.length) console.log(`[asset-archive] 归档目录示例（前 ${sampleArchive.length}）：${sampleArchive.join(', ')}`);
    const keptDirs = [...new Set([...plan.keepPinned, ...plan.keepLatest, ...plan.keepInProgress].map((e) => topAcceptanceDir(e.path)).filter(Boolean))].sort();
    console.log(`[asset-archive] 保留目录数：${keptDirs.length} -> ${keptDirs.join(', ')}`);
    const sampleConvert = [...new Set(plan.convertWebp.map((e) => topAcceptanceDir(e.path)).filter(Boolean))].sort();
    if (sampleConvert.length) console.log(`[asset-archive] 转 WebP 目录：${sampleConvert.join(', ')}`);
    return 0;
  }

  const cwebp = plan.convertWebp.length ? findCwebpBinary() : null;
  if (plan.convertWebp.length && !cwebp) {
    console.error('[asset-archive] FAIL：需要 cwebp 但未找到可执行文件');
    return 1;
  }

  const nowIso = new Date().toISOString();
  const archiveMap = new Map((manifest.archive?.entries || []).map((e) => [e.path, e]));
  const conversionMap = new Map((manifest.conversion?.entries || []).map((e) => [e.to, e]));
  const compressedMap = new Map((manifest.compressed?.entries || []).map((e) => [e.to, e]));

  fs.mkdirSync(archiveRoot, { recursive: true });
  let archivedCount = 0;
  let archivedBytes = 0;
  for (const item of plan.archive) {
    const src = path.join(root, item.path);
    const dest = path.join(archiveRoot, item.path);
    const sha256 = sha256File(src);
    const bytes = fs.statSync(src).size;
    if (fs.existsSync(dest)) {
      const destSha = sha256File(dest);
      if (destSha !== sha256) {
        console.error(`[asset-archive] FAIL：冷存已存在且 sha256 不一致，中止：${item.path}`);
        return 1;
      }
    } else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      if (sha256File(dest) !== sha256) {
        console.error(`[asset-archive] FAIL：复制后 sha256 校验失败，中止：${item.path}`);
        return 1;
      }
    }
    fs.unlinkSync(src);
    const convEntry = conversionMap.get(item.path);
    const compEntry = compressedMap.get(item.path);
    if (convEntry) {
      conversionMap.set(item.path, { ...convEntry, archived: true, archivePath: item.path, archivedAt: nowIso });
    } else if (compEntry) {
      compressedMap.set(item.path, { ...compEntry, archived: true, archivePath: item.path, archivedAt: nowIso });
    } else {
      archiveMap.set(item.path, {
        path: item.path,
        archivePath: item.path,
        sha256,
        bytes,
        archivedAt: nowIso,
        reason: item.reason,
      });
    }
    archivedCount += 1;
    archivedBytes += bytes;
  }

  let convertedCount = 0;
  let savedBytes = 0;
  for (const item of plan.convertWebp) {
    const src = path.join(root, item.path);
    const dest = path.join(root, item.to);
    if (!fs.existsSync(src)) continue;
    if (fs.existsSync(dest)) {
      console.error(`[asset-archive] FAIL：WebP 目标已存在，中止：${item.to}`);
      return 1;
    }
    const originalSha256 = sha256File(src);
    const originalBytes = fs.statSync(src).size;
    cp.execFileSync(cwebp, ['-q', '65', '-m', '4', '-metadata', 'none', '-resize', '1280', '0', src, '-o', dest], { stdio: 'pipe' });
    let newBytes = fs.statSync(dest).size;
    if (newBytes >= originalBytes) {
      cp.execFileSync(cwebp, ['-q', '65', '-m', '4', '-metadata', 'none', src, '-o', dest], { stdio: 'pipe' });
      newBytes = fs.statSync(dest).size;
    }
    if (newBytes >= originalBytes) {
      fs.unlinkSync(dest);
      console.error(`[asset-archive] FAIL：WebP 未变小（${newBytes} >= ${originalBytes}），保留原 PNG：${item.path}`);
      return 1;
    }
    const newSha256 = sha256File(dest);
    fs.unlinkSync(src);
    conversionMap.set(item.to, {
      from: item.path,
      to: item.to,
      originalSha256,
      originalBytes,
      sha256: newSha256,
      bytes: newBytes,
      convertedAt: nowIso,
    });
    convertedCount += 1;
    savedBytes += originalBytes - newBytes;
  }

  const prunedDirs = pruneEmptyDirs(path.join(root, 'acceptance'));
  manifest.generatedAt = nowIso;
  manifest.archive.entries = [...archiveMap.values()].sort((a, b) => a.path.localeCompare(b.path));
  manifest.conversion.entries = [...conversionMap.values()].sort((a, b) => a.to.localeCompare(b.to));
  manifest.compressed.entries = [...compressedMap.values()].sort((a, b) => a.to.localeCompare(b.to));
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  clearEvidenceCache();

  const afterEntries = collectRepoEvidence(root);
  const afterWeight = evaluateWeight(afterEntries);
  console.log(`[asset-archive] DONE：归档 ${archivedCount} 文件（${mib(archivedBytes)}）、转 WebP ${convertedCount} 张（省 ${mib(savedBytes)}）、清理空目录 ${prunedDirs} 个`);
  console.log(`[asset-archive] 归档后仓内证据：${mib(afterWeight.total)} / limit ${mib(LIMITS.totalBytes)}（${afterEntries.length} 文件）`);
  return afterWeight.ok ? 0 : 1;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--gate')) process.exitCode = runGate();
  else if (args.includes('--verify')) process.exitCode = runVerify();
  else if (args.includes('--archive')) process.exitCode = runArchive(args);
  else if (args.includes('--list-archive')) {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
    for (const e of collectRestorableEntries(manifest)) console.log(`${e.path}\t${e.sha256}`);
  } else if (args.includes('--restore')) {
    const i = args.indexOf('--restore');
    const selector = args[i + 1] || '--all';
    process.exitCode = runRestore(selector, args.includes('--force'));
  } else {
    console.log('用法：node scripts/asset-archive.mjs --gate | --verify | --archive [--apply] [--keep-latest <dir>] [--webp-threshold-kb <N>] [--convert-dirs <csv>] | --list-archive | --restore <path|--all> [--force]');
    process.exitCode = 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
