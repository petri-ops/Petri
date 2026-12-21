---
capability: remaining-work-plan-2026-11-23
status: active
kind: living-plan
canonical: true
truthDomain: remaining-work-queue
entrypoint: docs/README.md
registeredAt: 2026-11-23
owner: main-agent
goal: 用户「没做的可以规划一下 / 这个计划也 push」——现读 canonical 后一次列全剩余未做项，按可自推/等用户裁决/等外部条件/已 done 未翻状态四类归档，作为后续逐项发令的单一入口。不占串行工作包槽位、不自动开工。
phase: G1-in-progress (G0 permanent maintained)
---

# 剩余工作规划（2026-11-23 现读基线）

> **2026-12-07 指针更新**：2026-12-06 全项目只读审查后的修复与优化批次序（W1–W11），以 [`repair-roadmap-2026-12-07.md`](./repair-roadmap-2026-12-07.md)（registry `REPAIR-ROADMAP-2026-12-07`）为准；本文档继续承载 B 类等裁决、C 类外部条件与 G1 六序余项的登记，两文档 truthDomain 不同、不互为副本。

> **2026-12-18 裁决台账（`DECISIONS-EXECUTION-2026-12-18`；基线 `cd326e115`）**：用户发令「逐项明确裁决、不再确认；排除外部条件项后全部执行推完」。完整裁决表见 `docs/decisions-execution-plan-2026-12-18.md` §1，落点如下：
> - **G1 六序剩余 3 项并入本表**：①SUS 真人样本投放 → **裁决不做**（问卷留库、按 knownLimits 登记，日后启动须 owner 新发令）；②签名/公证 → **不做**（非硬门，证书未到位，限制见 `docs/releases/v0.0.7.md`）；③打包六格真机 + literal OS reboot → **不做**（已有 mac arm64 重建+smoke 68 步+双 drill、x64/Windows build-only CI smoke，真机格未覆盖如实登记）。序列 4 RS 资格已于 12-04 销号，不再作为 G1 出口。
> - **外部项销号**：SEC-1 公网证书/域名（保持内部 CA、不操作云上）、PROTO-2（等 v1 反馈，维持 wait_feedback 不动）、UI-468/UI-650 隧道与真实 provider（保持 unavailable）、A4 7 仓远端/npm 发布（G-04 保持 private）、A2 对外发布（本轮禁止，v0.0.7 仅本地候选冻结）。
> - **工程/产品遗留裁决**：C1 18 项 WIP 清单**已失效**（现读工作区干净，`acceptance/decisions-execution-2026-12-18/p0-baseline.txt` 实证所列路径全部 GONE，零处置）；工具契约 2 条删除候选**不删**；工具按需加载扩展**不做**；docs-touch <30% 维持观察、不虚构达标；17 个大版本依赖**不升级**；W10-02 accessMode 维度**不启用**；主路径 4 入口**维持现状**；G0 视觉诚实红**维持不补拍**。
> - **阶段推进裁决**：E1 G2 领域包组合验收 / E2 Evidence Graph v1 **不做**（G1 外部出口未完成，不跳阶段）；G3–G6 维持 LATER/RESEARCH/north-star；F 组明确不做红线不重开。
> - **C 类旧登记对应刷新**：D-01 已随 BLOCK-522 销号；D-03/D-05 外部条件未到位，维持登记但不催；C-26/C-27 judge 预算维持 deferred；D-04 i18n 不做；C-50 等场景；C-EXT-2 deferred。

