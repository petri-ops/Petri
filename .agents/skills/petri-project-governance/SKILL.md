---
name: petri-project-governance
description: Govern Petri (格物) plans, Goals, work packages, canonical docs, handoffs, audits, validation scope, stage closeout, archival, and Git worktrees. Use when creating/changing a plan, choosing tests or gates, completing a task or phase, updating roadmap/handoff, reconciling docs, archiving files, adding/removing a worktree, judging patch vs refactor, or claiming a work package is complete.
---
归属（2026-12-15 H5 新结构）：Petri 宿主专用


# Petri Project Governance（格物项目治理）

Keep one recoverable project truth while preserving code, evidence, user work, and active Agent work.

References（细节本文件夹）：`WORK-PACKAGE-LAUNCH-CHECKLIST.md`（立项逐项过，未勾且无豁免即未就绪）· `STAGE-CLOSEOUT-CHECKLIST.md`（**G3 canonical**：收口按序）· `NEXT-STEP-BRIEF.md`（**G1 canonical**：下一步提示）· `NEXT-PHASE-PROMPT-HANDOFF.md`（收口后落草案，不自动发令）· `AUDIT-LOG-ENTRY-TEMPLATE.md` · `POSTMORTEM-TEMPLATE.md` · `DEPENDENCY-CHANGE-CHECKLIST.md`（默认「不加」）· `TASK-FORM-TAXONOMY.md`（先定形态）· 仓内 `docs/format-rhythm-review-prompt.md`（格式与节奏审查，季度复跑）。

## Load context（恢复顺序 · canonical）

① 读 `docs/AUDIT-LOG.md`（🔴 先处理、🟢 评估）及 `docs/handoff-current.md`（`HANDOFF-AUTO` 自动摘要）；② `git status --short --branch` + 近期提交 + `git worktree list`（不覆盖未知 WIP）；③ `docs/document-governance.md` + `docs/DOC-REGISTRY.json`；④ 建/用/合并/删 worktree 前读 `docs/worktree-governance.md`；⑤ 按需读 roadmap/handoff/审计/工作包；`docs/archive/` 不定当前状态。

## Route the work

**Start or change a work package** — 先按 `TASK-FORM-TAXONOMY.md` 定形态并登记；BLOCK 形态跑 `WORK-PACKAGE-LAUNCH-CHECKLIST.md`。范围是既有包增量 → 复用 Plan ID；独立责任与验收边界才建新 ID。新受治理 Markdown 在 `docs/DOC-REGISTRY.json` 登记并给可发现入口；canonical plan 写清范围、排除项、依赖、证据位置、验收门禁、完成语义。**通用性与收敛自检**：新增机制/表/工具必写明「一进一出」（替代哪套旧面与退场时机）；领域能力优先走领域包/deferred 加载，不污染通用核心；不得把「默认 `fail-open`/`observe` 开关」标为完成。只有优先级/可恢复状态真变化才更新 roadmap/handoff；同一 `truthDomain` 拒绝第二个 active canonical。

**Judge patch vs. refactor** — 动手前判断：以下即重构——①同一处第二次以上叠层修（条件套条件/flag 套 flag）；②需要同一概念的第二变体（并行路径、近似重复 helper、按调用方绕行）；③必须绕过既有抽象或重复代码已拥有的知识；④出现疑似零调用/双轨实现（定性「死代码/双脑/可删」前必查三处：全仓及 7 独立仓引用[含 cli/sdk/examples]、对应 canonical 规划意图、关联测试与门禁；缺项不定性，禁锚定前文摘要，核实无消费者才裁决切换或删除）。无信号 → 就地 patch 并在 plan 写明。重构需行为基线（拆前绿→拆后绿，BLOCK-92）；扩范围先取裁决；purity=更少结构。

**Continue active work** — 先对照 Git / 运行时 / DB / Artifact / acceptance 证据再信文字状态；更新既有 canonical plan 不新建进度笔记；保留无关 WIP，有其他 active 包时不批量搬文档；验收证据与说明文档分离。

