/**
 * UI-LEDGER-RECONCILE-2026-12-18 — UI 台账状态词归位契约（HK-01）。
 *
 * 契约：
 *  1) 15 条已闭合条目（12 verified / 3 cancelled）不再计入分诊债务（标题末尾追加终态标注）；
 *  2) 分诊债 21→6：live-missing 5（UI-513/521/534/719/723）+ blocked 1（UI-725）；
 *  3) 未代签：6 条 in_progress 残留项未被翻状态、未追加终态标注；
 *  4) 工作包登记 + plan + README + 证据 REPORT 在场；快照与现算同构。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { triageLedger } from '../scripts/ui-ledger-triage.mjs';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/ui-ledger-reconcile-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const LEDGER = read('docs/ui-productization-audit.md');
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

const VERIFIED = ['UI-331', 'UI-390', 'UI-389', 'UI-387', 'UI-386', 'UI-384', 'UI-383', 'UI-382', 'UI-456', 'UI-458', 'UI-526', 'UI-535'];
const CANCELLED = ['UI-459', 'UI-471', 'UI-532'];
const REMAINING_OPEN = ['UI-513', 'UI-521', 'UI-534', 'UI-719', 'UI-723', 'UI-725'];
const headingOf = (id) => (LEDGER.split('\n').find((l) => l.startsWith(`## ${id}:`)) || '');

test('状态词归位：15 条已闭合标题末尾追加终态标注（verified 12 / cancelled 3）', () => {
  for (const id of VERIFIED) {
    const h = headingOf(id);
    assert.ok(new RegExp(`终态 verified〕\\s*$`).test(h), `${id} 标题需以「终态 verified〕」收尾: ${h.slice(-80)}`);
  }
  for (const id of CANCELLED) {
    const h = headingOf(id);
    assert.ok(new RegExp(`终态 cancelled〕\\s*$`).test(h), `${id} 标题需以「终态 cancelled〕」收尾: ${h.slice(-80)}`);
  }
});

test('分诊债 21→0：15 条已闭合不再计债，PHASE2-UI-DEBT 后 6 条清零（2026-12-21）', () => {
  const report = triageLedger(LEDGER);
  const open = [...report.liveMissing, ...report.blocked].map((x) => x.id).sort();
  // 2026-12-21 PHASE2-UI-DEBT：UI-513/521/534/719/723/725 全部翻 verified → 债 0。
  assert.deepEqual(open, [], '无剩余未闭合项（债 0）');
  assert.equal(report.debt, 0);
  assert.deepEqual(report.liveMissing.map((x) => x.id).sort(), []);
  assert.deepEqual(report.blocked.map((x) => x.id).sort(), []);
  assert.deepEqual(report.unknown, []);
  assert.deepEqual(report.duplicateOpenIds, []);
});

test('6 条残留项已由 PHASE2-UI-DEBT 实机/判据审定翻 verified（2026-12-21，非代签）', () => {
  for (const id of REMAINING_OPEN) {
    const h = headingOf(id);
    assert.match(h, /2026-12-21 verified（PHASE2-UI-DEBT/, `${id} 应带 2026-12-21 verified（PHASE2-UI-DEBT）`);
  }
});

test('快照与现算同构：acceptance/block-332 分诊 JSON 债 0', () => {
  const snap = JSON.parse(read('acceptance/block-332/ui-ledger-triage.json'));
  assert.equal(snap.debt, 0);
  assert.equal(snap.liveMissing.length, 0);
  assert.equal(snap.blocked.length, 0);
});

test('工作包登记 + 证据落盘', () => {
  const d = regDoc('UI-LEDGER-RECONCILE-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/ui-ledger-reconcile-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'ui-ledger-reconcile');
  assert.equal(d.status, 'completed');
  assert.ok(fs.existsSync(path.join(ROOT, d.path)));
  assert.match(read('docs/README.md'), /ui-ledger-reconcile-plan-2026-12-18\.md/);
  assert.ok(hasEvidence(`${EVIDENCE_REL}/REPORT.md`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/hk01-red.txt`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/hk01-green.txt`));
  assert.ok(hasEvidence(`${EVIDENCE_REL}/targeted-tests.txt`));
});
