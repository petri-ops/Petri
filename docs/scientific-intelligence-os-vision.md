# Petri 通用 Agent — 核心愿景与阶段成长宪章

最后更新：2026-11-25（item 39 第三步：标题/北极星/G0 名对齐通用 agent 口径——按主人裁决「改」；旧标题/北极星/G0 名留痕见 acceptance/item39-phase-alignment/LEGACY-G1-G6-VISION.md，科研 OS 路线归 petri-pack-bio 自己的规划；文件名不变）

文档性质：`long-term core direction`

当前产品阶段：`G0 永久 maintained / G1 进行中（六序按令推进）`

长期北极星：本地主权、全链可审计、证据自证的通用 agent；领域能力由已安装领域包按需放大（对齐 BLOCK-339 人设一句话，原文一字不动）

## 1. 文档作用

本文是 Petri 的长期方向文档，用于回答三个问题：

1. Petri 最终要成为什么。
2. 当前已经位于哪一阶段。
3. 下一阶段何时可以开始，哪些能力现在不能提前建设。

本文不是当前开发任务清单，也不替代：

- `next-steps-roadmap.md`：当前正在做什么。
- `project-workspace-handoff.md`：当前代码与交接状态。
- `development-module-map.md`：模块责任边界。
- `g0-living-foundation-plan.md`：HLE 关闭后启动的永久基础层建设与维护计划。
- 各 HRT/HLE/UI/Plugin 专项计划：具体怎么实现和验收。

文档优先级固定为：

```text
长期方向与原则：本文
  ↓
产品阶段：acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md（G1 六序；当前工作见 next-steps-roadmap.md）
  ↓
当前工作：next-steps-roadmap.md
  ↓
工程恢复：project-workspace-handoff.md
  ↓
专项实施：当前工作包计划与验收证据
```

当长期愿景与当前工程条件发生冲突时，不允许跳过阶段出口直接实现远期架构。应先记录长期方向，再由当前阶段的真实用户任务、代码证据和验收门决定是否进入实施。

## 2. 核心愿景

Petri 不应被定位为：

- 一个套着聊天界面的领域工具箱。
- 一个无限增加领域插件的插件容器。
- 一个只会生成代码或报告的 AI 助手。
- 一个只在单次会话中工作的工作流执行器。
- 一个声称可以替代用户承担责任主体的“全自动 AI 科学家”。

Petri 的长期愿景是（对齐 BLOCK-339 人设一句话，原文一字不动）：

> 格物（Petri）是跑在你机器上的通用 agent——本地主权、全链可审计、证据自证；以目标为输入、工具为手足、真实产物为交付；领域能力（生信等）由已安装领域包按需放大，不是与生俱来的身份。

它应当把完整活动连接起来：

```text
用户目标
  → 理解与拆解
  → 计划
  → 调用工具执行
  → 真实产物
  → 验证与证据
  → 交付
  → 审阅、反证与修正
  → 新目标
```

Petri 的核心价值不是“替用户多运行几个软件”，而是：

> 把目标、决策、工具执行、真实产物、证据和复现记录组织成一个长期可信的本地 agent 工作系统。

## 3. 当前定位

现阶段最准确的定位是：

> Petri Desktop 是一个本地优先、全链可审计、证据自证的通用 agent，正在 G1 内核资格阶段按六序推进；领域能力由已安装领域包（bio / 3D / create 等）按需放大，不写进内核身份。

当前阶段口径：`G0 永久 maintained · G1 进行中（六序按令推进）`。内核五维（编排 / 知识 / 工具 / 模型计量 / 可靠性）是永久 maintained 的基础层；G1 把已落地的内核推到可审计的资格证据等级，历史证据不冒充 G1 资格。

当前对用户的价值主张：

> 用户用自然语言给出目标，Petri 在本地理解目标、拆解任务、调用工具、产出真实产物并交付；领域包只提供工具、数据契约与验证器，不复制内核的执行、记忆或治理。

当前对外不应使用：

- “完整科研 OS”（科研 OS 路线归 `petri-pack-bio` 自己的规划）。
- “完全自主科学家” / “替代用户承担责任”。
- “通用多组学平台已经完成”。
- “正式 GA 稳定产品”（`v0.0.1-rc.7` 是 OSS 工程候选版，不是 GA）。

当前成熟度为：

