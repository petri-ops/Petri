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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = path.join(ROOT, 'acceptance/ui-ledger-reconcile-2026-12-18');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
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

test('分诊债 21→6：15 条已闭合不再计债，剩余 6 条与未代签一致', () => {
  const report = triageLedger(LEDGER);
  const open = [...report.liveMissing, ...report.blocked].map((x) => x.id).sort();
  assert.deepEqual(open, [...REMAINING_OPEN].sort(), '剩余未闭合项恰为 6 条 in_progress');
  assert.equal(report.debt, 6);
  assert.deepEqual(report.liveMissing.map((x) => x.id).sort(), ['UI-513', 'UI-521', 'UI-534', 'UI-719', 'UI-723']);
  assert.deepEqual(report.blocked.map((x) => x.id).sort(), ['UI-725']);
  assert.deepEqual(report.unknown, []);
  assert.deepEqual(report.duplicateOpenIds, []);
});

test('未代签：6 条 in_progress 残留项仍为 in_progress 且未被追加终态', () => {
  for (const id of REMAINING_OPEN) {
    const h = headingOf(id);
    assert.match(h, /in_progress/, `${id} 应保持 in_progress`);
    assert.ok(!/终态 (verified|cancelled)〕\s*$/.test(h), `${id} 不得被代签翻状态`);
  }
});

test('快照与现算同构：acceptance/block-332 分诊 JSON ≤ 6 债', () => {
  const snap = JSON.parse(read('acceptance/block-332/ui-ledger-triage.json'));
  assert.equal(snap.debt, 6);
  assert.equal(snap.liveMissing.length, 5);
  assert.equal(snap.blocked.length, 1);
  assert.deepEqual([...snap.liveMissing, ...snap.blocked].map((x) => x.id).sort(), [...REMAINING_OPEN].sort());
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
  assert.ok(fs.existsSync(path.join(EVIDENCE, 'REPORT.md')));
  assert.ok(fs.existsSync(path.join(EVIDENCE, 'hk01-red.txt')));
  assert.ok(fs.existsSync(path.join(EVIDENCE, 'hk01-green.txt')));
  assert.ok(fs.existsSync(path.join(EVIDENCE, 'targeted-tests.txt')));
});
