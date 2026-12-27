/**
 * PHASE2-UI-DEBT — UI 台账 6 条清零契约（HK-01）。
 *
 * 承接 CLOSING-PLAN-2026-12-21 §3 Phase 2：
 *  - UI-521 非可见 UI 面 → 判据审定 verified（drift 单测即证据）
 *  - UI-723 / UI-719 / UI-725 / UI-513 / UI-534 → 实机判据/判据审定 verified（flow ui-debt-live）
 *  - triage 债 6→0；证据落 acceptance/ui-debt-clearance-2026-12-21/
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const heading = (id) => read('docs/ui-productization-audit.md').split('\n').find((l) => l.startsWith(`## ${id}:`)) || '';

test('PHASE2 UI 台账 6 条全部 verified（2026-12-21）', () => {
  for (const id of ['UI-521', 'UI-513', 'UI-534', 'UI-719', 'UI-723', 'UI-725']) {
    const h = heading(id);
    assert.ok(h, `${id} 段在场`);
    assert.match(h, /2026-12-21 verified（PHASE2-UI-DEBT/, `${id} 标题标 2026-12-21 verified`);
  }
  const triage = JSON.parse(read('acceptance/block-332/ui-ledger-triage.json'));
  assert.equal(triage.debt, 0, 'UI 分诊债 = 0');
  assert.equal(triage.counts.verified >= 530, true, `verified=${triage.counts.verified}`);
  assert.equal((triage.liveMissing || []).length, 0, 'liveMissing 0');
  assert.equal((triage.blocked || []).length, 0, 'blocked 0');
});

test('PHASE2 实机证据：flow ui-debt-live 11/11 + 截图 + 证据在盘', () => {
  const crit = JSON.parse(read('acceptance/ui-debt-clearance-2026-12-21/ui-debt-live-darwin.json'));
  assert.equal(crit.allPass, true, 'ui-debt-live allPass');
  assert.equal(crit.assertions.length, 11, '11 条断言');
  assert.ok(crit.assertions.every((a) => a.pass === true), '全部 pass');
  for (const f of [
    'ui-debt-live-darwin.json',
    'ui-debt-live-criteria.json',
    'ui-723-first-paint.webp',
    'ui-725-watermark.webp',
    'ui-513-prefs-sync-failed.webp',
    'ui-534-mcp-shelf.webp',
    'REPORT.md',
  ]) {
    assert.ok(exists(`acceptance/ui-debt-clearance-2026-12-21/${f}`), `证据 ${f} 在场`);
  }
  assert.ok(exists('.agents/skills/petri-dev-infra/dev-verify/flows/ui-debt-live.cjs'), 'flow 在盘');
});

test('PHASE2 台账回写 + 证据落盘', () => {
  const archiveDir = path.join(ROOT, 'docs/archive/checkpoints');
  const audit = [
    read('docs/AUDIT-LOG.md'),
    ...fs.readdirSync(archiveDir).filter((f) => f.endsWith('.md')).map((f) => read(`docs/archive/checkpoints/${f}`)),
  ].join('\n');
  assert.match(audit, /\| ✅ \| 2026-12-21 \| \*\*PHASE2-UI-DEBT/, 'AUDIT-LOG（含压缩归档）收口行在场');
  const plan = read('docs/remaining-work-closing-plan-2026-12-21.md');
  assert.match(plan, /Phase 2 · UI 债清零（已完成）|Phase 2 完成/, 'CLOSING-PLAN 记录 Phase 2 完成');
});