```text
G0 永久 maintained（Living Agent Foundation）
  + G1 进行中（内核资格六序按令推进）
  + 领域包按需放大（bio / 3D / create）
  + qualificationEligible: false（G0 常态事实，不外推 packaged/Provider/GA）
```

## 4. 已有工作在长期架构中的位置

| 当前能力 | 当前价值 | 长期系统中的位置 |
|---|---|---|
| Project / Conversation | 项目、会话和文件作用域 | Research Workspace |
| Model Gateway | 多 Provider、能力和成本管理 | Intelligence Plane |
| ScientificTaskSpec | 模糊需求转结构化任务 | Scientific Intent Contract |
| Workflow DAG | 编排分析节点和依赖 | Research Execution Plan |
| Plugin SDK | 独立科学分析模块 | Scientific Capability Ecosystem |
| R/Python Runtime | 本地真实计算 | Compute Substrate |
| Job / Artifact Truth | 真实执行状态与产物 | Evidence Source Layer |
| Provenance / Delivery / Replay | 脚本、参数、输入输出和复现 | Reproducibility Layer |
| Harness Loop | 持续执行、验证、修复和恢复 | Scientific Execution Kernel |
| 文件/终端/结果预览 | 项目观察和操作 | Scientific Workbench |
| SQLite / 任务目录 | 本地持久化事实 | Local-first Data Plane |
| macOS 打包与更新 | 安装和迭代 | Desktop Product Layer |

这些工作不是零散功能，而是未来 Scientific Intelligence OS 的基础设施。

当前主要完成的是：

```text
需求 → 任务 → 计划 → 执行 → 结果 → 复现
```

长期还需要逐步补齐：

```text
问题 → 假设 → 设计 → 证据 → 主张 → 审阅 → 新研究
```

## 5. 北极星用户体验

未来一个完整用户旅程应是：

1. 用户用自然语言说明研究目标，即使表达模糊。
2. Agent 主动理解项目文件、数据结构和已有研究历史。
3. 系统区分可自动推断、需要确认和当前无法可靠回答的内容。
4. 系统建立问题、假设、数据和分析计划之间的关系。
5. Harness 使用真实插件、Runtime 和 Job/Artifact Truth 执行分析。
6. 每一步均有输入、方法、参数、脚本、产物和验证证据。
7. 可修复异常由系统诊断并产生新版本；关键科学决定交还用户。
8. 每张图、每张表和每条结论都可以追溯到支持它的证据。
9. 关闭会话、退出软件、切换模型或更换电脑后可以继续。
10. 最终交付不仅有结果，还包含限制、反证、复现包和下一研究问题。

最终用户应能够点击一句科学结论，沿着完整链路反向查看：

```text
Claim
  → Evidence
  → Figure / Table
  → Verified Artifact
  → Statistical Method
  → Parameters and Script
  → Job and Runtime
  → Dataset Snapshot
  → Study Design
  → Research Question
```

## 6. 不可动摇的产品原则

### 6.1 Local-first

- 用户数据和研究历史默认保存在本地。
- 远程模型、远程计算和外部数据服务必须显式选择并可审计。
- 没有网络时，本地项目、历史、结果和可复现包仍然可读取。
- 云能力是 adapter，不成为本地产品成立的前提。

### 6.2 Evidence-first

- 模型文本不是科学证据。
- 进程退出码 0 不等于科学结果可靠。
- 文件存在不等于任务完成。
- 科学主张必须引用经过验证的 Artifact、统计结果和来源。
- 失败、非显著、低功效和证据不足都可以是正确结果。

### 6.3 One execution truth

正式计算继续只有一条执行真相：

> `run_tool → tool_job → artifact truth`

Loop、UI、报告、Evidence Graph 和未来协作层只能引用和解释这条真相链，不得创建平行的执行状态。

### 6.4 Reproducibility by construction

- 每个正式图、表和报告都有本次运行脚本。
- 参数、输入、Runtime、插件和输出带版本/hash。
- 修改产生新版本和 parent lineage，不覆盖旧结果。
- 复现不是最后补写的方法说明，而是执行过程的默认产物。

### 6.5 Agent-led, scientifically governed

- Agent 主导文件定位、结构检查、计划组织、低风险执行和结果整理。
- 用户不必预先知道 R 包、命令或高级参数。
- 分组、对照、统计单位、配对、批次等关键科学设计不能被权限模式绕过。
- 系统应尽量减少提问，但不能用猜测换取“自动完成率”。

### 6.6 Durable research memory

