# UI-LEDGER-RECONCILE-2026-12-18 收口报告 — UI 台账状态词归位

- 基线：`3a04941c5`（S4 实机观感验收）；用户发令「行」（批准状态词归位建议）
- 形态：纯台账/文档，零产品代码；证据 `acceptance/ui-ledger-reconcile-2026-12-18/`

## 1. 核对结论（21 条债务真实分类）

- **已闭合 15 条（分诊误判）**：verified 12 = UI-331/390/389/387/386/384/383/382/456/458/526/535；cancelled 3 = UI-459/471/532。
- **代码已完成/零可见面或待观感（保持 in_progress）4 条**：UI-521（非可见 UI 面）、UI-723（行为/性能面零可见变化）、UI-719（断点收敛 code 绿待观感）、UI-725（代码完成待 owner HMR 过目）。
- **真正待交付（保持 in_progress）2 条**：UI-513（设置面提示 UI 未交付）、UI-534（MCP 治理操作控件未交付）。
- 根因：标题尾注「如实保留 in_progress 不算失败」等被 triage 取为最后状态词；正文含 packaged/Provider 等词归 blocked。

## 2. 归位动作

- 15 条标题末尾追加 `〔台账归位 2026-12-18：终态 verified/cancelled〕`（原批注与正文不改）。
- 重算 `acceptance/block-332/ui-ledger-triage.json`：verified 512→524、closed 16→19、blocked 15→1、live-missing 6→5、**债务 21→6**；未翻任何 in_progress。
- 历史证据引用（rw-02-ui-evidence / ui-695-331-modelcfg-time / watermark-* HK-01）曾由 2026-12-16 清理提交 `1143e794c` 出库——本次仅按批准范围做状态词归位，不改证据正文/引用。

## 3. 门禁

- HK-01 `test/ui-ledger-reconcile-2026-12-18.test.mjs` 5/5 先红后绿（见 hk01-red.txt / hk01-green.txt）；`ui-ledger-status-contract` / `ui:audit:check` / `docs:check` / `docs:reconcile` / `test:changed` / `closeout` 结果见 targeted-tests.txt / closeout-summary.txt。

G0 永久 maintained · G1 进行中（六序按令推进）。
