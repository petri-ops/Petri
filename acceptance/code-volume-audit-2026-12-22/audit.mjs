#!/usr/bin/env node
// 只读代码体积与重复度盘点（CODE-VOLUME-AUDIT-2026-12-22）
// 零写产品代码；仅在本目录输出 metrics.json / *.tsv。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage', '__snapshots__', '.cache']);

function walk(dir, exts, opts = {}) {
  const out = [];
  const abs = path.isAbsolute(dir) ? dir : path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  const stack = [abs];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(cur, e.name);
      if (e.isSymbolicLink()) {
        if (!opts.followSymlinks) continue;
      }
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        stack.push(p);
      } else if (e.isFile()) {
        if (exts && !exts.some((x) => e.name.endsWith(x))) continue;
        out.push(p);
      }
    }
  }
  return out;
}

function rel(p) { return path.relative(ROOT, p).split(path.sep).join('/'); }
function bytesOf(p) { try { return fs.statSync(p).size; } catch { return 0; } }
function textOf(p) { return fs.readFileSync(p, 'utf8'); }
function lineStats(p) {
  const s = textOf(p);
  if (!s) return { lines: 0, nonBlank: 0, bytes: 0 };
  const arr = s.split('\n');
  if (arr.length && arr[arr.length - 1] === '') arr.pop();
  let nonBlank = 0;
  for (const l of arr) if (l.trim()) nonBlank++;
  return { lines: arr.length, nonBlank, bytes: Buffer.byteLength(s) };
}
function pct(a, b) { return b ? Math.round((a / b) * 1000) / 10 : 0; }
function sum(arr, fn) { return arr.reduce((a, x) => a + fn(x), 0); }
function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return Math.round(sorted[base] + (sorted[base + 1] !== undefined ? rest * (sorted[base + 1] - sorted[base]) : 0));
}
function normWs(s) { return s.trim().replace(/\s+/g, ' '); }

const layerDefs = [
  { key: 'frontend', label: '前端生产', dirs: ['frontend/src'], exts: ['.ts', '.tsx', '.css'], exclude: (r) => /\.test\.(ts|tsx)$/.test(r) },
  { key: 'frontendTest', label: '前端测试', dirs: ['frontend/src'], exts: ['.ts', '.tsx'], only: (r) => /\.test\.(ts|tsx)$/.test(r) },
  { key: 'server', label: '服务层', dirs: ['server'], exts: ['.js'], exclude: (r) => /\.test\./.test(r) },
  { key: 'shell', label: 'Electron壳层', dirs: ['src'], exts: ['.js'], exclude: (r) => r.startsWith('src/database/') || r.startsWith('src/migrations/') },
  { key: 'data', label: '数据层(SQL+database)', dirs: ['src/migrations', 'src/database'], exts: ['.sql', '.js'] },
  { key: 'libs', label: '共享库', dirs: ['libs'], exts: ['.js'] },
  { key: 'scripts', label: '工程脚本', dirs: ['scripts'], exts: ['.js', '.mjs', '.cjs'] },
  { key: 'test', label: 'Node测试', dirs: ['test'], exts: ['.js', '.mjs', '.cjs'] },
  { key: 'sidecars', label: 'sidecars', dirs: ['sidecars'], exts: ['.js', '.mjs', '.swift', '.cs', '.py', '.sh'] },
  { key: 'evals', label: 'evals', dirs: ['evals'], exts: ['.js', '.mjs', '.ts'] },
];

const layerFiles = {};
const layerStats = {};
for (const def of layerDefs) {
  const files = [];
  for (const d of def.dirs) {
    for (const p of walk(d, def.exts)) {
      const r = rel(p);
      if (def.exclude && def.exclude(r)) continue;
      if (def.only && !def.only(r)) continue;
      const st = lineStats(p);
      files.push({ path: r, abs: p, ...st });
    }
  }
  layerFiles[def.key] = files;
  layerStats[def.key] = {
    label: def.label,
    files: files.length,
    lines: sum(files, (f) => f.lines),
    nonBlank: sum(files, (f) => f.nonBlank),
    bytes: sum(files, (f) => f.bytes),
  };
}

