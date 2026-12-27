/**
 * UI-830 — 全工作台克制微动效与触感反馈契约（HK-01）
 * 守住三件事：①零 transition: all 与零字面时长；②9 个入场 keyframe 均受 data-motion='reduced' 门控；
 * ③高频交互件具备克制 :active 按压触感反馈。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MOTION_FILES = [
  'frontend/src/components/ui/controls/button.module.css',
  'frontend/src/components/copilot/simple-chat.parts/part-01.css',
  'frontend/src/components/copilot/simple-chat.parts/part-02.css',
  'frontend/src/components/copilot/simple-chat.parts/part-05.css',
  'frontend/src/components/copilot/simple-chat.parts/part-07.css',
  'frontend/src/components/copilot/simple-chat.parts/part-09.css',
  'frontend/src/components/copilot/tool-activity/TimelineRows.module.css',
  'frontend/src/pages/project-workspace.parts/part-02.module.css',
  'frontend/src/pages/project-workspace.parts/part-10.module.css',
  'frontend/src/pages/project-workspace.parts/part-11.module.css',
  'frontend/src/pages/project-workspace.parts/part-15.module.css',
  'frontend/src/components/viewers/MarkdownViewer.module.css',
  'frontend/src/pages/project-workspace/BrowserPanel.module.css',
];

const KEYFRAME_CONTRACTS = [
  ['frontend/src/components/copilot/simple-chat.parts/part-01.css', 'sc-popover-rise', '.sc-model-menu'],
  ['frontend/src/components/copilot/simple-chat.parts/part-05.css', 'sc-popover-rise', '.sc-access-menu'],
  ['frontend/src/components/copilot/simple-chat.parts/part-07.css', 'sc-slash-fade-in', '.sc-slash-panel'],
  ['frontend/src/components/copilot/simple-chat.parts/part-07.css', 'sc-slash-fade-in', '.sc-mention-panel'],
  ['frontend/src/components/copilot/simple-chat.parts/part-09.css', 'sc-chip-in', '.sc-selection-ref'],
  ['frontend/src/components/copilot/tool-activity/TimelineRows.module.css', 'timelineDetailsReveal', '.details'],
  ['frontend/src/pages/project-workspace.parts/part-11.module.css', 'fileTreeMenuIn', '.fileTreeMenu'],
  ['frontend/src/pages/project-workspace.parts/part-11.module.css', 'fileTreeDialogIn', '.fileTreeDialog'],
  ['frontend/src/pages/project-workspace.parts/part-15.module.css', 'tocPanelIn', '.workspaceMdTocPanel'],
  ['frontend/src/components/viewers/MarkdownViewer.module.css', 'tableMenuIn', '.tableMenu'],
  ['frontend/src/pages/project-workspace/BrowserPanel.module.css', 'browserErrorCardIn', '.errorCard'],
];

test('UI-830 ① 零 transition: all 且零硬编码 transition 时长', () => {
  for (const rel of MOTION_FILES) {
    const css = read(rel).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /transition(?:-property)?\s*:\s*[^;]*\ball\b/, `${rel} 不得使用 transition: all`);
    assert.doesNotMatch(css, /transition[a-z-]*:\s*[^;]*\d*\.?\d+m?s/, `${rel} 不得硬编码 transition 时长`);
  }
});

test('UI-830 ② 入场 keyframe 全部受 data-motion=reduced 门控且用 token 时长', () => {
  for (const [rel, kf, selector] of KEYFRAME_CONTRACTS) {
    const css = read(rel);
    const escapedSel = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const gatedRe = new RegExp(`html:not\\(\\[data-motion='reduced'\\]\\)\\)?\\s+${escapedSel}[^{]*\\{[^}]*animation:\\s*${kf}\\s+var\\(--petri-duration-(?:fast|base|slow)\\)`);
    assert.match(css, gatedRe, `${rel} 的 ${selector} 应以 html:not([data-motion='reduced']) 门控 ${kf} 并走 duration token`);
  }
});

test('UI-830 ③ 高频交互件具备 :active 触感按压反馈', () => {
  const activeChecks = [
    ['frontend/src/components/ui/controls/button.module.css', '.iconBase:active:not(:disabled)'],
    ['frontend/src/components/ui/controls/button.module.css', '.base:active:not(:disabled)'],
    ['frontend/src/components/copilot/simple-chat.parts/part-01.css', '.sc-model-btn:active:not(:disabled)'],
    ['frontend/src/components/copilot/simple-chat.parts/part-02.css', '.sc-msg-action:active:not(:disabled)'],
    ['frontend/src/components/copilot/simple-chat.parts/part-05.css', '.sc-access-btn:active:not(:disabled)'],
    ['frontend/src/components/copilot/simple-chat.parts/part-05.css', '.sc-send-cta:active:not(:disabled)'],
    ['frontend/src/pages/project-workspace.parts/part-02.module.css', '.convItem:active'],
    ['frontend/src/pages/project-workspace.parts/part-10.module.css', '.fileTreeRow:active'],
    ['frontend/src/pages/project-workspace.parts/part-15.module.css', '.workspaceMdTocToggle:active'],
    ['frontend/src/components/viewers/MarkdownViewer.module.css', '.tableControl:active'],
    ['frontend/src/pages/project-workspace/BrowserPanel.module.css', '.toolAction:active:not(:disabled)'],
  ];
  for (const [rel, selector] of activeChecks) {
    assert.ok(read(rel).includes(selector), `${rel} 缺少按压反馈 ${selector}`);
  }
});