> **2026-12-17 现读刷新（`BLUEPRINT-CLEANUP-2026-12-17`；基线 `9a44a65d8`）**：
> - **A 段仍为空**：无新实现项可自推；串行槽位空。
> - **B 段已消费**：C-56 真实稿件/英文另批已执行（11-24）、UI-706/707/709/710 已按台账翻正（11-24）、C-32 已清偿（BLOCK-211）、G0 qualified 视觉证据已按 11-24 裁决收口（5PNG/4 唯一态诚实红维持不补拍）。**仍未裁**：C-50 跨机调度（维持不做登记）、D-04 i18n（不做）、C-26/C-27 judge 预算（不批）。
> - **C 类外部条件**：D-01 Result Studio requalification 已随 BLOCK-522 销号（RS 产品面物理删除、资格对象不存在）；D-03 Windows 签名、D-05 Q9 平台项、G1 序列3 SUS 渠道、序列5 签名/公证（可选非硬门，不阻塞 G1）仍有效；C-01/C-12/C-15 观察态、C-EXT-2 维持 deferred。
> - **新增挂待裁决**：SEC-1 公网证书/域名（`HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15` 归 reference 后转入，等外部条件 + owner 发令）；PROTO-2 protocol v2 wait_feedback（等 protocol v1 反馈）。
> - **本轮已收官**：`REPAIR-ROADMAP-2026-12-07`（W1–W11 全收口，completed）、`PRODUCT-UPGRADE-PLAN-2026-12-14`（14/14 包，completed）、`AGENT-KERNEL-SDK-PLAN-2026-12-15`（S/H 全收口 + 7 仓 19 包，completed；对外发布待 owner）、`QODER-ESSENCE-ABSORPTION`（✅95/⛔7=102，completed）；3 份过时蓝图（next-work-blueprint-2026-11-16 / next-phase-e2e-plan-2026-11-17 / next-phase-w10-handoff-2026-12-08）归档至 `docs/archive/blueprints/`。
> - **转入遗留观察项**：docs-touch 30 天占比 <30% 未达（基线 70.38%）；工具契约 2 条删除候选（`generate_methods`/`verify_state`）ownerDecision=pending；工具按需加载扩展待裁；18 项未跟踪 WIP 待 owner 处置；UI 台账 48 条 in_progress（含观察批保留 12 条；无偏好裁决不代签）。

> 发令：用户「没做的可以规划一下」+「push，这个计划也 push」。本文件是**规划入口**（living-plan），非工作包、不占串行槽位；任何项开工仍需用户发令。
> 基线（2026-12-07 现读）：串行槽位=修复总计划 W4 批次 active（W3-REM 已收口 commit 08eccba26）；AUDIT-LOG 头部最后=W3-REM 收口（30 红文件→0 红）；registry 活跃 canonical 16 条。Q-MATRIX 计数现读为准，不在本行冻结。
> 证据源：`docs/AUDIT-LOG.md`、`docs/pending-work-backlog.md`、`docs/ui-productization-audit.md`、`docs/DOC-REGISTRY.json`、`docs/c56-paper-writing-manual-draft-2026-11-19.md`（code-explorer 现读 37 工具调用）。

## A. 可 Agent 自推

**空**。代码待办清零（P6 全链 passed、🟡9 九项全收口、C-56 双链路已验）、状态归位已推完、串行槽位空。无新实现项可自推——不自造工作。

## A2. 已排期未开工（BLOCK-520 harness 可观测性 2026-11-25 新增；2026-12-07 更新=代码面已全部落地，registry 翻 completed，U 类外部监督器 L2 在场、控制动作仍 pending_user_ruling；2026-12-15 新增 通用 Agent 内核 SDK 边界化 排队）

| 项 | 排期 | 体量 | 证据 |
|---|---|---|---|
| BLOCK-520 OB-001/004/007 → OB-002/003/005 → OB-008/009 | P0 让失败可见 → P1 链路可追/状态可量 → P2 控制闭环；逐波发令、单工作包串行，第 9 项外部监督器 C 已落 + A-会话级 L2 已落（2026-11-25）、L3 永久不做 | P0 S~M / P1 M / P2 M+待裁 | `docs/block520-harness-observability-plan.md`（含 §1 核码纠偏）；`acceptance/harness-observability/U-EXTERNAL-SUPERVISOR.md`（pending_user_ruling） |
| 通用 Agent 内核 SDK 边界化（AGENT-KERNEL-SDK） | **UPG 全部收口后**（用户 2026-12-15 裁决「UPG 全部完成之后再做比较好，可以先立项，排上队」；UPG-P0-01…UPG-P2-04 未全部收口前不开工） | L（S0 边界测绘 S → S1 仓内抽包 `core/packages/kernel` + Petri 第一宿主 M/L → S2 第二宿主 demo M → S3 对外 SDK 另行裁决） | `docs/agent-kernel-sdk-plan-2026-12-15.md`（registry `AGENT-KERNEL-SDK-PLAN-2026-12-15`，planned） |

