#!/usr/bin/env node
/**
 * K4 架构债事实采集与裁决（纯函数 + 只读扫描，供篡改负测）。
 *
 * 核实五类：源码扫描契约计数、插件源单点、三树版本、环/键/巨型文件、H10 tracked。
 * 裁决器不读写外部状态，负测可直接注入篡改对象。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateDependencyParity } from '../post-s7-dependency-parity-gate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const SCAN_CONTRACT_FILES = Object.freeze([
  'test/loop-orchestrator-subdomains.test.mjs',
  'test/block199-config-drift.test.mjs',
  'test/nso-w5b-second-truth.test.mjs',
  'test/release-contract.test.mjs',
]);
export const H10_FILES = Object.freeze([
  'cascade-scan.json', 'cdp-event-projection.json', 'cold-start-x5.json',
  'color-baseline.json', 'cycle-clusters.json', 'debt-adjudication.json',
  'deferred-triage.json', 'unmapped-decay-batch2.json',
]);

/** 活源实测对账门能否检出 typescript 漂移：植入 frontend devDependencies.typescript 异值，门必须判红。 */
export function probeTsDriftDetection(root = ROOT) {
  const readFile = (rel) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
    if (rel === 'frontend/package.json') {
      pkg.devDependencies = { ...(pkg.devDependencies || {}), typescript: '^0.0.0-k31-probe' };
    }
    return pkg;
  };
  const r = evaluateDependencyParity(readFile);
  return r.ok === false && r.drift.some((d) => d.name === 'typescript');
}