**Convert recurring defects into gates（G6 canonical）** — 同一类缺陷**第二次出现**（commit 修复/评审发现/实机抓获）必须转化为机械门禁（定向测试 / harness 检查 / `dev-verify` flow），映射写进门禁自身；三判据数值阈值见 `PRODUCT-PRINCIPLES.md` §2。先例：非主窗 chrome-controls 回归 → 窗口系统 live 检查；临时残留与死符号链接 → `npm run hygiene:check`。一次性事故与当前状态事实**不得固化**——门禁只编码流程与判据，状态只活在 canonical 文档。任何事故按 `POSTMORTEM-TEMPLATE.md` 复盘且教训必须落地（环境纪律/清单项/门禁），「只记录」不算结果。

**Close a Goal or stage** — 按 `STAGE-CLOSEOUT-CHECKLIST.md` 分级执行（轻量改动/纯重构走 §0 精简链；契约/用户面/跨模块工作包/阶段收口走完整 §1–§3），台账按 `AUDIT-LOG-ENTRY-TEMPLATE.md`。完整包须逐条核对验收门禁与当前证据 → 回写工作包/roadmap/handoff/AUDIT-LOG/UI 台账 → `npm run handoff:auto`（更新 `docs/handoff-current.md`）→ registry 状态改 `completed`/`reference`/`superseded` → `npm run docs:reconcile` 逐条审候选 → `npm run docs:check`（红即不得宣称完成）→ 报告证据、遗留例外与被保留 WIP → 仅阶段性大包收口后按 `NEXT-PHASE-PROMPT-HANDOFF.md` 落档下一阶段提示词。

**Archive or supersede documentation** — 只归档显式点名的文档或 Plan ID，先查入站引用与验收依赖；不把 acceptance 证据当普通文档搬移/删除；保留 Git 历史；有未知 WIP 时不批量归档；替代者标 `supersedes` 并更新所有 canonical 入口，旧文档以 `superseded` 保持可发现；`docs:reconcile` 只是建议，从不授权自动删除或移动。README 编号条目按月滚动：`docs/README.md` 只承载当月条目，跨月经 `npm run docs:roll-index` 迁入对应月度索引（如 `docs/doc-index-2026-11.md`，搬移不改写零删除）。

**Use worktrees** — 遵守 `docs/worktree-governance.md` 的屏障与就绪门；一 worktree = 一分支 = 一 Agent = 一有界工作包；隔离端口/userData/SQLite/results/临时文件/日志；经 Git 提交或评审 patch 合并，绝不复制目录合并；文件所有权重叠或 canonical 契约被改动时停止并行；只在提交/快照、合并或明确保留、状态干净、Artifact/ChangeSet 校验通过后才移除。

> 7 个同级本地独立仓（`kernel` / `host-sdk` / `runtime-kit` / `pack-kit` / `shell-kit` / `skill-kit` / `copilot-ui`）不适用本仓单包 registry 治理：版本靠本地 tag + 对应 `*-repo.pin.json`，无远端/不发布。

## Run the deterministic controls

`npm run state`（聚合呈现层，非第二真相源）· `npm run closeout`（聚合门链 fail-fast，门数现读；`--gate` 追加专项门；全绿是必要非充分条件）· `docs:status` / `docs:check`（registry schema、路径、canonical 真值唯一、入口、覆盖）/ `docs:reconcile`（只列候选不动文件）· 决策建议器到点即跑（见 `petri-dev-infra/references/DEV-DECISION-TOOLS.md`，**G7 canonical**）。

## Scope & independence

规则/判据/清单/模板都在本文件夹；点名的 `docs/` 是宿主仓**运行数据**（宿主无则在该路径 bootstrap，勿复制）。机械工具在兄弟 skill `$petri-dev-infra`，本 skill 不依赖它也可执行。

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

**下一步建议唯一化**：收口/交接给「下一个工作包」时只给**一个**建议（不列多选菜单）；默认依据当前队列与 `docs/handoff-current.md` 确定性得出。如需语义排序参考，可按需运行（opt-in）：

```
npm run next:suggest -- --supply=cloud --context "<本包收口摘要 + 当前队列/未收口缺口>" \
  --candidates "<候选1>|<候选2>"
```

若未调用或 Jev 不可用（`jev_unavailable:*`），按当前队列事实给出单一建议并如实标注。advice-only：不改「新包开工需用户发令」。输出形态按 `NEXT-STEP-BRIEF.md`；计数现读、不留占位符、不得列 G1+；纯问答至少一行「下一步：队列未变（<原因>）」。
