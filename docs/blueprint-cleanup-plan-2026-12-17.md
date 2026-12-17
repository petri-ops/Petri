# 蓝图清理与状态归位（2026-12-17）

- **工作包**：`BLUEPRINT-CLEANUP-2026-12-17`（BLOCK 形态 · 单包串行 · 纯文档零产品代码）
- **用户发令**：2026-12-17「请按照你之前提出的建议，对列出的所有事项进行全方位规划，并按波次分阶段推进……所有列出的内容都需要完成修改，改完后请补充一个合理的收尾」
- **状态**：`completed`（W0–W4 全部完成；证据 `acceptance/blueprint-cleanup-2026-12-17/`：REPORT.md、p0-baseline.txt、w4-task-prune.txt、closeout-summary.txt）
- **truthDomain**：`blueprint-cleanup`
- **前置**：`UI-767-PACKAGED-ACCEPTANCE-2026-12-17` 收口（9a44a65d8）；本轮只读核对结论（最近进展核对 + 14 份蓝图逐项比对）
- **非目标**：不改产品代码/测试/构建；不改历史正文结论与验收证据；不删证据；不代签观感；不发布/不签名/不操作云上；不动 7 独立仓

## 1. 目标

把上一轮只读核对列出的蓝图清单全部落地：已完成的蓝图翻正状态、过时蓝图归档、保留类蓝图口径修订、历史失败任务记录清账，并同步 canonical 台账与门禁。

## 2. 波次与范围

| 波次 | 范围 | 验收 |
| --- | --- | --- |
| W0 启动登记 | 本 plan + DOC-REGISTRY active + README/AUDIT-LOG/roadmap/handoff + 基线快照 `acceptance/blueprint-cleanup-2026-12-17/p0-baseline.txt` | `docs:check` 绿 |
| W1 状态翻正（5 份已完成蓝图） | `PRODUCT-UPGRADE-PLAN-2026-12-14` → completed；`AGENT-KERNEL-SDK-PLAN-2026-12-15` → completed；`QODER-ESSENCE-ABSORPTION` → completed；`REPAIR-ROADMAP-2026-12-07` → completed；`HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15` → reference（仅剩 SEC-1 hold / PROTO-2 wait_feedback 挂待裁决） | registry status + 正文状态一致；notes 回写 |
| W2 归档（3 份过时蓝图） | `NEXT-WORK-BLUEPRINT-2026-11-16`、`NEXT-PHASE-E2E-PLAN-2026-11-17`、`NEXT-PHASE-W10-HANDOFF-2026-12-08` 迁 `docs/archive/blueprints/`；registry status=archived / canonical=false / 去 truthDomain / path 更新；更新 README/charter/roadmap/skill 引用 | 归档路径与状态符合 docs-governance 规则；入站引用更新 |
| W3 保留类口径修订 | `G0-LF` §28 Result Studio 表述（已退役）；`REMAINING-WORK-PLAN-2026-11-23` 基线刷新与 B/C 段注记；`HOST-REMAINING-DESIGN-MAP-2026-12-17` 13→19 链接 / 七独立仓 / shared-copilot 已删 / runtime shim 口径 | 正文与现状一致；`lastVerifiedAt` 更新 |
| W4 清账 + 门禁 + 收口 | `task:status --prune-days 14` 清 3 条历史失败记录；新增契约测试 `test/blueprint-cleanup.test.mjs` + impact-map 规则；`docs:reconcile` / `docs:check` / `closeout` 全绿；六件套回写 completed；commit/push | `closeout` PASS（报告级既有红 quality:perf/ear 如实登记） |

## 3. 逐项处置表（上一轮清单全量落地）