- 长期记忆的主体是研究对象、决策、证据和未解决问题，不是聊天摘要。
- 原始消息和事实对象保留；摘要、embedding 和缓存可以重建。
- 模型切换、上下文压缩和软件升级不能修改历史事实。

### 6.7 Progressive growth

- 先把一个真实任务做深，再扩展十个插件。
- 先证明当前阶段出口，再实现下一阶段抽象。
- 新框架必须由真实用户任务和重复问题驱动。
- 不因远景宏大而在当前版本提前建设多 Agent、云平台或插件市场。

### 6.8 Honest product claims

- 自动测试、真实 Provider、打包态、视觉验收和科学审阅分别记录。
- 没有证据的能力标记为 planned、in_progress、unverified 或 unavailable。
- 不把原型、fixture 和离线纯函数测试描述为真实产品闭环。

## 7. 三种科学 Loop

### 7.1 Execution Loop

```text
理解任务
  → 计划
  → 执行
  → 验证
  → 诊断
  → 修复或重规划
  → 交付
```

当前 Harness Loop 主要负责这一层。

### 7.2 Scientific Reasoning Loop

```text
提出假设
  → 获取证据
  → 分析数据
  → 检验假设
  → 寻找反证和替代解释
  → 修正解释
  → 形成有边界的科学主张
```

这一层要解决：

- 统计结果能支持多强的结论。
- 是否存在混杂、偏倚、样本量或方法限制。
- 哪些证据支持，哪些证据反对。
- 结果是否只是相关，是否涉及因果推断。
- 还需要哪些数据或实验验证。

### 7.3 Research Lifecycle Loop

```text
科学问题
  → 实验或数据
  → 分析
  → 发现
  → 新问题
  → 新实验
  → 再分析
```

Petri 最终要保存和推动的是这个跨月、跨年、跨成员的研究循环。

三个 Loop 必须逐层建设：

```text
Execution Loop 稳定
  → Scientific Reasoning Loop
  → Research Lifecycle Loop
```

不得在 Execution Loop 尚不能可靠阻断假成功时，提前宣称系统已经能自主形成科学结论。

## 8. Scientific Evidence Graph

Evidence Graph 是未来 Scientific Intelligence OS 的核心数据模型，但当前阶段只保留方向，不立即实施。

### 8.1 核心对象

```text
ResearchProject
├── ResearchQuestion
├── Hypothesis
├── StudyDesign
├── DatasetSnapshot
├── ScientificDecision
├── ScientificTask
│   ├── WorkflowPlan
│   ├── LoopRun
│   ├── ToolJob
│   └── Artifact
├── Evidence
├── Claim
├── Limitation
├── ContradictoryEvidence
├── Figure / Table
├── Report / Manuscript
├── ReviewRecord
└── NextQuestion
```

### 8.2 核心关系

- Question 产生 Hypothesis。
- StudyDesign 约束 Dataset 和可使用的方法。
- ScientificTask 回答 Question 的一部分。
- Job/Artifact 产生可验证 Evidence。
- Evidence 支持、削弱或反对 Claim。
- Claim 必须披露 Limitation 和替代解释。
- Figure/Table 展示 Evidence，不自行成为新证据。
- ReviewRecord 对 Claim、Evidence 和方法进行审阅。
- 新证据可以修正旧 Claim，但不能覆盖历史版本。
- 未解决 Claim/矛盾产生 NextQuestion。

### 8.3 进入实现的前置条件

只有以下条件满足，才正式启动 Evidence Graph v1：

1. Harness 生产 Loop 已接入真实 Agent。
2. SPT-1 可以从真实聊天完成、阻断、修复和恢复。
3. 至少 3 个真实科学任务暴露出重复的 Evidence/Claim 需求。
4. Job、Artifact、Provenance、Delivery 和 Replay 契约稳定。
5. 已证明仅靠聊天消息和最终报告无法可靠管理这些关系。

## 9. 平台分层

### 9.1 Experience Plane

面向用户的科学工作台：

- 项目、会话和资源。
- Agent 主工作区。
- 数据、任务、DAG 和结果。
- Evidence/Claim 导航。
- 报告、论文和审阅。
- 成本、资源和运行状态。

### 9.2 Scientific Object and Evidence Plane

管理长期科学事实：

- Question、Hypothesis、StudyDesign。
- Dataset、Decision、Evidence、Claim。
- Limitation、Review、NextQuestion。

### 9.3 Intelligence and Control Plane