> 2026-12-21 对账（D-CLASS）：AGENT-KERNEL-SDK 行已收口（`docs/agent-kernel-sdk-plan-2026-12-15.md` 已 completed，7 仓 19 包抽离完成）；本表只登记不改判。

## B. 等用户单一裁决（8 项）

> 2026-12-21 对账（D-CLASS）：C-50 / D-04 / C-26-C27 已由 `DECISIONS-EXECUTION-2026-12-18` 裁维持不做（F 组 / A7）；本表保留原登记，只登记不改判。

| 项 | 等什么 | 体量 | 证据 |
|---|---|---|---|
| C-50 跨机 7×24 中心调度 | 场景裁决（共享工作区/常驻节点/Web 入口）+ 先答「中心权限边界到哪、本地主权从哪开始」，才立项 BLOCK | L | backlog:303 |
| ~~C-56 真实稿件改写~~ **已执行 2026-11-24** | 用户给 `petri-informal-paper.md`（自有英文稿），按 §9 通用保内核跑完三栏对照/四保护/未覆盖、不落盘；证据 `acceptance/c56-user-manuscript/` | S | manual:76-78 / registry:13559 |
| ~~C-56 英文论文另批~~ **已执行 2026-11-24（B 方案）**：E 类六项并入手册 §11（裁决原话留痕）；对用户英文稿跑 §9 全链 E 类扫描 0/6 命中（零改写建议、原文一字未动，记录见 `acceptance/c56-english-surface/B-EXECUTION.md`） | M | manual §11 / B-EXECUTION |
| D-04 i18n 资源抽离 | 是否国际化/哪些语言/react-i18next 还是自研 | L | AUDIT-LOG:190 / backlog:351 |
| ~~G0 qualified 视觉证据~~ **已执行 2026-11-24** | `distinctStates` 唯一性断言已实现（HK-01 3/3 绿）；`g0:qualification:visual` 实机**诚实红**（5 PNG 4 唯一态）维持「不补拍不伪造」裁决，等用户对实机红处置 | M | AUDIT-LOG 2026-11-24 B-CLASS 行 / backlog:349 |
| ~~C-32 `env='1'` 语义~~ **已清偿（BLOCK-211，2026-11-24 核码归位）** | 实现已按注释语义修正（`8a0731672`，2026-10-18），真相表 12/12 绿；登记滞后不开新包 | M | backlog:371 |
| ~~UI-706/707/709/710~~ **已执行 2026-11-24** | 口径已按台账 verified 翻正 BLOCK 登记行（pending_human_eye 零代签不动），冲突解除 | S | AUDIT-LOG 2026-11-24 B-CLASS 行 / audit:63-67 |
| C-26/C-27 judge 读数 | 是否批一次真实 Provider 预算做成对实验 | M | backlog:364-365 |

### B 类裁决材料（用户「其它也都安排上」→ 每项单一最合理建议 + 一句理由）

> **2026-11-24 用户裁决「行，能否一次性搞完」= 下表 7 项建议全批。** 执行结果：①G0 qualified 补 distinctStates 已实现（HK-01 3/3 绿、`g0:qualification:visual` 实机**诚实红**=5 张 PNG 4 唯一态，不补拍不伪造）；②UI-706/707/709/710 口径已按台账 verified 翻正登记行（pending_human_eye 零代签不动）；③C-50 / D-04 / C-56 英文另批 / C-26-27 按建议维持「不做/未裁决/待条件」登记，不开工；④**C-32 执行纠正（同日核码）**：发现已由 BLOCK-211 清偿（`8a0731672`，2026-10-18），「漂移门就绪后做」建议基于过期台账，登记滞后归位、不立项。详见 AUDIT-LOG 2026-11-24 条。

