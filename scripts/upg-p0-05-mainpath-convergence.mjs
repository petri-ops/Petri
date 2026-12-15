#!/usr/bin/env node
/**
 * UPG-P0-05 主界面收敛对账（只读 · 生成证据 JSON）。
 * 读 ui-design-entry-registry.mjs（入口单一真源），把全部 canonical 路由映射到
 * Golden Path 五个主面；五个主面之外的一级/辅助入口列为 owner 裁决候选（不代裁、不改导航）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANONICAL_ENTRIES, ALIASES, SURFACE_ALIASES } from './ui-design-entry-registry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'acceptance/upgrade-2026-12-14/UPG-P0-05-MAINPATH-CONVERGENCE.json');

export const GOLDEN_SURFACES = Object.freeze([
  { id: 'chat', label: '对话', entries: ['welcome', 'project-workspace'], aliases: ['review-dock'], note: '欢迎页首问 + 项目工作区 chat 主面' },
  { id: 'workbench', label: '任务工作台', entries: ['project-workspace'], aliases: [], note: '工作区/右栏任务面板（jobs/工作区）' },
  { id: 'artifact-viewer', label: '产物查看器', entries: ['project-workspace', 'legacy-results'], aliases: [], note: '工作区 result 子态 + 文件/结果查看器；旧独立结果页已回落工作区' },
  { id: 'review', label: '评审', entries: ['review'], aliases: ['review-dock'], note: '审阅主区 + 右栏 review dock 同 canonical' },
  { id: 'settings', label: '设置', entries: ['settings'], aliases: ['/settings?section='], note: '设备级设置独立页' },
]);

const surfaceIds = new Set(GOLDEN_SURFACES.flatMap((s) => s.entries));
const mainEntries = CANONICAL_ENTRIES.filter((e) => e.surface === 'main');
const kept = mainEntries.filter((e) => surfaceIds.has(e.id));
const outside = mainEntries.filter((e) => !surfaceIds.has(e.id) && e.kind === 'page');
const infra = mainEntries.filter((e) => !surfaceIds.has(e.id) && e.kind !== 'page');

const OWNER_PENDING = Object.freeze({
  projects: { candidate: 'keep', recommendation: '保留现状（已无左栏入口，命令面板可达）；不入 Golden Path 五面', existingRuling: 'U-01 cancelled（不新增左栏入口）' },
  extensions: { candidate: 'merge-or-hide', recommendation: '保留现状；如要收敛，后续把设备级能力收进设置/命令面板（需 owner 裁决，不翻 BLOCK-156 扩展中心单入口裁决）', existingRuling: 'BLOCK-156 扩展中心四货架单入口' },
  knowledge: { candidate: 'keep', recommendation: '保留现状（全局支撑面）；如要收敛需 owner 裁决', existingRuling: '无' },
  overview: { candidate: 'keep', recommendation: '保留现状（item 88 已裁决升一级导航；不翻既有裁决）', existingRuling: 'item 88 项目总览升一级导航' },
});

const report = {
  kind: 'upg-p0-05-mainpath-convergence',
  date: new Date().toISOString().slice(0, 10),
  source: { registry: 'scripts/ui-design-entry-registry.mjs', routes: 'frontend/src/App.tsx', rail: 'frontend/src/components/desktop/AppRail.tsx + LeftPanel.tsx QuickActions' },
  goldenSurfaces: GOLDEN_SURFACES,
  canonicalEntriesMappedToGoldenPath: kept.map((e) => ({ id: e.id, path: e.path, label: GOLDEN_SURFACES.find((s) => s.entries.includes(e.id))?.label || null })),
  outsideGoldenPath: outside.map((e) => ({
    id: e.id,
    path: e.path,
    clicks: e.clicks,
    ownerDecision: 'pending',
    candidate: OWNER_PENDING[e.id]?.candidate || 'keep',
    recommendation: OWNER_PENDING[e.id]?.recommendation || '保留现状，待 owner 裁决',
    existingRuling: OWNER_PENDING[e.id]?.existingRuling || null,
  })),
  infrastructureEntries: infra.map((e) => ({ id: e.id, path: e.path, kind: e.kind, note: e.note })),
  aliases: ALIASES,
  surfaceAliases: SURFACE_ALIASES,
  navChangeThisPackage: 'none（不改既有裁决、不删功能语义；其余入口合并/隐藏/延后须 owner 裁决）',
  coveredAllMainEntries: kept.length + outside.length + infra.length === mainEntries.length,
  autoRailPrimaryEntries: ['新建任务 → welcome', '项目总览 → /overview（pending）', '扩展 → /extensions（pending）', '知识空间 → /knowledge（pending）', '设置 → /settings（Golden Path 五面）'],
  userAction: {
    question: '主面之外四个入口是否收敛（合并/隐藏/延后）？',
    recommendation: '保留现状 — 它们不挡 Golden Path，且多数已有既有裁决；收敛属于破坏既有导航裁决，需 owner 明示。',
  },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`wrote ${path.relative(ROOT, OUT)} — main entries=${mainEntries.length} kept=${kept.length} outside=${outside.length} infra=${infra.length} coveredAll=${report.coveredAllMainEntries}`);
if (!report.coveredAllMainEntries) process.exit(1);