const prodKeys = ['frontend', 'server', 'shell', 'data', 'libs'];
const prodFiles = prodKeys.flatMap((k) => layerFiles[k]).sort((a, b) => b.lines - a.lines);
const prodTotal = sum(prodFiles, (f) => f.lines);
const prodNonBlank = sum(prodFiles, (f) => f.nonBlank);
const testFilesAll = [...layerFiles.frontendTest, ...layerFiles.test];
const testTotal = sum(testFilesAll, (f) => f.lines);
const scriptsTotal = layerStats.scripts.lines;
const mainTotal = prodTotal + testTotal + scriptsTotal + layerStats.sidecars.lines + layerStats.evals.lines;
// prodFiles already includes data; add sidecars/evals only in mainTotal aux.

const allProdSizes = prodFiles.map((f) => f.lines).sort((a, b) => a - b);
const sizeDist = {
  count: prodFiles.length,
  avg: Math.round(prodTotal / prodFiles.length),
  median: quantile(allProdSizes, 0.5),
  p90: quantile(allProdSizes, 0.9),
  p99: quantile(allProdSizes, 0.99),
  max: allProdSizes[allProdSizes.length - 1],
  gt300: prodFiles.filter((f) => f.lines > 300).length,
  gt300Lines: sum(prodFiles.filter((f) => f.lines > 300), (f) => f.lines),
  gt500: prodFiles.filter((f) => f.lines > 500).length,
  gt500Lines: sum(prodFiles.filter((f) => f.lines > 500), (f) => f.lines),
  gt700: prodFiles.filter((f) => f.lines > 700).length,
  gt700Lines: sum(prodFiles.filter((f) => f.lines > 700), (f) => f.lines),
  gt1000: prodFiles.filter((f) => f.lines > 1000).length,
  gt1000Lines: sum(prodFiles.filter((f) => f.lines > 1000), (f) => f.lines),
  lt40: prodFiles.filter((f) => f.lines < 40).length,
  lt40Lines: sum(prodFiles.filter((f) => f.lines < 40), (f) => f.lines),
  lt80: prodFiles.filter((f) => f.lines < 80).length,
  lt80Lines: sum(prodFiles.filter((f) => f.lines < 80), (f) => f.lines),
  dtsFiles: prodFiles.filter((f) => f.path.endsWith('.d.ts')).map((f) => ({ path: f.path, lines: f.lines })),
};

const hotspots = {
  overall: prodFiles.filter((f) => !f.path.endsWith('.d.ts')).slice(0, 30).map((f) => ({ path: f.path, lines: f.lines, nonBlank: f.nonBlank })),
  css: prodFiles.filter((f) => f.path.endsWith('.css')).slice(0, 15).map((f) => ({ path: f.path, lines: f.lines })),
  server: prodFiles.filter((f) => f.path.startsWith('server/')).slice(0, 15).map((f) => ({ path: f.path, lines: f.lines })),
  frontend: prodFiles.filter((f) => f.path.startsWith('frontend/') && !f.path.endsWith('.css') && !f.path.endsWith('.d.ts')).slice(0, 15).map((f) => ({ path: f.path, lines: f.lines })),
  shell: prodFiles.filter((f) => f.path.startsWith('src/')).slice(0, 10).map((f) => ({ path: f.path, lines: f.lines })),
};

function dirBreakdown(dir, exts, exclude) {
  const abs = path.join(ROOT, dir);
  const rows = [];
  if (!fs.existsSync(abs)) return rows;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    if (!e.isDirectory() || SKIP_DIRS.has(e.name)) continue;
    const sub = path.join(dir, e.name);
    const files = walk(sub, exts).filter((p) => !exclude || !exclude(rel(p)));
    rows.push({ dir: sub, files: files.length, lines: sum(files, (p) => lineStats(p).lines) });
  }
  return rows.sort((a, b) => b.lines - a.lines);
}

