# 代码体积治理 · 临时归档（2026-12-22 · 待裁决）

> 后续（2026-12-22）：owner 选 **C**（先归档、git 可恢复则彻底清理）→ Phase 2 已执行：9 文件归档后删除，见 `acceptance/code-volume-phase2-2026-12-22/REPORT.md`（本文保留为决策前快照）。
> 状态：**临时文档 / 暂停在 D1 裁决点**（不占串行槽位、未登记 `docs/DOC-REGISTRY.json`、未提交、未改产品代码）。
> 用途：把 2026-12-22 的盘点、计划与 Phase 1 审计结果收在一处，等 owner 后续决定「停止 / 清理 9 个非活跃文件」；不改变任何既有结论与证据。
> 基线：`main@12cf2ab39`。工作树仅多出两个未跟踪的 `acceptance/` 目录。

## 1. 一页结论

- 代码体积盘点：主仓 **524,410 行**（生产 305,250 / 测试 147,501 / 脚本 71,659）；独立仓挂载 19 包 47,140 行（另有 host-sdk 自包含 kernel 快照 14,934 行，by design）；全项目有效 **571,550 行**。
- 重复度低：JS/TS 6 行窗口重复率 0.6%、CSS 8 行窗口 0.6%、完全重复文件 0 组；真实重复上限 < 2,000 行（已核实 ~600–700 行）。
- 历史资产 Phase 1 只读审计：240 文件 / 60,460 行；**keep-active 231 文件 / 57,113 行（94.5%）**；非活跃 **9 文件 / 3,347 行（5.5%）**。
- 触发 PLAN 止损线（可处置 <20%）→ 建议停止，不启动 Phase 2/3/4；全清上限仅主仓 0.64%。
- 170 个 `block-*` 测试全部被 `test:all` 递归收集、无 skip、无空测试；机械信号下 0 个可安全删除/合并。

## 2. 非活跃 9 文件（待 D1 裁决）

| 行数 | 文件 | 判定 | 引用面（非 acceptance） |
| ---: | --- | --- | --- |
| 1,099 | `scripts/g0-rs-p4r-ui-driver.cjs` | impact-only | 仅 `g0-rs-p4r-ui-observation.mjs` + impact-map `p4r-capture` |
| 945 | `scripts/g0-rs-p4r-live-observation.mjs` | impact-only | 仅 `g0-rs-p4r-ui-observation.mjs` + impact-map `p4r-capture` |
| 414 | `scripts/g0-rs-p4r-ui-observation.mjs` | impact-only | 仅 impact-map `p4r-capture` |
| 193 | `scripts/g0-rs-p4r-source-observation.mjs` | impact-only | 仅 impact-map `p4r-capture` |
| 475 | `scripts/block57-live.cjs` | archive-candidate | 测试注释提及 + `docs/ui-productization-audit.md` 一处 |
| 148 | `test/block162-ws-client.mjs` | archive-candidate | 无任何非 acceptance 引用（所称两个测试不在盘） |
| 41 | `scripts/block321c-enum-windows-rect.ps1` | impact-only | 仅 impact-map `block321c-center-priority` |
| 15 | `scripts/block321c-resize-window.ps1` | impact-only | 仅 impact-map `block321c-center-priority` |
| 17 | `test/helpers/block235-registry-probe.mjs` | review-unreferenced | 仅 impact-map 规则 patterns |

处置前提（若将来选清理）：先明确「删除 vs 归档保留指针」；同步 `impact-map` 规则、测试注释/文档提及；证据 `acceptance/` 不动；HK-01 红绿 + 定向测试 + closeout；单工作包串行。

## 3. 待裁决选项（D1）

- **A（推荐）停止**：历史资产保留现状，临时文档留存为决策依据。
- **B 只清 p4r 4 文件**：2,651 行（主仓 0.51%），改动最小、风险最低。
- **C 清 9 文件**：3,347 行（主仓 0.64%），含 orphan helper、Windows ps1、block57-live。
- **D 暂不决定**：维持本临时文档，后续再发令。

## 4. 文件索引（均在未跟踪的 `acceptance/` 下）

- 盘点报告：`acceptance/code-volume-audit-2026-12-22/REPORT.md`（+ `metrics.json`、`hotspots.tsv`、`package-matrix.tsv`、`audit.mjs`）
- 分阶段计划：`acceptance/code-volume-audit-2026-12-22/PLAN.md`
- Phase 1 审计：`acceptance/code-volume-phase1-2026-12-22/AUDIT.md`、`DISPOSITION.json.gz`（逐文件 240 条，gzip 归档）、`audit.mjs`
- 本临时文档：`acceptance/code-volume-audit-2026-12-22/TEMP-CODE-VOLUME-NOTE.md`

## 5. 若要升格/恢复

- 登记入库：补 `docs/DOC-REGISTRY.json` + `docs/README.md` 索引 + `docs:check`/`docs:reconcile`，或按工作包流程收口后提交。
- 执行清理：按 D1 选择立轻量工作包（HK-01 红绿先行、证据落 `acceptance/<pkg>/`、closeout 全绿）。
- 不操作：保持未跟踪临时状态即可，不影响 `main` 与门禁。
