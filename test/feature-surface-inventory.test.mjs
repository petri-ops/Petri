/**
 * FEATURE-SLIMMING-S0-2026-12-18 — 功能面证据化盘点契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记 + plan 范围（REST / knip / UI / 工具 / 规模）；
 *  2) inventory 只读且可复算（readOnly 标记、总数对账、冻结项在场）；
 *  3) knip 250 键分类无真死候选（不得为降基线删证据）；
 *  4) 工具 124/53/69/2 与 2 条冻结删除候选不重开；
 *  5) REPORT 落盘且结论收敛到 S1 一项、S2 无候选。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/feature-slimming-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);
const inv = JSON.parse(read(`${EVIDENCE_REL}/inventory.json`));

test('工作包登记：FEATURE-SLIMMING-S0-2026-12-18 与 plan 范围在场', () => {
  const d = regDoc('FEATURE-SLIMMING-S0-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/feature-slimming-s0-plan-2026-12-18.md');
  assert.ok(fs.existsSync(path.join(ROOT, d.path)));
  assert.match(read(d.path), /REST 端点[\s\S]*knip 冻结面[\s\S]*UI 路由[\s\S]*工具分层/);
  assert.match(read('docs/README.md'), /feature-slimming-s0-plan-2026-12-18\.md/);
});

test('inventory 契约：只读 + REST 374 分类对账 + 路由/规模在场', () => {
  assert.equal(inv.readOnly, true);
  assert.equal(inv.rest.total, 374);
  const sum = Object.values(inv.rest.classes).reduce((a, b) => a + b, 0);
  assert.equal(sum, inv.rest.total, 'REST 分类总数对账');
  assert.deepEqual(inv.rest.intentionalChainCandidates, ['POST /api/ai/agent/task/:taskId/resume']);
  assert.ok(inv.ui.routes.includes('/settings') && inv.ui.routes.includes('/window/command-center'));
  assert.equal(inv.scale.skills, 14);
  assert.equal(inv.scale.packs, 4);
  assert.ok(inv.scale.docs >= 269);
  assert.ok(inv.scale.scripts >= 248);
});

test('knip 250 两维分类：0 真死候选，不得删证据', () => {
  assert.equal(inv.knip.total, 250);
  const sum = Object.values(inv.knip.classes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 250, 'knip 分类总数对账');
  assert.deepEqual(inv.knip.deadCandidatesSample, [], '静态可见/动态证据覆盖，无真死候选');
  const src = read('scripts/feature-surface-inventory.mjs');
  assert.match(src, /readOnly: true/);
  assert.doesNotMatch(src, /fs\.(unlink|rm|rmSync)\(/, '盘点脚本不得删除文件');
});

test('工具分层与冻结项：124/53/69/2，2 条删除候选不重开', () => {
  assert.equal(inv.tools.total, 124);
  assert.equal(inv.tools.goldenCore, 53);
  assert.equal(inv.tools.domainPack, 69);
  assert.equal(inv.tools.compatLegacy, 2);
  assert.deepEqual(inv.tools.deletionCandidates, ['generate_methods', 'verify_state']);
  assert.ok(inv.frozen.length >= 7);
  for (const s of ['tools-2-deletion-candidates', 'on-demand-tool-loading', 'mainpath-4-entries', 'rs-legacy-tools']) {
    assert.ok(inv.frozen.includes(s), `冻结项在场: ${s}`);
  }
});

test('证据契约：REPORT 收敛 S1 一项 / S2 无候选', () => {
  const report = read(`${EVIDENCE_REL}/REPORT.md`);
  assert.match(report, /S2（死代码逐案清理）证据不足/);
  assert.match(report, /真死候选为 0/);
  assert.match(report, /S1 范围收敛到 1 项低风险删除/);
  assert.match(report, /api\/ai\/interpret.*410 退役桩/);
  assert.ok(hasEvidence(`${EVIDENCE_REL}/p0-baseline.txt`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/inventory-run.txt`));
});
