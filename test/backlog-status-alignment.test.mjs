/**
 * D-CLASS-MECHANICAL-REALIGN-2026-12-20 — D 类机械归位契约（HK-01）。
 *
 * 用户发令 2026-12-20「行 整完 下一步的内容」（承接 next-phase-e2e-prompt-2026-12-20 §2）：
 *  1) backlog 候选池 C-47 行状态归位（修复已由 BLOCK-502 交付、票关闭；不再写「票保持 open」）
 *  2) backlog C-56 行表头残留滞后词归位（真实用户稿件改写已 completed）
 *  3) living plan §D 四项（C-47 / C-53 / C-55 / C-56）逐条标「已归位（日期 + 指针）」
 *  4) living plan 执行建议第 1 条销号；§A2 / §B 滞后词只登记不改判
 *  5) 台账回写 + 证据落盘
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

const backlogLines = () => read('docs/pending-work-backlog.md').split('\n');
const livingPlan = () => read('docs/remaining-work-plan-2026-11-23.md');
const sectionD = () => {
  const text = livingPlan();
  const start = text.indexOf('## D. 已 done 未翻状态');
  const end = text.indexOf('## 确认项', start);
  assert.ok(start >= 0 && end > start, 'living plan §D 段在场');
  return text.slice(start, end);
};

test('HK-01 backlog C-47 行状态归位（BLOCK-502 交付、票关闭，不再含「票保持 open」）', () => {
  const row = backlogLines().find((l) => l.startsWith('| C-47 '));
  assert.ok(row, 'backlog C-47 行在场');
  assert.equal(/票保持 open/.test(row), false, `C-47 行仍含旧状态词：${row.slice(0, 120)}`);
  assert.match(row, /BLOCK-502/, 'C-47 行引用 BLOCK-502');
  assert.match(row, /票关闭/, 'C-47 行记票关闭');
  assert.match(row, /2026-11-19/, 'C-47 行记交付日期 2026-11-19');
});

test('HK-01 backlog C-56 行表头残留滞后词归位', () => {
  const row = backlogLines().find((l) => l.startsWith('| C-56 '));
  assert.ok(row, 'backlog C-56 行在场');
  assert.equal(/待用户提供路径/.test(row), false, 'C-56 行仍含「待用户提供路径」滞后词');
  assert.match(row, /真实用户稿件改写.*completed/, 'C-56 行记真实用户稿件改写 completed');
});

test('HK-01 living plan §D 四项逐条标「已归位」（日期 + 指针）', () => {
  const d = sectionD();
  for (const id of ['C-47', 'C-53', 'C-55', 'C-56']) {
    const line = d.split('\n').find((l) => l.trimStart().startsWith(`- ${id}`));
    assert.ok(line, `§D 有 ${id} 行`);
    assert.match(line, /已归位（2026-12-21/, `§D ${id} 行标已归位（2026-12-21）`);
  }
});

test('HK-01 执行建议第 1 条销号 + §A2/§B 滞后词只登记不改判', () => {
  const text = livingPlan();
  const advice = text.slice(text.indexOf('## 执行建议'));
  const line1 = advice.split('\n').find((l) => /^\s*1\.\s/.test(l));
  assert.ok(line1, '执行建议第 1 条在场');
  assert.match(line1, /已销号|已收口/, '执行建议第 1 条已销号');
  assert.match(text, /2026-12-21 对账（D-CLASS）[\s\S]*AGENT-KERNEL-SDK/, '§A2 滞后词已登记');
  assert.match(text, /2026-12-21 对账（D-CLASS）[\s\S]*C-50[\s\S]*DECISIONS-EXECUTION-2026-12-18/, '§B 滞后词已登记');
  assert.match(text, /只登记不改判/, '登记注记声明只登记不改判');
});

test('HK-01 台账回写 + 证据落盘', () => {
  const archiveDir = path.join(ROOT, 'docs/archive/checkpoints');
  const audit = [
    read('docs/AUDIT-LOG.md'),
    ...fs.readdirSync(archiveDir).filter((f) => f.endsWith('.md')).map((f) => read(`docs/archive/checkpoints/${f}`)),
  ].join('\n');
  assert.match(audit, /\| ✅ \| 2026-12-21 \| \*\*D-CLASS-MECHANICAL-REALIGN-2026-12-20 收口/, 'AUDIT-LOG（含压缩归档）收口行在场');
  const registry = JSON.parse(read('docs/DOC-REGISTRY.json'));
  const handoff = registry.documents.find((d) => d.id === 'NEXT-PHASE-PROMPT-2026-12-20');
  assert.equal(handoff?.status, 'completed', 'next-phase-e2e-prompt-2026-12-20 已翻 completed');
  for (const f of ['REPORT.md', 'hk01-red.txt', 'hk01-green.txt']) {
    assert.ok(exists(`acceptance/d-class-mechanical-realign-2026-12-20/${f}`), `证据 ${f} 在场`);
  }
});