const dirs = {
  server: dirBreakdown('server', ['.js'], (r) => /\.test\./.test(r)),
  frontend: dirBreakdown('frontend/src', ['.ts', '.tsx', '.css'], (r) => /\.test\.(ts|tsx)$/.test(r)),
  components: dirBreakdown('frontend/src/components', ['.ts', '.tsx', '.css'], (r) => /\.test\.(ts|tsx)$/.test(r)),
  helpers: dirBreakdown('server/helpers', ['.js']),
  pages: dirBreakdown('frontend/src/pages', ['.ts', '.tsx', '.css'], (r) => /\.test\.(ts|tsx)$/.test(r)),
  src: dirBreakdown('src', ['.js'], (r) => r.startsWith('src/database/') || r.startsWith('src/migrations/')),
};

// ---------- 重复度：CSS ----------
function sha1(s) { return crypto.createHash('sha1').update(s).digest('hex'); }

function analyzeCss() {
  const files = prodFiles.filter((f) => f.path.endsWith('.css'));
  const selectorMap = new Map();
  const lineMap = new Map();
  let selectorOcc = 0;
  const windows = new Map();
  let windowTotal = 0;
  for (const f of files) {
    const lines = textOf(f.abs).split('\n');
    const norm = [];
    for (const raw of lines) {
      const t = raw.trim();
      if (!t || t.startsWith('/*') || t.startsWith('*') || t.startsWith('//')) continue;
      const n = normWs(t);
      norm.push(n);
      if (n.endsWith('{') && !n.startsWith('@')) {
        const sel = n.slice(0, -1).trim();
        if (sel) {
          selectorOcc++;
          if (!selectorMap.has(sel)) selectorMap.set(sel, { files: new Set(), count: 0 });
          const o = selectorMap.get(sel);
          o.files.add(f.path);
          o.count++;
        }
      } else if (n.length >= 14) {
        if (!lineMap.has(n)) lineMap.set(n, { files: new Set(), count: 0 });
        const o = lineMap.get(n);
        o.files.add(f.path);
        o.count++;
      }
    }
    for (let i = 0; i + 8 <= norm.length; i++) {
      const win = norm.slice(i, i + 8).join('\n');
      const h = sha1(win);
      windowTotal++;
      if (!windows.has(h)) windows.set(h, { files: new Set(), sample: norm.slice(i, i + 3).join(' | ') });
      windows.get(h).files.add(f.path);
    }
  }
  const dupLineOcc = sum([...lineMap.values()], (o) => o.count) - lineMap.size;
  const totalLineOcc = sum([...lineMap.values()], (o) => o.count);
  const dupSelectors = [...selectorMap.entries()].filter(([, o]) => o.files.size > 1);
  const dupSelectorOcc = sum(dupSelectors, ([, o]) => o.count);
  const pairCount = new Map();
  const dupWindows = [];
  for (const [h, o] of windows) {
    if (o.files.size < 2) continue;
    dupWindows.push(h);
    const arr = [...o.files].slice(0, 8);
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const k = [arr[i], arr[j]].sort().join(' || ');
      if (!pairCount.has(k)) pairCount.set(k, { n: 0, sample: o.sample });
      pairCount.get(k).n++;
    }
  }
  return {
    files: files.length,
    lines: sum(files, (f) => f.lines),
    selectorOccurrences: selectorOcc,
    uniqueSelectors: selectorMap.size,
    duplicatedSelectorsAcrossFiles: dupSelectors.length,
    duplicatedSelectorOccurrences: dupSelectorOcc,
    duplicatedSelectorPct: pct(dupSelectorOcc, selectorOcc),
    topDuplicatedSelectors: dupSelectors.sort((a, b) => b[1].files.size - a[1].files.size || b[1].count - a[1].count).slice(0, 15).map(([sel, o]) => ({ selector: sel, files: o.files.size, count: o.count })),
    lineOccurrences: totalLineOcc,
    uniqueLines: lineMap.size,
    duplicatedLineOccurrences: dupLineOcc,
    duplicatedLinePct: pct(dupLineOcc, totalLineOcc),
    topDuplicatedLines: [...lineMap.entries()].filter(([, o]) => o.files.size > 1).sort((a, b) => b[1].count - a[1].count).slice(0, 15).map(([line, o]) => ({ line, files: o.files.size, count: o.count })),
    windowTotal,
    duplicateWindowOccurrences: sum([...windows.values()].filter((o) => o.files.size > 1), () => 1),
    duplicateWindowPct: pct(dupWindows.length, windows.size),
    topClonePairs: [...pairCount.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 15).map(([k, v]) => ({ pair: k, sharedWindows: v.n, approxLines: v.n * 8, sample: v.sample })),
  };
}

