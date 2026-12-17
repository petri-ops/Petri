# 早期蓝图宏观判断与未完成候选工作节点交接（2026-12-17）

- **文档性质**：`handoff`（advisory · 只读梳理 + 判断建议，不启动工作包、不改任何产品代码、不代签观感）
- **基线**：`70f480773`（`BLUEPRINT-CLEANUP-2026-12-17` 收口后）；串行槽位空；AUDIT-LOG 无未决 🔴/🟢
- **数据来源（现读）**：`docs/scientific-intelligence-os-vision.md`、`docs/g0-living-foundation-plan.md`、`acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md`、`docs/remaining-work-plan-2026-11-23.md`、`docs/petri-master-charter.md`、`docs/DOC-REGISTRY.json`、`docs/ui-productization-audit.md`、`acceptance/block-332/ui-ledger-triage.json`、`acceptance/upgrade-2026-12-14/`、`docs/host-remaining-design-map-2026-12-17.md`、`docs/architecture/petri-architecture-overview-2026-12-17.md`
- **复算命令**：`npm run state` · `npm run docs:status` · `npm run docs:check` · `npm run ui:audit:check`

---

## 一、早期蓝图回顾（G0 / G1 / G2 / G3 阶段阶梯）

Petri 的阶段阶梯定义在 `docs/scientific-intelligence-os-vision.md` §10（2026-11-25 已对齐通用 agent 口径，原科研 OS 表述留痕于 `acceptance/item39-phase-alignment/LEGACY-G1-G6-VISION.md`）：

```text
G6  Continuous Agent Improvement   （north-star）
G5  Agent Ecosystem & Distribution （RESEARCH）
G4  Federated & Extensible Agent   （RESEARCH）
G3  Trusted Local Autonomy         （LATER；可观测/恢复属 G1 期并行轨）
G2  Agent × Domain Pack Composition（NEXT）
G1  General Agent Core Qualification（NOW；六序按令推进）
G0  Living Agent Foundation        （qualified + maintained，永久）
```

### 各阶段现状与宏观判断

| 阶段 | 原计划口径 | 2026-12-17 实际状态 | 判断 |
| --- | --- | --- | --- |
| **G0** Living Agent Foundation | 永久可信基础层（G0-LF0–12 + 永久门禁） | `qualified + maintained`；G0-LF 永久不归档；Result Studio 已退役（BLOCK-522） | **保留（永久）**，仅修正文旧表述（本轮已改 §28） |
| **G1** 内核资格（六序） | 序列 1 功能面 → 2 裁决表 → 3 SUS 投放 → 4 RS 重资格 → 5 签名/公证 → 6 打包六格+发布流水 | 序列 1/2 基本消费（多项不做/deferred）；序列 4 **已退役销号**（RS 产品面物理删除）；序列 5 **可选非硬门**（等证书）；序列 3 SUS 待 owner 选渠道；序列 6 真机项待排；UPG 14 包、内核/Host SDK 7 仓 19 包、打包 0.0.7 重建+smoke、UI-767 打包验收均已收口 | **大幅过时需收敛**：六序原文不再作“产品阶段”权威指针，仅剩 3 项外部/真机项需并回待办 |
| **G2** 内核 × 领域包组合 | 领域包按需安装/可审计放大；内核零领域特化；Evidence Graph v1 | Pack SDK 稳定协议 + 3 标杆领域包（bio/cad3d/svcdoc）已由 UPG-P2-01/02 交付；7 仓 19 包完成抽离；**Evidence Graph v1 未建**；纯插件端到端未做正式 G2 验收 | **部分前置已提前完成，阶段本身未启动**（NEXT，待 G1 出口 + owner 裁决） |
| **G3** 本地自治 | 多 Agent 协作/控制面扩张/异常升级 | 可观测/告警/恢复（BLOCK-520、harness 队列、外部监督器）已作为 G1 并行轨消费；外部监督器 L3 进程级 kill **已终裁撤销**；多 Agent 协作/控制面扩张未做 | **保留为 LATER**；原 G1 并行轨已消费，不再单列 |
| **G4** 联邦扩展 | 跨设备执行位置选择/第三方包治理 | 联邦委托/数据桥能力已有（CP-16/19）；跨设备同步 G1+ 出籍；C-50 跨机调度等场景；C-EXT-2 远程市场 deferred | **保留为 RESEARCH**，不列近期待办 |
| **G5** 生态分发 | 公共标准/开发者工具/市场/签名分发 | Pack SDK/认证/发布摘要已落（UPG-P2-01）；商店面已退役（BLOCK-158）；发布/签名归 G1 外部项；远程市场 deferred | **保留为 RESEARCH**；发布就绪归 G1 项，不另立 |
| **G6** 持续自进化 | 证据驱动自进化闭环 | 自进化运行时（双端口切换、信任链、Learning loop、opt-in 采集）已落本地受控机制（SELF-EVOLVE-RUNTIME / RUNTIME-KIT）；仍是本地受控机制，非长期陪伴闭环 | **保留为 north-star**；已有落点不再重开 |

