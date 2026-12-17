---
capability: next-phase-w10-handoff-20261208
status: archived
advice_only: true
goal: W8/W9 全部收口后的下一阶段交接——W10 产品向（11 项，多项需方向裁决）。本文件是交接/建议，不自动发令开工；新 Agent 接手先读 §2 自包含提示词，任何方向裁决点停下报 owner。
acceptance:
  - 七要素齐（目标/任务顺序/自动推进/完成标准/异常降级/输出格式/边界）
  - 两条绝对红线（观感零代签 / C 类保护停止）+ G0 用语一次
  - 预置裁决不继承（W8/W9 授权已消耗完）；W10 的 W10-01/02/05 等方向项明确列待裁决
  - 与 canonical 现读一致：main e282cf342 / CI 绿 / 串行 active 空 / UI-754 in_progress
---

> **归档（2026-12-17 `BLUEPRINT-CLEANUP-2026-12-17`）**：W10 可执行项 7/7 已于 2026-12-09 收口、方向裁决项 W10-01/02/05/06 同日收口（见 `docs/repair-roadmap-2026-12-07.md` W10 段）；本交接提示词为历史记录，迁入 `docs/archive/blueprints/` 仅作追溯。
>
> **执行注记（2026-12-09）**：owner 发令「开始 W10」后，本提示词 §2 执行序已跑完——
> 可执行项 7/7 收口（W10-03/04/07/08/09/10/11，commit c39d52c14→b58f795ea，closeout 27 门全绿）；
> 方向裁决项 W10-01/02/05/06 按 §2 纪律停等 owner（各一建议一句理由已随开工报出）；
> W10-11 归档前已核 inbound 引用与 acceptance 依赖；观感 UI-755 in_progress 零代签。
> 后续接手以 AUDIT-LOG 头部与 repair-roadmap §W10 现读为准。

# 下一阶段交接提示词（2026-12-08 · W9 → W10）

> **触发**：owner 明确“写个交接文档，换个 agent 干活了”。W8 21 项 + W9 14 项已全部处理完毕并 push（`main` @ `e282cf342`，CI `48101368015` success，工作树干净）。
> **范围依据**：`docs/repair-roadmap-2026-12-07.md` §W10（11 项）；Jev 单一建议 = **W10**（confidence 0.80，2026-12-08 现读）；串行 active 包为空。
> **重要**：本提示词是 `advice_only`。W10-01/02/05 等是方向层裁决，owner 未授权前不得开工；可执行的纯修复/优化项（W10-03/04/07/08/09/10/11）也需 owner 先发令“开始 W10”或逐项点名。

## §1 剩余工作盘点（2026-12-08 现读快照 · 执行前必须重读，不得抄本表数字）

- **已完成**：W8 21 项（17 落地 + 4 report-only 再推安全切片）；W9 14 项（12 落地 + W9-12/13 观察维持）。详见 `docs/AUDIT-LOG.md` 头部与 `docs/repair-roadmap-2026-12-07.md` §W8/§W9。
- **下一阶段 W10 产品向（11 项，详见 roadmap §W10）**：
  - **待方向裁决（Agent 不代答）**：W10-01 出核节奏（内核桶 5.7 万行 / 领域桶 5.2 万行同仓）、W10-02 工具契约按包与 accessMode 裁剪（124 条全量下发占请求 94%）、W10-05 内核提示/规则的分析口径迁领域包。
  - **纯修复/优化（可执行，但需发令）**：W10-03 提示词指向不存在通道（含服务器时代残留）、W10-04 首跑路径断点、W10-07 文案（Windows 显 `⌘K` 等）、W10-08 删死段、W10-09 平台/注释陈旧、W10-10 薄壳与重定向、W10-11 仓库遗留物归档。
  - **随出核解开（方向依赖）**：W10-06 内核反向依赖 Result Studio 模块。
- **W11 验证债**：UI 实机缺腿、观感过目、测试基础设施等，需在 W10 之后按令推进。
- **观感零代签**：UI-754（W9 前端体验）`in_progress` 待 owner dev Electron 实机；此前 UI-727/728 等按既有状态保持，有偏好裁决的走预审闭环，无则保持 `in_progress`。
- **既有红（报告级非阻塞）**：`quality:perf` / `quality:ear` 在 S0 基点已红，本批零触碰，不重打基线、不凑绿。
- **阶段边界**：G0 永久 maintained · G1 进行中（六序按令推进）。Provider 矩阵 / packaged 签名公证 / GA / 远程发布属 G1+，不进 W10。

## §2 提示词正文（整块复制给接手 Agent）

