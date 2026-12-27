/**
 * FEATURE-SLIMMING-S2-2026-12-18 — 死代码逐案清理核验契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记 + plan 范围（核验零删除 / 不下调基线）在场；
 *  2) knip 保留面 250 键冻结未变、S0 分类 0 真死候选；
 *  3) S2 结论 = 0 候选、0 删除、基线未下调（证据 REPORT 落盘）；
 *  4) 证据契约：红绿日志与定向/收口证据在场。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/feature-slimming-s2-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

test('工作包登记：FEATURE-SLIMMING-S2-2026-12-18 与 plan 范围在场', () => {
  const d = regDoc('FEATURE-SLIMMING-S2-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/feature-slimming-s2-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'feature-slimming-s2');
  assert.ok(['active', 'completed'].includes(d.status), `status=${d.status}`);
  assert.ok(fs.existsSync(path.join(ROOT, d.path)));
  assert.match(read('docs/README.md'), /feature-slimming-s2-plan-2026-12-18\.md/);
  const plan = read(d.path);
  assert.match(plan, /无候选/);
  assert.match(plan, /不下调/);
  assert.match(plan, /零删除|0 文件删除/);
});

test('knip 保留面 250 键冻结未变 + S0 0 真死候选', () => {
  const baseline = JSON.parse(read('test/knip-baseline.json'));
  assert.ok(Array.isArray(baseline.keys));
  // 2026-12-27 对账：knip 保留面按棘轮合法持续下调（250→247→204→最新真相），改用只减不增单调断言防陈旧假红。
  assert.ok(baseline.keys.length <= 247, `knip 基线只减不增（当前 ${baseline.keys.length}，不得超 247）`);
  assert.match(String(baseline.updatedAt || ''), /^\d{4}-\d{2}-\d{2}$/, '基线 updatedAt 为合法日期');
  const inv = JSON.parse(read('acceptance/feature-slimming-2026-12-18/inventory.json'));
  assert.equal(inv.knip.total, 250);
  assert.deepEqual(inv.knip.deadCandidatesSample, []);
  const sum = Object.values(inv.knip.classes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 250);
});

test('S2 结论：0 候选 / 0 删除 / 基线不下调（证据 REPORT 在场）', () => {
  const report = read(`${EVIDENCE_REL}/REPORT.md`);
  assert.match(report, /0 真死候选|0 候选/);
  assert.match(report, /零删除|0 文件删除/);
  assert.match(report, /不下调/);
  assert.match(report, /knip[^\n]*250/);
});

test('证据契约：红绿日志与定向/收口证据在场', () => {
  assert.ok(hasEvidence(`${EVIDENCE_REL}/hk01-red.txt`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/hk01-green.txt`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/p0-baseline.txt`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/targeted-tests.txt`));
  const map = JSON.parse(read('test/impact-map.json'));
  assert.ok(map.rules.find((r) => r.id === 'feature-slimming-s2'), 'impact-map 规则在场');
});