**宏观结论**：G0 是唯一永久层；G1 六序原文已大半过时（序列 4 销号、序列 5 可选、序列 2 多数不做），应把仍有效的 3 项并回 `remaining-work-plan`；G2 前置（Pack SDK/标杆包/7 仓抽离）被 UPG 与 MAIN-REPO-EXTRACT 提前消费，但 Evidence Graph v1 与正式 G2 验收未启动；G3–G6 仍处 LATER/RESEARCH/north-star，不进入近期待办。

---

## 二、蓝图清单宏观判断（过时 / 清理 / 合并 / 保留）

### 已在本轮（BLUEPRINT-CLEANUP-2026-12-17）处理

| 蓝图 | 现状态 | 判断 |
| --- | --- | --- |
| NEXT-WORK-BLUEPRINT-2026-11-16 | archived（docs/archive/blueprints/） | 已过时（W1–W11 全收口）→ 已归档 |
| NEXT-PHASE-E2E-PLAN-2026-11-17 | archived | 已过时（A/B 项全消费）→ 已归档 |
| NEXT-PHASE-W10-HANDOFF-2026-12-08 | archived | 已过时（W10 已收口）→ 已归档 |
| REPAIR-ROADMAP-2026-12-07 | completed | 已收官（W1–W11）→ 保留路径作记录 |
| PRODUCT-UPGRADE-PLAN-2026-12-14 | completed | 已收官（14/14 包）→ 保留路径；遗留观察项转出 |
| AGENT-KERNEL-SDK-PLAN-2026-12-15 | completed | 已收官（S/H 全收口 + 7 仓 19 包）；仅 G-04 对外发布待 owner |
| QODER-ESSENCE-ABSORPTION | completed | Q-MATRIX ✅95/⛔7=102 全落点 |
| HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15 | reference | 仅 SEC-1 hold / PROTO-2 wait_feedback 未启动 |

### 仍需处理（建议下一轮治理/合并）

| 文档 | 现状态 | 建议 | 理由 |
| --- | --- | --- | --- |
| `acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md`（G1 六序） | 规划材料（acceptance 内） | **合并收敛**：把仍有效的 3 项（SUS 渠道、签名/公证可选、打包六格+发布流水真机）写入 `remaining-work-plan`；本文标注历史材料，charter/vision 的「产品阶段」指针改指 remaining-work-plan | 序列 4 已销号、序列 5 可选非硬门、序列 2 多数不做；继续作“产品阶段”指针会误导 |
| `docs/scientific-intelligence-os-vision.md` §10 / §11 | active vision | **口径修订**（一次小包）：G1 状态改「外部动作与发布就绪待发令」；G2 注明 Pack SDK/标杆包已提前落地；G3 注明 G1 并行轨已消费、L3 撤销；G5 注明 Pack SDK 已落 + 商店面退役 | 正文仍写 RS 重资格出口、G1 六序原文，与 12-04 改判/当前现状漂移 |
| `docs/pending-work-backlog.md` | roadmap·active（头部已自降级历史快照） | **降级**：status active → reference（或归档候选） | 保留 active 易被误读为当前队列 |
| `docs/stage-3-4-execution-runlist.md` | living-plan·completed | 可选归档（`docs/archive/`） | 13 包已全收口，纯历史执行表 |
| `docs/g0-result-studio-plan.md` / `g0-rs-ux1h-async-tool-surface.md` / `g0-rs0-result-studio-audit.md` | completed / reference | 保持现状或加一句「RS 已退役（BLOCK-522）」注记 | 避免被当作 RS 重资格依据 |
| `docs/petri-master-charter.md` | reference | 本轮已更新执行面；后续随 vision 修订同步一处「产品阶段」指针 | 保持导航图与真源一致 |