管理智能决策和持续执行：

- Model Gateway。
- Context/Memory。
- TaskSpec。
- Harness Loop。
- Validator、Diagnoser、Repair。
- 未来的科学解释和审阅角色。

### 9.4 Scientific Capability Plane

提供可组合科学能力：

- Plugin。
- Scientific Task Pack。
- Domain Pack。
- Evidence Pack。
- Validator Pack。
- Report/Manuscript Pack。

### 9.5 Data and Compute Plane

提供真实数据和计算：

- 本地文件、数据库和数据索引。
- R/Python/Node Runtime。
- CPU/GPU/内存/磁盘。
- 未来的 NAS、HPC 和云 adapter。
- 环境、依赖、缓存和复现。

### 9.6 Collaboration and Governance Plane

提供长期协作和可信治理：

- 角色、权限、审阅和批准。
- 项目版本、冻结和交接。
- 数据范围、隐私和审计。
- 科学主张、来源和可复现性签名。

## 10. 累积式成长层级

G0～G6 不是完成一个就丢弃一个的线性项目阶段，而是永久叠加的能力层：

```text
G6  Continuous Agent Improvement
G5  Agent Ecosystem & Distribution
G4  Federated & Extensible Agent
G3  Trusted Local Autonomy
G2  Agent × Domain Pack Composition
G1  General Agent Core Qualification
G0  Living Agent Foundation
```

原「Scientific Intelligence OS」科研路线表述归 `petri-pack-bio` 自己的规划（本文件只保留通用 agent 内核方向，不碰兄弟仓）。

上层能力以真实出口推进，不以日期和宣传目标推进。进入任何上层后，G0 仍然持续运行、验证、维护和进化；G0 回归始终具有最高发布阻断优先级。

### G0：Living Agent Foundation

状态：`qualified + maintained`（2026-11-25 口径对齐：与 `g0-living-foundation-plan.md` 头部一致，G0 永久 maintained、永不归档）。

G0 是 Petri 永久存在的可信基础层，同时承担：

- 科学宪法：科学诚信、证据和结论边界。
- 执行内核：Task、Workflow、Loop、Job、Artifact、Validation 和 Delivery 的唯一真相。
- 持久基线：跨中断、关机、升级、迁移和模型切换保持研究连续。
- 兼容平台：Plugin、Runtime、Provider、数据和 UI 的版本协作。
- 进化机制：真实任务和事故经过 Replay、Shadow、兼容门和回滚后进入新基线。

G0 不是静态冻结层。它把变化分为：

1. 不变量内核：轻易不变，只能通过新主版本和迁移修改。
2. 版本化契约：兼容演进并携带 schema/contract version。
3. 动态策略：根据任务、资源、Provider 和成本自适应。
4. 可扩展能力：Plugin、Task Pack、Runtime 和 Adapter。
5. 实验隔离：候选策略先经过 fixture、历史回放和 shadow evaluation。

已完成的 HLE 负责建立 G0 的任务执行循环：

- 完成 Harness Loop 生产接线。
- 让真实 Job/Artifact/Validator 决定任务状态。
- 让可修复异常进入真实 Repair/新 Job。
- 让会话和摘要展示可恢复 Loop 进度。
- 用 SPT-1 完成真实产品验收。

HLE-C0～HLE-C5 已完成；G0-START 与 G0-LF0 已于 2026-07-24 建立 `establishing` 基线。当前按 [`g0-living-foundation-plan.md`](./g0-living-foundation-plan.md) 继续系统加固：

- 五层真相一致性。
- 跨崩溃、关机和升级的耐久恢复。
- 科学准确性、不确定性与负例。
- Replay Corpus 与结果漂移检测。
- 长任务、资源、模型、记忆、缓存和成本治理。
- Plugin/Runtime 供应链、安全和权限。
- UI 状态收敛、故障注入、耐久测试和兼容演进。
- 永久 G0 Conformance Suite。

G0 首个基线的资格出口：

- `G0-START` 确认 HLE 生产闭环真实完成。
- false completion、静默持久状态丢失、跨项目泄漏、凭据泄漏和无 lineage 正式产物保持零容忍。
- 支持范围内的旧项目、旧任务和 Replay Package 可以迁移、恢复和重放。
- 正常、边界、负例、故障、资源压力、模型切换和版本升级矩阵有证据。
- macOS 当前产品链完成 qualified baseline；其他平台按真实证据晋级。
- G0 Baseline Manifest、Support Matrix、Fault Matrix 和永久门禁落地。

