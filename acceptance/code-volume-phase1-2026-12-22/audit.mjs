#!/usr/bin/env node
// Phase 1 只读审计：历史测试/脚本引用与覆盖（CODE-VOLUME-PHASE1-2026-12-22）
// 零产品代码改动；只写本目录 DISPOSITION.json。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
function linesOf(p) {
  const s = fs.readFileSync(p, 'utf8');
  if (!s) return 0;
  const a = s.split('\n');
  if (a.length && a[a.length - 1] === '') a.pop();
  return a.length;
}
const TEXT_RE = /\.(js|mjs|cjs|ts|tsx|json|md|yml|yaml|txt|css|html|sh|ps1|sql|toml|xml|csv|example|template|R|py|swift|cs)$/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---- corpus（tracked 文本文件，≤2MB） ----
const tracked = git(['ls-files', '-z']).split('\0').filter(Boolean);
const corpus = [];
for (const rel of tracked) {
  if (!TEXT_RE.test(rel)) continue;
  if (rel === 'package-lock.json' || rel.endsWith('/package-lock.json')) continue;
  const abs = path.join(ROOT, rel);
  let st;
  try { st = fs.statSync(abs); } catch { continue; }
  if (st.size > 2 * 1024 * 1024) continue;
  let text;
  try { text = fs.readFileSync(abs, 'utf8'); } catch { continue; }
  corpus.push({ path: rel, lower: text.toLowerCase(), text });
}

// ---- impact-map ----
const impact = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/impact-map.json'), 'utf8'));
const rules = impact.rules || [];
const impactByTest = new Map();
const impactByPattern = new Map();
for (const r of rules) {
  for (const t of r.tests || []) {
    if (!impactByTest.has(t)) impactByTest.set(t, []);
    impactByTest.get(t).push(r.id);
  }
  for (const p of r.patterns || []) {
    if (!impactByPattern.has(p)) impactByPattern.set(p, []);
    impactByPattern.get(p).push(r.id);
  }
}

// ---- registry docs ----
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/DOC-REGISTRY.json'), 'utf8'));
const docsArr = Array.isArray(registry.documents) ? registry.documents : Object.values(registry.documents || {});

function refGroup(p) {
  if (p === 'package.json' || p === 'frontend/package.json' || p.startsWith('.github/')) return 'live-config';
  if (p === 'test/impact-map.json' || p === 'test/impact-map-coverage-baseline.json') return 'impact-map';
  if (p.startsWith('test/') || p.startsWith('scripts/') || p.startsWith('.agents/')) return 'live-test-script';
  if (p.startsWith('src/') || p.startsWith('server/') || p.startsWith('frontend/') || p.startsWith('libs/') || p === 'electron-builder.yml' || p.startsWith('build/')) return 'live-code';
  if (p.startsWith('docs/') || p === 'README.md' || p === 'AGENTS.md' || p === 'CHANGELOG.md') return 'docs';
  if (p.startsWith('acceptance/')) return 'evidence';
  return 'other';
}
function wpDocsFor(n) {
  const pats = [`block${n}`, `block-${n}`];
  return docsArr.filter((d) => {
    const hay = `${d.id || ''} ${d.path || ''} ${d.truthDomain || ''}`.toLowerCase();
    return pats.some((p) => hay.includes(p));
  }).map((d) => ({ id: d.id, status: d.status, path: d.path }));
}

const testRels = tracked.filter((p) => /^test\/block\d+[^/]*\.test\.(mjs|cjs|js)$/.test(p)).sort();
const helperRels = tracked.filter((p) => /^test\/(?:helpers\/)?block\d+[^/]*\.(mjs|cjs|js)$/.test(p) && !/\.test\./.test(p)).sort();
const blockScriptRels = tracked.filter((p) => /^scripts\/block\d+[^/]*\.(mjs|cjs|js|ps1)$/.test(p)).sort();
const g0ScriptRels = tracked.filter((p) => /^scripts\/g0-[^/]*\.(mjs|cjs|js|ps1)$/.test(p)).sort();
const allTargets = [...testRels, ...helperRels, ...blockScriptRels, ...g0ScriptRels];
const targetSet = new Set(allTargets);
const corpusByPath = new Map(corpus.map((c) => [c.path, c]));
function realMention(testPath, needles) {
  const c = corpusByPath.get(testPath);
  if (!c) return false;
  for (const line of c.text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("*") || t.startsWith("//") || t.startsWith("/*")) continue;
    const low = t.toLowerCase();
    for (const n of needles) if (low.includes(n)) return true;
  }
  return false;
}

