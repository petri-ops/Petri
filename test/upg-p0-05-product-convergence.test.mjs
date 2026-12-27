// UPG-P0-05 产品主路径收敛 — HK-01 机器门禁（2026-12-15）
//
// 断言面：
//  1) Golden Path 证据：allPass、8 阶段齐、TTFR < 5 分钟、截图/探针在盘；
//  2) UI 台账处置：22 条挂账逐条 verified/superseded/deferred，段首状态与台账一致；
//  3) 偏好预审判据：实机探针满足 verified 项逐条判据；
//  4) 空/载/错/恢复态单源：Status.tsx 四件套导出 + 主路径组件已接入；
//  5) 主界面收敛对账：CANONICAL_ENTRIES 全覆盖、五主面定义齐、无导航改动；
//  6) 默认值审计全 pass。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readJson = (rel) => JSON.parse(read(rel));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));

test('Golden Path：allPass + 8 阶段 + TTFR < 5 分钟 + 截图/探针在盘', () => {
  const ev = readJson('acceptance/upgrade-2026-12-14/UPG-P0-05-GOLDEN-PATH.json');
  assert.equal(ev.kind, 'upg-p0-05-golden-path');
  assert.equal(ev.allPass, true, `assertions failed: ${JSON.stringify(ev.assertions.filter((a) => !a.pass)).slice(0, 400)}`);
  assert.equal(ev.assertionsPass, ev.assertionsTotal);
  assert.equal(ev.assertionsTotal >= 25, true);
  const stageNames = ev.stages.map((s) => s.name);
  for (const expected of ['1_首启', '2_模型配置', '3_项目', '4_目标', '5_执行', '6_审批', '7_产物', '8_审计复现']) {
    assert.ok(stageNames.includes(expected), `missing stage ${expected}: ${stageNames.join(',')}`);
  }
  assert.equal(ev.ttfr.pass, true);
  assert.ok(ev.ttfr.ms > 0 && ev.ttfr.ms < 300_000, `ttfrMs=${ev.ttfr.ms}`);
  assert.equal(ev.artifacts.deliverable.contentMatches, true);
  assert.ok(ev.screenshots.length >= 8);
  for (const shot of ev.screenshots) {
    assert.equal(shot.ok, true, `${shot.name} 截图失败：${shot.detail || ''}`);
    assert.ok(exists(`acceptance/upgrade-2026-12-14/upg-p0-05-golden-path/${shot.name}`), `missing ${shot.name}`);
  }
  // 确定性脚本网关边界声明（不冒充真实 Provider）
  assert.match(ev.classification, /deterministic_local_adapter/);
});