建立首个 G0 基线期间禁止：

- 开始多 Agent 平台。
- 开发插件商城。
- 建设通用云计算后端。
- 大批量扩充不进入真实任务和 Conformance 的插件。
- 实施完整 Evidence Graph。
- 用上层功能优先级覆盖 G0 回归。

### G1：General Agent Core Qualification

状态：`NOW（2026-12-18 口径：外部动作与发布就绪待发令；本机内核能力、7 仓 19 包抽离、打包态验证已收口；SUS 投放 / 真机六格 / 签名公证按 owner 裁决不做并如实登记）`

目标：

- 把已落地的通用 agent 内核（任务 / 工具 / 记忆 / 编排 / 模型计量 / 可靠性五维）推到可审计的资格证据等级。
- 完成内核资格与发布就绪六序（历史规划路径）：功能面维持 → 裁决表拍板 → SUS 真人样本投放 → RS 重资格本机范围 → 外部采购 → 打包发布流水。**2026-12-18 裁决**：RS 重资格已于 12-04 销号（RS 产品面物理退役）；SUS 投放 / 真机六格 / 签名公证不做（knownLimits，见 `docs/releases/v0.0.7.md`）；v0.0.7 仅冻结为本地发布候选。
- 维持 G0 永久 maintained，G0 回归始终具有最高阻断优先级；历史证据不冒充 G1 资格。

阶段出口：

- ~~RS 重资格本机三契约与 P7 资格契约对齐~~ **已销号（2026-12-04 BLOCK-522；RS 产品面已物理退役，资格对象不存在，历史证据不冒充 G1 资格）**。
- 对外动作（真人样本投放、发布、远程分发）与外部采购（签名证书）：2026-12-18 裁决本轮均不做、按 knownLimits 如实登记；日后启动须 owner 新发令。
- `qualificationEligible` 仅在 G1 资格链证据完备后按裁决翻转，不由 Agent 自行加速。

进入条件：

- 主人「进 G1」口令（已裁决，见 `acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md`）。
- 六序内本地工作按序推进；外部真值项不催不动。

科研能力不因本层重写而缩减：科研任务作为领域能力由 `petri-pack-bio` 自己的规划承载（一句指针，不碰兄弟仓）。

### G2：Agent × Domain Pack Composition

状态：`NEXT（2026-12-18 口径：Pack SDK + 3 标杆领域包已由 UPG-P2-01/02 提前交付、7 仓 19 包已抽离；Evidence Graph v1 与正式 G2 验收未启动）`

目标：

- 让通用 agent 内核成为唯一执行主线，领域包（bio / 3D / 其他垂直包）按需安装、可审计放大。
- 领域能力声明与内核契约解耦：领域包只提供工具 / 数据契约 / 验证器 / Task Pack，不复制内核的执行、记忆或治理。
- 内核对任意领域包使用同一套 Job / Artifact / ChangeSet / Revision / 证据链。
- **证据自证（内核能力）**：建立 Evidence Graph v1——把 Question / Claim / Evidence / Limitation 变成内核可引用对象，图表与结论引用同一证据链（人设一句话「证据自证」的内核落点，不归领域包）。

阶段出口：

- 至少一个领域包以纯插件形态完成端到端任务，内核零领域特化分支。
- 领域包升级 / 卸载不影响内核历史证据与回放。
- 领域能力是放大器不是身份——内核五维成熟度不因某个领域包而定义。
- Evidence Graph v1 在至少三个真实任务里被图表 / 报告 / 结论反向引用，不产生第二套科学或执行状态。

进入条件：

- G1 内核资格本机范围证据落地。
- 领域包接口契约（Plugin / Task Pack / Validator）冻结且可审计。

### G3：Trusted Local Autonomy

状态：`LATER`（**稳定性 / 可观测性本身不在此层，属 G1 期并行轨**——见下方说明）

> **G1 期并行轨（主人 2026-11-25 item39 第三步裁决；2026-12-18 收口注记）**：「能完成任务但体感不稳」的可观测、可告警、可恢复（BLOCK-520 harness 可观测性、harness 隐形问题队列、外部监督器 U 类）已在 G1 期消费完毕；外部监督器 **L3 进程级 kill/restart 已终裁撤销、永久不做**，控制动作保持 pending_user_ruling。G3 保留的是在此之上的**自治**：多 Agent 协作与控制面扩张（需另裁），两者不混为一谈。

