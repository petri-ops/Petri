/**
 * BLOCK-522 W5 HK-01 — RS 产品面退役与 G1 序列 4 口径改判落档。
 *
 * owner 2026-12-04 裁决「行 开整按照计划进行」=BLOCK-522 plan §5-2 全批：
 * 序列 4 改判为「RS 产品面已退役、资格链销号」，W4/W5 挂账销号；
 * 84 个 RS 共享底层改定位为「领域包可复用的 artifact 内核」。
 * 纪律：qualificationEligible 不翻；历史 RS9/P4R/P6 不冒充 G1 资格证据。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('EXECUTION-PLAN 序列 4 改判落地：退役销号，不再宣称「进 G1=启动 RS 重资格」', () => {
  const doc = read('acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md');
  assert.ok(/序列 4[\s\S]{0,200}退役/.test(doc) || /退役[\s\S]{0,200}序列 4/.test(doc), '序列 4 须登记退役改判');
  assert.ok(doc.includes('销号'), '须写资格链销号');
  assert.ok(!doc.includes('**「进 G1」= 启动序列 4：RS 重资格首包**'), '旧「进 G1=启动序列4」口径须移除');
  assert.ok(doc.includes('2026-12-04'), '改判须留日期');
});

test('G1-RS-PLAN W4/W5 标退役销号，共享底层改定位为 artifact 内核', () => {
  const doc = read('acceptance/g1-rs-requalification/G1-RS-PLAN.md');
  assert.ok(/W4[\s\S]{0,180}销号/.test(doc), 'W4 须标销号');
  assert.ok(/W5[\s\S]{0,180}销号/.test(doc), 'W5 须标销号');
  assert.ok(doc.includes('artifact 内核'), '84 个 RS 共享底层须改定位为 artifact 内核');
  assert.ok(!doc.includes('**挂账不启动**，待外部到位再说'), '旧「挂账不启动」口径须移除');
});

test('remaining-work-plan G1 两行随改判销号，不冒充待办', () => {
  const doc = read('docs/remaining-work-plan-2026-11-23.md');
  const g1Lines = doc.split('\n').filter((l) => l.includes('G1 序列4 W4') || l.includes('G1 序列4 W5'));
  assert.ok(g1Lines.length >= 2, '两行须在场');
  for (const line of g1Lines) {
    assert.ok(line.includes('销号'), `销号口径缺: ${line.slice(0, 60)}`);
    assert.ok(!line.includes('先挂账'), `旧挂账口径须移除: ${line.slice(0, 60)}`);
  }
});

test('qualificationEligible 保持 false；support-matrix result-studio-editing 保持 experimental', () => {
  const q = read('server/domain/result-qualification.js');
  assert.ok(!/qualificationEligible:\s*true/.test(q), '不得翻 qualificationEligible');
  const m = JSON.parse(read('server/governance/g0/support-matrix.json'));
  const rs = m.productCapabilities.find((c) => c.id === 'result-studio-editing');
  assert.ok(rs, 'result-studio-editing 条目须在场');
  assert.equal(rs.status, 'experimental', '产品编辑状态不因退役改判而升级');
});