// ---------- 重复度：JS/TS ----------
function analyzeCode() {
  const files = prodFiles.filter((f) => /\.(js|ts|tsx)$/.test(f.path) && !f.path.endsWith('.d.ts'));
  const windows = new Map();
  let windowTotal = 0;
  const skipLine = (t) => {
    if (!t) return true;
    if (t.length < 12) return true;
    if (/^\/\/|^\/\*|^\*/.test(t)) return true;
    if (t === "'use strict';" || t === '"use strict";') return true;
    if (/^import\s|^export\s|^const\s+.*=\s*require\(|^let\s+.*=\s*require\(|^var\s+.*=\s*require\(/.test(t)) return true;
    if (/^[{}()\[\];,.\s]+$/.test(t)) return true;
    if (/^(try|else|do)\s*\{$|^\}\s*(catch|else|finally|while)\b/.test(t)) return true;
    if (/^module\.exports\s*=/.test(t)) return true;
    return false;
  };
  for (const f of files) {
    const kept = [];
    for (const raw of textOf(f.abs).split('\n')) {
      const n = normWs(raw);
      if (skipLine(n)) continue;
      kept.push(n);
    }
    for (let i = 0; i + 6 <= kept.length; i++) {
      const win = kept.slice(i, i + 6).join('\n');
      const h = sha1(win);
      windowTotal++;
      if (!windows.has(h)) windows.set(h, { files: new Set(), sample: kept.slice(i, i + 2).join(' | ') });
      windows.get(h).files.add(f.path);
    }
  }
  const dupHashes = [...windows.entries()].filter(([, o]) => o.files.size > 1);
  const pairCount = new Map();
  for (const [, o] of dupHashes) {
    const arr = [...o.files].slice(0, 6);
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const k = [arr[i], arr[j]].sort().join(' || ');
      if (!pairCount.has(k)) pairCount.set(k, { n: 0, sample: o.sample });
      pairCount.get(k).n++;
    }
  }
  const byHash = new Map();
  for (const f of files) {
    const h = sha1(textOf(f.abs));
    if (!byHash.has(h)) byHash.set(h, []);
    byHash.get(h).push(f.path);
  }
  const exactDuplicates = [...byHash.values()].filter((a) => a.length > 1);
  return {
    files: files.length,
    lines: sum(files, (f) => f.lines),
    windowsTotal: windowTotal,
    uniqueWindows: windows.size,
    duplicateWindows: dupHashes.length,
    duplicateWindowPct: pct(dupHashes.length, windows.size),
    topClonePairs: [...pairCount.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 20).map(([k, v]) => ({ pair: k, sharedWindows: v.n, approxLines: v.n * 6, sample: v.sample })),
    exactDuplicateFileGroups: exactDuplicates,
  };
}

const cssDup = analyzeCss();
const codeDup = analyzeCode();

// ---------- scripts / test 构成 ----------
function classifyScript(name) {
  if (/^block\d+/.test(name)) return 'block-* 历史工作包驱动';
  if (/^g0-/.test(name)) return 'g0-* 资格/验收';
  if (/^post-/.test(name)) return 'post-* 收口/契约';
  if (/^ui-/.test(name)) return 'ui-* 实机/走查';
  if (/^(gate|verify|validate|quality|check)/.test(name)) return 'gate/verify/quality';
  if (/^(kernel|host|runtime|pack|skill|copilot)-/.test(name)) return 'kit/仓相关';
  if (/^(build|release|upload|provision|pkg)/.test(name)) return 'build/release/供给';
  return '其他';
}
function groupBy(files, fn) {
  const m = new Map();
  for (const f of files) {
    const k = fn(path.basename(f.path));
    if (!m.has(k)) m.set(k, { key: k, files: 0, lines: 0 });
    const o = m.get(k);
    o.files++; o.lines += f.lines;
  }
  return [...m.values()].sort((a, b) => b.lines - a.lines);
}
const scriptGroups = groupBy(layerFiles.scripts, classifyScript);
const testGroups = groupBy(layerFiles.test, (n) => {
  if (/^block\d+/.test(n)) return 'block-* 历史工作包';
  if (/^post-/.test(n)) return 'post-*';
  if (/^(upg|nso|harness|qoder|w\d)/.test(n)) return '阶段计划(upg/nso/harness/qoder/w*)';
  if (/^g0-/.test(n)) return 'g0-*';
  if (/^ui-/.test(n)) return 'ui-*';
  return '其他';
});
const testFileNames = layerFiles.test.map((f) => f.path);
const testFileBreakdown = {
  totalMjs: layerFiles.test.length,
  testNamed: testFileNames.filter((p) => /\.test\.(mjs|cjs|js)$/.test(p)).length,
  helperNamed: testFileNames.filter((p) => !/\.test\.(mjs|cjs|js)$/.test(p)).length,
  blockNamed: testFileNames.filter((p) => /\/block\d+/.test(p)).length,
  blockLines: sum(layerFiles.test.filter((f) => /\/block\d+/.test(f.path)), (f) => f.lines),
};

// scripts 引用启发式
const corpusPaths = [];
for (const d of ['.agents/skills', '.github/workflows', 'test', 'scripts']) {
  for (const p of walk(d, ['.md', '.mjs', '.cjs', '.js', '.yml', '.yaml', '.json'])) corpusPaths.push(p);
}
for (const p of ['package.json', 'test/impact-map.json']) {
  const a = path.join(ROOT, p);
  if (fs.existsSync(a)) corpusPaths.push(a);
}
const corpusTexts = [];
for (const p of corpusPaths) {
  try { corpusTexts.push({ p, text: textOf(p) }); } catch { /* ignore */ }
}
const scriptRef = layerFiles.scripts.map((f) => {
  const base = path.basename(f.path);
  const re = new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  let refs = 0;
  for (const c of corpusTexts) {
    if (c.p === f.abs) continue;
    const m = c.text.match(re);
    if (m) refs += m.length;
  }
  return { path: f.path, lines: f.lines, refs };
});
const unreferencedScripts = scriptRef.filter((s) => s.refs === 0);

// ---------- 独立仓包矩阵 ----------
function packageLines(dir) {
  const files = walk(dir, ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.css'], { followSymlinks: false });
  return { files: files.length, lines: sum(files, (p) => lineStats(p).lines) };
}
const vendorRoot = path.join(ROOT, 'vendor');
const pkgEntries = [];
if (fs.existsSync(vendorRoot)) {
  for (const e of fs.readdirSync(vendorRoot, { withFileTypes: true })) {
    if (!e.isDirectory() && !e.isSymbolicLink()) continue;
    const linkPath = path.join(vendorRoot, e.name);
    let real;
    try { real = fs.realpathSync(linkPath); } catch { continue; }
    const pjPath = path.join(real, 'package.json');
    let pj = {};
    try { pj = JSON.parse(fs.readFileSync(pjPath, 'utf8')); } catch { /* ignore */ }
    const st = packageLines(linkPath);
    pkgEntries.push({
      dir: e.name,
      name: pj.name || e.name,
      version: pj.version || '',
      repo: path.basename(path.dirname(path.dirname(real))),
      ...st,
    });
  }
}
const refCorpus = [];
const addCorpus = (key, dirs, exts, filter) => {
  for (const d of dirs) for (const p of walk(d, exts)) {
    const r = rel(p);
    if (filter && !filter(r)) continue;
    refCorpus.push({ layer: key, path: r, text: textOf(p) });
  }
};
addCorpus('frontend', ['frontend/src'], ['.ts', '.tsx', '.css'], (r) => !/\.test\.(ts|tsx)$/.test(r));
addCorpus('server', ['server'], ['.js'], (r) => !/\.test\./.test(r));
addCorpus('shell', ['src'], ['.js']);
addCorpus('libs', ['libs'], ['.js']);
addCorpus('scripts', ['scripts'], ['.js', '.mjs', '.cjs']);
addCorpus('test', ['test'], ['.js', '.mjs', '.cjs']);
addCorpus('frontendTest', ['frontend/src'], ['.ts', '.tsx'], (r) => /\.test\.(ts|tsx)$/.test(r));
for (const p of ['package.json', 'frontend/package.json', 'electron-builder.yml', 'build/afterPack.js']) {
  const a = path.join(ROOT, p);
  if (fs.existsSync(a)) refCorpus.push({ layer: 'config', path: p, text: textOf(a) });
}
for (const p of walk('.github/workflows', ['.yml', '.yaml'])) refCorpus.push({ layer: 'config', path: rel(p), text: textOf(p) });

const packageMatrix = pkgEntries.map((p) => {
  const names = [p.name, `vendor/${p.dir}`].filter(Boolean);
  const runtime = new Set(); const testScript = new Set(); const layers = {};
  let occ = 0;
  for (const c of refCorpus) {
    let hit = false;
    for (const n of names) {
      if (!n) continue;
      if (c.text.includes(n)) { hit = true; const m = c.text.split(n).length - 1; occ += m; }
    }
    if (!hit) continue;
    const bucket = ['frontend', 'server', 'shell', 'libs'].includes(c.layer) ? runtime : testScript;
    bucket.add(c.path);
    layers[c.layer] = (layers[c.layer] || 0) + 1;
  }
  return {
    ...p,
    runtimeConsumerFiles: runtime.size,
    testScriptConsumerFiles: testScript.size,
    occurrences: occ,
    consumerLayers: layers,
    runtimeConsumers: [...runtime].slice(0, 8),
  };
}).sort((a, b) => b.lines - a.lines);

// host-sdk vendored snapshot 去重
let snapshot = { files: 0, lines: 0, allLines: 0 };
try {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, '../petri-host-sdk/packages/vendor.lock.json'), 'utf8'));
  const hsRoot = path.join(ROOT, '../petri-host-sdk');
  for (const g of Object.values(lock.groups || {})) {
    for (const relPath of Object.keys(g)) {
      const abs = path.join(hsRoot, relPath);
      if (fs.existsSync(abs)) { snapshot.files++; const st = lineStats(abs); snapshot.allLines += st.lines; if (/\.(js|mjs|cjs|ts|tsx|css)$/.test(relPath)) snapshot.lines += st.lines; }
    }
  }
} catch { /* ignore */ }
const repoStats = pkgEntries.reduce((acc, p) => {
  if (!acc[p.repo]) acc[p.repo] = { repo: p.repo, packages: 0, files: 0, lines: 0 };
  acc[p.repo].packages++; acc[p.repo].files += p.files; acc[p.repo].lines += p.lines;
  return acc;
}, {});
const repos = Object.values(repoStats).sort((a, b) => b.lines - a.lines);
const repoTotal = sum(repos, (r) => r.lines);
const repoDedupTotal = repoTotal;