目标：

- 在 local-first 前提下提升长任务自治：多 Agent 协作、控制面扩张、异常升级（在 G1 并行轨已铺好的可观测事件面之上）。
- 治理透明继续是能力：动态审批、用户规则、ack 审计随自治能力提升同步加强。

阶段出口：

- 进程死 / 会话断 / 长任务停滞有外部可观测告警与恢复路径（只观测不动作先行，控制面扩张需另裁）。
- 多 Agent 协作不破坏本地主权、证据链与用户 WIP 零触碰。
- 自治失败不静默：诚实报错、可追溯、可重放。

进入条件：

- G2 领域包组合在真实任务长期验证。
- 外部监督器形态经 owner 裁决（U 类材料 pending）。

### G4：Federated & Extensible Agent

状态：`RESEARCH`

目标：

- 在 local-first 前提下按数据隐私 / 资源 / 模型能力 / 成本选择执行位置（本机 / NAS / 实验室服务器 / 云端）。
- 第三方能力包与本地包使用同一权限、版本与签名治理，不牺牲隐私与复现。
- 跨设备任务可恢复、审计、回放。

阶段出口：

- 本地与远程 adapter 使用同一 Task / Job / Artifact / Evidence 契约。
- 远程运行不要求把所有数据上传第三方。
- 第三方包风险由权限声明、兼容矩阵与签名链承担。

进入条件：

- G3 自治与恢复证据稳定。
- 远程执行环境与信任链治理就位。

### G5：Agent Ecosystem & Distribution

状态：`RESEARCH`

目标：

- 冻结公共插件 / Task Pack / 技能 / MCP 配置 / 领域包标准与兼容矩阵（**2026-12-18 注**：Pack SDK 认证/版本治理已由 UPG-P2-01 交付，商店面已退役，远程市场维持 deferred）。
- 建立开发者工具、benchmark 与分发治理；安装前权限知情。
- 打包、签名、公证与发布流水按 owner 裁决与 G1 六序外部项推进，不提前外推（2026-12-18 裁决：本轮签名/公证/对外分发不做，v0.0.7 仅本地候选冻结）。

阶段出口：

- 第三方能力可装 / 启 / 停 / 卸，更新半自动，权限声明装前可见。
- 市场与信任链不牺牲本地主权与全链可审计。

进入条件：

- G4 联邦与扩展契约稳定。
- 签名 / 公证外部真值到位（G1 序列 5 连带）。

### G6：Continuous Agent Improvement

状态：`north-star`

目标：

- 从真实任务、事故与回放中持续把候选策略经 fixture / shadow / 兼容门 / 回滚后进入新基线。
- 维持项目假设、证据、矛盾、限制与未解决问题的可审阅图谱；生成下一步任务 / 分析 / 问题建议。
- 长期陪伴用户工作，而不是只响应一次请求。

阶段出口：

- 改进由可审计证据驱动，不靠人工布尔断言或合成指标冒充。
- Agent 自进化不改人设一句话（BLOCK-339）、不越本地主权与治理边界。

进入条件：

- G5 生态与分发长期验证。
- 仍是需用户主导和审阅的 agent 系统，不是替代责任主体的自动机器。

### 旧到新阶梯映射（三套 G1 定义收敛为一套）

> 旧三套口径：①本文件旧 §10 科研阶梯 G1–G6；②`docs/g0-agent-maturity-blueprint.md` §6/§7.1 的「G1+ 出籍项」；③`acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md` 六序（实际在用）。本表把它们映射到唯一新阶梯；旧文按留痕纪律保留（`acceptance/item39-phase-alignment/LEGACY-G1-G6-VISION.md`）。