| 蓝图 | 原状态 | 处置 | 理由 |
| --- | --- | --- | --- |
| `NEXT-WORK-BLUEPRINT-2026-11-16` | active | 归档 | W1–W11 全 completed（最后 11-21）；锚点停在 11-17 |
| `NEXT-PHASE-E2E-PLAN-2026-11-17` | reference·planned | 归档 | 其六档序列与 A/B 任务卡全部消费完，规则已被现行治理取代 |
| `NEXT-PHASE-W10-HANDOFF-2026-12-08` | roadmap·active | 归档 | W10 可执行项 7/7 已于 12-09 收口，纯历史交接 |
| `REPAIR-ROADMAP-2026-12-07` | roadmap·active | completed（保留路径） | W1–W11 全收口（含 W10-01/02/05/06），表头状态滞后 |
| `PRODUCT-UPGRADE-PLAN-2026-12-14` | active | completed（保留路径） | 14/14 包收口；遗留观察项转新计划 |
| `AGENT-KERNEL-SDK-PLAN-2026-12-15` | active | completed（保留路径） | S0–S11、H1–H5、阿里云部署全收口并已建独立仓；仅剩对外发布待 owner |
| `HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15` | planned | reference | 仅 SEC-1 hold（等外部）与 PROTO-2（等 v1 反馈）未启动 |
| `QODER-ESSENCE-ABSORPTION` | vision·planned | completed（保留路径） | Q-MATRIX 全落点（✅95/⛔7=102），§6.5 清零 |
| `G0-LF` | active（永久） | 保留 + 小修 | 永久基础层不归档；§28 Result Studio 已退役 |
| `REMAINING-WORK-PLAN-2026-11-23` | active | 保留 + 刷新 | A 段空、C 类外部条件仍有效；B 段多项已消费需注记 |
| `HOST-REMAINING-DESIGN-MAP-2026-12-17` | reference | 保留 + 修订 | 13 链接/三独立仓/shared-copilot 口径已过期，改 19 链接/七独立仓 |
| `PENDING-WORK-BACKLOG` | roadmap·active | 保留（历史快照） | 头部已自降级，不再作队列，不动 |
| `AGENT-COMPETITIVENESS-PROGRAM` | vision·completed | 保留 | 已 completed 历史标尺，不动 |
| `G0-AGENT-MATURITY-BLUEPRINT` | reference | 保留 | 已 reference 且已宣告达成，不动 |
| `PETRI-ARCHITECTURE-OVERVIEW-2026-12-17` | reference | 保留 | 已是 7 仓 19 包口径，不动 |

## 4. 边界与风险

- 归档只移动文件到 `docs/archive/blueprints/` 并改 registry/入站引用，不改写历史正文结论；`docs/archive/` 下文档 status 必须为 archived 且不得保留 truthDomain（docs-governance GATES-3）。
- `docs:reconcile` 只读检查；`docs/check` 264→265 篇需同步 registry/README/coverage。
- 新测试文件先 `git add` 再跑 closeout（`gate:tracked-consistency`）；impact-map 登记规则防 `test:changed` 未分类退出。
- 不代签观感项；不触碰 7 独立仓与未跟踪 WIP；dev-task-runner 清账仅本地 `.petri-dev-user-data`（gitignored）。

G0 永久 maintained · G1 进行中（六序按令推进）。

## 5. 收口结果（completed）

- W0–W4 全部完成：5 份翻正（4 completed + 1 reference）、3 份归档 `docs/archive/blueprints/`、3 份保留类修订（G0-LF §28 / remaining-work-plan / host-remaining-design-map）、4 份保留不动；task:status 9 total / 3 open-failed → 0 runs。
- 契约测试 `test/blueprint-cleanup.test.mjs` 5/5 PASS；impact-map 规则 `blueprint-cleanup` 登记；`docs:reconcile` 0 候选 / 0 issues；`docs:check` 265 PASS；`ui:audit:check` PASS；`closeout` 全绿（报告级既有红 `quality:perf` / `quality:ear` 如实登记）。
- 遗留问题与后续建议见 `acceptance/blueprint-cleanup-2026-12-17/REPORT.md` §3。

G0 永久 maintained · G1 进行中（六序按令推进）。