// 跨仓依赖边
const repoEdges = [];
for (const repo of ['petri-kernel', 'petri-host-sdk', 'petri-runtime-kit', 'petri-pack-kit', 'petri-shell-kit', 'petri-skill-kit', 'petri-copilot-ui']) {
  const base = path.join(ROOT, '..', repo);
  const pkgs = path.join(base, 'packages');
  if (!fs.existsSync(pkgs)) continue;
  for (const e of fs.readdirSync(pkgs, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const pj = path.join(pkgs, e.name, 'package.json');
    if (!fs.existsSync(pj)) continue;
    try {
      const p = JSON.parse(fs.readFileSync(pj, 'utf8'));
      const all = { ...(p.dependencies || {}), ...(p.peerDependencies || {}) };
      for (const dep of Object.keys(all)) {
        if (dep.startsWith('@petri/')) repoEdges.push({ from: `${repo}/${p.name}`, to: dep });
      }
    } catch { /* ignore */ }
  }
}

// ---------- 文档 / 验收 / 基线 ----------
const docMd = walk('docs', ['.md']);
const docsInfo = {
  mdFiles: docMd.length,
  mdLines: sum(docMd, (p) => lineStats(p).lines),
  registry: {},
};
try {
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/DOC-REGISTRY.json'), 'utf8'));
  const arr = Object.values(reg.documents || {});
  docsInfo.registry.total = arr.length;
  for (const d of arr) { const s = d.status || '?'; docsInfo.registry[s] = (docsInfo.registry[s] || 0) + 1; }
} catch { /* ignore */ }

const accDirs = fs.existsSync(path.join(ROOT, 'acceptance'))
  ? fs.readdirSync(path.join(ROOT, 'acceptance'), { withFileTypes: true }).filter((e) => e.isDirectory()).length : 0;
const accFiles = walk('acceptance', null);
const accCode = accFiles.filter((p) => /\.(mjs|cjs|js|ts|tsx)$/.test(p));
const acceptanceInfo = {
  dirs: accDirs,
  files: accFiles.length,
  bytes: sum(accFiles, (p) => bytesOf(p)),
  codeFiles: accCode.length,
  codeLines: sum(accCode, (p) => lineStats(p).lines),
};

const baselineInfo = { files: 0, lines: 0, max: 0 };
try {
  const b = JSON.parse(fs.readFileSync(path.join(ROOT, 'acceptance/block-92/size-baseline.json'), 'utf8'));
  const arr = b.files || [];
  baselineInfo.files = arr.length;
  baselineInfo.lines = sum(arr, (f) => f.lines || 0);
  baselineInfo.max = Math.max(0, ...arr.map((f) => f.lines || 0));
} catch { /* ignore */ }

let git = {};
try {
  git = {
    head: execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(),
    trackedFiles: execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean).length,
    status: execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' }).trim(),
  };
} catch { /* ignore */ }

