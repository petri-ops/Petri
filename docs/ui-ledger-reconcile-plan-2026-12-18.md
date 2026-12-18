# UI 台账状态词归位（2026-12-18）

- **工作包**：`UI-LEDGER-RECONCILE-2026-12-18`（BLOCK 形态 · 单包串行 · 纯台账/文档，零产品代码）
- **用户发令**：2026-12-18「行」（批准「UI 台账状态词归位」建议：15 条已闭合标题尾注状态词校正，预计债 21→6）
- **状态**：`completed`（证据 `acceptance/ui-ledger-reconcile-2026-12-18/`）
- **truthDomain**：`ui-ledger-reconcile`
- **前置**：`3a04941c5`（S4 实机观感验收）
- **依赖**：零新依赖

## 1. 范围（只动台账标题尾注状态词 + 分诊快照）

- 核对 21 条分诊债务：15 条已闭合（12 verified / 3 cancelled）因标题尾注 RW-02 批注含「in_progress」被分诊取为最后状态词 → 在标题末尾追加 `〔台账归位 2026-12-18：终态 verified/cancelled〕`（原批注与历史正文不动）。
- verified 12：UI-331/390/389/387/386/384/383/382/456/458/526/535；cancelled 3：UI-459/471/532。
- 重算 `acceptance/block-332/ui-ledger-triage.json` 快照：债务 21→6。

## 2. 非范围（红线）

- 不翻任何 in_progress 条目（UI-513/521/534/719/723/725 保持原状，零代签）。
- 不改产品代码/测试断言；不删改历史证据；不重开冻结项；零新依赖。

## 3. 验收门禁

- HK-01 `test/ui-ledger-reconcile-2026-12-18.test.mjs` 先红后绿（归位/债务 6/未代签/快照同构/登记证据）。
- `test/ui-ledger-status-contract.test.mjs` / `ui:audit:check` / `docs:check` / `docs:reconcile` / `test:changed` / `closeout`；证据落盘；commit/push。

## 4. 完成语义

15 条闭合条目不再计债、剩余 6 条（5 live-missing + 1 blocked）与未代签一致、快照与现算同构；台账分类与实际状态一致，不改变任何产品行为或验收结论。

## 5. 收口结果（completed）

- 15 条标题追加终态标注（12 verified / 3 cancelled）；原 RW-02 批注与正文保留。
- 分诊：verified 512→524、closed 16→19、blocked 15→1（UI-725）、live-missing 6→5（UI-723/719/513/521/534）、债务 **21→6**；零产品代码；closeout 全绿（报告级既有红如实登记）。

G0 永久 maintained · G1 进行中（六序按令推进）。
