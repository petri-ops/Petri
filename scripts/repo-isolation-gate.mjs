#!/usr/bin/env node
/**
 * scripts/repo-isolation-gate.mjs — gate:repo-isolation（S-08 · 2026-12-19）。
 *
 * 用户原则（2026-12-19）：7 个独立仓同层平级（peer），互不依赖、互不影响；宿主（Petri）是唯一组合点。
 *
 * 扫描 7 个同级独立仓（pin 定义）：
 *  1) package.json：禁跨仓 `@petri/*` 依赖、禁 file:/link:/workspace: 外指、禁跨仓包副本/包名；
 *  2) 源码（js/mjs/cjs/ts/tsx，注释不计）：禁引用 sibling 仓名/路径（`../petri-*` 等）、禁跨仓 `@petri/*` import；
 *  3) 白名单只允许 host-sdk `packages/vendor.lock.json` 声明范围（115 文件快照）：
 *     - 快照文件逐文件哈希与 lock 一致；快照目录不得出现 lock 之外文件；
 *     - 快照声明范围逐文件与 kernel pin（git show <pin>:<rel>，CI 供给态读 pin 产出的 packages/）内容一致
 *       → 落实 R1 选 c：「仅快照范围文件变更才需同步」；范围外 kernel 变更不要求重同步；
 *     - 源码 sibling 引用唯一例外：`petri-host-sdk/scripts/vendor-sync.mjs`（快照同步工具，不进 check/runtime）。
 *
 * 用法：node scripts/repo-isolation-gate.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const REPO_PINS = [
  { name: 'petri-kernel', pin: 'kernel-repo.pin.json' },
  { name: 'petri-host-sdk', pin: 'host-sdk-repo.pin.json' },
  { name: 'petri-runtime-kit', pin: 'runtime-kit-repo.pin.json' },
  { name: 'petri-pack-kit', pin: 'pack-kit-repo.pin.json' },
  { name: 'petri-shell-kit', pin: 'shell-kit-repo.pin.json' },
  { name: 'petri-skill-kit', pin: 'skill-kit-repo.pin.json' },
  { name: 'petri-copilot-ui', pin: 'copilot-ui-repo.pin.json' },
];
const SIBLING_REPOS = REPO_PINS.map((r) => r.name);
const CODE_EXTS = /\.(js|mjs|cjs|ts|tsx)$/;
// 源码 sibling 引用唯一例外（快照同步工具；仅按 vendor.lock 声明范围重写快照，不进 check/runtime/test）。
const ALLOWED_SIBLING_REF_FILES = new Map([['petri-host-sdk', new Set(['scripts/vendor-sync.mjs'])]]);
const ALLOWED_SIBLING_REF_LIST = ['petri-host-sdk/scripts/vendor-sync.mjs'];
const SNAPSHOT_SOURCE_REPO = 'petri-host-sdk';
const VENDOR_LOCK_REL = 'packages/vendor.lock.json';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** 注释剥离（保留字符串/模板字面量，避免把字面量里的 // 当注释）。 */
function stripComments(source) {
  let out = '';
  let state = 'code';
  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);
    const next = source.charAt(i + 1);
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line'; i += 2; continue; }
      if (ch === '/' && next === '*') { state = 'block'; i += 2; continue; }
      if (ch === "'" || ch === '"' || ch === '`') state = ch === "'" ? 'single' : ch === '"' ? 'double' : 'template';
      out += ch; i += 1; continue;
    }
    if (state === 'line') {
      if (ch === '\n') { state = 'code'; out += '\n'; }
      i += 1; continue;
    }
    if (state === 'block') {
      if (ch === '*' && next === '/') { state = 'code'; i += 2; }
      else { if (ch === '\n') out += '\n'; i += 1; }
      continue;
    }
    out += ch;
    if (ch === '\\') {
      if (i + 1 < source.length) { out += source[i + 1]; i += 2; continue; }
      i += 1; continue;
    }
    if ((state === 'single' && ch === "'") || (state === 'double' && ch === '"') || (state === 'template' && ch === '`')) state = 'code';
    i += 1;
  }
  return out;
}

