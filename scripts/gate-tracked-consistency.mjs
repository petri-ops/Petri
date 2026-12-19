#!/usr/bin/env node
/**
 * gate:tracked-consistency — 已跟踪文件引用的仓库内路径必须存在且已跟踪（BLOCK-511 S2.4）。
 *
 * 覆盖：
 *  ① test/impact-map.json 每条 rule.tests 与「具体路径」patterns（非 glob/非目录）；
 *  ② package.json scripts 中字面量指向的仓库内脚本/测试文件（scripts/*.{mjs,cjs,js,sh}、test/*.test.*）。
 * 在制未入库项走带 owner/date/reason 的豁免基线（acceptance/panoramic-remediation-2026-11-24/
 * tracked-consistency-exemptions.json），只减不增语义：新豁免须显式登记、不得自动添加。
 *
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-02 扩面（两类漂移各已出现 ≥2 次 → 转门禁）：
 *  ③ 源码树内已跟踪的运行产物（*.db / -wal / -shm / *.log / *.bak）= 0
 *     （先例：server/petri.db 在 host/server → server 目录迁移提交 579d149af 中被 git add 扫入）；
 *  ④ AGENTS.md 反引号内的仓库路径锚必须已跟踪（先例：规范 4 指向已删除的
 *     test/ipc-channels-registry.test.mjs；目录图指向已迁移的 host/server）；
 *  ⑤ AGENTS.md 写明的 host/packages 链接数与独立仓名必须与现读一致。
 *
 * 用法：node scripts/gate-tracked-consistency.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXEMPTIONS = path.join(ROOT, 'acceptance/panoramic-remediation-2026-11-24/tracked-consistency-exemptions.json');
const MAP = path.join(ROOT, 'test/impact-map.json');
const PKG = path.join(ROOT, 'package.json');
const AGENTS = path.join(ROOT, 'AGENTS.md');
const MOUNT_DIR = path.join(ROOT, 'host/packages');
const SRC_ROOTS = /^(test|src|server|libs|frontend|scripts|docs)\//;
const RUNTIME_ROOTS = /^(src|server|libs|frontend\/src|host|build|resources)\//;
const RUNTIME_ARTIFACT = /\.(db|db-wal|db-shm|log|bak)$/;
const ANCHOR_ROOTS =
  /^\.(?:agents|github|claude|codebuddy)\/|^(?:src|server|libs|frontend|test|scripts|docs|acceptance|resources|build|host|sidecars|evals|model3d|data)\//;

/** AGENTS.md 反引号内的仓库路径锚：跳过含 glob/模板字符（* { } < > |）的记号。 */
export function instructionAnchors(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/`([^`\s]+)`/g)) {
    const token = m[1];
    if (!ANCHOR_ROOTS.test(token) || /[*{}<>|]/.test(token)) continue;
    out.add(token);
  }
  return [...out];
}

export function analyze({ tracked, map, pkg, exemptions, agents, mountLinks } = {}) {
  const refs = [];
  const trackedList = [...(tracked || [])];
  const testsSet = new Set(trackedList);

  // ① impact-map
  for (const rule of map.rules || []) {
    for (const t of rule.tests || []) {
      if (typeof t === 'string' && t.startsWith('test/')) refs.push({ source: `${rule.id}.tests`, path: t });
    }
    for (const p of rule.patterns || []) {
      if (typeof p !== 'string' || !SRC_ROOTS.test(p)) continue;
      if (/[*{}?]/.test(p) || p.endsWith('/')) continue; // glob/目录跳过
      refs.push({ source: `${rule.id}.patterns`, path: p });
    }
  }

  // ② package.json scripts 字面量文件目标
  for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
    if (typeof cmd !== 'string') continue;
    const re = /((?:scripts|test)\/[A-Za-z0-9_./-]+\.(?:mjs|cjs|json|tsx|js|sh|ts)(?![A-Za-z]))|(\.?\/?(?:src|core|frontend|docs)\/[A-Za-z0-9_./-]+\.(?:mjs|cjs|json|tsx|js|ts)(?![A-Za-z]))/g;
    for (const m of cmd.matchAll(re)) {
      const p = (m[1] || m[2] || '').replace(/^\.\//, '');
      if (p) refs.push({ source: `package.json#${name}`, path: p });
    }
  }

  const exempt = new Set((exemptions?.items || []).map((x) => x.path));
  // 脚本目标的工作目录可能是 frontend/（--prefix frontend）或 .agents/skills/*/（skill 自带脚本）；
  // 这些前缀下存在的路径视为已解析，不算违规。
  const resolvedElsewhere = (p) =>
    testsSet.has(`frontend/${p}`) || [...testsSet].some((f) =>
      (f.startsWith('.agents/skills/') || f.includes('/.agents/skills/')) && f.endsWith(`/${p}`));
  const violations = refs
    .filter((r) => !testsSet.has(r.path) && !exempt.has(r.path) && !resolvedElsewhere(r.path))
    .map((v) => ({ ...v, reason: 'not tracked' }));

  // ③ 已跟踪运行产物
  for (const f of trackedList) {
    if (RUNTIME_ROOTS.test(f) && RUNTIME_ARTIFACT.test(f)) {
      violations.push({ source: 'tracked-runtime-artifact', path: f, reason: 'runtime artifact tracked' });
    }
  }

  // ④ AGENTS.md 路径锚 ⑤ 挂载计数与仓名
  const anchors = instructionAnchors(agents);
  if (typeof agents === 'string') {
    for (const token of anchors) {
      const resolved = testsSet.has(token) || trackedList.some((f) => f.startsWith(token.endsWith('/') ? token : `${token}/`));
      if (!resolved) violations.push({ source: 'AGENTS.md', path: token, reason: 'instruction anchor not tracked' });
    }
    if (Array.isArray(mountLinks)) {
      const declared = agents.match(/(\d+) 个包级符号链接/);
      if (!declared) {
        violations.push({ source: 'AGENTS.md', path: 'host/packages/', reason: 'mount count not declared' });
      } else if (Number(declared[1]) !== mountLinks.length) {
        violations.push({ source: 'AGENTS.md', path: 'host/packages/', reason: `mount count ${declared[1]} != actual ${mountLinks.length}` });
      }
      for (const repo of new Set(mountLinks.map((l) => l.repo).filter(Boolean))) {
        if (!agents.includes(repo)) violations.push({ source: 'AGENTS.md', path: 'host/packages/', reason: `repo ${repo} not listed` });
      }
    }
  }
  return { refs: refs.length, anchors: anchors.length, violations };
}

