/**
 * A5 外部监督器裁决落档契约（HK-01 · 2026-12-21）。
 *
 * owner 2026-12-21「选 C」：复核发现 C 形态（只观测不动作）与 A-会话级 L2 均已在主线，
 * L3 进程级 kill/restart 永久不做 → 本包只做裁决落档与台账归位，零新代码。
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

test('A5 裁决：U 材料翻 ruled（选 C；C + L2 已落；L3 永久不做）', () => {
  const u = read('acceptance/harness-observability/U-EXTERNAL-SUPERVISOR.md');
  assert.equal(/status:\s*pending_user_ruling/.test(u), false, 'U 材料不再 pending_user_ruling');
  assert.match(u, /status: ruled（2026-12-21 owner「选 C」/);
  assert.match(u, /external-supervisor\.js/);
  assert.match(u, /L3 进程级 kill\/restart 终裁永久不做/);
});

test('A5 裁决：C 形态与 A-L2 代码/测试在盘', () => {
  for (const f of [
    'server/helpers/runtime/external-supervisor.js',
    'server/helpers/runtime/external-supervisor-controller.js',
    'test/harness-a5-external-supervisor.test.mjs',
    'test/block520-a-supervisor-l2.test.mjs',
    'acceptance/harness-observability/A-L2-EVIDENCE.md',
  ]) {
    assert.ok(exists(f), `${f} 在场`);
  }
  assert.match(read('server/helpers/runtime/external-supervisor.js'), /C 先行.*只观测不动作/);
});

test('A5 裁决：living plan / CLOSING-PLAN P3-4 / backlog 状态归位', () => {
  const plan = read('docs/remaining-work-plan-2026-11-23.md');
  assert.equal(/A5 外部监督器 U 类 \| 待 owner 裁决/.test(plan), false, 'living plan 不再待裁');
  assert.match(plan, /A5 外部监督器 U 类 \| ✅ 2026-12-21 收口/);
  const closing = read('docs/remaining-work-closing-plan-2026-12-21.md');
  assert.equal(/P3-4 \| A5 外部监督器 U 类 \| 复核：[^\n]*pending_user_ruling（2026-11-25，未开工）/.test(closing), false, 'CLOSING-PLAN P3-4 不再标未开工');
  assert.match(closing, /P3-4 \| A5 外部监督器 U 类 \| 已收口（2026-12-21 owner「选 C」）/);
  assert.match(read('docs/pending-work-backlog.md'), /2026-12-21 owner「选 C」记录/);
  const archiveDir = path.join(ROOT, 'docs/archive/checkpoints');
  const audit = [
    read('docs/AUDIT-LOG.md'),
    ...fs.readdirSync(archiveDir).filter((f) => f.endsWith('.md')).map((f) => read(`docs/archive/checkpoints/${f}`)),
  ].join('\n');
  assert.match(audit, /\| ✅ \| 2026-12-21 \| \*\*A5 外部监督器裁决落档/);
});
