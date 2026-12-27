/**
 * FEATURE-SLIMMING-S4-2026-12-18 — 结构性瘦身契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记 + plan 范围（工具按需加载 / 设置分区合并 / 入口收敛）在场；
 *  2) W1 工具按需加载扩展：domain-availability manifest 驱动 + TOOL_FAMILIES 覆盖 19 域 + 注释修正；
 *  3) W2 设置分区合并：13→9（core 7 + advanced 2）+ 旧深链归一 + 渲染归位；
 *  4) W3 入口收敛：左栏快捷组只留新建任务（4 个主面外入口走命令面板/深链）；
 *  5) UI 台账 UI-769/UI-770 in_progress（观感零代签）；证据 + 红绿日志落盘。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/feature-slimming-s4-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

test('工作包登记：FEATURE-SLIMMING-S4-2026-12-18 与 plan 范围在场', () => {
  const d = regDoc('FEATURE-SLIMMING-S4-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/feature-slimming-s4-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'feature-slimming-s4');
  assert.ok(['active', 'completed'].includes(d.status), `status=${d.status}`);
  assert.ok(exists(d.path));
  assert.match(read('docs/README.md'), /feature-slimming-s4-plan-2026-12-18\.md/);
  const plan = read(d.path);
  assert.match(plan, /工具按需加载/);
  assert.match(plan, /设置分区合并/);
  assert.match(plan, /入口收敛/);
  assert.match(plan, /S1-S4逐个整完/);
});

test('W1 工具按需加载扩展：manifest 触发驱动 + TOOL_FAMILIES 覆盖 19 域', () => {
  const avSrc = read('server/agent-tools/domain-availability.js');
  assert.match(avSrc, /DOMAIN_AVAILABILITY_MANIFEST/, 'manifest 触发式注册表');
  assert.match(avSrc, /trigger:/, '触发条件字段');
  const AV = require(path.join(ROOT, 'server/agent-tools/domain-availability.js'));
  assert.deepEqual(Object.keys(AV.DOMAIN_AVAILABILITY).sort(), ['generate', 'godot', 'model3d']);
  const { createToolRouterAdapter } = require(path.join(ROOT, 'vendor/kernel-adapters/routing/tool-router.js'));
  const adapter = createToolRouterAdapter({
    askDecision: async () => ({ ok: false, reason: 'stub' }),
    thresholdForPoint: () => 0.8,
    getPointRuntime: () => ({ enabled: false, threshold: 0.8 }),
  });
  const { DOMAIN_TOOL_DEFS } = require(path.join(ROOT, 'server/agent-tools/tool-defs.js'));
  const domains = Object.keys(DOMAIN_TOOL_DEFS);
  assert.equal(domains.length, 19);
  for (const d of domains) assert.ok(Object.prototype.hasOwnProperty.call(adapter.TOOL_FAMILIES, d), `TOOL_FAMILIES 覆盖域 ${d}`);
  assert.ok(Object.prototype.hasOwnProperty.call(adapter.TOOL_FAMILIES, 'all'));
  const req = adapter.buildToolRouteDecisionRequest('测试消息');
  for (const d of domains) assert.ok(Object.prototype.hasOwnProperty.call(req.questions.family.criteria, d), `criteria 覆盖域 ${d}`);
  const routerSrc = read('vendor/kernel-adapters/routing/tool-router.js');
  assert.doesNotMatch(routerSrc, /默认关 \+ 显式开（D-4/, '过期「默认关」注释已修正');
});

test('W2 设置分区合并：UI-815 IA v3 继任 9→7（core 6 + advanced 1）+ 旧深链归一 + 渲染归位', () => {
  const types = read('frontend/src/components/desktop/DesktopSettingsPanel/types.ts');
  const start = types.indexOf('export const SETTINGS_SECTIONS');
  const block = types.slice(start, types.indexOf('];', start));
  const ids = [...block.matchAll(/id: '([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['appearance', 'models', 'speech', 'decisions', 'maintenance', 'about', 'compute']);
  assert.match(types, /'reasoning'[\s\S]{0,40}return 'models'/);
  assert.match(types, /'network'[\s\S]{0,100}'experimental'[\s\S]{0,40}return 'compute'/);
  assert.match(types, /'keymap'[\s\S]{0,40}return 'appearance'/);
  const search = read('frontend/src/lib/settingsSearch.ts');
  const searchStart = search.indexOf('SETTINGS_SEARCH_INDEX');
  const searchBlock = search.slice(searchStart);
  assert.match(searchBlock, /id: 'compute',[\s\S]{0,160}label: '开发者与诊断'/);
  for (const legacy of ['reasoning', 'network', 'keymap', 'experimental', 'desktop', 'usage']) {
    assert.ok(!new RegExp(`id: '${legacy}',`).test(searchBlock), `搜索索引无独立 ${legacy} 分区`);
  }
  const panel = read('frontend/src/components/desktop/DesktopSettingsPanel.tsx');
  for (const legacy of ['reasoning', 'network', 'keymap', 'experimental', 'desktop', 'usage']) {
    assert.ok(!panel.includes(`activeSection === '${legacy}'`), `旧分区渲染分支移除: ${legacy}`);
  }
  assert.match(panel, /activeSection === 'models'[\s\S]{0,600}ReasoningDefaultsPanel/);
  assert.match(panel, /activeSection === 'appearance'[\s\S]{0,600}KeymapPanel/);
  const dev = read('frontend/src/components/desktop/DesktopSettingsPanel/sections/DeveloperSection.tsx');
  assert.match(dev, /ExperimentalFeaturesSection/);
  assert.match(dev, /NetworkSection/);
});

test('W3 入口收敛：左栏快捷组只留新建任务，4 个主面外入口走命令面板/深链', () => {
  const left = read('frontend/src/components/workspace-panels/LeftPanel.tsx');
  const quick = left.slice(left.indexOf('function QuickActions'), left.indexOf('function ProjectTreeHeader'));
  assert.match(quick, /label: '新建任务'/);
  assert.ok(!quick.includes("label: '项目总览'"));
  assert.ok(!quick.includes("label: '扩展'"));
  assert.ok(!quick.includes("label: '知识空间'"));
  const cmds = read('frontend/src/components/copilot/useAppCommands.ts');
  for (const p of ['/overview', '/extensions', '/knowledge', '/projects']) {
    assert.ok(cmds.includes(p), `命令面板覆盖 ${p}`);
  }
  assert.match(cmds, /nav-overview/);
});

test('UI 台账：UI-769/UI-770 verified（实机判据 pass，证据落盘）', () => {
  const audit = read('docs/ui-productization-audit.md');
  assert.match(audit, /^## UI-769:[^\n]*verified/m);
  assert.match(audit, /^## UI-770:[^\n]*verified/m);
  assert.match(audit, /acceptance\/ui-769-770-2026-12-18\//);
  const crit = JSON.parse(read('acceptance/ui-769-770-2026-12-18/ui-769-770-criteria.json'));
  assert.deepEqual(crit.items.map((i) => i.status), ['pass', 'pass']);
});

test('证据契约：REPORT + 红绿/基线/定向证据 + impact-map 规则', () => {
  const report = read(`${EVIDENCE_REL}/REPORT.md`);
  assert.match(report, /工具按需加载/);
  assert.match(report, /设置分区合并/);
  assert.match(report, /入口收敛/);
  assert.ok(exists(`${EVIDENCE_REL}/hk01-red.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/hk01-green.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/p0-baseline.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/targeted-tests.txt`));
  const map = JSON.parse(read('test/impact-map.json'));
  assert.ok(map.rules.find((r) => r.id === 'feature-slimming-s4'), 'impact-map 规则在场');
});