function readMountLinks() {
  if (!fs.existsSync(MOUNT_DIR)) return [];
  return fs.readdirSync(MOUNT_DIR, { withFileTypes: true })
    .filter((e) => e.isSymbolicLink())
    .map((e) => {
      const target = fs.readlinkSync(path.join(MOUNT_DIR, e.name)).replace(/\\/g, '/');
      const repoDir = target.split('/packages/')[0];
      return { name: e.name, repo: path.basename(repoDir).replace(/^petri-/, '') };
    });
}

function main() {
  const tracked = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean));
  const map = JSON.parse(fs.readFileSync(MAP, 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));
  const exemptions = fs.existsSync(EXEMPTIONS) ? JSON.parse(fs.readFileSync(EXEMPTIONS, 'utf8')) : { items: [] };
  const agents = fs.existsSync(AGENTS) ? fs.readFileSync(AGENTS, 'utf8') : undefined;
  const result = analyze({ tracked, map, pkg, exemptions, agents, mountLinks: readMountLinks() });
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
  if (result.violations.length) {
    console.error(`[tracked-consistency] FAIL：${result.violations.length} 处不一致：`);
    for (const v of result.violations.slice(0, 60)) console.error(`  - [${v.reason}] ${v.source} -> ${v.path}`);
    process.exitCode = 1;
  } else {
    console.log(`[tracked-consistency] PASS — ${result.refs} 处引用全部存在且已跟踪；运行产物 0；AGENTS.md 锚 ${result.anchors} 个全部可解析；挂载计数一致`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