const data = {
  generatedAt: new Date().toISOString(),
  repo: ROOT,
  git,
  layers: layerStats,
  totals: {
    prod: prodTotal,
    prodNonBlank,
    prodMain: prodTotal + layerStats.sidecars.lines + layerStats.evals.lines,
    test: testTotal,
    scripts: scriptsTotal,
    mainRepoTotal: mainTotal,
    independentRepoTotal: repoTotal,
    independentRepoDedup: repoDedupTotal,
    independentRepoWithSnapshot: repoTotal + snapshot.lines,
    grandTotalDedup: mainTotal + repoTotal,
    grandTotalWithSnapshot: mainTotal + repoTotal + snapshot.lines,
    testToProdPct: pct(testTotal, prodTotal),
    testScriptToMainPct: pct(testTotal + scriptsTotal, mainTotal),
  },
  sizeDist,
  tinyByLayer: Object.fromEntries(prodKeys.concat(["sidecars"]).map((k) => [k, { lt40: layerFiles[k].filter((f) => f.lines < 40).length, lt40Lines: sum(layerFiles[k].filter((f) => f.lines < 40), (f) => f.lines), lt80: layerFiles[k].filter((f) => f.lines < 80).length, lt80Lines: sum(layerFiles[k].filter((f) => f.lines < 80), (f) => f.lines) }])),
  hotspots,
  dirs,
  cssDup,
  codeDup,
  scripts: {
    files: layerFiles.scripts.length,
    lines: scriptsTotal,
    groups: scriptGroups,
    topLargest: layerFiles.scripts.slice().sort((a, b) => b.lines - a.lines).slice(0, 15).map((f) => ({ path: f.path, lines: f.lines })),
    unreferencedCount: unreferencedScripts.length,
    unreferencedLines: sum(unreferencedScripts, (s) => s.lines),
    unreferencedTop: unreferencedScripts.sort((a, b) => b.lines - a.lines).slice(0, 20),
  },
  tests: {
    files: layerFiles.test.length + layerFiles.frontendTest.length,
    lines: testTotal,
    nodeFiles: layerFiles.test.length,
    nodeLines: layerStats.test.lines,
    frontendFiles: layerFiles.frontendTest.length,
    frontendLines: layerStats.frontendTest.lines,
    groups: testGroups,
    breakdown: testFileBreakdown,
    topLargest: [...layerFiles.test, ...layerFiles.frontendTest].sort((a, b) => b.lines - a.lines).slice(0, 15).map((f) => ({ path: f.path, lines: f.lines })),
  },
  packages: {
    entries: packageMatrix,
    repos,
    repoTotal,
    snapshot,
    repoDedupTotal,
    repoWithSnapshot: repoTotal + snapshot.lines,
    repoEdges,
  },
  docs: docsInfo,
  acceptance: acceptanceInfo,
  codeSizeBaseline: baselineInfo,
};