| 旧口径 | 旧位置 | 新阶梯归属 | 说明 |
|---|---|---|---|
| 愿景 G1 Agent-native Scientific Analysis Platform | 旧 §10 | **G1** 内核资格 + **G2** 领域包组合 | 内核资格归 G1；「3 个科学任务包」归 G2 领域包（科研归 bio 包） |
| 愿景 G2 Evidence-centered Research Workbench | 旧 §10 | **G2**（Evidence Graph v1 已补入 G2 目标与出口）+ **G3**（多项目审阅协作） | 证据 / Claim 对象属内核能力（人设一句话「证据自证」），不归 bio 包；G2 正文已落点 |
| 愿景 G3 Lab Scientific OS | 旧 §10 | **G3** 本地自治 + **G4** 联邦 | 成员/角色/交接属 G3，跨机构共享资源归 G4 |
| 愿景 G4 Federated Scientific Intelligence | 旧 §10 | **G4** | 执行位置选择直接对应 |
| 愿景 G5 Scientific Capability Ecosystem | 旧 §10 | **G5** | 能力包生态直接对应（去科研专属化） |
| 愿景 G6 Continuous Research System | 旧 §10 | **G6** | 持续自进化直接对应（去科研专属化） |
| 成熟度蓝图 §6 出籍：真实 Provider 矩阵实机验证 | maturity-blueprint §6 | **G1** 序列4 W4 | 外部真值项，挂账不催 |
| 成熟度蓝图 §6 出籍：插件签名公证 / packaged 分发验证 | maturity-blueprint §6 | **G1** 序列5/6 + **G5** | 发布就绪前置归 G1，生态分发治理归 G5 |
| 成熟度蓝图 §6 出籍：远程市场生态 | maturity-blueprint §6 | **G5** | 生态与分发 |
| 成熟度蓝图 §7.1 出籍：确认 UI 弹卡 / KNW-3 chip 注入 v2 / ORC-4 编排 DAG 化 | maturity-blueprint §7.1 | **G1 期并行轨**（内核五维纵深，与 G2 领域包组合并行） | 不排在领域包组合之后——控制面 / 知识注入 / 编排统一属内核可靠性纵深，与 RS 重资格同轨推进 |
| EXECUTION-PLAN 序列 1 功能面 / 2 裁决表 / 3 SUS 投放 | 执行规划 | **G1** | 六序前三项 |
| EXECUTION-PLAN 序列 4 RS 重资格（W1–W3 本机 / W4–W5 外部） | 执行规划 | **已销号（12-04 BLOCK-522）** | RS 产品面物理退役，资格对象不存在；不再作为 G1 出口 |
| EXECUTION-PLAN 序列 5 签名公证 / 6 发布流水 | 执行规划 | **G1**（前置）+ **G5**（生态） | 外部采购与发布就绪 |


## 11. 上层能力跃迁规则

### 11.1 只实现当前基础工作和一个可验证的下一步

每个需求必须标为：

| 分类 | 含义 | 行动 |
|---|---|---|
| `NOW` | 当前基础或上层出口必需 | 可进入正式计划和开发 |
| `NEXT` | 当前出口后紧接的能力 | 可做设计和夹具，不提前大规模实现 |
| `LATER` | 中期方向 | 记录需求和进入条件 |
| `RESEARCH` | 长期探索 | 只做研究，不成为当前产品承诺 |

当前阶梯归属（2026-12-18 口径）：`NOW`=G1 外部动作与发布就绪待发令（本机内核能力/7 仓抽离/打包验证已收口；SUS 投放 / 真机六格 / 签名公证不做并如实登记）+ G1 期并行轨已消费（稳定性/可观测/恢复；L3 进程级控制已终裁撤销）；`NEXT`=G2 内核×领域包组合（Pack SDK+3 标杆包已提前交付，Evidence Graph v1 未建）；`LATER`=G3 本地自治；`RESEARCH`=G4/G5；`north-star`=G6。归属随真实证据推进调整，不因名称改变。

### 11.2 进入下一能力层必须同时满足

- 当前阶段核心用户旅程真实跑通。
- 自动检查、真实 Provider、实机 UI 和领域验收（若该层涉及领域包）分别有证据。
- 关键失败模式有稳定处理。
- 现有对象和契约能够支撑迁移。
- 下一阶段问题在真实项目中重复出现，而不是假设出来。
- 用户确认进入新阶段。

此外，每个 G1～G6 工作包必须声明依赖的 G0 baseline version，并为 G0 Conformance Matrix 增加必要覆盖。进入上层后，G0 同时保持 `maintained`，不是 `completed`。

### 11.3 不允许用未来愿景覆盖当前事实

- 远期名称不能改变当前产品成熟度。
- Roadmap 不能把 planned 写成 complete。
- fixture 不能冒充真实项目。
- 模型自评不能冒充独立审阅或真实证据。
- 新 UI 不能发明后端不存在的状态。

## 12. 新需求决策框架

任何新想法进入开发前回答：

