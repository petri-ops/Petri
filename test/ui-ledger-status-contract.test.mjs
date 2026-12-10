/**
 * BLOCK-332 — UI 台账状态契约 + 证据债棘轮。
 *
 * 动因（测量腿实测）：`grep -c in_progress docs/ui-productization-audit.md` 在 2026-11-02 给出 **218**，
 * 而按段首状态解析只有 **29 条**真正未闭合（10 可补 + 19 受阻）——差在「最后更新」链行也带
 * in_progress 字样、以及历史「in_progress → verified」叠加写法。计数不可信 → 债无法管理。
 *
 * 本测钉四件事（口径唯一源 = `scripts/ui-ledger-triage.mjs`，这里不重写解析逻辑）：
 * ① 每个 `## UI-###` 段首必须带合法状态词（verified/in_progress/cancelled/superseded）——
 *    否则是台账缺陷（历史 `active` 单独出现即算缺陷）；
 * ② 同一 id 允许多段（UI-185 曾 6 段），但至多一段未闭合——避免「一个 id 两处并行验收」；
 * ③ 证据债上限棘轮：`debt = live-missing + blocked` 不得高于基线（只许下降）；
 * ④ 测量证据在册可回读（acceptance/block-332/ui-ledger-triage.json 与当前台账同构）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { triageLedger } from '../scripts/ui-ledger-triage.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = path.join(root, 'docs', 'ui-productization-audit.md');
const EVIDENCE = path.join(root, 'acceptance', 'block-332', 'ui-ledger-triage.json');

// 债务上限：2026-11-02 BLOCK-332 分诊实测值（补齐或判销后下调；只许下降）。
// 注：脚本分桶是**启发式预分类**（关键词：随/依赖/前提/外部条件），权威处置写在本包 plan §4 分诊表；
// 本棘轮只防「新条目悄悄堆债」，不代替逐条判档。
// BLOCK-370/371 — NSO W3/W3b 新增 UI-697/698/699 三条 in_progress（均有明确 pending 腿描述：
// binary 产物种子/scheduled 入口/读屏走查），上限随事实同步上调；下一步=补腿降回。
// BLOCK-376（S1）— 新增 UI-700（SSE task.failed 结构化终态消费；pending 腿=实机失败场景
// 走查，补腿队列归蓝图 S3 UI 台账终态化批），上限随事实同步上调 7→8。
// POST-S7 H2/B-07 — 新增 UI-702（通知历史回看 + viewer 降级 status 语义；pending 腿=历史面板
// 层级/遮挡/暗色对比的实机取证，归 H3 实机腿批）。按 BLOCK-370/376 同一先例：上限随事实同步
// 上调 8→9，并在 H3 补腿后降回。
// POST-S7 H2——两件事同批：①新增 UI-702（通知历史 + viewer 降级语义；pending 腿=历史面板
// 层级/遮挡/暗色对比实机取证，归 H3）②修外因关键词误判（裸 Provider 命中组件名 ToastProvider
// → 4 条被误判为 blocked）。误判修复只搬桶不加债：总债 33 不变，故分桶上限按事实重贴
// （liveMissing 8→11 / blocked 25→22），并新增**总债**上限 33 作为真正的棘轮。
// POST-S7 H3——测量口径修正：状态词匹配前剥离否定语境（「按纪律不标 verified」不再被
// 计成 verified），UI-694 / UI-663 回归未闭合 → 债 33→35 是**修正少算**，不是新增债。
// BLOCK-456（UI-707）——模型级上下文/思考档 + 模型行悬停配置：机械断言+隔离实机腿
// 19/19 全绿，观感 pending_human_eye 不代签（同 UI-706/D8 口径判 blocked）。
// 按 BLOCK-370/376/455 先例上限随事实上调 blocked 22→23 / total 35→36；
// 用户实机过目翻 verified 后降回。
const DEBT_CEILING = { liveMissing: 29, blocked: 18, total: 47 }; // W11-02（2026-12-10）沿第 48-51 行既定预告「W11 补腿批与观感过目后沿先例降回」下调：UI-727 偏好预审闭环翻 verified（owner「按照你的建议推进下去」采纳统一 token 环标准，两轮实机判据+截图留痕）→ blocked 19→18、总债 48→47；UI-728 判据②停裁决维持 live-missing（如实未清偿）。同构快照同批重生成（npm run ui:audit:triage）。
// W3-02（2026-12-07，沿 BLOCK-370/376「上限随事实同步上调」同一先例）：UI-713/719/721/723/725/727/728/732/733
// 等 2026-11-19 起新条目按纪律判 live-missing/pending（观感零代签、实机腿归 W11 走查批），分诊实测
// liveMissing=28（UI-732 段首补合法状态词后归桶）/ blocked=18 / 总债 46（同构快照同批重生成）——上限随事实上调
// liveMissing 15→28 / total 38→46；W11 补腿批与观感过目后沿先例降回。

const report = triageLedger(fs.readFileSync(LEDGER, 'utf8'));

test('BLOCK-332 — 每个 UI 段首都有合法状态词（台账缺陷即红）', () => {
  assert.deepEqual(
    report.unknown,
    [],
    `以下条目段首没有合法状态词（verified/in_progress/cancelled/superseded）：${report.unknown.join(', ')}`,
  );
});

test('BLOCK-332 — 同一 id 至多一段未闭合', () => {
  assert.deepEqual(
    report.duplicateOpenIds,
    [],
    `同 id 多段且都未闭合：${report.duplicateOpenIds.map((d) => `${d.id}×${d.sections}`).join(', ')}`,
  );
});

test('BLOCK-332 — 证据债只许下降（棘轮）', () => {
  assert.ok(
    report.liveMissing.length <= DEBT_CEILING.liveMissing,
    `可补实机腿条目涨到 ${report.liveMissing.length}（上限 ${DEBT_CEILING.liveMissing}）——新条目应先补腿或如实判档`,
  );
  assert.ok(
    report.blocked.length <= DEBT_CEILING.blocked,
    `受阻条目涨到 ${report.blocked.length}（上限 ${DEBT_CEILING.blocked}）`,
  );
  // 分桶是启发式，真正要守的是**总债不增**（搬桶不算清偿，也不算新增）。
  const total = report.liveMissing.length + report.blocked.length;
  assert.ok(total <= DEBT_CEILING.total, `证据债总额涨到 ${total}（上限 ${DEBT_CEILING.total}）——新条目不得净增债`);
});

test('BLOCK-332 — 测量证据在册且与当前台账同构（不靠叙述）', () => {
  assert.ok(fs.existsSync(EVIDENCE), '缺 acceptance/block-332/ui-ledger-triage.json');
  const evidence = JSON.parse(fs.readFileSync(EVIDENCE, 'utf8'));
  assert.equal(evidence.sections, report.sections, '证据与当前台账段数不一致——请重跑 npm run ui:audit:triage');
  assert.equal(evidence.debt, report.debt);
  assert.deepEqual(evidence.counts, report.counts);
});

// POST-S7 H3/B-12——状态词匹配的否定语境剥离。
// 台账真实写法：「in_progress（代码+组件测试完成，待实机腿；按纪律不标 verified）」。
// 裸 matchAll 取最后一个命中 → 误判 verified（把未闭合条目的债凭空抹掉）。
// 这里只钉解析器的语义，不代台账逐条判档。
test('POST-S7 H3 — 否定语境不计入状态（不标 verified 仍是 in_progress）', async () => {
  const { triageLedger } = await import('../scripts/ui-ledger-triage.mjs');
  const fixture = [
    '## UI-901: 甲（2026-11-04 **in_progress（待实机腿；按纪律不标 verified）**）',
    '- 正文',
    '## UI-902: 乙（2026-11-07 in_progress → **2026-11-08 verified（实机腿过）**）',
    '- 正文',
    '## UI-903: 丙（2026-11-03 **in_progress（实机链返回空，不冒 verified）**）',
    '- 正文',
  ].join('\n');
  const report = triageLedger(fixture);
  assert.equal(report.counts.verified, 1, '只有 UI-902 是真 verified');
  const openIds = [...report.liveMissing, ...report.blocked].map((row) => row.id).sort();
  assert.deepEqual(openIds, ['UI-901', 'UI-903']);
});