fs.writeFileSync(path.join(HERE, 'metrics.json'), JSON.stringify(data, null, 2) + '\n');
const tsv = (rows, header) => [header.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n') + '\n';
fs.writeFileSync(path.join(HERE, 'hotspots.tsv'), tsv(data.hotspots.overall.map((f) => [f.path, f.lines, f.nonBlank]), ['path', 'lines', 'non_blank']));
fs.writeFileSync(path.join(HERE, 'package-matrix.tsv'), tsv(data.packages.entries.map((p) => [p.repo, p.dir, p.name, p.version, p.files, p.lines, p.runtimeConsumerFiles, p.testScriptConsumerFiles, Object.keys(p.consumerLayers).join(',')]), ['repo', 'dir', 'name', 'version', 'files', 'lines', 'runtime_consumer_files', 'test_script_consumer_files', 'layers']));
fs.writeFileSync(path.join(HERE, 'clone-pairs.tsv'), tsv([...codeDup.topClonePairs.map((p) => ['code', p.sharedWindows, p.approxLines, p.pair, p.sample]), ...cssDup.topClonePairs.map((p) => ['css', p.sharedWindows, p.approxLines, p.pair, p.sample])], ['kind', 'shared_windows', 'approx_lines', 'pair', 'sample']));

console.log(JSON.stringify({
  totals: data.totals,
  sizeDist: { count: sizeDist.count, median: sizeDist.median, p90: sizeDist.p90, gt500: sizeDist.gt500, gt700: sizeDist.gt700, gt1000: sizeDist.gt1000, lt40: sizeDist.lt40 },
  cssDup: { files: cssDup.files, lines: cssDup.lines, duplicatedLinePct: cssDup.duplicatedLinePct, duplicatedSelectorPct: cssDup.duplicatedSelectorPct, duplicateWindowPct: cssDup.duplicateWindowPct, topPair: cssDup.topClonePairs[0] },
  codeDup: { files: codeDup.files, duplicateWindowPct: codeDup.duplicateWindowPct, topPair: codeDup.topClonePairs[0], exactGroups: codeDup.exactDuplicateFileGroups.length },
  scripts: { files: data.scripts.files, lines: data.scripts.lines, unreferencedCount: data.scripts.unreferencedCount, unreferencedLines: data.scripts.unreferencedLines },
  tests: { files: data.tests.files, lines: data.tests.lines, breakdown: data.tests.breakdown },
  packages: { repos, snapshot, repoDedupTotal, zeroRuntime: packageMatrix.filter((p) => p.runtimeConsumerFiles === 0).map((p) => p.dir) },
  docs: docsInfo,
  acceptance: { dirs: acceptanceInfo.dirs, files: acceptanceInfo.files, codeFiles: acceptanceInfo.codeFiles, codeLines: acceptanceInfo.codeLines, bytes: acceptanceInfo.bytes },
  baseline: baselineInfo,
  git,
}, null, 2));