### 保留不动

- `docs/g0-living-foundation-plan.md`（G0-LF，永久 maintained）
- `docs/remaining-work-plan-2026-11-23.md`（常驻剩余项登记，本轮已刷新）
- `docs/petri-master-charter.md`（reference 顶层导航）
- `docs/agent-competitiveness-program.md`（completed 历史标尺）、`docs/g0-agent-maturity-blueprint.md`（reference 历史蓝图）
- `docs/host-remaining-design-map-2026-12-17.md`、`docs/architecture/petri-architecture-overview-2026-12-17.md`（reference 现状基线）
- `docs/pending-work-backlog.md`（若暂不降级，至少保持历史快照声明）

---

## 三、未完成候选工作节点（按主题分组 · 优先级 · 依赖）

> 优先级：**P1** 近期可做（本地可闭环/高价值，S–M）；**P2** 中期或需 owner 裁决/外部条件；**P3** 远期/观察/维持登记。所有项均为 advice，开工需发令。

### A. 发布与对外动作（G1 外部项）

| # | 节点 | 优先级 | 依赖 | 说明 |
| --- | --- | --- | --- | --- |
| A1 | v0.0.7 发布就绪本地冻结（变更说明 + 未签名/未公证声明 + 候选清单校验） | **P1** | 无（本地可做） | 打包态 0.0.7 已验证；不对外上传/不打 tag |
| A2 | 发布：打 tag / 上传 Release / 对外分发 | **P1** | A1 + owner 发令 | 对外动作，逐项发令；签名可选非硬门 |
| A3 | 代码签名/公证（Win EV / macOS notarize） | P2 | 证书到位（外部）+ owner | G1 序列 5，可选非硬门；到位前不翻 supported |
| A4 | 7 独立仓远端建仓 / npm 发布（G-04） | P2 | 各仓 check 绿 + owner 发令 | 7 仓均 private、无远端 |
| A5 | SEC-1 公网证书替换内部 CA | P2 | 域名/证书（外部）+ owner | 当前保持内部 CA、不做云上变更 |
| A6 | SUS 真人样本投放（G1 序列 3） | P2 | owner 选渠道/样本量/回收方式 | 问卷已备（12 人/最低 8）；只出方案不投放 |
| A7 | C-26/C-27 judge 真实 Provider 预算实验 | P3 | owner 批预算 | 前裁决 deferred；进 G1 后可重提 |

### B. 产品体验与观感（UI 台账）

| # | 节点 | 优先级 | 依赖 | 说明 |
| --- | --- | --- | --- | --- |
| B1 | 观感挂账清偿（triage：blocked 15 / live-missing 6 / debt 21；观察批保留 12 条：UI-697/699/726/734/740/741/742/746/757/758/760/761 中未翻者） | **P1** | owner 偏好标准或逐条裁决 | 零代签；走偏好预审闭环 |
| B2 | 主路径入口收敛（UPG-P0-05：4 入口 ownerDecision=pending） | P2 | owner 裁决 | 不改导航/不翻既有裁决 |
| B3 | UI 实机缺腿组（UI-693/663/595/593/475/482/522 等） | P2 | 9223 实机/隧道环境 | 代码完成缺实机走查 |
| B4 | UI-650 3D 文生入口真实 provider、UI-468 隧道 probe | P3 | 外部 provider/隧道 | 条件到位再做 |
| B5 | 真实 G0 qualified 视觉证据（5PNG/4 唯一态诚实红） | P3 | owner 处置 | 已裁决维持不补拍不伪造 |