test('UI 台账处置：22 条挂账逐条落地（verified 9 / superseded 3 / deferred 10）', () => {
  const disp = readJson('acceptance/upgrade-2026-12-14/UPG-P0-05-LEDGER-DISPOSITION.json');
  assert.equal(disp.summary.total, 22);
  assert.equal(disp.summary.verified, 9);
  assert.equal(disp.summary.superseded, 3);
  assert.equal(disp.summary.deferred, 10);
  const ids = [...disp.verified, ...disp.superseded, ...disp.deferred].map((x) => x.id).sort();
  assert.equal(new Set(ids).size, 22);
  assert.deepEqual(ids, [...disp.scope].sort());
  const ledger = read('docs/ui-productization-audit.md').split('\n');
  const headingOf = (id) => ledger.find((line) => line.startsWith(`## ${id}:`));
  for (const item of disp.verified) {
    const h = headingOf(item.id);
    assert.ok(h, `${item.id} heading missing`);
    const statuses = [...h.matchAll(/\b(verified|in_progress|cancelled|superseded)\b/g)].map((m) => m[1]);
    assert.equal(statuses.at(-1), 'verified', `${item.id} 段首末状态应为 verified：${h.slice(0, 160)}`);
  }
  for (const item of disp.superseded) {
    const h = headingOf(item.id);
    assert.ok(h, `${item.id} heading missing`);
    const statuses = [...h.matchAll(/\b(verified|in_progress|cancelled|superseded)\b/g)].map((m) => m[1]);
    assert.equal(statuses.at(-1), 'superseded', `${item.id} 段首末状态应为 superseded`);
  }
  // 2026-12-17 三个实机补证批（RULING-ABC-DECISION / UI-OBSERVATION-BATCH / UI-699-761-DATA-STATE-BACKLOG）
  // 把 deferred 10 项逐一翻 verified（历史 disposition 不改写）；仅当段首末状态=verified 且台账有
  // 「翻 verified」记录 + 对应实机证据在盘时放行，保持零代签（KNOWN-RED-CLEANUP-2026-12-19）。
  const laterVerifiedEvidence = {
    'UI-697': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-699': 'acceptance/ui-699-761-data-state-backlog-2026-12-17/ui-699-conv-long-list.webp',
    'UI-726': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-734': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-738': 'acceptance/ui-observation-batch-2026-12-17',
    'UI-740': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-741': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-742': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-746': 'acceptance/ruling-abc-decision-2026-12-17',
    'UI-747': 'acceptance/ui-observation-batch-2026-12-17',
  };
  for (const item of disp.deferred) {
    const h = headingOf(item.id);
    assert.ok(h, `${item.id} heading missing`);
    const statuses = [...h.matchAll(/\b(verified|in_progress|cancelled|superseded)\b/g)].map((m) => m[1]);
    const evidence = laterVerifiedEvidence[item.id];
    const laterVerified = statuses.at(-1) === 'verified' && Boolean(evidence) && exists(evidence) && /翻 verified/.test(h);
    if (!laterVerified) {
      assert.match(h, /in_progress/, `${item.id} 明确 deferred 但台账任务状态被改写：${h.slice(0, 120)}`);
    }
    assert.ok(item.reason && item.reason.length > 4, `${item.id} deferred 需写明原因`);
  }
  // 零代签：deferred 项不得无证据翻 verified（仅登记过的后续实机补证可翻）；verified 项必须有证据字段
  for (const item of disp.verified) {
    assert.ok(item.criteria?.length, `${item.id} 缺逐条判据`);
    assert.ok(item.evidence, `${item.id} 缺证据指针`);
    assert.ok(item.standard, `${item.id} 缺标准原话`);
  }
});

test('偏好预审判据：主界面实机探针满足 verified 项逐条判据', () => {
  const ev = readJson('acceptance/upgrade-2026-12-14/UPG-P0-05-GOLDEN-PATH.json');
  const p = ev.uiProbes;
  const ws = p.ui733_ui735_ui736_ui746_workspace;
  // UI-733 分隔线：两处一致且可见
  assert.ok(Array.isArray(ws.handles) && ws.handles.length >= 2);
  assert.equal(new Set(ws.handles.map((h) => h.bg)).size, 1, '分隔线背景不一致');
  assert.ok(ws.handles.every((h) => h.opacity === '1'));
  // UI-735 三栏分区 + agent 头像
  assert.ok(ws.columns.left && ws.columns.center && ws.columns.right);
  assert.notEqual(ws.columns.left, ws.columns.center);
  assert.equal(ws.avatar?.hasSvg, true);
  // UI-736 麦克风图标 + 位于速记板之后
  assert.equal(ws.mic?.hasSvg, true);
  assert.match(ws.mic?.aria || '', /麦克风/);
  assert.equal(ws.mic?.order, 'mic_after_pad');
  // UI-737 提示词优化默认隐藏→输入出现→清空隐藏
  const pe = p.ui737_prompt_enhance;
  assert.equal(pe.before.button, false);
  assert.equal(pe.after.button, true);
  assert.equal(pe.clearedButtonPresent, false);
  // UI-739 右键菜单三件 + 复制反馈 + z-index
  const cm = p.ui739_context_menu;
  assert.equal(cm.present, true);
  assert.match(cm.text, /复制会话 ID/);
  assert.match(cm.text, /导出会话/);
  assert.match(cm.menuAfterCopy || '', /已复制会话 ID/);
  assert.equal(cm.zIndex, '10000');
  assert.equal(cm.toolbarExportMatches, 0);
  // UI-738 部分判据（拖拽通过，但输入框边框残留 → 维持 deferred，不做 verified 断言）
  assert.ok(p.ui738_settings.sidebarWidthAfterDrag > p.ui738_settings.sidebarWidthBefore);
  // UI-754 三页 h1 + 向量面板
  assert.equal(p.ui754_knowledge.h1, '知识空间');
  assert.equal(p.ui754_knowledge.embeddingPanel, true);
  assert.ok(p.ui754_knowledge.embeddingSelectOptions >= 1);
  assert.equal(p.ui754_extensions.h1, '扩展中心');
  assert.equal(p.ui754_review.h1, '审阅');
  // UI-732 设置页无意图/默认偏好 UI
  assert.equal(p.ui738_settings.hasIntentSettingsUi, false);
  // UI-746 正常态自绘红绿灯三按钮可见（最大化隐藏另行 deferred）
  assert.equal(ws.trafficButtons.length, 3);
  assert.ok(ws.trafficButtons.every((b) => b.present && b.visible));
});

