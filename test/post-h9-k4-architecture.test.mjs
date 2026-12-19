/**
 * K4 架构债契约（五类不变量 + 新机械门负测 + U/W5b 边界不冒充已修）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectArchitectureTruth, adjudicateArchitecture, adjudicateSourceScan,
  countSourceScanAsserts, SCAN_CONTRACT_FILES, H10_FILES,
} from '../scripts/lib/post-h9-k4-architecture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const truth = collectArchitectureTruth(ROOT);
const tamper = (patch) => adjudicateArchitecture({ ...truth, ...patch });
const mustRed = (v, prefix) => {
  assert.equal(v.ok, false, `${prefix} 篡改后必须判红`);
  assert.ok(v.issues.some((i) => i.startsWith(prefix)), `应产生 ${prefix} 归因: ${v.issues.join(' / ')}`);
};

test('K4 五类不变量在真实源码下成立，W5b/U 边界如实标注', () => {
  const v = adjudicateArchitecture(truth);
  assert.equal(v.ok, true, v.issues.join(' / '));
  assert.deepEqual(v.conclusions, {
    'K-20': 'ratchet-frozen',
    'K-19': 'resolution-single-source-assembly-still-split',
    'K-31': 'aligned-and-gated',
    'K-22/K-18': 'debt-readings-recorded-improvement-allowed',
    'K-21': 'h10-committed-90-remaining',
  });
});

// ---- K-20 源码扫描棘轮门 ----
test('K-20：release-contract 已结构化；3 族扫描契约仍在（不冒充已换行为断言）', () => {
  assert.equal(truth.releaseStructured, true);
  assert.equal(truth.scanContracts[SCAN_CONTRACT_FILES[0]].lineAnchor > 0, true);
  assert.equal(truth.scanContracts[SCAN_CONTRACT_FILES[1]].includes > 0, true);
  assert.equal(truth.scanContracts[SCAN_CONTRACT_FILES[2]].includes > 0, true);
  assert.equal(truth.scanContracts[SCAN_CONTRACT_FILES[3]].includes, 0);
});

test('K-20：门禁在干净树判绿且逐文件与冻结基线一致', () => {
  const v = adjudicateSourceScan(truth.scanContracts, truth.sourceScanBaseline);
  assert.equal(v.ok, true, v.issues.join(' / '));
  assert.equal(Object.keys(truth.sourceScanBaseline).length, SCAN_CONTRACT_FILES.length);
});

test('负测 新机械门：任一文件新增 includes 断言 → 判红', () => {
  const rel = SCAN_CONTRACT_FILES[1];
  const bumped = { ...truth.scanContracts, [rel]: { ...truth.scanContracts[rel], includes: truth.scanContracts[rel].includes + 1 } };
  const v = adjudicateSourceScan(bumped, truth.sourceScanBaseline);
  assert.equal(v.ok, false);
  assert.ok(v.issues.some((i) => i.includes('新增源码扫描契约即红')));
});

test('负测 新机械门：新增行数锚 / 清空冻结清单 → 判红', () => {
  const rel = SCAN_CONTRACT_FILES[0];
  const bumped = { ...truth.scanContracts, [rel]: { ...truth.scanContracts[rel], lineAnchor: truth.scanContracts[rel].lineAnchor + 1 } };
  assert.equal(adjudicateSourceScan(bumped, truth.sourceScanBaseline).ok, false);
  assert.equal(adjudicateSourceScan(truth.scanContracts, {}).ok, false);
});

test('countSourceScanAsserts 行为：注释里的 includes 不计，真实断言可复算', () => {
  const a = countSourceScanAsserts('// foo.includes(x)\n');
  assert.equal(a.includes, 0);
  const b = countSourceScanAsserts('assert.ok(src.includes("x")); const LINE_ANCHORS = [];');
  assert.equal(b.includes, 1);
  assert.equal(b.lineAnchor, 1);
});

test('负测 K-20：release-contract 校准证据被改写 → 判红', () => {
  mustRed(tamper({ releaseStructured: false }), 'K-20');
});

// ---- K-19 插件源 ----
test('K-19：解析面三处同源于 resolveDefaultPluginSources，装配面仍两处各自拼数组', () => {
  assert.equal(truth.pluginSources.registryCallsResolver, true);
  assert.equal(truth.pluginSources.serverCallsResolver, true);
  assert.equal(truth.pluginSources.singleSourceProvider, true);
  assert.equal(truth.pluginSources.assemblySites.filter((s) => s.ownArray).length, 2);
});

test('负测 K-19：解析面被改回三处独立解析 → 判红', () => {
  mustRed(tamper({ pluginSources: { ...truth.pluginSources, serverCallsResolver: false } }), 'K-19');
});

test('负测 K-19：把装配面冒充已单源 → 判红', () => {
  const sites = truth.pluginSources.assemblySites.map((s) => ({ ...s, ownArray: false }));
  mustRed(tamper({ pluginSources: { ...truth.pluginSources, assemblySites: sites } }), 'K-19');
});

// ---- K-31 版本范围对齐 + 对账门守护（2026-12-20 收口，原「漂移只读检出、待裁决」） ----
test('K-31：typescript 两树范围一致，对账门覆盖同名 devDependencies 且能检出漂移', () => {
  // 活源自洽：读当前 package.json 三树，不钉死版本号
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const frontPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend/package.json'), 'utf8'));
  const corePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/package.json'), 'utf8'));
  // W6-05（2026-12-07）：typescript 已从 dependencies 迁到 devDependencies——读数位置随迁
  assert.equal(truth.versions.root.typescript, rootPkg.devDependencies.typescript);
  assert.equal(truth.versions.frontend.typescriptDev, frontPkg.devDependencies.typescript);
  assert.equal(truth.versions.root.typescript, truth.versions.frontend.typescriptDev, '范围漂移再现即红');
  assert.equal(truth.versions.root.uuid, (rootPkg.dependencies || {}).uuid);
  assert.equal(truth.versions.core.uuid, (corePkg.dependencies || {}).uuid);
  assert.equal(truth.versions.root['better-sqlite3'], truth.versions.core['better-sqlite3']);
  assert.equal(truth.depParityOnlyDependencies, false);
  assert.equal(truth.tsDriftDetectedByGate, true);
});

test('负测 K-31：typescript 范围漂移再现 → 判红', () => {
  mustRed(tamper({ versions: { ...truth.versions, frontend: { typescriptDev: '^0.0.0-drift' } } }), 'K-31');
});

test('负测 K-31：对账门退回「只比运行时依赖」或检不出漂移 → 判红（不得冒充已守护）', () => {
  mustRed(tamper({ depParityOnlyDependencies: true }), 'K-31');
  mustRed(tamper({ tsDriftDetectedByGate: false }), 'K-31');
});

// ---- K-22 / K-18 债现状（L0-1：读数型记录 + 只增即红棘轮） ----
test('K-22/K-18：债读数在场（读数型+活源一致；入册/收窄/拆分为改进方向不再判红——L0-1 解反向门禁）', () => {
  assert.equal(truth.archDebt.cycles, truth.ratchets.cyclesCeiling);
  // 活源一致：k4 读数 = knip 基线文件实键数（棘轮上限取自同一活源，合法扩面自动跟进）
  assert.equal(truth.archDebt.knipKeys, truth.ratchets.knipKeysCeiling);
  assert.equal(typeof truth.archDebt.sizeFiles, 'number');
  assert.equal(typeof truth.archDebt.loopOrchestratorInManifest, 'boolean');
{
  // BLOCK-511 S1：重试逻辑抽到 helpers/web/network-retry.js 后净减行；与 big-file-anchor/code-size 台账同源活源
  const anchor = JSON.parse(fs.readFileSync(path.join(ROOT, 'acceptance/post-s7-2026-11-10/h9/big-file-anchor.json'), 'utf8'));
  assert.equal(truth.archDebt.loopOrchestratorLines, anchor.files.find((f) => f.path === 'server/loop-orchestrator.js').lines);
}
  assert.equal(typeof truth.archDebt.knipFullEntryInWorkspace, 'boolean');
  assert.deepEqual(truth.archDebt.dynamicRequirePoints, [true, true, true]);
});

test('负测 K-22：存量环 / knip 保留键 / 动态 require 现状增长或被改写 → 判红（只增即红棘轮）', () => {
  mustRed(tamper({ archDebt: { ...truth.archDebt, cycles: 13 } }), 'K-22');
  mustRed(tamper({ archDebt: { ...truth.archDebt, knipKeys: truth.ratchets.knipKeysCeiling + 1 } }), 'K-22'); // 活源上限 +1（旧硬编码 421 已淘汰）
  mustRed(tamper({ archDebt: { ...truth.archDebt, dynamicRequirePoints: [true, true, false] } }), 'K-22');
});

test('L0-1 解除负测：入册 / knip entry 收窄 / 环消亡三类「改进」不再判红（原反向门禁已废）', () => {
  // ① 巨型文件入册（L0-7 实际执行：size 台账扩面）
  const registered = tamper({ archDebt: { ...truth.archDebt, loopOrchestratorInManifest: true, sizeFiles: truth.archDebt.sizeFiles + 43 } });
  assert.equal(registered.ok, true, registered.issues.join(' / '));
  // ② knip entry 收窄 + 保留面下降（L5-4 实际执行）；改进值相对活源上限-1（不硬编码历史读数）
  const narrowed = tamper({ archDebt: { ...truth.archDebt, knipFullEntryInWorkspace: false, knipKeys: Math.max(0, truth.ratchets.knipKeysCeiling - 1) } });
  assert.equal(narrowed.ok, true, narrowed.issues.join(' / '));
  // ③ 存量环消亡（L5-6 目标）——相对活源上限只减（上限为 0 时即归零），仍属改进不判红
  const decayed = tamper({ archDebt: { ...truth.archDebt, cycles: Math.max(0, truth.ratchets.cyclesCeiling - 1) } });
  assert.equal(decayed.ok, true, decayed.issues.join(' / '));
});

// ---- K-21 H10 tracked 校准 ----
test('K-21：H10 8 份证据全部 tracked，120→90 已入仓，12 环归簇≠消亡', () => {
  assert.equal(truth.h10.trackedFiles, 8);
  assert.equal(H10_FILES.length, 8);
  assert.equal(truth.h10.allTracked, true);
  // 活源上限取自 impact-map-coverage-baseline.json；历史批次 120→30→90 冻结不变。
  assert.equal(truth.h10.unmappedRemaining, truth.ratchets.unmappedCeiling, '未映射读数与活源基线一致（只减不增由 ratchet 守护）');
  assert.deepEqual(truth.h10.decayBatch, { before: 120, assigned: 30, remaining: 90 });
  assert.equal(truth.h10.cycleClusters.totalCycles, 12);
  assert.match(String(truth.h10.cycleClusters.decision), /attributed|known-root/);
});

test('负测 K-21：把 H10 写成未入仓 / 未映射反弹上升 → 判红', () => {
  mustRed(tamper({ h10: { ...truth.h10, allTracked: false, trackedFiles: 0 } }), 'K-21');
  // 活源上限 +1 即反弹（旧硬编码 91 已淘汰）；把读数洗成 0 属改进，不再判红（L0-1 解除）。
  mustRed(tamper({ h10: { ...truth.h10, unmappedRemaining: truth.ratchets.unmappedCeiling + 1 } }), 'K-21');
});

test('负测：事实整体缺席 → fail-closed 判红', () => {
  assert.equal(adjudicateArchitecture({}).ok, false);
});