### C. 工程遗留与治理观察项（UPG / W10 遗留）

| # | 节点 | 优先级 | 依赖 | 说明 |
| --- | --- | --- | --- | --- |
| C1 | 18 项未跟踪 WIP 处置（入库/外置/清理 3 件事） | **P1** | owner 裁决（S） | 清单 `acceptance/upgrade-2026-12-14/UPG-P0-03-UNTRACKED-WIP.md`；保护清单 7 项禁动 |
| C2 | 工具契约 2 条删除候选（`generate_methods` / `verify_state`） | P2 | owner 裁决 | ownerDecision=pending，不代删 |
| C3 | 工具按需加载扩展 | P2 | owner 裁决 | 124 工具全量下发，按需加载待裁 |
| C4 | docs-touch 30 天占比 <30%（基线 70.38%） | P2 | 治理自动化（ledger:write 继续推进） | 未达目标，观察项 |
| C5 | 17 个大版本依赖升级评估 | P3 | owner 裁决 | 只读评估在库（60 行），不擅自升级 |
| C6 | W10-02 accessMode 维度（预留未启用） | P3 | 需架构裁决 | 现为 policy 拒绝制（BLOCK-31） |
| C7 | 7 仓 pin/版本治理持续 | P2（常驻） | 各仓 check + pin gate | 每次改动跑 7 条 pin gate |

### D. 架构与工程化（按需，不发散）

| # | 节点 | 优先级 | 依赖 | 说明 |
| --- | --- | --- | --- | --- |
| D1 | 主仓重构候选（design-map 判据触发） | P3 | 触发信号（同类叠层 ≥2 次/第二变体/绕过抽象） | 无固定项；不主动扩范围 |
| D2 | shim/binder 退场期限（2027-06-30 / v2.0） | P3 | 时间/版本节点 | 保留 24 host binder + 3 H2 适配 + 1 H5 退役 client |
| D3 | 旧蓝图清理二批（vision §10 口径修订 + G1 六序合并 + backlog 降级 + stage34/RS 旧计划归档） | **P2** | 本交接文档判断 + owner 发令 | 纯文档治理，S |

### E. 阶段推进（G2+，进入需 owner 裁决）

| # | 节点 | 优先级 | 依赖 | 说明 |
| --- | --- | --- | --- | --- |
| E1 | G2 领域包组合正式验收（纯插件端到端 + 内核零领域特化 + 领域包升降不影响内核证据） | P2 | G1 出口 + owner 裁进入 G2 | Pack SDK + 3 标杆包已铺（UPG-P2-01/02） |
| E2 | Evidence Graph v1（Question/Claim/Evidence/Limitation 内核对象） | P2 | E1 / owner 裁 | 人设「证据自证」内核落点，未建 |
| E3 | G3 本地自治（多 Agent 协作/控制面扩张） | P3 | G2 长期验证 + owner 裁；外部监督器控制动作 pending_user_ruling | L3 已撤销 |
| E4 | G4 联邦扩展（C-50 跨机调度等场景、第三方包治理） | P3 | 场景裁决 | 跨设备同步已 G1+ 出籍 |
| E5 | G5 生态分发（远程市场 C-EXT-2 deferred、D-03 Windows 签名） | P3 | 外部条件 + owner | 与 A2/A3 联动 |
| E6 | G6 持续自进化（长期闭环） | P3（north-star） | G5 长期验证 | 本地自进化运行时已有落点 |

### F. 明确不做 / 维持登记（不列入待办）

