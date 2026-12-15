---
name: petri-project-governance
description: Govern Petri (格物) plans, Goals, work packages, canonical documentation, handoffs, audits, validation scope, stage closeout, archival, and Git worktrees. Use when an agent creates or changes a plan, chooses tests or acceptance gates, completes a task or phase, updates roadmap or handoff state, reconciles documentation, archives or supersedes files, creates or removes a worktree, decides whether new work on existing code should be a patch or a refactor, or is about to claim that a Petri work package is complete.
---
> 归属（2026-12-15 H5 新结构）：**Petri 宿主专用** — Petri 仓库计划/收口/AUDIT-LOG/registry/handoff 治理。


# Petri Project Governance（格物项目治理）

Keep one recoverable project truth while preserving code, evidence, user work, and active Agent work.

References（细节在本文件夹，本文件是入口）：`WORK-PACKAGE-LAUNCH-CHECKLIST.md`（立项逐项过，未勾且无用户豁免即未就绪）· `STAGE-CLOSEOUT-CHECKLIST.md`（**G3 canonical**：每次阶段/Goal 收口按序执行）· `NEXT-STEP-BRIEF.md`（**G1 canonical**：任务完成后的下一步提示唯一形态）· `NEXT-PHASE-PROMPT-HANDOFF.md`（收口后落档下一阶段提示词：只落草案、不自动发令）· `AUDIT-LOG-ENTRY-TEMPLATE.md` · `POSTMORTEM-TEMPLATE.md` · `DEPENDENCY-CHANGE-CHECKLIST.md`（默认答案「不加」）· `TASK-FORM-TAXONOMY.md`（先定形态）。

## Load the governing context（会话恢复顺序 · canonical）

① 读 `docs/AUDIT-LOG.md`（🔴 先处理、🟢 评估）；② `git status --short --branch` + 近期提交 + `git worktree list`（不覆盖未知 WIP）；③ `docs/document-governance.md` + `docs/DOC-REGISTRY.json`；④ 建/用/合并/删 worktree 前读 `docs/worktree-governance.md`；⑤ 只读相关的 canonical roadmap / handoff / 审计 / 工作包文档；`docs/archive/` 不定当前状态。

## Route the work

**Start or change a work package** — 先按 `TASK-FORM-TAXONOMY.md` 定形态并登记；BLOCK 形态跑 `WORK-PACKAGE-LAUNCH-CHECKLIST.md`。范围是既有包增量 → 复用 Plan ID；独立责任与验收边界才建新 ID。新受治理 Markdown 在 `docs/DOC-REGISTRY.json` 登记并给可发现入口；canonical plan 写清范围、排除项、依赖、证据位置、验收门禁、完成语义。只有优先级/可恢复状态真变化才更新 roadmap/handoff；同一 `truthDomain` 拒绝第二个 active canonical。

**Judge patch vs. refactor before changing existing code** — 动手前显式判断：出现以下信号即重构——①同一处第二次以上叠层修（条件套条件/flag 套 flag）；②需要同一概念的第二变体（并行路径、近似重复 helper、按调用方绕行）；③必须绕过既有抽象或重复代码已拥有的知识。无信号 → 就地 patch 并在 canonical plan 写明。重构只在有行为基线时发布（拆前定向测试绿、拆后同套绿，BLOCK-92 先例）；扩范围先取用户裁决；purity = 更少结构，不是更新结构。

**Continue active work** — 先对照 Git / 运行时 / DB / Artifact / acceptance 证据再信文字状态；更新既有 canonical plan 不新建进度笔记；保留无关 WIP，有其他 active 包时不批量搬文档；验收证据与说明文档分离。

**Convert recurring defects into gates（G6 canonical）** — 同一类缺陷**第二次出现**（commit 修复/评审发现/实机抓获）必须转化为机械门禁（定向测试 / harness 检查 / `dev-verify` flow），映射写进门禁自身；三判据数值阈值见 `PRODUCT-PRINCIPLES.md` §2。先例：非主窗 chrome-controls 回归 → 窗口系统 live 检查；临时残留与死符号链接 → `npm run hygiene:check`。一次性事故与当前状态事实**不得固化**——门禁只编码流程与判据，状态只活在 canonical 文档。任何事故按 `POSTMORTEM-TEMPLATE.md` 复盘且教训必须落地（环境纪律/清单项/门禁），「只记录」不算结果。

**Close a Goal or stage** — 按 `STAGE-CLOSEOUT-CHECKLIST.md` 顺序执行，台账按 `AUDIT-LOG-ENTRY-TEMPLATE.md`，然后：①逐条核对验收门禁与当前证据；②更新工作包、canonical roadmap、handoff、审计台账、UI 台账；③registry 状态改 `completed`/`reference`/`superseded`（绝不凭文档年龄或最后一句聊天回复推断完成）；④`npm run docs:reconcile` 逐条审候选；⑤`npm run docs:check`，红即不得宣称完成；⑥报告证据、遗留例外、延迟归档与被保留的 WIP；⑦按 `NEXT-PHASE-PROMPT-HANDOFF.md` 落档下一阶段提示词（在 NEXT-STEP-BRIEF 之后；草案用当前蓝图真值 + `npm run next:suggest -- --supply=cloud`；不自动授权，新裁决点进用户行动清单，`pending_human_eye` 维持 `in_progress`；prompt + registry + README + AUDIT-LOG 同一次提交）。

