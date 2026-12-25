/**
 * 审计台「待处理项 ✅ 行分诊」契约（治理归位包 · HK-01 红绿先行 · 2026-11-21）。
 *
 * 背景：BLOCK-170 设计「当前待处理项全量保留」时该表只承载活跃广播（🔴/🟡/🟢）；
 * 实践中 ✅/COMPLETED 完成行也堆积在内（实测 113KB>50KB 阈且 compact 无法压回——
 * 记录表窗口不覆盖待处理项段）。演进：✅ 行按日期分诊——早于 keepDays 天的完成行
 * 整行搬移归档（搬移不改写不变量），🔴/🟡/🟢/📋 等未决行与新鲜 ✅ 行永不剪切。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactLedgerLines } from '../scripts/audit-log-compact.mjs';

const HEAD = ['最后更新：2026-11-21（x）', '', '## 当前待处理项'];
const TAIL = ['', '## 最近处理记录', '', '## 广播规则', '', '> 规则正文'];

const ledger = (...rows) => [...HEAD, ...rows, ...TAIL];

test('默认语义：pendingKeepDays 缺省=7 天——旧 ✅ 行剪切，新鲜 ✅ 行与未决行保留', () => {
  const rows = [
    '| ✅ | 2026-11-01 | **旧完成行 A** | x |',
    '| ✅ | 2026-11-20 | **新鲜完成行 B** | x |',
    '| 🔴 | 2026-11-21 | **阻塞行** | x |',
  ];
  // W4-01（2026-12-07）起缺省启用 7 天分诊（消除「41 行已完成清不掉」堆积）；
  // 本断言钉住新默认面：过期完成行剪切、新鲜完成行与未决行零剪切。
  // today 显式传入（缺省取真实当天，钉日期会造成时依赖假红）。
  const rDefault = compactLedgerLines(ledger(...rows), { today: '2026-11-21' });
  assert.deepEqual(rDefault.pendingCutLines, ['| ✅ | 2026-11-01 | **旧完成行 A** | x |']);
  const out = rDefault.outLines.join('\n');
  assert.ok(out.includes('**新鲜完成行 B**'));
  assert.ok(out.includes('**阻塞行**'));
  assert.ok(!out.includes('**旧完成行 A**'));
});

test('分诊：过期 ✅ 行整行剪切进归档，🔴/🟡/🟢 未决行与新鲜 ✅ 行保留', () => {
  const rows = [
    '| ✅ | 2026-11-01 | **旧完成行 A** | x |',
    '| ✅ | 2026-11-20 | **昨日完成行 B** | x |',
    '| ✅ | 2026-11-21 | **今日完成行 C** | x |',
    '| 🔴 | 2026-11-21 | **阻塞行** | x |',
    '| 🟡 | 2026-11-21 | **评估行** | x |',
    '| 📋 | 2026-11-21 | **材料行** | x |',
  ];
  const r = compactLedgerLines(ledger(...rows), { pendingKeepDays: 1, today: '2026-11-21' });
  // keepDays=1 → 保留 11-20 及之后：B/C/阻塞/评估/材料留，仅 A（11-01）剪切
  assert.deepEqual(r.pendingCutLines, ['| ✅ | 2026-11-01 | **旧完成行 A** | x |']);
  const out = r.outLines.join('\n');
  assert.ok(out.includes('**昨日完成行 B**'));
  assert.ok(out.includes('**今日完成行 C**'));
  assert.ok(out.includes('**阻塞行**'));
  assert.ok(out.includes('**评估行**'));
  assert.ok(out.includes('**材料行**'));
  assert.ok(!out.includes('**旧完成行 A**'));
});

test('分诊：无日期的 ✅ 行保守保留（fail-closed，不猜日期不误剪）', () => {
  const rows = ['| ✅ |（无日期行）| x |', '| 🔴 | 2026-11-21 | 阻塞 | x |'];
  const r = compactLedgerLines(ledger(...rows), { pendingKeepDays: 1, today: '2026-11-21' });
  assert.equal(r.pendingCutLines.length, 0);
  assert.ok(r.outLines.join('\n').includes('（无日期行）'));
});

test('分诊：🔴 阻塞行再旧也永不剪切（活跃广播语义优先）', () => {
  const rows = ['| 🔴 | 2026-11-01 | **很旧的阻塞行** | x |'];
  const r = compactLedgerLines(ledger(...rows), { pendingKeepDays: 1, today: '2026-11-21' });
  assert.equal(r.pendingCutLines.length, 0);
  assert.ok(r.outLines.join('\n').includes('**很旧的阻塞行**'));
});

test('分诊：正文含竖线或 plan= 位于事项格内时仍识别已终态 plan 引用', () => {
  const rows = [
    '| 🔵 | 2026-11-01 | **含竖线行**：|偏差|≤1e-6 | plan=docs/done-a.md | X / ACTIVE |',
    '| 🚀 | 2026-11-02 | **事项格引用行 · plan=`docs/done-b.md`** | 证据=acceptance/x/ | Y / ACTIVE |',
    '| 🔵 | 2026-11-02 | **仍在办**：|偏差|≤1e-6 | plan=docs/live-c.md | Z / ACTIVE |',
  ];
  const registryStatus = new Map([
    ['docs/done-a.md', 'completed'],
    ['docs/done-b.md', 'completed'],
    ['docs/live-c.md', 'active'],
  ]);
  const r = compactLedgerLines(ledger(...rows), { pendingKeepDays: 1, today: '2026-11-21', registryStatus });
  assert.deepEqual(r.pendingCutLines, [rows[0], rows[1]]);
  assert.ok(r.outLines.includes(rows[2]));
});

test('折叠连续空行：2+ 行连续空行压为 1 行，二次运行幂等且不改写非空行', () => {
  const input = [
    '最后更新：2026-11-21（x）',
    '',
    '',
    '',
    '## 当前待处理项',
    '| 🔴 | 2026-11-21 | **阻塞行** | x |',
    '',
    '',
    '## 最近处理记录',
    '',
    '## 广播规则',
    '',
    '> 规则正文',
  ];
  const r1 = compactLedgerLines(input, { today: '2026-11-21' });
  assert.equal(r1.blankCollapsed, 3);
  assert.ok(!/\n\n\n/.test(r1.outLines.join('\n')));
  assert.ok(r1.outLines.includes('| 🔴 | 2026-11-21 | **阻塞行** | x |'));
  assert.ok(r1.outLines.includes('> 规则正文'));
  const r2 = compactLedgerLines(r1.outLines, { today: '2026-11-21' });
  assert.equal(r2.blankCollapsed, 0);
  assert.deepEqual(r2.outLines, r1.outLines);
});