/** 导出供 HK-01 负测：源码 sibling 引用 / 跨仓 @petri import。 */
export function findSourceViolations(repoName, rel, rawText, ownNames) {
  const violations = [];
  const code = stripComments(String(rawText || ''));
  for (const sibling of SIBLING_REPOS) {
    if (sibling === repoName) continue;
    const re = new RegExp(`(?<![A-Za-z0-9_-])${sibling.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`);
    if (re.test(code)) violations.push(`${rel}: 引用 sibling 仓 ${sibling}`);
  }
  const specRe = /(?:require\s*\(\s*|from\s+|import\s*\(\s*|import\s+)['"](@petri\/[^'"]+)['"]/g;
  let m;
  while ((m = specRe.exec(code)) !== null) {
    const pkg = m[1].match(/^(@petri\/[^/]+)/);
    if (pkg && !ownNames.has(pkg[1])) violations.push(`${rel}: 跨仓 import ${pkg[1]}`);
  }
  return [...new Set(violations)];
}

function walkFiles(dir, filter, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    if (entry.isDirectory() && entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, filter, out);
    else if (filter(entry.name)) out.push(full);
  }
  return out;
}

function packageViolations(rel, pj, ownNames) {
  const violations = [];
  if (typeof pj.name === 'string' && pj.name.startsWith('@petri/') && !ownNames.has(pj.name)) {
    violations.push(`${rel}: 跨仓包副本/包名 ${pj.name}`);
  }
  const depFields = [
    ['dependencies', pj.dependencies],
    ['devDependencies', pj.devDependencies],
    ['peerDependencies', pj.peerDependencies],
    ['optionalDependencies', pj.optionalDependencies],
  ];
  for (const [field, fieldDeps] of depFields) {
    for (const [dep, spec] of Object.entries(fieldDeps || {})) {
      if (dep.startsWith('@petri/') && !ownNames.has(dep)) violations.push(`${rel}: 跨仓依赖 ${dep} (${field})`);
      const s = String(spec || '');
      if (/^(?:file|link|workspace):/.test(s) && (s.startsWith('workspace:') || /petri-|\.\./.test(s))) {
        violations.push(`${rel}: 跨仓依赖 spec ${dep}=${s}`);
      }
    }
  }
  return violations;
}

function readVendorLock(hostDir) {
  const lockPath = path.join(hostDir, VENDOR_LOCK_REL);
  if (!fs.existsSync(lockPath)) return null;
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const files = new Set();
  for (const group of Object.values(lock.groups || {})) {
    for (const rel of Object.keys(group || {})) files.add(rel);
  }
  return { lock, files };
}

function verifySnapshotAgainstKernel({ hostDir, lockInfo, kernelDir, kernelPinCommit, violations }) {
  const { lock, files } = lockInfo;
  let verified = 0;
  let uncomparable = 0;
  if (lock.kind !== 'petri-host-sdk-vendor-lock') violations.push(`${VENDOR_LOCK_REL} kind 非法`);
  if (lock.sourceRepo !== '../petri-kernel') violations.push(`${VENDOR_LOCK_REL} sourceRepo=${lock.sourceRepo}（应为 ../petri-kernel）`);
  const kernelGit = fs.existsSync(path.join(kernelDir, '.git'));
  for (const [groupName, groupFiles] of Object.entries(lock.groups || {})) {
    for (const [rel, expected] of Object.entries(groupFiles || {})) {
      const abs = path.join(hostDir, rel);
      if (!fs.existsSync(abs)) {
        // CI 供给态仅含 packages/：host-sdk 的 docs/ 快照文件（如 ORCH-2 ADR）不在包 tarball 内，
        // 且 kernel 侧同路径也不在（无 .git 且文件缺失）→ 与 kernel 侧同语义走不可比；
        // 完整检出（kernel 有 .git 或 kernel 侧文件在场）仍硬校验缺失。
        const kernelHas = fs.existsSync(path.join(kernelDir, rel));
        if (!kernelGit && !kernelHas) { uncomparable += 1; continue; }
        violations.push(`host-sdk 快照缺失 ${rel}`);
        continue;
      }
      if (sha256(fs.readFileSync(abs)) !== expected) { violations.push(`host-sdk 快照被修改 ${rel}（sha256 != vendor.lock）`); continue; }
      let kernelBuf = null;
      if (kernelGit) {
        try {
          kernelBuf = execFileSync('git', ['-C', kernelDir, 'show', `${kernelPinCommit}:${rel}`], { maxBuffer: 64 * 1024 * 1024 });
        } catch {
          violations.push(`kernel@pin(${kernelPinCommit.slice(0, 7)}) 缺少快照范围文件 ${rel}`);
          continue;
        }
      } else {
        const kAbs = path.join(kernelDir, rel);
        if (!fs.existsSync(kAbs)) { uncomparable += 1; continue; } // CI 供给仅含 packages/：docs/ ADR 不在包 tarball 内
        kernelBuf = fs.readFileSync(kAbs);
      }
      if (sha256(kernelBuf) !== expected) {
        violations.push(`host-sdk 快照与 kernel pin 不一致（仅快照范围文件变更才需同步：kernel 提交后于 host-sdk 运行 npm run vendor:sync 并更新 pin）: ${rel}`);
      } else {
        verified += 1;
      }
    }
    const groupAbs = path.join(hostDir, groupName);
    if (fs.existsSync(groupAbs) && fs.lstatSync(groupAbs).isDirectory()) {
      for (const f of walkFiles(groupAbs, () => true)) {
        const rel = path.relative(hostDir, f).split(path.sep).join('/');
        if (!files.has(rel)) violations.push(`host-sdk 快照目录出现 vendor.lock 之外文件 ${rel}`);
      }
    }
  }
  return { verified, uncomparable };
}

export function scanRepoIsolation(rootDir = ROOT) {
  const violations = [];
  const reposScanned = [];
  let filesScanned = 0;
  let vendorLockFiles = 0;
  let verifiedSnapshotFiles = 0;
  let uncomparableSnapshotFiles = 0;
  const loadedPins = [];
  for (const spec of REPO_PINS) {
    const pinPath = path.join(rootDir, spec.pin);
    if (!fs.existsSync(pinPath)) { violations.push(`缺少 pin ${spec.pin}`); continue; }
    let pin;
    try { pin = JSON.parse(fs.readFileSync(pinPath, 'utf8')); }
    catch (e) { violations.push(`${spec.pin} 不可解析：${e.message}`); continue; }
    if (pin.repo !== `../${spec.name}`) { violations.push(`${spec.pin} repo=${pin.repo}（应为 ../${spec.name}）`); continue; }
    const repoDir = path.resolve(rootDir, pin.repo);
    if (!fs.existsSync(repoDir) || !fs.existsSync(path.join(repoDir, 'packages'))) {
      violations.push(`${spec.name}: 目录或 packages/ 缺失（${pin.repo}）`);
      continue;
    }
    const ownNames = new Set(Object.keys(pin.packages || {}));
    loadedPins.push({ name: spec.name, repoDir, ownNames, commit: pin.commit });
  }
  const kernelEntry = loadedPins.find((p) => p.name === 'petri-kernel');
  for (const { name, repoDir, ownNames } of loadedPins) {
    reposScanned.push(name);
    let lockInfo = null;
    if (name === SNAPSHOT_SOURCE_REPO) {
      lockInfo = readVendorLock(repoDir);
      if (!lockInfo) {
        violations.push(`${name}: 缺少 ${VENDOR_LOCK_REL}`);
      } else {
        vendorLockFiles = lockInfo.files.size;
        if (kernelEntry) {
          const snap = verifySnapshotAgainstKernel({
            hostDir: repoDir,
            lockInfo,
            kernelDir: kernelEntry.repoDir,
            kernelPinCommit: kernelEntry.commit,
            violations,
          });
          verifiedSnapshotFiles = snap.verified;
          uncomparableSnapshotFiles = snap.uncomparable;
        }
      }
    }
    const allowedRefs = ALLOWED_SIBLING_REF_FILES.get(name) || new Set();
    for (const file of walkFiles(repoDir, (f) => f === 'package.json')) {
      const rel = path.relative(repoDir, file).split(path.sep).join('/');
      if (lockInfo && lockInfo.files.has(rel)) continue; // host-sdk 快照声明范围（受控副本）
      let pj;
      try { pj = JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch (e) { violations.push(`${name}/${rel}: package.json 不可解析：${e.message}`); continue; }
      filesScanned += 1;
      violations.push(...packageViolations(`${name}/${rel}`, pj, ownNames));
    }
    for (const file of walkFiles(repoDir, (f) => CODE_EXTS.test(f))) {
      const rel = path.relative(repoDir, file).split(path.sep).join('/');
      if (lockInfo && lockInfo.files.has(rel)) continue; // host-sdk 快照声明范围（受控副本）
      filesScanned += 1;
      if (allowedRefs.has(rel)) continue; // 同步工具唯一源码例外
      const raw = fs.readFileSync(file, 'utf8');
      violations.push(...findSourceViolations(name, rel, raw, ownNames));
    }
  }
  const uniqueViolations = [...new Set(violations)];
  return {
    ok: uniqueViolations.length === 0,
    reposScanned,
    filesScanned,
    vendorLockFiles,
    verifiedSnapshotFiles,
    uncomparableSnapshotFiles,
    whitelistedSiblingRefFiles: ALLOWED_SIBLING_REF_LIST.slice().sort(),
    violations: uniqueViolations,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const summary = scanRepoIsolation();
  if (process.argv.includes('--json')) console.log(JSON.stringify(summary, null, 2));
  else if (summary.ok) {
    console.log(`[repo-isolation] PASS（${summary.reposScanned.length} 仓 / ${summary.filesScanned} 文件 / 0 违规；host-sdk vendor.lock 白名单 ${summary.vendorLockFiles} 文件，与 kernel pin 对齐 ${summary.verifiedSnapshotFiles} + CI 不可比 ${summary.uncomparableSnapshotFiles}）`);
  } else {
    console.error(`[repo-isolation] FAIL（${summary.violations.length} 违规）：`);
    for (const v of summary.violations) console.error(`  - ${v}`);
  }
  if (!summary.ok) process.exitCode = 1;
}