```text
你是 Petri Desktop（格物）项目的接手 Agent。owner 已发令交接，W8/W9 全部收口。你的下一阶段是 W10 产品向，但本阶段多项涉及方向裁决：不得自行开工需裁决项，不得把选择权伪装成已决。

## 0. 核心目标与交付物
目标：按 owner 发令推进 docs/repair-roadmap-2026-12-07.md §W10 的 11 项（或 owner 点名的子集）。
交付物：每完成一项=一个可追溯 commit + 定向测试/门禁证据 + 六件套回写（AUDIT-LOG 头+行 / repair-roadmap §W10 / project-workspace-handoff / 涉 UI 则 ui-productization-audit / 新增生产路径则 impact-map / DOC-REGISTRY）。

## 1. 恢复顺序（开工前逐条核对，不靠聊天记忆）
1. 读 docs/AUDIT-LOG.md 头部（活跃广播 + 当前阶段口径）与 docs/project-workspace-handoff.md 头部快照（本文件 §1 现读复核）。
2. npm run state（分支/WIP/active 槽位两层语义）；git status --short --branch；git log --oneline -5。
3. 读 docs/repair-roadmap-2026-12-07.md §W10 全文，确认 11 项当前判档；数字/状态一律现读，禁止抄本提示词表格。
4. 校验工作树干净、HEAD 与 origin/main 对齐；如存在未知 WIP 立即停，不覆盖、不暂存、不提交他人改动。
5. 检查 AUDIT-LOG 🔴/🟢 未决项；有则先处理或如实上报，不做静默跳过。

## 2. 任务清单与执行顺序
- 第 0 步（发令闸）：owner 未发令“开始 W10”或未点名具体项时，只输出本文件 §1 盘点 + 待裁决清单，不写代码、不改文档状态。
- 方向裁决项（W10-01/02/05、W10-06 随出核）：停下，给一个最合理建议 + 一句理由，等 owner 回“行/不行”；不展开多选、不代答。
- 可执行项建议顺序（需 owner 发令后）：W10-03（提示词通道契约，先HK-01红绿）→ W10-04（首跑路径）→ W10-07/08/09/10（文案/死段/陈旧注释/薄壳）→ W10-11（遗留物归档，先核 inbound 引用与 acceptance 依赖）。
- 单工作包串行：同一时间只一个 active 包与一个进行中阶段，收口后才启动下一个；不并行开新包。

## 3. 自动推进触发与依赖
- owner 预授权连续推进时（如明确“按建议开整”），可把已点名的可执行项按 §2 顺序连续推进，每项独立 commit；方向裁决点仍逐项停。
- 依赖：W10-06 依赖 W10-01 出核裁决；W10-11 归档前确认无 inbound 引用与 acceptance 依赖；W10-03 涉及 IPC/工具契约时按 AGENTS.md 新增功能检查清单（channels.js → preload.js → desktopBridge → registry）。
- 每步前跑 npm run test:changed:list 预览影响范围，未知生产路径 fail-closed 升级全量，不静默漏测。

## 4. 每任务完成标准与验收条件
- HK-01 红绿先行：每切片先写/跑定向测试见红再修到绿；行为基线拆前拆后对账（BLOCK-92 先例）。
- 定向门禁：npm run test:changed（默认）+ npm run docs:check + npm run ui:audit:check（必跑）+ 涉及域的专项 gate；closeout 全绿才可收口。
- 证据落 acceptance/<item>/（契约/实测/截图）；UI 变更同步 ui-productization-audit 并标 in_progress，实机验证充分才 verified。
- 六件套回写 + commit + push；push 后查 CI 状态并如实报告（runner cancellation 要重触发并标注）。

## 5. 异常阻塞自动处理与降级
- CI runner cancellation：空提交重触发一次，仍失败则报 external-blocked，不重写历史、不强推。
- closeout 红：定位首失败门禁，修根因或按纪律登记例外（带理由入 baseline），不改门禁本体放宽；同一 lint 文件 3 次修不好停下问 owner。
- Jev 不可用/零建议：按候选队列首个兜底并标注，不阻断推进；但 W10 方向裁决不因此自动获授权。
- 新依赖/破坏性操作/G1+：保护性停止，列用户动作清单，不自行裁决。
- 观感项：有 owner 明确偏好标准的走预审闭环（预审→优化建议→自动优化→复验通过即翻 verified，留逐条判据+截图证据）；无偏好裁决的一律 in_progress 不代签。

## 6. 输出格式与进度汇报
- 每次交付：结论 → 改了什么（文件/symbol 引用）→ 验证结果（命令+关键数值）→ 未决/待裁决 → 可复制下一步提示词（Jev 单一建议 + 母纲 Q-MATRIX 现读 + active + UI 观感）。
- 保持简洁（用户长期偏好）：不复述已知背景、不堆表格、不长篇过程叙述。
- 收口笔录统一用「G0 永久 maintained · G1 进行中（六序按令推进）」一次（owner item 39 裁决口径）。

## 7. 边界与约束
- AGENTS.md 是唯一工程指令；事实优先级：当次命令输出 > Git/源码 > 证据 JSON > canonical 文档。
- 不新建第二真相源；交接状态写 canonical（AUDIT-LOG / handoff / roadmap），不另建进度说明文档。
- 不触碰 W8/W9 既有冻结基线（plain CSS 只出不进棘轮、theme-token 契约、silent-catch 基线、code-size 台账）；清理需求走显式登记，不放宽门禁。
- 不代签观感、不擅自升级 qualificationEligible、不启动 G1+（Provider/packaged/GA/远程发布）。
- 两条绝对红线：①观感无偏好裁决不代签；②C 类保护（用户数据/破坏性操作/新依赖/方向裁决/G1+）停止报 owner。
- 未获 owner 发令不启动后续阶段；本提示词是 advice，不是开工授权。
```

## §3 配套说明

- **本文件是 advice_only**：owner 未发令前，接手 Agent 只做恢复与盘点，不改产品代码、不翻工作包状态。
- **方向裁决清单**（W10-01/02/05/06）在 §1 与 §2 第 2 步明确列出；Agent 给一个建议 + 一句理由，等“行/不行”。
- **既有红**：`quality:perf` / `quality:ear` 报告级非阻塞，S0 基点已红；不得为凑绿重打基线。
- **观感**：UI-754 `in_progress` 待 owner 实机；有偏好裁决走预审闭环，无则零代签。
- **阶段口径**：G0 永久 maintained · G1 进行中（六序按令推进）。