| 项 | 单一建议 | 一句理由 |
|---|---|---|
| C-50 跨机调度 | **不做**（维持候选登记） | 本地主权是产品魂，中心权限边界未裁决前开工必然越权，且无团队/常驻节点场景输入无法定范围。 |
| C-56 英文另批 | **维持未裁决**（本批只按通用保内核出建议、F 类 N/A） | 英文 F 类判据是中文现象的外推，需先定判据再谈覆盖，不先造标准。 |
| D-04 i18n | **不做** | 当前 G0 无多语言用户场景，引入框架属产品级新依赖，需明确语种与维护边界。 |
| G0 qualified 视觉证据 | **批准补 `distinctStates` 唯一性断言**（接受 G0 门先红） | 5 张 PNG 仅 4 唯一态属事实缺口，补断言是诚实修复；先红比假绿更符证据自证。 |
| C-32 `env='1'` | **按独立 M 包在漂移门就绪后做** → **执行纠正（2026-11-24）：不立项** | 核码发现已由 BLOCK-211 清偿（`8a0731672`，2026-10-18，真相表 12/12 绿）；原建议基于未核码的过期台账。 |
| UI-706/707/709/710 | **以台账标题 verified 为准翻正 BLOCK 登记行**（仅口径同步、不翻任何 pending_human_eye） | 证据已在库且台账已 verified，登记行滞后属机械漂移；观感签字项一律不动。 |
| C-26/C-27 judge 预算 | **不批**（维持 deferred） | G0 纪律下真实 Provider 预算属外部成本，无明确收益判据前不花。 |

## C. 等外部条件（本地不可闭环）

- **D-01** Result Studio requalification：G1+ + 七项前置，发布/资格声明前必须处理（L）。
- **D-03** Windows 代码签名：等 EV/标准证书，到位前不翻 `windows-x64.supported`（M）。
- **D-05** Q9 平台项：E7 macOS 构建、L4 sidecar、K4 OS 通知历史、D1 低峰计价——等 Mac 硬件/provider 电价真值/OS 数据源（L）。
- **环境**：`bash`→WSL launcher、`tar`→bsdtar 致测试整类误红；根治需修 PATH 顺序或测试显式路径；每次 closeout 须前置 PATH（S）。
- **UI 实机缺腿组** UI-693/663/595/593/475/482/522：代码完成、缺 9223 实机走查/隧道环境（S–M）。
- **UI-650** 3D 文生入口：需真实 provider 补腿后升 verified（M）；**UI-468** 加映 probe：等真实隧道环境（S）。
- **C-01** 长列表虚拟化：观察态，重开=真实会话 ≥400 条报卡顿或节点 >10k；**C-12/C-15** 已转 G0-BIO 池，仍需逐项裁决；**C-EXT-2** marketplace：G1+ 或显式裁决（L）。

## D. 已 done 未翻状态（机械归位，不重开工作包，S；2026-12-07 W4-03/04 批量清偿=registry 45 条翻位+4 WP 翻 completed，本段剩余项随 touched 逐项归位）

- C-47：已归位（2026-12-21，D-CLASS）——BLOCK-502 已 completed（`docs/block502-c47-filetree-poll-fix-plan.md`），backlog 行已改记「修复已由 BLOCK-502 交付（2026-11-19，方向 A），票关闭」。
- C-53：已归位（2026-12-21，D-CLASS）——backlog 行已有 ✅ 归位注记（2026-11-24，八期全交付 completed）。
- C-55：已归位（2026-12-21，D-CLASS）——backlog 行已有 ✅ 归位注记（2026-11-24，P0–P4 全链交付 completed）。
- C-56 登记行：已归位（2026-12-21，D-CLASS）——backlog 行表头已改为「Skill 链路、合成/arXiv 稿件改写与真实用户稿件改写均 completed」（真实稿件改写 2026-11-24 交付，`acceptance/c56-user-manuscript/`）。
- P6 AWAIT_RULING 5 行残留（AUDIT-LOG:214-218 vs 全链 passed 行 210）。
- MIGRATION-IDEMPOTENT / C-34 / BLOCK-128 / capability-provisioning / BLOCK-365 等历史 🟡/🟢 标记（AUDIT-LOG:157/179/185/188/177）。
- UI 台账 line 61「E-01/E-03 保持 pending_human_eye」残留：E-01 已 2026-11-23 verified，E-03 仍真实 pending。