**Archive or supersede documentation** — 只归档显式点名的文档或 Plan ID，先查入站引用与验收依赖；不把 acceptance 证据当普通文档搬移/删除；保留 Git 历史；有未知 WIP 时不批量归档；替代者标 `supersedes` 并更新所有 canonical 入口，旧文档以 `superseded` 保持可发现；`docs:reconcile` 只是建议，从不授权自动删除或移动。README 编号条目按月滚动：`docs/README.md` 只承载当月条目，跨月经 `npm run docs:roll-index` 迁入 `docs/doc-index-YYYY-MM.md`（搬移不改写零删除）。

**Use worktrees** — 遵守 `docs/worktree-governance.md` 的屏障与就绪门；一 worktree = 一分支 = 一 Agent = 一有界工作包；隔离端口/userData/SQLite/results/临时文件/日志；经 Git 提交或评审 patch 合并，绝不复制目录合并；文件所有权重叠或 canonical 契约被改动时停止并行；只在提交/快照、合并或明确保留、状态干净、Artifact/ChangeSet 校验通过后才移除。

## Run the deterministic controls

`npm run state`（聚合呈现层，非第二真相源）· `npm run closeout`（聚合门链 fail-fast，门数现读；`--gate` 追加专项门；全绿是必要非充分条件）· `docs:status` / `docs:check`（registry schema、路径、canonical 真值唯一、入口、覆盖）/ `docs:reconcile`（只列候选不动文件）· 决策建议器到点即跑（见 `petri-dev-infra/references/DEV-DECISION-TOOLS.md`，**G7 canonical**）。

## Scope & independence

本 skill 所需规则、判据、清单、模板都在本文件夹；点名的 `docs/` 文件是宿主仓**运行数据**（声明触点，不是外部知识依赖——宿主没有就在该路径 bootstrap，而不是复制进来）。机械工具在兄弟 skill `$petri-dev-infra`，本 skill 的步骤不依赖它也可执行。

## Choose the smallest sufficient validation scope（G4 canonical）

- 实现期只跑覆盖改动模块/契约/观察到的失败的测试与静态检查；**不**在每次编辑后跑全量 `npm test`、`npm run check`、Provider 矩阵、packaged 检查、视觉矩阵或 soak。
- 聚焦提交前：受影响测试 + 直接相关的 TypeScript/语法/UI-audit/文档门禁；纯文档改动通常只需文档/UI 门禁。
- Goal 或 P 阶段收口：定向检查绿且源码树稳定后，每个声明的全项目门**最多跑一次**；重根门禁串行跑，绝不同时跑 `npm test` 与 `npm run check`。
- Provider / packaged / 插件平台 / 重启 / 长任务 / 性能 / soak 矩阵属 G1+，留给拥有该证据的阶段或最终发布；无相关契约变更或复现失败不要在更早阶段重复。
- **`qualificationEligible: false` 是永久 G0 事实**，不是回归：不列为待办、不在附注提发布/Provider/GA 工作、不写 "maintain false / keep false / pending Provider"；收口笔录用中性语「G0 永久 maintained · G1 进行中（六序按令推进）」，每次收口只写一次。
- 复用上一份绿化结果的前提：源/依赖 digest 完全匹配且证据属同一 worktree、平台、门禁契约；任何相关变更都使复用失效。只有门因产品原因失败、相关代码其后变化、证据过期或治理计划要求时才重跑全量门；超时/环境失败先窄范围隔离重跑再判产品。
- **绝不用更小的测试替代必需验收类**，绝不把未跑/跳过/延后/复用的门报成 freshly passed——如实记录证据状态。

## Guardrails

绝不修改/暂存/丢弃/提交/归档未知用户或 Agent WIP · 绝不让文档把运行时或科学结果抬升到证据之上 · 绝不创建第二套 executor / Job / Artifact / Workflow / Loop / 项目状态 / UI 真值（单一真源 canonical 见 `AGENTS.md`，**G5**）· 绝不只凭文档年龄归档 · 绝不在没有契约证据时宣称 `completed / qualified / verified / maintained` · canonical 文档对当前阶段/下一步/验收状态冲突时先阻断核对。

## Hand off clearly

说明改了哪些 Plan ID 与 registry 条目、跑了什么命令、验收结果、未决候选、worktree/分支归属与被有意保留的 WIP。

**下一步建议唯一化**（2026-10-24 裁决）：收口/交接给「下一个工作包」**必须先跑一次 Jev 且只给一个建议**：

```
npm run next:suggest -- --context "<本包收口摘要 + 当前队列/未收口缺口>" \
  --candidates "Q7|Q4b|Q5-REM|Q6-REM|Q8-REM|Q9-REM|P4-REM"
```

取脚本返回的**单个** `suggestion` + confidence；Jev 不可用（`jev_unavailable:*`）按候选**首个**兜底并如实标注；候选来自母纲 §6.5 / backlog 真实可开工项。advice-only：不改「新包开工需用户发令」，不设门禁、不写阈值。输出形态按 `NEXT-STEP-BRIEF.md`（3 行定位 + 1 个可复制启动代码块 + 必要时 1 行补充）；计数现读、不留占位符、不得只写代号、不得多选、不得列 G1+；纯问答至少一行「队列未变」。