1. 它解决哪个真实用户目标？
2. 属于当前哪个阶段？
3. 主模块和事实来源是什么？
4. 能否通过 Plugin/Task Pack 实现，而不是修改 Harness Core？
5. 是否强化 Evidence、Truth、Reproducibility 或 Recovery？
6. 是否会创建第二套状态、执行器或结果真相？
7. 有什么脱敏 fixture 和真实验收？
8. 它的资源、Token、隐私和维护成本是什么？
9. 如果暂时不做，是否阻塞当前阶段出口？
10. 是否已经取得用户对阶段扩张的确认？

不能回答这些问题的需求，先进入 `LATER` 或 `RESEARCH`，不直接开发。

## 13. 产品与科学质量指标

### 13.1 Truth

- 假成功率。
- Artifact/Job/报告状态一致性。
- 无来源科学结论数量。
- 输入、参数、脚本和产物追溯覆盖率。

### 13.2 Reproducibility

- Replay 成功率。
- 数据库外任务包可验证率。
- 环境/插件/输入漂移识别率。
- 图表独立复现入口覆盖率。

### 13.3 Autonomy

- 真实任务目标完成率。
- 自动修复成功率。
- 无效工具调用和重复循环次数。
- 用户提问数量及其必要性。

### 13.4 Scientific integrity

- 关键设计缺失时的正确阻断率。
- 非显著结果被正确交付而非重复调参的比例。
- Claim 的 Evidence 和 Limitation 覆盖。
- 反证和替代解释的记录完整度。

### 13.5 Durability

- 会话、应用和机器重启恢复率。
- 丢失/损坏文件的正确识别率。
- 项目导出、迁移和重开成功率。

### 13.6 Efficiency

- Token、费用、延迟和缓存命中。
- CPU、内存、磁盘和 GPU 资源使用。
- 首个有效证据时间。
- 单任务人工介入成本。

指标必须按任务、数据规模、Provider、插件和版本记录。不能为了提高自动完成率牺牲科学正确性。

## 14. 产品形态成长

```text
当前：
本地 AI 生物信息分析工作台
  +
Scientific Execution Kernel v1

下一阶段：
Agent-native Scientific Analysis Platform

中期：
Evidence-centered Research Workbench

长期：
Lab Scientific OS
  → Federated Scientific Intelligence OS
  → Continuous Research System
```

对应产品用户范围：

```text
个人学习与分析
  → 生信工程师和研究者
  → 课题组
  → 实验室
  → 研究机构与科学能力生态
```

用户范围扩张必须以产品可靠性和数据治理成熟为前提，不以注册量或插件数量驱动架构。

## 15. 当前阶段行动约束

当前阶段主线是：

> 在已完成并进入 `qualified + maintained` 的 G0 Baseline v1 上永久保持 Conformance，再逐步建设 Result Studio 与后续科学能力。

与愿景相关但当前只记录、不实施的方向：

- Evidence Graph v1。
- 多专业 Agent/Reviewer。
- 实验室协作。
- HPC/云计算联邦。
- 第三方插件生态。
- Continuous Research。

当前阶段的优先决策顺序：

1. `G0-START` 与 `G0-LF0` 已完成，永久 `g0:lf0` 门禁必须保持通过。
2. G0-LF0～LF12 已完成；G0 Baseline v1 已转入永久 maintained。
3. 任何 G0 变更先执行 Promotion + requalification，资格范围不得静默扩张。
4. 从干净 checkpoint 启动 Result Studio，使结果成为可探索、可比较、可撤销、可复现的科研工作对象。
5. 在继续维护 G0 的同时，才选择第二和第三个旗舰科学任务进入 G1。
6. 只有满足第 8.3 节条件后，立项 Evidence Graph v1。

## 16. 长期定位语句

当前对外：

> Petri 是一个本地优先的 AI 生物信息分析工作台，帮助用户把模糊的科学需求转化为可执行、可验证、可复现的分析结果。

下一阶段：

> Petri 是一个 Agent-native 科学分析平台，能够持续执行、验证、修复并交付可复现的生物信息分析任务。

长期愿景：

> Petri 是一个本地优先的 Scientific Intelligence OS，用可信的科学对象、执行证据和长期研究记忆，连接问题、数据、分析、主张、审阅和下一研究。

## 17. 守护原则

未来每次产品扩张都必须守住：

> 立足当前真实用户任务，以科学证据和可复现性为中心，一次只跨越一个经过验收的阶段。

愿景负责指出方向，阶段出口负责控制速度，真实证据负责决定我们是否可以继续前进。
