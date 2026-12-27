/**
 * UI-767-PACKAGED-ACCEPTANCE-2026-12-17 — Copilot UI 迁出后打包态实机观感验收契约（HK-01）。
 *
 * 契约：
 *  1) flow `ui-767-copilot-ui` 存在且声明证据目录与 run；
 *  2) 证据落盘：live JSON allPass、results JSON 判据全 pass、WebP 截图在场；
 *  3) 打包态边界：localhost:3002 打包静态服务 + petri-desktop UA + window.petri 桥；
 *  4) CopilotMarkdown 渲染（.cp-md / .cp-h 标题 / ul.cp-list li / table.cp-table / pre code）
 *     + 文件引用 chip（workspace 解析）+ 点击打开工作区文件预览 + 无横向溢出 + 表格收敛；
 *  5) ActionCard 无挂载面如实记录（cp-action count=0，不伪造 DOM）；
 *  6) 台账 UI-767 verified 且带标准原话 / 逐条判据 / 证据路径。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const FLOW = path.join(ROOT, '.agents/skills/petri-dev-infra/dev-verify/flows/ui-767-copilot-ui.cjs');
const EVIDENCE_REL = 'acceptance/ui-767-packaged-acceptance-2026-12-17';
const EVIDENCE_DIR = path.join(ROOT, EVIDENCE_REL);
const LIVE_REL = `${EVIDENCE_REL}/ui-767-copilot-ui-live-darwin.json`;
const RESULTS_REL = `${EVIDENCE_REL}/ui-767-copilot-ui-results-darwin.json`;
const LEDGER = path.join(ROOT, 'docs/ui-productization-audit.md');

function readJson(rel) {
  return JSON.parse(readEvidenceText(rel));
}

test('flow 契约：ui-767-copilot-ui 存在且声明证据目录与 run', () => {
  assert.ok(fs.existsSync(FLOW), 'flow 文件存在');
  const mod = require(FLOW);
  assert.equal(mod.id, 'ui-767-copilot-ui');
  assert.equal(path.resolve(mod.evidenceDir), EVIDENCE_DIR);
  assert.equal(typeof mod.run, 'function');
});

test('证据契约：live JSON allPass 且 results 逐条判据通过', () => {
  assert.ok(hasEvidence(LIVE_REL), 'live 证据 JSON 存在');
  assert.ok(hasEvidence(RESULTS_REL), 'results 证据 JSON 存在');
  const live = readJson(LIVE_REL);
  assert.equal(live.allPass, true, 'live allPass');
  const results = readJson(RESULTS_REL);
  assert.equal(results.package, 'UI-767-PACKAGED-ACCEPTANCE-2026-12-17');
  assert.ok(Array.isArray(results.items) && results.items.length === 1, '一条条目 UI-767');
  const item = results.items[0];
  assert.equal(item.id, 'UI-767');
  assert.equal(item.status, 'pass', 'UI-767 判据全过');
  assert.ok(Array.isArray(item.criteria) && item.criteria.length >= 10, '判据条目 >= 10');
  for (const c of item.criteria) assert.equal(c.status, 'pass', `UI-767/${c.name}`);
  assert.ok(Array.isArray(item.screenshots) && item.screenshots.length >= 2, '截图 >= 2 在场');
  for (const s of item.screenshots) {
    assert.ok(s.endsWith('.webp'), `截图 WebP: ${s}`);
    assert.ok(hasEvidence(s), `截图文件存在: ${s}`);
  }
});

test('UI-767：打包态边界 + CopilotMarkdown/文件引用/交互/无溢出判据', () => {
  const results = readJson(RESULTS_REL);
  const ui767 = results.items[0];
  const p = ui767.probe;
  assert.match(String(p.url || ''), /^http:\/\/(localhost|127\.0\.0\.1):3002\//, '打包静态服务 origin');
  assert.match(String(p.ua || ''), /petri-desktop\/0\.0\.7/i, '打包态 UA petri-desktop/0.0.7');
  assert.equal(p.petriBridge, true, 'window.petri preload 桥在场');
  assert.equal(p.mdPresent, true, '.cp-md 根渲染');
  assert.ok(Array.isArray(p.headings) && p.headings.includes('实现要点'), '标题「实现要点」');
  assert.equal(p.lis.length, 3, '列表 3 项');
  assert.equal(p.tableRows, 2, '表格 2 行数据');
  assert.equal(p.codePresent, true, '代码块在场');
  assert.match(String(p.codeText || ''), /runPipeline/, '代码块内容含 runPipeline');
  const ref = (p.fileRefs || [])[0];
  assert.ok(ref, '文件引用 chip 在场');
  assert.equal(ref.kind, 'workspace', '文件引用 workspace 解析');
  assert.match(`${ref.title || ''} ${ref.text || ''}`, /demo-pipeline\.js/, '文件引用目标 demo-pipeline.js');
  assert.equal(ui767.clickProbe.clicked, true, '点击文件引用');
  assert.equal(ui767.clickProbe.previewBefore, false, '点击前预览未开');
  assert.equal(ui767.clickProbe.previewVisible, true, '点击后工作区文件预览打开');
  assert.ok(p.overflow.body <= 2 && p.overflow.md <= 2 && p.overflow.row <= 2, '无横向溢出（列宽克制）');
  assert.ok(['fits', 'scrollable'].includes(p.tableWrapOverflow), '表格收敛于 .cp-table-scroll');
  assert.equal(p.actionCards, 0, 'ActionCard 无挂载面（SimpleChat 未传 actions prop）');
  assert.match(String(ui767.note || ''), /ActionCard/, 'ActionCard 无挂载面如实注记');
});

test('台账契约：UI-767 翻 verified 且带标准原话/判据/证据路径', () => {
  const text = fs.readFileSync(LEDGER, 'utf8');
  const idx = text.indexOf('UI-767 MAIN-REPO-EXTRACT E5');
  assert.ok(idx >= 0, '台账 UI-767 段存在');
  const section = text.slice(idx, idx + 2600);
  assert.match(section, /verified/, 'UI-767 段含 verified');
  assert.match(section, /用户偏好 canonical/, '标准原话（用户偏好 canonical）');
  assert.match(section, /列宽克制/, '偏好判据 列宽克制');
  assert.match(section, /acceptance\/ui-767-packaged-acceptance-2026-12-17\//, '证据路径');
  assert.match(section, /ui-767-copilot-ui\.webp/, '截图文件名');
  assert.match(section, /ui-767-copilot-ui\.cjs/, 'flow 路径');
});
