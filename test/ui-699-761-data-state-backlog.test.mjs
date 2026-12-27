/**
 * UI-699-761-DATA-STATE-BACKLOG — UI-699 / UI-761 数据态补证契约（HK-01 红绿先行）。
 *
 * 契约：
 *  1) flow `ui-699-761-data-state` 存在且声明证据目录；
 *  2) UI-699：会话行长列表实机（rows>=15、content-visibility:auto computed 全量、
 *     滚动实测帧率与 DOM 节点数）判据 pass；结果库行 ResultsLibrary 自 UI-657
 *     无页面挂载如实记录（不伪造 DOM 注入）；
 *  3) UI-761：打包态实机（真实 updater 链路 + PETRI_UPDATE_FEED_URL 测试覆盖入口 +
 *     真实 recordVerifiedDownload 旧包历史）——releaseNotes 仅前 3 条要点、下载按钮、
 *     回滚到 v0.0.6 按钮在场，判据 pass；
 *  4) 证据落盘：live JSON allPass、results JSON、WebP 截图在场。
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
const FLOW = path.join(ROOT, '.agents/skills/petri-dev-infra/dev-verify/flows/ui-699-761-data-state.cjs');
const EVIDENCE_REL = 'acceptance/ui-699-761-data-state-backlog-2026-12-17';
const EVIDENCE_DIR = path.join(ROOT, EVIDENCE_REL);
const LIVE_REL = `${EVIDENCE_REL}/ui-699-761-data-state-live-darwin.json`;
const RESULTS_REL = `${EVIDENCE_REL}/ui-699-761-data-state-results-darwin.json`;

function readJson(rel) {
  return JSON.parse(readEvidenceText(rel));
}

test('flow 契约：ui-699-761-data-state 存在且声明证据目录与 run', () => {
  assert.ok(fs.existsSync(FLOW), 'flow 文件存在');
  const mod = require(FLOW);
  assert.equal(mod.id, 'ui-699-761-data-state');
  assert.equal(path.resolve(mod.evidenceDir), EVIDENCE_DIR);
  assert.equal(typeof mod.run, 'function');
});

test('证据契约：live JSON allPass 且 results 逐条判据通过', () => {
  assert.ok(hasEvidence(LIVE_REL), 'live 证据 JSON 存在');
  assert.ok(hasEvidence(RESULTS_REL), 'results 证据 JSON 存在');
  const live = readJson(LIVE_REL);
  assert.equal(live.allPass, true, 'live allPass');
  const results = readJson(RESULTS_REL);
  assert.equal(results.package, 'UI-699-761-DATA-STATE-BACKLOG-2026-12-17');
  assert.ok(Array.isArray(results.items) && results.items.length === 2, '两条条目');
  for (const item of results.items) {
    assert.equal(item.status, 'pass', `${item.id} 判据全过`);
    assert.ok(Array.isArray(item.criteria) && item.criteria.length >= 3, `${item.id} 判据条目`);
    for (const c of item.criteria) assert.equal(c.status, 'pass', `${item.id}/${c.name}`);
    assert.ok(Array.isArray(item.screenshots) && item.screenshots.length >= 1, `${item.id} 截图在场`);
    for (const s of item.screenshots) {
      assert.ok(hasEvidence(s), `${item.id} 截图文件存在: ${s}`);
    }
  }
});

test('UI-699：会话行长列表 cv 实机 pass；结果库行无挂载面如实记录', () => {
  const results = readJson(RESULTS_REL);
  const ui699 = results.items.find((i) => i.id === 'UI-699');
  const p = ui699.probe;
  assert.ok(p.rows >= 15, `会话行数 >= 15（长列表），实际 ${p.rows}`);
  assert.equal(p.cvAuto, p.rows, '全部会话行 content-visibility:auto');
  assert.ok(p.domNodes > 0, 'DOM 节点数实测');
  assert.ok(p.scrollFps > 0, '滚动帧率实测');
  assert.ok(p.scrollSamples > 0, '滚动帧样本');
  assert.match(String(ui699.note || ''), /ResultsLibrary/, '结果库行无挂载面如实注记');
});

test('UI-761：releaseNotes 仅前 3 条 + 下载/回滚按钮在场（打包态）', () => {
  const results = readJson(RESULTS_REL);
  const ui761 = results.items.find((i) => i.id === 'UI-761');
  const p = ui761.probe;
  assert.equal(p.version, '0.0.8', 'feed 版本');
  assert.equal(p.releaseNotesShown, 3, '更新说明仅展示前 3 条');
  assert.ok(p.notesText.includes('新增离线校验器与证据包导出'), '要点 1 在场');
  assert.ok(p.notesText.includes('修复回滚路径摘要校验'), '要点 2 在场');
  assert.ok(p.notesText.includes('优化首屏加载与设置页响应'), '要点 3 在场');
  assert.ok(!p.notesText.includes('第四条'), '第 4 条不展示（文字少）');
  assert.equal(p.rollbackVersion, '0.0.6', '回滚版本 0.0.6');
  assert.equal(p.packaged, true, '打包态边界');
});
