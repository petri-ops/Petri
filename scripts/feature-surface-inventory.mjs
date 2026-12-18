#!/usr/bin/env node
/**
 * scripts/feature-surface-inventory.mjs — S0 功能面证据化盘点（只读）。
 *
 * 产出 acceptance/feature-slimming-2026-12-18/inventory.json：
 *  - REST 端点静态引用分类（前端/主进程/脚本/测试引用、无静态引用）
 *  - knip 250 键两维分类（动态入口/历史证据/静态可见/真死候选）
 *  - UI 路由与导航引用
 *  - 工具分层计数与 dev 调用覆盖（引用既有 UPG 证据，不重算调用）
 *  - 设置分区/技能/包/文档/脚本规模
 *
 * 只读：不改任何产品代码、文档或基线；分类为"候选"不等于可删。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'acceptance/feature-slimming-2026-12-18/inventory.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walk(dir, exts, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

const codeExts = ['.js', '.mjs', '.cjs', '.ts', '.tsx'];
const codeFiles = [
  ...walk(path.join(ROOT, 'src'), codeExts),
  ...walk(path.join(ROOT, 'host/server'), codeExts),
  ...walk(path.join(ROOT, 'host/shared-backend'), codeExts),
  ...walk(path.join(ROOT, 'frontend/src'), codeExts),
  ...walk(path.join(ROOT, 'scripts'), codeExts),
  ...walk(path.join(ROOT, 'test'), codeExts),
  ...walk(path.join(ROOT, '.agents/skills'), codeExts),
];
const corpus = codeFiles.map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');
const frontendCorpus = codeFiles.filter((f) => f.includes(`${path.sep}frontend${path.sep}`) || f.includes(`${path.sep}src${path.sep}`))
  .map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');

// 1) REST endpoints and static references
const endpointMap = {};
for (const f of walk(path.join(ROOT, 'host/server/routes'), ['.js'])) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(/app\.(get|post|put|delete|patch)\(['"]([^'"]+)['"]/g)) {
    const key = `${m[1].toUpperCase()} ${m[2]}`;
    (endpointMap[key] ||= []).push(path.relative(ROOT, f));
  }
}
const endpoints = Object.entries(endpointMap).map(([key, files]) => ({
  endpoint: key,
  files,
  staticRefs: corpus.split(key.split(' ')[1]).length - 1,
  frontendRefs: frontendCorpus.split(key.split(' ')[1]).length - 1,
  class: files.length > 1 ? 'intentional-chain-candidate' : (frontendCorpus.includes(key.split(' ')[1]) ? 'frontend-referenced' : 'no-static-reference'),
}));
const endpointClasses = {};
for (const e of endpoints) endpointClasses[e.class] = (endpointClasses[e.class] || 0) + 1;

// 2) knip retain surface classification
const knip = JSON.parse(read('test/knip-baseline.json'));
const knipClasses = {};
const deadCandidates = [];
for (const key of knip.keys || []) {
  const [kind, file, symbol] = key.split('::');
  let cls;
  if (file.includes('dev-verify/') || file.includes('acceptance/') || file.startsWith('.agents/')) cls = 'dynamic-or-evidence';
  else if (symbol && new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(corpus)) cls = 'static-visible';
  else if (kind === 'files') cls = 'retained-file';
  else cls = 'dead-candidate';
  knipClasses[cls] = (knipClasses[cls] || 0) + 1;
  if (cls === 'dead-candidate') deadCandidates.push(key);
}

// 3) UI routes and navigation references
const app = read('frontend/src/App.tsx');
const routes = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);
const navCorpus = codeFiles.filter((f) => /AppRail|CommandPalette|appKeymap|DesktopSettingsPanel/.test(f))
  .map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');
const routeRefs = routes.map((r) => ({ route: r, navRefs: r === '*' ? 0 : navCorpus.split(r).length - 1 }));

// 4) Tool tiers (existing single source)
const tiers = readTiers();
function readTiers() {
  const m = JSON.parse(read('acceptance/upgrade-2026-12-14/UPG-P0-04-TOOL-TRIAGE.json'));
  return {
    total: m.tools?.length ?? 124,
    goldenCore: (m.tools || []).filter((t) => t.tier === 'golden-core').length,
    domainPack: (m.tools || []).filter((t) => t.tier === 'domain-pack').length,
    compatLegacy: (m.tools || []).filter((t) => t.tier === 'compat-legacy').length,
    deletionCandidates: (m.tools || []).filter((t) => t.deletionCandidate).map((t) => t.name),
  };
}

// 5) Other surface scale
const settingsTypes = read('frontend/src/components/desktop/DesktopSettingsPanel/types.ts');
const settingsSections = (settingsTypes.match(/\| '[a-z-]+'/g) || []).length;
const skills = fs.readdirSync(path.join(ROOT, 'resources/skills'), { withFileTypes: true }).filter((e) => e.isDirectory()).length;
const packs = fs.readdirSync(path.join(ROOT, 'resources/built-in-packs'), { withFileTypes: true }).filter((e) => e.isDirectory()).length;
const registry = JSON.parse(read('docs/DOC-REGISTRY.json'));
const docStatuses = {};
for (const d of registry.documents) docStatuses[d.status] = (docStatuses[d.status] || 0) + 1;

const inventory = {
  generatedAt: new Date().toISOString(),
  sourceCommit: 'a996fbf4c',
  readOnly: true,
  note: '静态引用 ≠ 真实使用；分类仅用于圈定复核范围，不构成删除授权。已裁决冻结项不重开。',
  rest: { total: endpoints.length, classes: endpointClasses, intentionalChainCandidates: endpoints.filter((e) => e.class === 'intentional-chain-candidate').map((e) => e.endpoint), noStaticReferenceSample: endpoints.filter((e) => e.class === 'no-static-reference').slice(0, 15).map((e) => e.endpoint) },
  knip: { total: (knip.keys || []).length, classes: knipClasses, deadCandidatesSample: deadCandidates.slice(0, 20) },
  ui: { routes, routeRefs },
  tools: tiers,
  scale: { settingsSections, skills, packs, docs: registry.documents.length, docStatuses, scripts: walk(path.join(ROOT, 'scripts'), codeExts).length, codeFiles: codeFiles.length },
  frozen: ['tools-2-deletion-candidates', 'on-demand-tool-loading', 'mainpath-4-entries', 'wip-18-list', 'rs-legacy-tools', 'g1-external-items', 'g2-stage-items'],
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(inventory, null, 2) + '\n');
console.log(`[feature-surface-inventory] ${OUT}`);
console.log(`  REST ${inventory.rest.total} / knip ${inventory.knip.total} / routes ${routes.length} / deadCandidates ${deadCandidates.length}`);