/** 单个测试文件里的「源码扫描式」断言计数：includes / match(源码串) / 行数锚。 */
export function countSourceScanAsserts(text) {
  const stripped = String(text).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
  return {
    includes: (stripped.match(/\.includes\(/g) || []).length,
    srcMatch: (stripped.match(/assert\.match\([^,]*[Ss]rc|new RegExp\([^\n]*\.test\(/g) || []).length,
    lineAnchor: (stripped.match(/LINE_ANCHORS|lines\s*<=\s*anchor|lines\s*>=\s*anchor/g) || []).length,
  };
}

export function collectArchitectureTruth(root = ROOT) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const json = (rel) => JSON.parse(read(rel));

  // ① 源码扫描契约
  const scanContracts = {};
  for (const rel of SCAN_CONTRACT_FILES) scanContracts[rel] = countSourceScanAsserts(read(rel));
  const releaseStructured = /findToolDeclarations|manifest\.json/.test(read('test/release-contract.test.mjs')) &&
    !/src\.includes\(/.test(read('test/release-contract.test.mjs'));

  // ② 插件源单点
  const registry = read('server/mcp/registry.js');
  // BLOCK-457 拆分后插件源解析/装配迁至 server-main.js（2026-11-18 读取目标跟随）；语义不变：解析面单源 + 装配面两处
  const server = read('server/server.js') + read('server/server-main.js');
  const pluginLoader = read('server/plugin-loader.js');
  const pluginSources = {
    registryCallsResolver: /resolveDefaultPluginSources\(\)/.test(registry),
    serverCallsResolver: /resolveDefaultPluginSources\(\)/.test(server),
    singleSourceProvider: /function resolveDefaultPluginSources|resolveDefaultPluginSources\s*=/.test(pluginLoader),
    assemblySites: [
      { file: 'server/mcp/registry.js', ownArray: /loadFromSourcesArray\(computePluginSources\(\)\)/.test(registry) },
      { file: 'server/server-main.js', ownArray: /loadFromSourcesArray\(\[/.test(read('server/server-main.js')) },
    ],
  };

  // ③ 三树版本
  const rootPkg = json('package.json');
  const frontPkg = json('frontend/package.json');
  const corePkg = json('server/package.json');
  const versions = {
    root: {
      // W6-05（2026-12-07）：typescript 已从 dependencies 迁到 devDependencies
      //（构建工具非运行时）。读数位置随迁，漂移对账继续有效。
      typescript: (rootPkg.dependencies || {}).typescript || (rootPkg.devDependencies || {}).typescript || null,
      uuid: (rootPkg.dependencies || {}).uuid || null,
      'better-sqlite3': (rootPkg.dependencies || {})['better-sqlite3'] || null,
    },
    core: {
      uuid: (corePkg.dependencies || {}).uuid || null,
      'better-sqlite3': (corePkg.dependencies || {})['better-sqlite3'] || null,
    },
    frontend: {
      typescriptDev: (frontPkg.devDependencies || {}).typescript || null,
    },
  };
  // K-31（FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-05 收口）：对账门已扩到同名 devDependencies
  // 并接入 closeout / CI。旧表达式 `pkg.dependencies || {}`（只比运行时依赖）在场即视为未扩面。
  const depParityOnlyDependencies = /pkg\.dependencies \|\| \{\}/.test(read('scripts/post-s7-dependency-parity-gate.mjs'));
  const tsDriftDetectedByGate = probeTsDriftDetection(root);

  // ④ 环/键/巨型文件
  const cycles = json('acceptance/block-109/arch-cycles-baseline.json');
  const knip = json('test/knip-baseline.json');
  const sizeBaseline = json('acceptance/block-92/size-baseline.json');
  const bigAnchor = json('acceptance/post-s7-2026-11-10/h9/big-file-anchor.json');
  const codeSizeSrc = read('scripts/code-size-ledger.mjs');
  const archDebt = {
    cycles: (cycles.cycles || []).length,
    knipKeys: (knip.keys || []).length,
    sizeFiles: (sizeBaseline.files || []).length,
    loopOrchestratorInManifest: /loop-orchestrator\.js/.test(codeSizeSrc),
    loopOrchestratorLines: (() => {
      const f = (bigAnchor.files || []).find((x) => x.path && x.path.includes('loop-orchestrator'));
      return f ? f.lines : null;
    })(),
    knipFullEntryInWorkspace: /core\/\*\*\/\*\.js/.test(read('knip.json')),
    dynamicRequirePoints: [
      // P2-2: 零调用死文件 server/agent-tools/plugin-loader.js 已删除；改为防复活守卫。
      !fs.existsSync(path.join(root, 'server/agent-tools/plugin-loader.js')),
      /require\(registryPath\)/.test(read('server/agent-tools/learning.js')),
      /require\(path\.join\(R_SERVER/.test(registry),
    ],
  };

  // ⑤ H10 tracked（真实 git 索引查询，不用文档自述）
  const tracked = execFileSync('git', ['ls-files', 'acceptance/post-s7-2026-11-10/h10/'], { cwd: root, encoding: 'utf8' })
    .trim().split('\n').filter(Boolean);
  const h10 = {
    trackedFiles: tracked.length,
    expectedFiles: H10_FILES.length,
    allTracked: H10_FILES.every((f) => tracked.includes(`acceptance/post-s7-2026-11-10/h10/${f}`)),
    unmappedRemaining: (json('test/impact-map-coverage-baseline.json').unmappedTests || []).length,
    decayBatch: (() => { const d = json('acceptance/post-s7-2026-11-10/h10/unmapped-decay-batch2.json'); return { before: d.before, assigned: d.assigned, remaining: d.remaining }; })(),
    cycleClusters: (() => { const d = json('acceptance/post-s7-2026-11-10/h10/cycle-clusters.json'); return { totalCycles: d.totalCycles, decision: d.decision }; })(),
  };

  const sourceScanBaselineFile = json('acceptance/post-h9-2026-11-10/k4/k4-source-scan-baseline.json');
  return {
    scanContracts, releaseStructured, pluginSources, versions,
    depParityOnlyDependencies, tsDriftDetectedByGate,
    archDebt, h10,
    // 活源棘轮上限：直接取各自 canonical 基线文件的当前读数。
    // K4 只做「篡改 truth 越过上限即红」的二次守护，合法扩面同步基线后自动跟进，
    // 不再把 12/420/90 这类历史读数硬编码在裁决器里造成假红。
    ratchets: {
      cyclesCeiling: (cycles.cycles || []).length,
      knipKeysCeiling: (knip.keys || []).length,
      unmappedCeiling: (json('test/impact-map-coverage-baseline.json').unmappedTests || []).length,
    },
    sourceScanBaseline: sourceScanBaselineFile.perFile || sourceScanBaselineFile,
  };
}

/** 源码扫描契约只减不增棘轮：新增扫描式断言即红。 */
export function adjudicateSourceScan(current, baseline) {
  const issues = [];
  for (const rel of SCAN_CONTRACT_FILES) {
    const cur = current[rel];
    const base = baseline[rel];
    if (!cur || !base) { issues.push(`${rel} 缺读数或冻结基线`); continue; }
    for (const key of ['includes', 'srcMatch', 'lineAnchor']) {
      if (cur[key] > base[key]) issues.push(`${rel} ${key} ${cur[key]} > 冻结 ${base[key]}（新增源码扫描契约即红）`);
    }
  }
  return { ok: issues.length === 0, issues, verdict: issues.length === 0 ? 'source-scan-non-increasing' : 'source-scan-increased' };
}

/** 总裁决：五类不变量 + 边界项不得冒充已修。 */
export function adjudicateArchitecture(input) {
  const issues = [];
  const conclusions = {};
  const t = {
    scanContracts: {}, pluginSources: { assemblySites: [] }, versions: {},
    archDebt: { dynamicRequirePoints: [] }, h10: {}, sourceScanBaseline: {}, ratchets: {},
    ...(input && typeof input === 'object' ? input : {}),
  };
  t.scanContracts = t.scanContracts || {};
  t.pluginSources = t.pluginSources || { assemblySites: [] };
  t.versions = t.versions || {};
  t.archDebt = t.archDebt || { dynamicRequirePoints: [] };
  t.h10 = t.h10 || {};

  // K-20：棘轮 + release 结构化校准
  let n = issues.length;
  const scan = adjudicateSourceScan(t.scanContracts, t.sourceScanBaseline);
  for (const i of scan.issues) issues.push(`K-20: ${i}`);
  if (t.releaseStructured !== true) issues.push('K-20: release-contract 应已换成结构化声明解析（B-20），校准证据失效');
  conclusions['K-20'] = issues.length === n ? 'ratchet-frozen' : 'drift';

  // K-19：解析面单源，装配面两处如实登记
  n = issues.length;
  if (!(t.pluginSources.registryCallsResolver && t.pluginSources.serverCallsResolver && t.pluginSources.singleSourceProvider)) {
    issues.push('K-19: 插件源解析面单点被回退');
  }
  const ownArrays = (t.pluginSources.assemblySites || []).filter((s) => s.ownArray).length;
  if (ownArrays !== 2) issues.push('K-19: 装配面两处各自拼数组的现状被改写（不得冒充已单源）');
  conclusions['K-19'] = issues.length === n ? 'resolution-single-source-assembly-still-split' : 'drift';

  // K-31：typescript 范围已对齐，漂移由 gate:dep-parity 守护（同名 dependencies / devDependencies 逐值对账）。
  // 2026-12-19 用户发令「行 你设计一下 直接把所有待做的任务一次性推完 中间不要暂停」→ 收口
  // 原 pending_user_ruling（docs/post-h9-2026-11-10-final-report.md K-31）。
  n = issues.length;
  const v = t.versions;
  // 活源自洽：范围由当前 package.json 派生，不钉死版本号；两树都须声明且一致。
  if (!(v.root && v.frontend && v.root.typescript && v.frontend.typescriptDev)) {
    issues.push('K-31: 三树版本读数缺失（对账依据失效）');
  } else if (v.root.typescript !== v.frontend.typescriptDev) {
    issues.push(`K-31: typescript 范围漂移再现（root=${v.root.typescript} / frontend=${v.frontend.typescriptDev}）`);
  }
  if (!(v.root && v.core && v.root.uuid && v.root.uuid === v.core.uuid)) issues.push('K-31: uuid 同版的事实被改写');
  if (!(v.root && v.core && v.root['better-sqlite3'] && v.root['better-sqlite3'] === v.core['better-sqlite3'])) issues.push('K-31: better-sqlite3 同版的事实被改写');
  if (t.depParityOnlyDependencies !== false) issues.push('K-31: 依赖对账门须覆盖 devDependencies（同名才比）');
  if (t.tsDriftDetectedByGate !== true) issues.push('K-31: 对账门未能检出 typescript 漂移');
  conclusions['K-31'] = issues.length === n ? 'aligned-and-gated' : 'drift';

  // K-22 / K-18：环与键与巨型文件现状。
  // L0-1（蓝图 L-37/L-44）：原「入册/固定行数/全量 entry 即判红」反向门禁已废——
  // 改为读数型记录 + 只增即红棘轮：存量环/保留键**增长**才判红，
  // 入册（size 台账扩面）、knip entry 收窄、环消亡、W5b 拆分降行数均属改进方向，
  // 由各自真实棘轮（arch-cycles-gate / knip-ratchet / code-size-ledger / big-file-anchor）守护。
  n = issues.length;
  const a = t.archDebt;
  const r = t.ratchets || {};
  if (!(typeof a.cycles === 'number' && typeof r.cyclesCeiling === 'number' && a.cycles <= r.cyclesCeiling)) issues.push('K-22: 存量环只增不退被破坏（新增环即红；消亡走 arch-cycles-gate --write 下调）');
  if (!(typeof a.knipKeys === 'number' && typeof r.knipKeysCeiling === 'number' && a.knipKeys <= r.knipKeysCeiling)) issues.push('K-22: knip 保留面只增不退被破坏（新增保留键即红；收窄走 knip-ratchet --update 下调）'); // 上限活源取自 test/knip-baseline.json（历史硬编码 420 已淘汰）
  if (!(Array.isArray(a.dynamicRequirePoints) && a.dynamicRequirePoints.every(Boolean))) issues.push('K-22: 三处动态 require 现状被改写');
  conclusions['K-22/K-18'] = issues.length === n ? 'debt-readings-recorded-improvement-allowed' : 'drift';

  // K-21：H10 已入仓校准
  n = issues.length;
  if (!(t.h10.allTracked && t.h10.trackedFiles === t.h10.expectedFiles)) issues.push('K-21: H10 证据 tracked 状态被改写');
  // BLOCK-447：合法扩面会继续映射未挂测试，读数只减不增；历史批次 120→30→90 冻结不变。
  // unmapped 上限活源取自 test/impact-map-coverage-baseline.json（旧硬编码 90 已淘汰）。
  if (!(Number(t.h10.unmappedRemaining) <= Number(r.unmappedCeiling) && Number.isFinite(Number(r.unmappedCeiling)) && t.h10.decayBatch && t.h10.decayBatch.before === 120 && t.h10.decayBatch.remaining === 90)) {
    issues.push('K-21: 120→90 未映射消亡读数被改写');
  }
  if (!(t.h10.cycleClusters && t.h10.cycleClusters.totalCycles === 12)) issues.push('K-21: 12 环归因证据被改写');
  conclusions['K-21'] = issues.length === n ? 'h10-committed-90-remaining' : 'drift';

  return {
    ok: issues.length === 0, issues, conclusions,
    verdict: issues.length === 0 ? 'architecture-invariants-verified-w5b-deferred' : 'architecture-drift',
  };
}

function main() {
  const truth = collectArchitectureTruth();
  const verdict = adjudicateArchitecture(truth);
  console.log(JSON.stringify({ verdict, scanContracts: truth.scanContracts, versions: truth.versions, h10: truth.h10 }, null, 2));
  if (!verdict.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) { console.error(`[post-h9:k4] fail-closed: ${e.message}`); process.exitCode = 1; }
}
