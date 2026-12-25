/**
 * PHASE1-LEDGER-HARDENING-2026-12-21 — Phase 1 台账与门禁硬化契约（HK-01）。
 *
 * 承接 CLOSING-PLAN-2026-12-21 §3 Phase 1：
 *  1-2 backlog 队列 stale 行归位（QODER-REM / BIO-3/UI-456 / BIO-5/UI-457 / BLOCK-184 / 设置 C）
 *  1-3 5 条删除文档引用改归档注记（原 docs 文档已于 01d4d0327 删除）
 *  1-5d K-26 EAR 上限 45→100（只保物理边界；下限 40 / 阈值 40 / 45% 目标 / 真棘轮不变）
 *  1-5e copilot-ui 仓自持 @types/react devDependency + pin 更新 + gate:copilot-ui PASS
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { adjudicatePerfMatrix, collectPerfMatrixTruth } from '../scripts/lib/post-h9-k5-perf-matrix.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const truth = collectPerfMatrixTruth(ROOT);

test('1-2 backlog 队列归位：5 行 stale 移入 2026-12-21 队列归位，队列只留未决/候选/观察', () => {
  const text = read('docs/pending-work-backlog.md');
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('## 推进队列'));
  const end = lines.findIndex((l) => l.startsWith('## 已完成'));
  const queue = lines.slice(start + 1, end).filter((l) => l.startsWith('| ') && !l.includes('---') && !l.startsWith('| 序'));
  assert.equal(queue.length, 6, `推进队列应只剩 6 行，实际 ${queue.length}`);
  for (const key of ['QODER-REM', 'BIO-3 / UI-456', 'BIO-5 / UI-457', 'UI 过目清偿 / BLOCK-184', '设置序列·阶段 C 治理']) {
    assert.equal(queue.some((l) => l.includes(key)), false, `${key} 已移出推进队列`);
  }
  const doneStart = text.indexOf('### 2026-12-21 队列归位');
  assert.ok(doneStart > 0, '2026-12-21 队列归位小节在场');
  const doneSec = text.slice(doneStart, text.indexOf('## 🗃 候选池', doneStart));
  assert.match(doneSec, /QODER-REM/);
  assert.match(doneSec, /BIO-3 \/ UI-456/);
  assert.match(doneSec, /BIO-5 \/ UI-457/);
  assert.match(doneSec, /BLOCK-184/);
  assert.match(doneSec, /设置序列·阶段 C 治理/);
  assert.match(doneSec, /\| ✅ completed（2026-12-21 归位/);
  assert.match(doneSec, /\| ✅ verified（2026-12-21 归位/);
  // 队列内状态格不得为终态词（S-06 纪律）
  for (const row of queue) {
    const status = (row.split('|')[5] || '').trim();
    assert.equal(/^(completed|completed-closable|verified|superseded)/.test(status), false, `队列滞留终态行：${row.slice(0, 80)}`);
  }
  assert.match(text, /设置序列·阶段 B 结构[\s\S]*B1b 剩余 10 处落点未收编/, '2d 状态格已更新为复核结论');
});

test('1-3 5 条删除文档引用改归档注记（登记滞后提示归零）', () => {
  const audit = read('docs/AUDIT-LOG.md');
  for (const doc of [
    'docs/block505-review-prompts-2026-11-19.md',
    'docs/block503-human-eye-review-checklist-2026-11-19.md',
    'docs/c56-paper-writing-manual-draft-2026-11-19.md',
    'docs/block496-ruling-registration-realign-plan.md',
    'docs/block492-full-work-execution-plan.md',
  ]) {
    assert.equal(audit.includes(doc), false, `AUDIT-LOG 仍引用已删除文档 ${doc}`);
  }
  const archiveDir = path.join(ROOT, 'docs', 'archive', 'checkpoints');
  const corpus = [
    audit,
    ...fs.readdirSync(archiveDir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(archiveDir, f), 'utf8')),
  ].join('\n');
  assert.match(corpus, /原 docs 文档已于 01d4d0327 清理删除/, '清理删除注记在场（活跃台或归档台）');
  assert.match(corpus, /BLOCK-496 \/ COMPLETED/, 'BLOCK-496 状态归位（活跃台或归档台）');
  const r = spawnSync(process.execPath, ['scripts/audit-log-compact.mjs', '--dry-run'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /登记滞后提示 0 条/);
});

test('1-5d K-26 EAR 上限 45→100：越过 45% 不判越界，<40 / 缩分母 / 改阈值 / 移除棘轮仍红', () => {
  const grown = adjudicatePerfMatrix({ ...truth, ear: { ...truth.ear, frozenRatio: 45.2, assetized: truth.ear.assetized + 10 } });
  assert.equal(grown.ok, true, `EAR 越过 45% 不应判越界：${grown.issues.join(' / ')}`);
  for (const patch of [
    { frozenRatio: 39.9 },
    { frozenRatio: 100.1 },
    { denominator: 1900 },
    { threshold: 43 },
    { ratchetManifest: false },
  ]) {
    const v = adjudicatePerfMatrix({ ...truth, ear: { ...truth.ear, ...patch } });
    assert.equal(v.ok, false, `K-26 负测应红：${JSON.stringify(patch)}`);
    assert.ok(v.issues.some((i) => i.startsWith('K-26')), `应产生 K-26 归因：${v.issues.join(' / ')}`);
  }
  assert.equal(truth.ear.targetPct, 45, '45% 目标未改写');
});

test('1-5e copilot-ui 仓自持 @types/react + pin 对齐 + gate:copilot-ui PASS', () => {
  const pin = JSON.parse(read('copilot-ui-repo.pin.json'));
  const repoPkg = JSON.parse(read('../petri-copilot-ui/packages/copilot-ui/package.json'));
  assert.ok(repoPkg.devDependencies && repoPkg.devDependencies['@types/react'], 'copilot-ui 包声明 @types/react devDependency');
  const head = spawnSync('git', ['-C', path.resolve(ROOT, '../petri-copilot-ui'), 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  assert.equal(head.status, 0, head.stderr);
  assert.equal(pin.commit, head.stdout.trim(), 'pin.commit == copilot-ui HEAD');
  const gate = spawnSync(process.execPath, ['scripts/copilot-ui-pin-gate.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(gate.status, 0, `${gate.stdout}\n${gate.stderr}`);
  assert.match(gate.stdout, /PASS/);
});