const entries = [];
for (const rel of allTargets) {
  const abs = path.join(ROOT, rel);
  const base = path.basename(rel);
  const baseLower = base.toLowerCase();
  const baseNoExt = base.replace(/\.(mjs|cjs|js|ps1)$/, '').toLowerCase();
  const blockMatch = /^block(\d+)/.exec(base);
  const blockNum = blockMatch ? Number(blockMatch[1]) : null;
  const isG0 = base.startsWith('g0-');
  const exactNeedles = new Set([baseLower]);
  if (isG0) {
    exactNeedles.add(baseNoExt);
    const stem = baseNoExt.replace(/-acceptance$/, '').replace(/-driver$/, '').replace(/-observation$/, '').replace(/-prototype$/, '');
    if (stem.length >= 6) exactNeedles.add(stem);
  } else {
    exactNeedles.add(baseNoExt);
  }
  const tagRegex = blockNum != null ? new RegExp(`\\bblock-?${blockNum}\\b`, 'i') : null;
  const g0Regex = isG0 ? new RegExp(`(^|[^a-z0-9-])${esc(baseNoExt)}([^a-z0-9-]|$)`, 'i') : null;
  const isTestFile = rel.startsWith("test/") && /\.test\./.test(rel);
  const matches = (lower) => {
    for (const n of exactNeedles) if (lower.includes(n)) return true;
    if (isTestFile && tagRegex && tagRegex.test(lower)) return true;
    if (isTestFile && g0Regex && g0Regex.test(lower)) return true;
    return false;
  };
  const hits = { 'live-config': [], 'impact-map': [], 'live-test-script': [], 'live-code': [], docs: [], evidence: [], other: [] };
  const targetRefs = [];
  let occurrences = 0;
  for (const c of corpus) {
    if (c.path === rel) continue;
    if (!matches(c.lower)) continue;
    occurrences++;
    if (targetSet.has(c.path)) { targetRefs.push(c.path); continue; }
    hits[refGroup(c.path)].push(c.path);
  }
  const text = fs.readFileSync(abs, 'utf8');
  const skip = /(?:^|\s)(?:test|it|describe)\.skip\(|\bskip:\s*true\b/m.test(text);
  const testCount = (text.match(/^\s*(?:test|it)\s*\(/gm) || []).length;
  const productRefs = (text.match(/['"](?:\.\.\/)*(?:server|src|frontend|libs|vendor)\//g) || []).length;
  let lastCommit = '';
  try { lastCommit = git(['log', '-1', '--format=%cs', '--', rel]).trim(); } catch { /* ignore */ }
  const impactTests = impactByTest.get(rel) || [];
  const impactPatterns = impactByPattern.get(rel) || [];
  const kind = rel.startsWith('test/') ? (helperRels.includes(rel) ? 'block-helper' : 'test') : isG0 ? 'g0-script' : 'block-script';
  const testRefsReal = targetRefs.filter((r) => r.startsWith("test/") && realMention(r, exactNeedles));
  entries.push({
    path: rel,
    kind,
    lines: linesOf(abs),
    blockNum,
    skip,
    testCount,
    productRefs,
    lastCommit,
    impactRules: [...new Set([...impactTests, ...impactPatterns])],
    impactAsTest: impactTests.length > 0,
    impactAsPattern: impactPatterns.length > 0,
    wpDocs: blockNum != null ? wpDocsFor(blockNum) : [],
    refs: {
      liveConfig: hits['live-config'].length,
      impactMap: hits['impact-map'].length,
      liveTestScript: hits['live-test-script'].length,
      liveCode: hits['live-code'].length,
      docs: hits.docs.length,
      evidence: hits.evidence.length,
      other: hits.other.length,
      targetRefs: targetRefs.length,
      liveSamples: [...hits['live-config'], ...hits['live-test-script'], ...hits['live-code']].slice(0, 6),
      docSamples: hits.docs.slice(0, 4),
      evidenceSamples: hits.evidence.slice(0, 3),
      targetSamples: targetRefs.slice(0, 5),
    },
    _edges: targetRefs,
    _testRefsReal: testRefsReal,
    _needles: [...exactNeedles],
  });
}

// ---- 脚本活性传递：roots = 非目标来源的 live-config / live-test-script / live-code ----
const liveSet = new Set();
for (const e of entries) {
  if (e.kind !== 'block-script' && e.kind !== 'g0-script') continue;
  if (e.refs.liveConfig > 0 || e.refs.liveTestScript > 0 || e.refs.liveCode > 0 || e._testRefsReal.length > 0) liveSet.add(e.path);
}
// edges: targetRefs of e are targets that reference e → if A references B and A live → B live
const byPath = new Map(entries.map((e) => [e.path, e]));
let changed = true;
while (changed) {
  changed = false;
  for (const e of entries) {
    if (e.kind !== 'block-script' && e.kind !== 'g0-script') continue;
    if (liveSet.has(e.path)) continue;
    for (const r of e._edges) {
      if (liveSet.has(r)) { liveSet.add(e.path); changed = true; break; }
    }
  }
}
for (const e of entries) {
  if (e.kind === 'test') {
    e.disposition = e.skip ? 'review-dormant' : 'keep-active';
  } else if (e.kind === 'block-helper') {
    e.disposition = (e._testRefsReal.length > 0 || e.refs.liveTestScript > 0 || e.refs.liveConfig > 0 || e.refs.liveCode > 0 || e._edges.some((r) => liveSet.has(r))) ? 'keep-active' : (e.refs.docs > 0 || e.refs.evidence > 0 ? 'archive-candidate' : 'review-unreferenced');
  } else {
    if (liveSet.has(e.path)) e.disposition = 'keep-active';
    else if (e.refs.impactMap > 0) e.disposition = 'impact-only';
    else if (e.refs.docs > 0 || e.refs.evidence > 0) e.disposition = 'archive-candidate';
    else e.disposition = 'delete-candidate';
  }
  delete e._edges; delete e._testRefsReal; delete e._needles;
}

const summary = {};
for (const kind of ['test', 'block-helper', 'block-script', 'g0-script']) {
  const arr = entries.filter((e) => e.kind === kind);
  const byDisp = {};
  for (const e of arr) {
    const k = e.disposition;
    if (!byDisp[k]) byDisp[k] = { files: 0, lines: 0 };
    byDisp[k].files++;
    byDisp[k].lines += e.lines;
  }
  summary[kind] = { files: arr.length, lines: arr.reduce((a, e) => a + e.lines, 0), byDisposition: byDisp };
}
const testStats = {
  total: entries.filter((e) => e.kind === 'test').length,
  skip: entries.filter((e) => e.kind === 'test' && e.skip).length,
  impactAsTest: entries.filter((e) => e.kind === 'test' && e.impactAsTest).length,
  impactPatternOnly: entries.filter((e) => e.kind === 'test' && !e.impactAsTest && e.impactAsPattern).length,
  impactNone: entries.filter((e) => e.kind === 'test' && !e.impactAsTest && !e.impactAsPattern).map((e) => e.path),
  productRefsZero: entries.filter((e) => e.kind === 'test' && e.productRefs === 0).map((e) => ({ path: e.path, lines: e.lines, testCount: e.testCount })),
  zeroTestCount: entries.filter((e) => e.kind === 'test' && e.testCount === 0).map((e) => e.path),
  oldest: entries.filter((e) => e.kind === 'test').sort((a, b) => (a.lastCommit || '').localeCompare(b.lastCommit || ''))[0]?.lastCommit,
  newest: entries.filter((e) => e.kind === 'test').sort((a, b) => (b.lastCommit || '').localeCompare(a.lastCommit || ''))[0]?.lastCommit,
};
const out = {
  generatedAt: new Date().toISOString(),
  head: git(['rev-parse', '--short', 'HEAD']).trim(),
  targets: {
    tests: testRels.length,
    helpers: helperRels.length,
    blockScripts: blockScriptRels.length,
    g0Scripts: g0ScriptRels.length,
    totalFiles: entries.length,
    totalLines: entries.reduce((a, e) => a + e.lines, 0),
  },
  summary,
  testStats,
  nonKeep: entries.filter((e) => e.disposition !== 'keep-active').sort((a, b) => b.lines - a.lines),
  entries,
};
fs.writeFileSync(path.join(HERE, 'DISPOSITION.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({
  targets: out.targets,
  summary,
  testStats,
  nonKeep: out.nonKeep.map((e) => ({ path: e.path, lines: e.lines, kind: e.kind, disp: e.disposition, live: e.refs.liveSamples.slice(0, 3), target: e.refs.targetSamples.slice(0, 3), docs: e.refs.docs, ev: e.refs.evidence, impact: e.refs.impactMap })),
}, null, 2));