D-04 i18n（不做）、C-50 跨机调度（等场景）、Qoder 全量语法 / DAG 可视化编辑 / worker_threads 隔离 / C-40 浏览器传输层（暂不做）、C-01/C-12/C-15（观察态）、C-EXT-2（deferred）、L3 进程级 kill/restart（终裁撤销）、hooks 产品化 / i18n 资源层（⛔ 门未解锁）。

---

## 四、依赖关系图（简）

```text
A1 发布就绪本地冻结 ──▶ A2 发布/tag/Release（对外，需发令）
A3 签名/公证（外部证书，可选非硬门）──▶ A2 可选增强 / D-03
A6 SUS 投放（owner 选渠道）
C1 18 项 WIP 处置（owner 裁决，独立）
B1 观感挂账（owner 偏好标准/逐条裁决，独立）
D3 旧蓝图二批清理（vision §10 + G1 六序合并 + backlog 降级）──▶ 与 E1 进入判断配套
E1 G2 领域包组合（G1 出口 + owner 裁）──▶ E2 Evidence Graph v1 ──▶ E3 G3 自治 ──▶ E4 G4 联邦 ──▶ E5 G5 生态 ──▶ E6 G6 自进化
A4 7 仓对外发布 ──▶（依赖各仓 check 绿 + owner 发令）
A5 SEC-1 ──▶（依赖域名/证书 + owner）
```

## 五、建议的下一步（供 owner 裁决）

1. **A1 发布就绪本地冻结**（P1，S，无依赖）：v0.0.7 打包已验证，先本地把变更说明 + 未签名/未公证声明 + 候选清单冻结，对外动作留待发令。
2. **D3 旧蓝图二批清理 + vision §10 口径修订**（P2，S，纯文档）：把 G1 六序剩余 3 项并回 `remaining-work-plan`，vision/charter 指针改指 remaining-work-plan，`pending-work-backlog` 降级 reference，stage-34/RS 旧计划加注记或归档。
3. **C1 18 项未跟踪 WIP 处置**（P1，S，owner 三句话裁决：是否入库 / 是否外置 / 是否清理）。
4. **B1 观感挂账清偿**（P1，需偏好标准或逐条裁决）：观察批保留 12 条优先。
5. **E1/E2 G2 领域包组合 + Evidence Graph v1**（P2，进入需 owner 裁决）：Pack SDK 与 3 标杆包已铺，是 G2 自然下一步。

G0 永久 maintained · G1 进行中（六序按令推进）。

---

## 六、执行裁决附录（2026-12-18 · DECISIONS-EXECUTION-2026-12-18）

本交接文档提出的全部裁决已一次性裁定，无需再确认；逐项结论与处置见 `docs/decisions-execution-plan-2026-12-18.md` §1（29 项）与 `docs/remaining-work-plan-2026-11-23.md`「2026-12-18 裁决台账」：

- **执行**：A1 v0.0.7 本地发布候选冻结（`docs/releases/v0.0.7.md` 新增冻结段；不打 tag/不上传/不对外）；D3 旧蓝图二批清理（vision §10/§11 口径修订、G1 六序剩余 3 项并入 remaining-work-plan、pending-work-backlog 降级 reference、stage-34/RS 旧计划注记、charter 指针同步）。
- **不做并销号（外部/条件项）**：SUS 投放、签名/公证、真机六格、SEC-1 公网证书、隧道/provider 补腿、7 仓远端/npm 发布、对外发布/tag/Release；按 knownLimits 如实登记。
- **不做并销号（工程/产品遗留）**：18 项 WIP（清单现读已失效）、工具契约 2 条删除候选、工具按需加载、docs-touch 达标宣称、依赖升级、accessMode 维度、主路径 4 入口收敛、G2/G3/E 组阶段推进；维持现状或既有裁决，不重开。
- **红线**：不伪造证据、不代签观感、不翻 `supported` 字段；日后外部条件到位或 owner 改判，按治理重新立项。

G0 永久 maintained · G1 进行中（六序按令推进）。