test('空/载/错/恢复态单源：Status 四件套导出 + 主路径组件接入', () => {
  const status = read('frontend/src/components/ui/controls/Status.tsx');
  for (const name of ['EmptyState', 'LoadingBlock', 'ErrorNotice', 'RecoveryNotice']) {
    assert.match(status, new RegExp(`export function ${name}\\(`), `Status.tsx 缺 ${name}`);
  }
  assert.ok(exists('frontend/src/components/ui/controls/StatusStates.test.tsx'));
  const consumers = {
    'frontend/src/pages/home.tsx': 'RecoveryNotice',
    'frontend/src/components/copilot/SimpleChat/GuardAckCard.tsx': 'ErrorNotice',
    'frontend/src/components/copilot/LlmTranscriptViewer.tsx': 'EmptyState',
    // UI-829 已彻底移除 ScratchpadPanel
    'frontend/src/components/workspace-panels/ResultsLibrary.tsx': 'EmptyState',
    'frontend/src/components/workspace-panels/ResultArtifactShell.tsx': 'EmptyState',
  };
  for (const [file, symbol] of Object.entries(consumers)) {
    const src = read(file);
    assert.match(src, /from '@\/components\/ui\/controls\/Status'/, `${file} 未接入状态单源`);
    assert.ok(src.includes(symbol), `${file} 未使用 ${symbol}`);
  }
});

test('主界面收敛对账：CANONICAL_ENTRIES 全覆盖 + 五主面齐 + 无导航改动', () => {
  const conv = readJson('acceptance/upgrade-2026-12-14/UPG-P0-05-MAINPATH-CONVERGENCE.json');
  assert.equal(conv.coveredAllMainEntries, true);
  assert.deepEqual(conv.goldenSurfaces.map((s) => s.label).sort(), ['产物查看器', '任务工作台', '评审', '设置', '对话'].sort());
  assert.equal(conv.navChangeThisPackage.startsWith('none'), true);
  assert.ok(conv.outsideGoldenPath.length >= 3);
  for (const entry of conv.outsideGoldenPath) {
    assert.equal(entry.ownerDecision, 'pending', `${entry.id} 未经 owner 裁决不得收敛`);
    assert.ok(entry.recommendation);
  }
  assert.ok(conv.infrastructureEntries.length >= 1);
});

test('默认值写进默认：默认值审计全 pass 且来源在盘', () => {
  const audit = readJson('acceptance/upgrade-2026-12-14/UPG-P0-05-DEFAULTS-AUDIT.json');
  assert.ok(audit.defaults.length >= 6);
  for (const d of audit.defaults) {
    assert.equal(d.status, 'pass', `${d.id} 默认值审计未过`);
    if (d.source.startsWith('frontend/') || d.source.startsWith('host/')) {
      const rel = d.source.split(':')[0];
      assert.ok(exists(rel), `默认值来源不在盘：${rel}`);
    }
  }
  assert.match(audit.conclusion, /零手设/);
});