## 确认项（勿列未做）

E-01 树测试、E-02 IA v2 delegated-walk、UI-720 pack sandbox B1、UI-721 审批卡解释入口——均 verified（AUDIT-LOG:3/22/209，audit:3/9）。

## 下一阶段统一清单（2026-11-25 · item 39 口径对齐，收进同一张表）

> 性质：把 G1 余步、规划外在跑/待跑项、资格门收口收进一张表；每项写性质/等什么/体量/证据指针。不新增工作包、不改变发令纪律。G0 永久 maintained、G1 进行中（主人 2026-11-24 裁决），对外动作与外部采购逐项等主人发令。

| 项 | 性质 | 等什么 | 体量 | 证据指针 |
|---|---|---|---|---|
| G1 序列3 SUS 真人样本投放 | 半外部 | 主人定投放渠道（问卷已备 BLOCK-503） | S | `acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md` 序列3 |
| G1 序列4 W4 双 Provider 矩阵 | **2026-12-04 销号**（owner「行 开整按照计划进行」=BLOCK-522 §5-2；RS 产品面已物理删除，资格对象不存在） | 无——不再等外部；日常单家真实模型不构成资格证据的历史口径不变 | — | `acceptance/g1-rs-requalification/G1-RS-PLAN.md` W4 + BLOCK-522 plan §5-2 |
| G1 序列4 W5 packaged 六格 + literal OS reboot | **2026-12-04 销号**（同上；RS 资格六格随产品面退役取消） | 无——不再等真机；签名/公证非硬门的历史裁决不变 | — | EXECUTION-PLAN 序列4 改判 + G1-RS-PLAN W5 + BLOCK-522 plan §5-2 |
| G1 序列5 Win 签名证书 / macOS 公证 | 外部采购·**可选项非硬门** | 证书到位即做、不到位不阻塞 G1（主人 11-25 裁决）；不翻 supported、不伪造签名证据、未签名限制写进发布说明 | M | EXECUTION-PLAN 序列5 |
| P7 资格契约 UI-462 对齐 | ✅ 已落 main | 无（已完成：`7d24bffea`） | S | `acceptance/g1-rs-requalification/P7-UI462-ALIGNMENT-EVIDENCE.md` |
| heatmap 归属 | ✅ 已裁决 | 无（归 bio 包 `petri-pack-bio` 激活验收，非内核 G1） | — | `G1-RS-PLAN.md` W2 + msg_ef23501c425e |
| A1 静默吞错扩面（harness 队列1） | ✅ 2026-12-21 收口（PHASE3-A1-SILENT-CATCH：剩余 60 处/18 文件全量清零，A 类 fail-soft 注释留因；基线 60→0） | 已收口（证据 `acceptance/a1-silent-catch-expansion-2026-12-21/`） | S | harness 文档 §5 队列1 |
| A3 D1 落地 / 队列7 第一/二波 | ✅ 已集成入 `origin/main=4536aebed`（七支串行合并 `petri-ops/item39-harness7`） | 无（已合主线；CI lint 陈旧 suppressions 归 harness 线处理） | — | harness 文档 §5 队列5.5/队列7；集成链 1bcfa205f / 4d537b7b0 / 8b6129e88 / 43983eef2 / 38513bc09 |
| A1 静默吞错分级治理（扩面） | ✅ 2026-12-21 收口（本体 `721dc1edc` + 扩面全量清零 60→0） | 无（已收口；证据 `acceptance/a1-silent-catch-expansion-2026-12-21/`） | S | harness 文档 §5 队列1；集成链 ff269491a |
| A5 外部监督器 C 先行 → A-会话级 L2 | ✅ C 形态已集成入主线（队列4 `450483bc3`）；**主人 2026-11-25 裁决「做 A-会话级」直达 L2**（口令 msg_7cf0a3957a41），本包落地豁免清单+L2 resume 续跑 | **L3 进程级 kill/restart 已终裁撤销、永久不做**（item46 e426 选 B：L2 即终态；本地 92d2366f3 搁置不 push、材料 status=已撤包）；L2 阈值上线后用 C 形态 metrics/incidents 校准 | M | `acceptance/harness-observability/U-EXTERNAL-SUPERVISOR.md` + `A-EXTERNAL-SUPERVISOR-BOUNDARY.md`；集成链 fc738bb20 |
| B4 focus + B5 死代码 | ✅ 已集成入主线（队列2 `6a3fa87ff`，UI-727 in_progress） | 观感过目（pending_human_eye 零代签） | S | harness 文档 §5 队列2；集成链 008f57e3a |
| B1 z-index 语义 token | ✅ 已集成入主线（队列3 `6120456e6`，UI-728 in_progress） | 观感过目（pending_human_eye 零代签） | S | harness 文档 §5 队列3；集成链 4c266fb1b |
| A5 外部监督器 U 类 | ✅ 2026-12-21 收口（owner「选 C」：C 形态已落主线 + A-会话级 L2 已落 2026-11-25；L3 永久不做） | 无（已收口；U 材料翻 ruled） | M | `acceptance/harness-observability/U-EXTERNAL-SUPERVISOR.md` |
| B2 间距 token 收尾 | 观察·收尾项（owner 2026-12-21 确认按建议维持观察，不立项） | 触发条件/发令（大部分已修） | S | harness 文档 §1 B2（裸 px 1055、token 1645） |
| B3 长列表虚拟化 | 观察态·未触发 | 会话≥400 或节点>10k（C-01 重开条件） | M | harness 文档 §1 B3 |
| 视觉逐屏改版（Orca item 24） | 规划外·未开工（owner 2026-12-21 确认按建议：先给设计方向/标准再立项，否则不做） | 主人发令 | L | Orca item 24 |
| G0 视觉资格门诚实红（J） | ✅ 已裁决收口 | 无——11-24 B 类裁决已批补 distinctStates + 接受 5PNG/4唯一诚实红、不补拍不伪造；本表纠正 B 段「等处置」滞后登记 | — | `acceptance/g0-distinct-states-ruling/` + AUDIT-LOG 2026-11-24 B-CLASS 行 |

### H 条裁决材料（两项，单一建议 + 一句理由，随 item 39 回报递主人）

| 项 | 单一最合理建议 | 一句理由 |
|---|---|---|
| ~~签名/公证口径~~ **已裁决（2026-11-25 item39 第三步）** | **不是硬门**——v1-productization-roadmap §6 加衔接注（G0 结论不变）、EXECUTION-PLAN 序列5 改可选项、序列6 前置改序列4 相关项+真机 | 主人裁决原话「不是硬门」；未签名也能走完打包发布，证书到位即做、不到位不阻塞；supported/knownLimits 语义照留不松。 |
| G1-RS-PLAN W4「双 Provider」挂外部依赖，而主人日常已用真实模型 | **保持 W4 外部依赖登记、不因日常单 Provider 使用而降级为可本机闭环**——在 W4 加一句「主人日常真实模型供参考，不构成双 Provider 矩阵资格证据」 | 资格矩阵要的是两家真实 Provider 的可审计对照证据，单家日常使用不能替代，登记不降级才不冒进。 |

## 执行建议（advice，未获发令不开工）

> 2026-12-21：剩余工作的分阶段收尾编排见 `docs/remaining-work-closing-plan-2026-12-21.md`（`CLOSING-PLAN-2026-12-21`，advice-only）；条目真源仍以本文为准，该文档只做盘点、评估与阶段编排。

1. ~~**先做 D 类机械归位**（纯文档、零代码风险、S）——需用户一句发令~~ **已销号（2026-12-21，D-CLASS-MECHANICAL-REALIGN-2026-12-20 收口）**；
2. B 类按优先级：C-56 真实稿件路径最轻（给路径即跑）、C-50 场景裁决最重（需先答权限边界）；
3. C 类按外部到位节奏，不主动催。

G0 永久 maintained · G1 进行中（六序按令推进）。
