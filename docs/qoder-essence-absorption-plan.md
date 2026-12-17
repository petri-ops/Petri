---
capability: qoder-essence-absorption
goal: 以 Qoder 0.4.8 反编译产物为对照样本，只汲取 agent 内核与桌面 UI/UX 的行为合同与体验精华，不做形态复刻；用 Q-MATRIX 地毯式对照确认更新点，按 Q0–Q9 多波次落地，把 Petri 的存量机制变成用户可感、可审计、可恢复的一流体验。
acceptance:
  - 方向级验收 = 各波以独立工作包立项后按其 plan 验收为准；本文件只承载对照矩阵、波次判据与排序，不承载运行时证据
  - 总纲达成判据 = Q-MATRIX 中全部 🟡/🔴 行在收口波次后有明确落点（✅ 实现并有证据，或经用户显式裁决 ⛔），且「已有且不弱」清单无一被重复实现
  - 每波出口 = 定向测试 + 前端测试 + dev-verify 实机 flow + UI 台账条目 + 截图/断言证据；无实机证据不得标 verified
  - 插件架构 = B（§2.5）；联网检索/抓取 = Q2b（DeepSeek Search/Fetch 首 provider，默认关）；电脑控制 = Q9 启用项；三者独立立项验收，本文件不承载运行时证据。
reopen: 波次启动逐波用户发令（单工作包串行不变）；Q-MATRIX 重估 = Qoder 对标样本换代 / 用户对标尺改判 / G1+ 阶段启动；DeepSeek Search/Fetch 价格/限流/字段变更需复核；插件 host API 版本变更需重估；hooks 与 i18n 仍按 stage-3-4 runlist 的 ⛔ 门处理，除非用户显式解锁
status: completed
---

# Qoder 0.4.8 精华汲取总纲（QODER-ESSENCE-ABSORPTION）

> 立项溯源（用户裁决，2026-10-20）：「能做的当然都要做，做个巨无霸计划，地毯式对比确认更新的点。并建立多波次详细升级计划，记住不是要复刻形式，是要汲取精华完善内容和优化使用体验。」
>
> 对标样本：`D:\1.WorkDir\reverse\qoder-0.4.8\`（Qoder 0.4.8 CN，win32-x64，Electron 43.1.1；已有 `REPORT.md` / `sections/01–43` / `data/` / `src/` 反编译树）。
>
> 职责分工：本文件 = Qoder 对标增量清单、Q-MATRIX、波次判据与排序的 canonical；**方向母纲**是 [`agent-competitiveness-program.md`](./agent-competitiveness-program.md)（ZCode/Codex 行业标尺）。本文件不重开母纲已完成的 CP-1–CP-22，只登记 Qoder 样本暴露出的**新增或更细**的体验点。排队序唯一登记在 [`pending-work-backlog.md`](./pending-work-backlog.md)；波次发令时才入队列。
>
> 阶段纪律：G0 开发期常态 · 不外推 packaged/Provider/GA。hooks 产品化与 i18n 资源层仍按 [`stage-3-4-execution-runlist.md`](./stage-3-4-execution-runlist.md) §「不在本表范围」的 ⛔ 门处理；Worktree 仍按 `G0-RS-WT0 deferred`，本计划不重启。

## 0. 先回答：上一轮分析全面吗？

上一轮回答覆盖了 **agent 内核**（工具/权限/子代理/提示词/编排/MCP/崩溃/端点），结论仍成立；但**前端 UI/UX 只给了总表，没有做面到面的行为对照**。本轮补全：

1. **Qoder 侧**：把 `sections/24–29` 的渲染层结构与 `data/ui-i18n-zh.tsv`、`data/ui-feature-index.tsv`、`data/feature-to-handler.tsv` 交叉，再下钻反编译模块，拿到审批卡、计划卡、会话时间线、composer、团队、工作区标签、产物预览、外壳可靠性的**交互合同**（字段/状态机/文案/失败分支）。
2. **Petri 侧**：把 `docs/ui-productization-audit.md` 的 372 条 UI 台账与 `frontend/src` 实际组件逐面核对，区分「已有且不弱 / 部分可增强 / 真缺 / 阶段禁区」。
3. **输出**：本文件的 Q-MATRIX（102 个对照点）+ Q0–Q9 十波计划（含 Q2b 联网检索、Q4b 工作流与 Q-DOMAIN 垂直去核化三个子波）。任何一条 🟡/🔴 都有波次归属；任何一条 ✅ 都写明「不要重建」的理由。

## 1. 证据与方法

### 1.1 Qoder 侧证据

| 证据面 | 用途 | 位置 |
| --- | --- | --- |
| 渲染层结构 | surface 分发、preload 面、UI→channel→handler 四段链 | `sections/24-renderer-surfaces.md`、`sections/25-ui-to-channel-chain.md`、`sections/28-feature-to-handler-index.md` |
| UI 功能面 | 主包切开、中文文案全表、功能→模块索引 | `sections/26-ui-feature-surface.md`、`data/ui-i18n-zh.tsv`、`data/ui-feature-index.tsv` |
| 审批卡 | 变体/意图解释/命令预览/允许范围/失败分支 | `src/renderer/renderer__CMOdY8kL/permission/01871_PermissionCard.js`、`.../DIR8HOYO/permission/02934_mB.js` |
| 会话/团队/速记 | 团队 roster、后台子代理、后台进程、侧边任务、目标、composer、划词、速记、工作区标签、产物预览 | `src/renderer/renderer__DIR8HOYO/agent/02937_u21.js` |
| 时间线/轨迹 | 活动卡类型、执行轨迹筛选、工具输入/过程/响应、recorded-only 诚实 | `src/renderer/renderer__DIR8HOYO/permission/02938_h21.js` |
| Composer | 上下文标签、权限档、模型档、附件、建议、语音、发送 | `src/renderer/renderer__DIR8HOYO/permission/02936_d21.js` |
| 外壳可靠性 | 通知/启动/崩溃同意/渲染错误/更新/退出/托盘/深链 | `src/renderer/renderer__DIR8HOYO/permission/02930_r21.js` |
| Workflow/StructuredOutput | 脚本编排 API、schema 输出、journal/resume | `data/pretty/qoder-worker-runtime.deob.pretty.js:83340`、`:126496`、`:127224` |
| updatedInput | 审批可改写输入 + 审计事件 | `data/pretty/qoder-worker-runtime.deob.pretty.js:92559`、`:11549` |
| Hooks / MCP | 事件枚举、exec-form、per-server trust、OAuth | `sections/11-agent-and-mcp-internals.md` §3/§5、pretty `:83304` |

### 1.2 Petri 侧证据

- UI 台账：`docs/ui-productization-audit.md`（372 条，最近 UI-528）。
- 会话：`frontend/src/components/copilot/SimpleChat.tsx`、`ConversationTimeline.tsx`、`ToolActivityList.tsx`、`ToolActivityDock.tsx`、`ContextBudgetBar.tsx`、`RunStatsBar.tsx`、`LlmTranscriptViewer.tsx`、`CommandPalette.tsx`。
- 审批/计划：`SimpleChat/GuardAckCard.tsx`、`SimpleChat/PlanApprovalCard.tsx`、`agent-tool-policy.js`。
- 多智能体：`AgentRunPanel.tsx`、`OrchestrationGraph.tsx`、`spawn-agent-tools.js`、`subagent-profile.js`。
- 工作区/成果：`WorkingTreeReview/`、`BottomTerminal.tsx`、`BrowserPanel.tsx`、`ResultArtifactShell.tsx`、`viewerRegistry.ts`、`conversationChangesStore.ts`。
- 设置/记忆：`DesktopSettingsPanel/`、`MemoryPanel`、`AgentRulesPanel`、`KeymapPanel`、`ReasoningDefaultsPanel`。
- 自动化占位：`ScheduledWorkspacePanel.tsx`（「定时分析…即将推出」）。
- 母纲：`docs/agent-competitiveness-program.md`（CP-1–CP-22）。

### 1.3 边界与方法

- 只读分析，不执行 Qoder 代码、不实例化其 wasm、不发网络请求。
- **只借行为合同与结构形状，不搬代码/资产**；Qoder `out/` 自研代码、内联 wasm、SecurityGuardSDK、第三方 SDK 均无再分发授权。
- 视觉一律走 Petri 设计 token（`$petri-css-theme` / 设计宪章 BLOCK-167），不复制 Qoder 皮肤。
- 所有新依赖默认「不加」；确需（如 PPTX/DOCX 渲染）先过 `references/DEPENDENCY-CHECKLIST.md` 并取得用户裁决。

## 2. 三条横切线（先立规矩）

1. **借魂不借形**：只吸收「状态可见、来源可追、动作可达、风险可逆、成本可控、局部可审计」这些体验法则；不复制 Qoder 的 VS Code 式皮肤、云侧账号/额度/数据政策、宠物/语音浮层。
2. **存量优先**：Petri 已有且更深的 18 个面（见 §3）一律不重建；只做接线、投影、文案与状态补齐。
3. **单工作包串行**：Q0–Q9 逐波发令；同一时间只有一个 active BLOCK。波内允许并行子任务，但文件面必须隔离。

### 2.5 插件架构与联网/电脑控制口径（2026-10-20 用户裁决增补）

**插件化口径 = B：边缘插件化、内核不插件化**（用户 2026-10-20「按照推荐的来」）。不是 dsh 式「一切皆插件」。

- **不可插件化的内核**：agent loop、审批/策略、事件账本、数据/产物真值、上下文预算、模型网关/凭据、IPC 安全边界。
- **提供 host API、只允许贡献的宿主面**：统一 tab、`@` 菜单、命令、MCP/扩展治理、viewer host、agent role host、定时任务 host。
- **可插件化**：分析插件、skills、MCP server、连接器、viewer、UI 视图、agent 角色、定时任务类型。
- **结果面（Result Studio）**：它是**生信专属产品面**，不是通用文件浏览器；B 口径下由 pack 提供 `resultSurfaces`（viewers/compare/annotations/methods/export），核心只保留 artifact/truth/evidence/repository host 与 tab/viewer 宿主；pack 缺失时不伪装通用结果页。
- **5 条默认**：①UI 插件走 iframe sandbox + 窄桥（复用 Gen UI）；②后端插件走外部进程/MCP/runtime，内核 in-process；③统一 manifest（id/version/kind/permissions/contributes）+ host API semver + capability negotiation，未知能力 fail-closed；④复用 pack 权限词表 + MCP 信任位 + `permission.resolved` 审计；⑤G0 只做本地 pack/sideload，不做 marketplace/云。
- **落地位置**：Q0.5 ADR（§6-Q0.5）；Q2 连接器/上下文源、Q4 agent role 贡献、Q5 统一 tab 作为 view plugin host、Q6 viewer/批注贡献、Q8 manifest/权限/生命周期/深链安全。
- **Qoder 自身的证据**：核心工具宇宙 41 枚（含 `WebSearch`/`WebFetch`/`ImageSearch`）+ 浏览器连接器 + **插件化** `qoder-computer-use`（随包离线插件 + `qoder.computer-control` 技能 + 原生 addon + 插件宿主）。它不是「一切皆插件」，正好支持 B。

**联网检索与电脑控制现状（2026-10-20 实码核查）**：

| 能力 | Petri 现状 | 结论 |
| --- | --- | --- |
| 公网搜索 | 无 `web_search`；`query/read_page/search` 是项目资源/内容插件教程/项目记忆；`knowledge_search` 是本地知识库 | **缺一等工具**；`tool-router.js` 的 browser 域描述「网页浏览/搜索」与实际工具面不符（claim drift，待修）→ **BLOCK-247 已补 `web_search`（独立 `web` 域），claim drift 仍在（见 L1 行）** |
| 网页抓取 | 无 `web_fetch`；`defuddle` 技能 + CLI 可把单个 URL 提取成 markdown（本机已装），但不是搜索、无来源/引用/权限统一面 | **有 skill 级近似，缺一等工具** → **BLOCK-247 已补 `web_fetch`（唯一出网口 + 来源/成本可核）** |
| 电脑控制 | 8 个 `computer_*` 工具 + macOS/Windows sidecar 源码 + block48/63 测试；但 `sidecars/*/bin/` 未构建，当前调用报 `sidecar_not_built` | **实现面在库，本机未就绪**；Q9 启用 |
| 浏览器 | `BrowserPanel` 是 UI；Agent 无网页操作工具 | **UI-only**；浏览器连接器属 Q9/后续 |

**DeepSeek Search/Fetch 作为首个联网 provider**：见 Q2b。它是用户自配的可选外部 provider（默认关、出站审计、成本可见），不是 Petri 云服务；不违反 §10「不做云侧」。

### 2.6 外部接口边界（Qoder 专属接口一律不复刻）

**规则：只借行为合同，不借接口/账号/SDK；能本地实现就本地，不能本地实现就用用户自配的第三方 provider（默认关、可审计）；Qoder 专属外部接口一律不复刻。**

| Qoder 专属外部面 | 用在哪 | 我们的处置 |
| --- | --- | --- |
| `/api/v1/webSearch/unifiedSearch`、`/oneSearch`、`/algo/api/v1/webSearch/oneSearch`、`/algo/api/v2/service/pro/imageSearch` | Qoder WebSearch / ImageSearch | **不复刻**；Q2b 用 DeepSeek/本地 SearXNG/MCP 的 provider 抽象，默认关 |
| `/sdk/browser-use/v1`、`@qoder-space/browser-use`、browser-connector native messaging | Qoder 浏览器连接器 | **不复刻 Qoder SDK/端点**；L3 只保留行为合同，Petri 自建连接器或复用 `BrowserPanel`，未定前 deferred |
| Qoder 云模型路由 / 账号 / 额度 / 13 个 model purpose | Qoder 模型层 | **不复刻**；Petri 用自己的 model gateway 与用户凭据 |
| Qoder cloud auth / PAT / Lark / collaboration | 审批变体 / OAuth | **不复刻**；A7 只借审批卡形态，Q8 OAuth 走目标 MCP server 自己的授权端点 |
| Qoder marketplace / 扩展注册 / cloud collaboration / QMind / Sites / cloud-automation | Qoder 云服务 | **不复刻**；Petri 只做本地 pack/skills/MCP 与自有联邦 |
| Qoder update / signing / UMID / SecurityGuard / fast-update | Qoder 发行与安全基础设施 | **G1+ 且不复刻**；本计划不涉及 |
| ImageGen / VideoGen / VideoGenRetrieve | Qoder 生成式媒体 | **L7 ⛔**；不做云端生成媒体 |

**允许的外部面（不是 Qoder 专属）**：DeepSeek Search/Fetch（Q2b，用户自配 key、默认关）、第三方 MCP server（Q8，用户信任位/默认拒绝/审计）、现有模型 provider（用户自配）。这些是 Petri 自己选择的 provider，不是 Qoder 端点。

## 3. Petri 已有且不弱（不要重建清单）

> 这些面在 Petri 已有实现或台账 verified；Qoder 只作对照，不立项。任何波次若触碰它们，只允许 additive 接线，不允许换一套。

| # | 面 | Petri 证据 | 与 Qoder 的关系 |
| --- | --- | --- | --- |
| 1 | 工作区审阅/历史/blame/stash/提交 | `WorkingTreeReview/`、UI-204–UI-249 | Petri 更深；不借 Qoder 的 per-turn patch 形态 |
| 2 | 上下文水位/预算环/运行计量 | `ContextBudgetBar.tsx`、`RunStatsBar.tsx`、UI-523 | Petri 更深；不重做 |
| 3 | 记忆事实/替代链/审计 | `MemoryPanel`、UI-510、BLOCK-182 | Petri 更深；不借 Qoder 的云同步记忆 |
| 4 | 设置搜索/分区/导出/导入/重置 | UI-514–UI-518、BLOCK-200/201 | Petri 更深；不重做 |
| 5 | 键位单源/推理档位 | UI-514/515、BLOCK-200 | Petri 更深；不重做 |
| 6 | 编排 DAG | `OrchestrationGraph.tsx`、UI-501 | Petri 已有；Qoder 的 team roster 是另一种面，见 Q4 |
| 7 | 审批风险片段 + 两步武装 + requestId | `GuardAckCard.tsx`、UI-509 | Petri 独有；Q1 只补「意图解释/范围选项/可改写参数」，不替换武装语义 |
| 8 | 队列/steer/插队/编辑/排序 | BLOCK-178、UI-508 | Petri 已对齐或更深；不重做 |
| 9 | 侧边任务/侧聊/悬浮卡 | `SideChatDock.tsx`、UI-448 | Petri 独有；不借 Qoder 的 side chat 形态 |
| 10 | 命令面板 | `CommandPalette.tsx`、UI-528 | Petri 已对齐；只可在 Q2 增加上下文命令 |
| 11 | 文件多 tab/拖拽排序/关闭菜单 | UI-451 | Petri 已对齐；Q5 只做「统一工作面」抽象，不重做文件 tab |
| 12 | 终端多 tab/上限 | `BottomTerminal.tsx`、UI-363 | Petri 已对齐；Q5 只评估分屏 |
| 13 | 内置浏览器 | `BrowserPanel.tsx` | Petri 已有；不重做 |
| 14 | 扩展中心/技能货架/依赖徽章 | UI-480/506/507/527 | Petri 已对齐或更深；Q8 只补 MCP 治理与自进化建议 |
| 15 | 结果产物/血缘/查看器/分屏/选择总线 | Result Studio、UI-460/463/464/465 | Petri 独有且**生信专属**；Q-DOMAIN P2b 把 resultSurface 下沉 pack，核心只留 artifact/truth/evidence host；Q6 只补「批注→加入任务」；**不得通用化** |
| 16 | 知识空间/检索/引用 | KnowledgeSpacePanel、BLOCK-160 | Petri 独有；不借 Qoder 的 knowledge center 形态 |
| 17 | SSH/联邦/投影 | UI-468/471/482/512 | Petri 独有；不借 Qoder 的云协作 |
| 18 | 主题/字号/动效/设计 token | UI-488/489/525、BLOCK-167 | Petri 更深；不复制 Qoder 视觉 |

## 4. Qoder 的十条体验精华（不是十个功能）

1. **每个异步面都有状态机**：`queued / preparing / thinking / usingTool / waitingConfirmation / background / stopping / completed / failed / stopped`（`agentRunStage`），并且状态文案、颜色、可执行动作同源。
2. **每个输出都有来源**：文件改动区分「当前工作区版本」与「工具记录内容」（`generatedFiles`），计划有 `pending/approved/accepted` 与 `edited/notEdited`，回复有「由 AI 生成」披露。
3. **每个选择都有动作**：划词即可复制/加入任务/侧聊提问/加入速记/批注（`selectionActions`、`selectionAnnotations`）。
4. **每个风险动作都有预览、确认、撤销/回退、部分失败诚实**：审批命令可折叠、计划可反馈、编辑重发可回退文件并提示「部分修改未完整记录」。
5. **每笔昂贵操作都是显式 opt-in + 硬预算**：Workflow 需要用户明确说「workflow/ultracode/fan out」；`budget` 是硬上限，花完 `agent()` 直接抛错；有界覆盖必须 `log()` 说明丢了什么。
6. **每个列表都有空/载/错/部分态，且不静默截断**：执行轨迹有 `recordedOnly` 说明、工具输出截断有标记、文件预览有「当前版本未提供渲染」的诚实降级。
7. **渐进披露**：审批卡命令 240px 折叠、计划正文可折叠、工具输入/过程/响应分段、思考默认收起。
8. **上下文装配是一等界面**：一个 `@` 菜单统一文件/技能/插件/连接器/Agent/任务/Issue，标签带来源与限制（附件 20、单指令、引用会话上限）。
9. **多智能体是「团队」不是「日志」**：leader/member、成员会话、整体停止、部分成员未确认的诚实回执、后台子代理暂停/停止/打开工作区。
10. **工作区是稳定标签面**：code/files/browser/changes/spec/terminal/evidence/agent/sidechat/plugin 统一标签，单例/序号/关闭菜单/固定身份；任务与文件不再散落在多个抽屉。

## 5. Q-MATRIX（102 点地毯式对照）

> 状态：✅ 已有且不弱（不重建） · 🟡 部分/可增强 · 🔴 真缺 · ⛔ 阶段禁区/不做。
> 「波次」列 = 建议归属；最终以波次立项时的 plan 为准。每波收口必须回写本表（只改状态与证据，不删行）。

### A. 信任与审批

| # | 体验面 | Qoder 0.4.8 行为（证据） | Petri 现状（证据） | 判定 | 汲取的精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | 通用工具审批卡 | 允许一次/本任务/始终/选项下拉；`allowOnce/allowSession/allowAlways/allowOptions` | GuardAckCard 三变体 + once/task/always 范围（BLOCK-243）；逐工具审批策略 ask 门对所有工具生效（BLOCK-244） | ✅ | 范围选项与审批语义分层 | Q1 |
| A2 | 审批意图解释 | 「解释」按钮、分析中骨架、失败仍可允许/拒绝 | 确定性意图解释已交付（BLOCK-243）；模型/本地模型解释未做 | ✅ | 让用户「看懂再批」 | Q1 | — 【2026-11-23 ✅】QODER-A2 模型解释层（P1纯函数+P2 explain路由+P3按钮，acceptance/a2-approval-explanation/）
| A3 | 命令预览折叠/展开 | 240px 上限、`line-clamp-2`、展开完整内容 | 风险片段高亮 + 长命令折叠（BLOCK-243） | ✅ | 渐进披露 + 风险可见 | Q1 |
| A4 | 审批可改写参数 | `updatedInput` 执行前替换，审计记原始/生效 | updatedInput 重校验 + 一次性参数替换 + 审计（BLOCK-243） | ✅ | 审批从闸门升级为控制面 | Q1 |
| A5 | 重复工具调用检测 | 同参连续 N 次提示可能循环，继续/终止 | 同参连续 N 次（默认 3，env 可调）→ `loop_guard` 审批卡，once/task ack + 指纹放行；read-only 豁免；交互运行由 `repeated_tool_call` 硬停交棒审批层（BLOCK-244） | ✅ | 防死循环的显式确认 | Q1 |
| A6 | 多请求排队计数 | `pendingCount`「还有 N 个权限请求」 | pendingCount + duplicatePending（BLOCK-243） | ✅ | 多审批不淹没 | Q1 |
| A7 | 审批变体 | MCP / PAT / Lark / 目录 / 协作 / sideTask 变体 | MCP trust / dynamic_guard / user_rule / tool-approval / loop / sideTask 变体齐备（BLOCK-243/244）；PAT/Lark/协作按 §2.6 不复刻 | ✅ | 只借审批卡变体形态；Lark/PAT/协作服务不接入（§2.6） | Q8 |
| A8 | 工具允许/拒绝列表 | `agentToolAllow/deny` + 说明（允许不是「一律禁止」） | 逐工具 allow/ask/deny 策略（`tool-approval-policy.json` + 设置→决策原语面板 + 400 diagnostics），放行说明进审批卡解释（BLOCK-244） | ✅ | 把「为什么放行」讲清楚 | Q1 |
| A9 | 审批审计 | `permission.resolved` 记 decision/reason/updated_input/duration | `task_events`、决策面板已有 | ✅ | 不重建；Q1 只补字段 | — |
| A10 | 两步武装 | 无 | `GuardAckCard` 先武装后使用 | ✅ | Petri 独有，不借 | — |

### B. 计划与目标

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | 计划批准三选一 | 开始实现/调整/暂不实施 | `PlanApprovalCard` 批准/清上下文执行/继续计划 | ✅ | Petri 已对齐且更细 | — |
| B2 | 计划反馈回路 | `requestChanges` 输入「告诉 Qoder 计划需要如何调整」 | 批准卡带意见输入，「继续讨论」把意见发回**同一计划**（只要求重排步骤表、不批准执行、不改档位），空意见=只收起卡片（BLOCK-246 P5 + 单测 5+3） | ✅ | 计划不是只读弹窗 | — |
| B3 | 计划版本/状态/复制/下载 | `specArtifact` 版本 tabs、pending/approved/accepted、copy/download | **✅ BLOCK-253**：计划面「当前 + 修订」tabs，修订原因/提议步骤/状态可见，proposed 可批准并刷新步骤表，复制/下载跟随选中版本（实机批准 + REST 步骤替换） | ✅ | 计划作为可追溯产物 | Q5 |
| B4 | 目标模式 | active/completed/paused/blocked/usage/budget + elapsed | **✅** `agent_goals` 持久表 + 状态机（active/paused/completed/blocked，非法迁移拒绝）+ elapsed/completed_at + 看板 goal 卡片（BLOCK-256） | ✅ | 长跑目标的状态机 | BLOCK-256 |
| B5 | 目标用量/预算受限 | `usageLimited/budgetLimited` | **✅** 用量取真实 `ai_usage`（goal 会话 + goal 关联运行会话）；80% usageLimited / 100% budgetLimited；关联 schedule 在预算/非 active 时提交前跳过并记录 `skipped_budget`/`skipped_goal`（不硬熔断运行中 loop）（BLOCK-256） | ✅ | 目标级预算可见 | BLOCK-256 |
| B6 | 目标工具契约 | GetGoal/CreateGoal/UpdateGoal 三件 | **✅** `create_goal`/`get_goal`/`update_goal`（项目隔离；R1/R0；registry 85→88）（BLOCK-256） | ✅ | 目标可查询/可更新 | BLOCK-256 |

### C. 会话与消息

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | 时间线/锚点/滚到最新 | `anchorNav`、`scrollToLatest`、turn fallback | **✅** `MessageRail`（UI-262）用户消息刻度/悬浮预览/滚轮逐条 + 「回到底部」；BLOCK-248 实机断言既有导航仍在（**不重复造**） | ✅ | 长会话快速定位 | BLOCK-248 |
| C2 | 活动卡类型 | 思考/工具/文件改动/命令/压缩/子代理/提问/失败/图像生成 | **✅** 压缩提示（BLOCK-95）、提问卡（BLOCK-244）、失败卡（ErrorBanner）、截断标记均已对账在场；BLOCK-248 补「写工具无 diff 诚实态」；hook 按母纲 ⛔ 不建 | ✅ | 事件类型完整、状态同源 | BLOCK-248 |
| C3 | 执行轨迹视图 | 对话/轨迹切换、9 类筛选、跟随最新、recorded-only | **✅** BLOCK-248 右栏「轨迹」surface（9 chips/跟随最新/失败定位/加载更早/模型 I/O 互链）+ 只读 `GET /api/ai/agent/trajectory`（事件级，与模型 I/O 分开） | ✅ | 事件级可观测 | BLOCK-248 |
| C4 | 消息动作 | 复制 MD/加入任务/从回复建分支/评价/结果统计 | **✅** 动作收进 `messageActions.ts` 注册表；复制/重新生成/创建分支/加入上下文/赞踩齐备（评价落 017 独立表）；**BLOCK-255**：消息动作新增「统计」——逐消息耗时/工具/迭代/字符 + 本轮 model usage 合计（loop 内累加，随 `meta_json.usage` 落库，零迁移；实时 `runUsage` 累加；无 usage 诚实未记录）；run 级统计仍由 Q3 轨迹头部提供 | ✅ | 每条消息可再利用 | BLOCK-255 |
| C5 | 编辑重发 + 文件回退 | 回退本轮文件修改并重发；部分未记录时诚实警告 | 每轮发送前建无副作用 checkpoint（非 git/纯净树如实不建）；编辑时给「回退本轮文件并重发/仅重发/取消」，回退失败如实提示不静默（BLOCK-244） | ✅ | 可逆的对话修正 | Q1 |
| C6 | 队列/steer/插队/打断 | send now/steer/interrupt and run/edit/reorder | BLOCK-178 已对齐 | ✅ | 不重建 | — |
| C7 | 后台子代理面板 | 运行/暂停/停止/打开工作区/阶段性回复 | **✅** 中断/留言/续派 + **迭代边界暂停/恢复**（BLOCK-249；实机 `paused`/`running`） | ✅ | 长任务可暂停 | BLOCK-249 |
| C8 | 后台进程面板 | 日志/停止/命令折叠/失联 | `ToolActivityDock` 已对齐 | ✅ | 不重建 | — |
| C9 | 侧边任务/侧聊 | 独立会话、继承上下文、文件变更 | `SideChatDock` 已对齐 | ✅ | 不重建 | — |
| C10 | 团队活动/关联会话 | leader/member、需要处理、查看执行 | **✅** 团队 roster 带成员会话/最近事件/状态（BLOCK-249 team API + 面板） | ✅ | 团队不是黑盒 | BLOCK-249 |
| C11 | 图片预览 | 缩放/复制/保存/多图/缩放预设 | 缩放（步进 + 50/100/200 预设）/ 保存（download 保留扩展名）/ 多图 N·M + ←→ 与首尾回卷 / 保留 1:1 与 Esc（BLOCK-246 P4 + 单测 6） | ✅ | 补保存/多图导航即可 | — |
| C12 | 划词操作 | 复制/加入任务/侧聊提问/加入速记/批注 | **✅** 文件预览选区 → 动作条：复制 / 加入对话（`selectionQuote` **第一个生产者**）/ 加入速记 / 侧聊提问 / 批注（**BLOCK-254**：`text-selection` + 行号锚点，有路径+行号即解禁，无行号视图禁用并给具体理由） | ✅ | 选中即行动 | BLOCK-254 |
| C13 | 速记板 | 片段/图片/搜索/来源会话/图片批注 | **✅** 旁路表（迁移 016，schema 生成 .sql 逐字节一致）+ `/api/scratchpad`（列表/搜索/新建/删除，上限与清洗单源）+ composer 面板（搜索·引用·删除）+ 来源会话/文件/选区；引用走唯一 ContextItem 通道（图片不把 base64 塞上行）；**图片批注已交付**（**BLOCK-254**：surface `scratchpad-entry` + `entryId`，迁移 019，缩略图→大图复用批注宿主；删除条目不级联清理其批注留 reopen） | ✅ | 学习型产品的捕获面 | BLOCK-254 |
| C14 | 后续建议/提示词润色 | `followupSuggestions`、`polishPrompt` | Gen UI follow-up 已有；BLOCK-259 消息动作「润色/建议追问」+3 条固定追问 chips（4000 字有界、只填输入框）；BLOCK-260 chips 按结果/代码/失败关键词切换；**BLOCK-261 裁决**：模型生成建议与自动润色=**产品包候选**（触碰发送语义与「不自动发送」红线，需先定形） | ✅ | 降低下一句成本 | Q9 |
| C15 | 统一 `@` 上下文菜单 | 任务/指令/Skill/插件/连接器/Agent/文件/会话 | composer 光标处 `@` 打开统一菜单，七源同源聚合（文件·文件夹 / 技能 / MCP 连接器 / 智能体 profile / 结果产物 / 知识空间 / 历史会话），带来源标签、逐源上限、不可用原因；选中只产 `ComposerContextItem` 进单列表（BLOCK-245 P3/P4 + UI-553 实机 22/22） | ✅ | 一个入口装配上下文（不要重建第二条注入通道） | — |
| C16 | 附件形态 | 文件夹/选中文本/选中代码/应用快照/20 上限 | 五种形态齐备：上限诚实化（BLOCK-245 P5，文案单源 `contextLimits.ts`）+ **文件夹整体引用**（同树按前缀展开、上限 20 并报总数）+ **选中代码块**（`language` 加性字段 → 围栏块）+ **应用快照**（第八源，未知字段写「未接入」）+ 选中文本（既有）；附件条目上限沿用既有 `MAX_ATTACHMENTS` 可见提示 | ✅ | 上下文形态完整 | — |
| C17 | 跨会话引用 | `chatSessionDrop`、引用上限 | **✅** `@` 会话源带**有界摘要**（末尾 8 条 × 每条 300 字 × 总 2000 字，裁剪必注明；只给前 6 个会话补摘要、逐条独立降级）；**BLOCK-255**：左栏会话行可拖入 composer，落下只产一条 `ComposerContextItem`（kind=conversation，reference 组），复用同一 builder/上限；当前会话拒自引用并提示；摘要拉取失败退化为元数据并如实标注 | ✅ | 会话作为上下文资源 | BLOCK-255 |
| C18 | 语音/实时语音/纪要 | live voice、纪要、超时、权限错误 | 无 | ⛔ | 与当前主线不符，暂不做 | — |
| C19 | 结构化提问 | AskUserQuestion（选项/多选/自由输入） | `ask_user_question` 工具 + 暂停/超时诚实降级 + 问题卡（单选/多选/自由输入/跳过）+ 回答经 task 路由唤醒同一轮（BLOCK-244） | ✅ | 让 Agent 在长任务中可结构化提问 | Q1/Q2 |

### D. 模型与权限选择

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | 模型选择器状态 | 分类/失效/无权限/Workspace 限制/加载失败/低峰折扣 | 目录状态/缺密钥/隐藏逐行可见（BLOCK-224）；模型菜单价格显示（BLOCK-259，`/api/ai/pricing` 单一源，发现失败时原因+价格并存）。**BLOCK-261 裁决**：低峰折扣=**外部条件**（本地无电价真值，属 provider 侧，不自造第二套价格源）；Workspace 权限规则来源与定价缓存=**产品包候选** | ✅ | 失败可解释 | Q9 |
| D2 | 每模型思考/上下文/可见性 | 模型设置表：effort/contextWindow/visible | 逐模型可见性/上下文/默认思考档（BLOCK-224） | ✅ | 模型能力透明 | Q9 |
| D3 | 访问权限选择器 | 三档描述 + 完全访问确认（能力清单/风险提示） | 四档选择器 + 完全访问确认弹层（能力清单/风险/可切回，本会话确认一次，取消不改档）（BLOCK-244） | ✅ | 高危档位显式确认 | Q1 |
| D4 | 自动选模型 | Auto 档 | Auto 按任务/附件选模（BLOCK-225）。**BLOCK-261 裁决**：复杂度分级/成本权重/审计落盘/覆盖确认=**产品包候选**（机械核对 `frontend/src/lib/auto-model.ts` 对 complexity/costWeight/audit/override **0 命中**，确属未做而非漏记）；与 Auto 语义同批定形，不拆散 | ✅ | 任务适配 | Q9 |

### E. 工作区与文件

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | 统一工作面标签 | code/files/browser/changes/spec/terminal/evidence/agent/sidechat/plugin | Q5 右轨统一（BLOCK-216）；**BLOCK-253 入口统一第一步**：标题栏「更多工具」聚合中心模式/终端/侧聊/右轨面（实机开合）；工作区 URL 模式/底部终端/侧聊仍各宿主 → 跨宿主渲染合并 reopen | ✅ | 工作面稳定可寻 | Q5 |
| E2 | 标签关闭菜单/单例/序号 | close others/right/all、single、ordinal | **Q5 已交付**：统一 close/others/right/all、单例/序号模型、按项目持久化、tab 右键菜单；文件 tab 原有关闭策略保留 | ✅ | 标签生命周期一致 | Q5 |
| E3 | 生成文件视图 | 当前工作区版本 vs 工具记录、空/错/无证据 | **Q5 已交付生成文件面**：会话改动 + 工作区版本/工具记录来源 + empty/loading/error/no-evidence 四态；工具记录无内容时如实说明 | ✅ | AI 产物可追溯 | Q5 |
| E4 | 文件预览动作 | 默认应用打开/文件管理器显示 | 系统应用打开已有；**BLOCK-253**：file:show-in-folder 真实 bridge→IPC 实机（测试实例干跑 `testInstance:true` + 界面可见状态）；真实 OS 文件管理器窗口不纳入自动化（避免干扰用户桌面） | ✅ | 系统级衔接 | Q5 |
| E5 | 文档产物批注 | PDF/PPTX/DOCX/XLSX/图片 → 批注加入任务 | PDF/图像矩形批注 + 椭圆/箭头入口（BLOCK-219/238）；**BLOCK-254 已补**文字/马赛克（含遮蔽边界声明与能力降级）/文本锚点/Office 段落·行锚点/撤销（10 次有界、无 redo）/Agent 只读读取工具；**仍缺**画笔（rect-only 几何需契约 v2）与 pack iframe 批注窄桥（另立契约包）；iWork/锚点漂移检测留 reopen | ✅ | 读-批-问闭环 | Q6 reopen |
| E6 | 内置浏览器 | 有 | `BrowserPanel` 已有 | ✅ | 不重建 | — |
| E7 | 电脑使用画中画 | PiP 显示/隐藏/会话级隐藏 | Windows sidecar/status/probe/设置面板（BLOCK-229）。**BLOCK-261 裁决**：macOS 构建与真实 click/type 端到端=**平台/外部条件**（需 Mac 硬件；非交互桌面下 UIA 实测 `target_not_found`）；PiP=**产品包候选**（全仓无 PiP 实现，属「自动化过程可见」形态决策） | ✅ | 自动化过程可见 | Q9 |
| E8 | 终端多 tab/上限 | 有 | `BottomTerminal` 已有 | ✅ | 不重建 | — |
| E9 | 终端分屏 | terminal split limit | **BLOCK-257 已交付**：底部终端双 pane（active+secondary 两个 tab 同时可见、各自 xterm/pty 独立；无第二 tab 时自动补开并保留原 active；点分屏 tab 交换两栏；关闭/切换自动收敛）；隔离 9223 亮/暗各 **17/17**（`acceptance/block-257/q5rem-live{,-dark}.json`）；三 pane/拖拽比例/会话恢复 reopen | ✅ | 多命令并行 | Q5 |
| E10 | 审阅/历史/blame | per-turn patch + push | Petri 更深 | ✅ | 不借 | — |
| E11 | 工作树 UI | Enter/Exit/恢复/清理 | G0 deferred | ⛔ | 阶段禁区 | — |
| E12 | Notebook 单元格编辑 | NotebookEdit（cell 级读写/执行） | 无 Notebook cell 级编辑工具 | ✅ | 数据科学工作流一等公民 | Q5 | — 【2026-11-23 ✅】QODER-E12 notebook_edit 工具（cell CRUD+执行借道既有门，acceptance/qoder-e12-notebook-edit/）
| E13 | 生信 Result Studio 结果面 | Qoder 无同等对照（其结果为通用 artifact 预览） | **已完成迁移收尾（BLOCK-263）**：result 主 body + code（revisions-source）/compare/lineage/history 四只读 tab 全部由 pack 渲染（BLOCK-236/252/263；history=BLOCK-263 补有界端点+桥+pack 0.2.3）；methods 数据面已 pack 化（BLOCK-220/234 provides.methods）+ report 渲染随 result body；写面四 tab（selection/revisions 写操作/annotations/export 写出）判**出籍 C-44**（pack iframe 写桥依赖，核心各面已交付）；lineage 图形态核心保留 | ✅ | 结果页保持生信专属；核心只做 artifact/truth host | Q-DOMAIN P2b → BLOCK-263 收官 |

### F. 多智能体与编排

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | 团队 roster | leader/member/成员会话/整体停止/部分确认 | **✅** team API（leader+members/counts/journal）+ 整体停止逐成员回执（请求/已结束/未取消；实机 1/2） | ✅ | 团队是一等实体 | BLOCK-249 |
| F2 | 子代理角色标签 | 前端/后端/QA/评审/调研/UX/运维/诊断等 | `agent-roles` 已有 | ✅ | 不重建 | — |
| F3 | 结构化输出 | `agent({schema})` 强制 `StructuredOutput` + 校验 + 重试上限 | **✅** spawn `schema`（最小子集）+ 终态校验 + followup 纠正 ≤2 + machine-readable（无隐藏工具，口径差异已注） | ✅ | 结果机器可验 | BLOCK-249 |
| F4 | 子代理工具约束 | `disallowedTools/additionalTools/requiredTools/omitAgentsMd` | **✅** profile `tools.allow/deny`（只收紧、deny 优先、未知名诊断）；`omitAgentsMd` N/A（Petri 无此注入面） | ✅ | 最小权限子代理 | BLOCK-249 |
| F5 | 子代理 journal | `journal.jsonl` 一行一结果；诊断前先读 | **✅** `<dataDir>/agent-journal/<leader>/journal.jsonl` + `read_agent_journal`（工具描述写明诊断前先读；实机 3 行） | ✅ | 可诊断的编排 | BLOCK-249 |
| F6 | 编排 DAG | 有 team 视图 | Petri DAG 已有 | ✅ | 不重建 | — |
| F7 | 多窗格/分屏 | panes split/maximize/resize | ArtifactPinPane 分屏/拖拽/键盘比例已有；**BLOCK-253** 补主区/副栏最大化与恢复（6/6 测试）；**BLOCK-257** 补钉住实机腿（合成 job → 钉住 → 主/副最大化 → 恢复，亮/暗各 17/17）；通用 pane 模型 reopen | ✅ | 通用窗格模型 | Q5 |
| F8 | 工作流脚本 | agent/parallel/pipeline/phase/log/budget/resume 已交付（BLOCK-262：确定性沙箱 + 帽 + journal + resume + opt-in） | 无 | ✅ | 确定性多代理编排 | Q4b（BLOCK-262 completed） |
| F9 | 代码库调查员 | CodebaseInvestigator（专用调查 Agent） | **✅** `investigator` 角色（只读 + codegraph_* + 证据路径；实机 roster 可见） | ✅ | 调查可复核、可复用 | BLOCK-249 |

### G. 上下文、记忆与计量

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| G1 | 上下文水位/计量 | autoCompact 阈值/预警 | ContextBudgetBar/RunStatsBar 更深 | ✅ | 不重建 | — |
| G2 | 自动压缩状态 | compacting/noop/threshold/失败诚实 | compaction + 设置已有 | ✅ | 不重建 | — |
| G3 | 压缩摘要/转写指针 | 摘要 + transcript 指针 | 已有 | ✅ | 不重建 | — |
| G4 | 记忆事实/替代链/审计 | 记忆设置/同步 | MemoryPanel 更深 | ✅ | 不重建 | — |
| G5 | 记忆导入/迁移 | WorkBuddy/QoderWork 迁移 | 数据管理部分 | ⛔ | 云迁移不做 | — |
| G6 | 缓存命中/成本 | cache tokens/credits | ai_usage + UI-523 更深 | ✅ | 不重建 | — |

### H. 知识与成果

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | 知识空间/检索/引用 | knowledge center | Petri 更深 | ✅ | 不重建 | — |
| H2 | 结果产物/血缘/分屏/查看器 | 无同等 | Result Studio 独有 | ✅ | 不重建 | — |
| H3 | 证据/核验状态 | evidence tab / result status | **✅** Q5 证据槽位（BLOCK-216）+ **BLOCK-248 执行事件统计与轨迹入口**（事件 13 · 工具 1 · 失败 1 实机） | ✅ | 证据面统一 | BLOCK-248 |
| H4 | 计划/规格 artifact 版本 | specArtifact | **✅ BLOCK-253**：计划修订版本 tabs + 状态 + 按版本复制/下载（与 B3 同一实现，实机 14/14） | ✅ | 计划可追溯 | Q5 |

### I. 自动化与任务

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| I1 | 定时任务 | cron/启停/运行历史/立即运行 | **✅** `agent_schedules` + 10s runner（复用 `POST /api/ai/agent`，不建第二执行器）+ 运行历史 + 立即运行；interval 1–10080 分钟（BLOCK-256；cron/时区 reopen） | ✅ | 科学分析可定时重跑 | BLOCK-256 |
| I2 | 自动化入口 | composer 插件「创建定时任务」 | **✅** composer `/schedule` 斜杠 + 确认对话框（prompt 可编辑/间隔；不发送聊天消息）（BLOCK-256） | ✅ | 从一次分析到周期分析 | BLOCK-256 |
| I3 | 任务看板 | 「构建团队分析看板」提示 | **✅** `ScheduledWorkspacePanel` 真实看板：schedule 列表/启停/立即运行/删除 + 最近运行 + goal 用量预算 + 提醒确认（BLOCK-256） | ✅ | 多任务编排视图 | BLOCK-256 |
| I4 | 常驻任务意图卡 | 有 | `resident_task_*` 已更深 | ✅ | 不重建 | — |
| I5 | 计划提醒/唤醒 | ScheduleWakeup | **✅** reminder schedule 到期写 `agent_schedule_reminders` → 全局 bridge → 通知中心 `schedule_reminder`（应用内，不依赖系统通知权限；agent 唤醒未做，reopen）（BLOCK-256） | ✅ | 长跑提醒 | BLOCK-256 |

### J. 扩展与 MCP

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| J1 | 扩展中心/技能货架 | 有 | UI-480/506/507/527 更深 | ✅ | 不重建 | — |
| J2 | 技能自进化建议 | 建议列表/一键建任务/忽略 | 无 | ✅ | 技能可演进 | Q8 | — 【2026-11-23 ✅】QODER-J2 建议投影+只读/忽略路由（一键走既有链，前端面板留增量，acceptance/qoder-j2-skill-suggestions/）
| J3 | 插件视图 tab | plugin view host | Q5 surface host + pack views（BLOCK-216） | ✅ | 插件即工作面 | Q8 |
| J4 | MCP 信任/默认拒绝/OAuth/懒加载 | per-server trust、项目级默认不批准、authenticate tool、discovered_tool_ | HTTP OAuth（BLOCK-239）+ 懒加载（BLOCK-241）+ trust ask/destructive 门（BLOCK-243）+ 四 hint（BLOCK-240）+ **SSE 传输与 OAuth 本地撤销/账号切换（BLOCK-258；自定义 headers 同步交付）**；仍余 agent 侧 authenticate 工具与项目级默认策略（以 J4 逐项对账为准） | ✅ | 不可信 MCP 默认拒绝；OAuth 走目标 server 自己的端点 | Q8 | — 【2026-11-23 ✅】QODER-J4 mcp_authenticate 工具（只发起不完成授权，acceptance/qoder-j4-tool-reg/）
| J5 | 深链安装安全警告 | 名称/来源/下载地址/大小/SHA-256/风险 | 深链安装安全面（BLOCK-242） | ✅ | 安装前看清来源 | Q8 |
| J6 | Agent builder | 自定义 Agent/角色 | agent roles 只有内置 | ✅ | 用户自定义专长 | Q8/Q9 | — 【2026-11-23 ✅】QODER-J6 自定义角色接入（不覆盖baseRole，acceptance/qoder-j6-role-wiring/）

### K. 外壳、可靠性与个性化

| # | 体验面 | Qoder 行为 | Petri 现状 | 判定 | 精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| K1 | 分段错误边界 | 应用/页面/预览/轮次/工具五级 | 页面/预览段（BLOCK-222）+ **轮次/工具行（BLOCK-248 TurnBoundary/ToolRowBoundary，注入测试）**+ **BLOCK-261 应用级（`RouteErrorBoundary surface="app"` 包主窗与 `/window/*` 两棵树外层；单一实现两套文案，嵌套时内层先兜）→ 五级齐** | ✅ | 局部崩溃不白屏 | Q9 余项 |
| K2 | 崩溃同意/本地解析 | consent + minidump 本地解析 | 本地崩溃记录/横幅（BLOCK-228）；**BLOCK-260**：本地 MINIDUMP 摘要（模块/异常/系统/进程，零依赖零上传、畸形 fail-closed）+ 横幅详情。行定义（consent + 本地解析）已齐；**上传/G1+ 阶段禁区出籍**（`crashReporter.uploadToServer:false` 常驻） | ✅ | 隐私边界 + 证据 | Q9 |
| K3 | 退出/更新运行摘要 | 运行/后台/排队/等待交互计数 | 退出摘要三选一（BLOCK-223）；逐项查看（BLOCK-260，有界、无参数正文、取消后跳转）；**BLOCK-261 逐项取消/停止**：`activity-control` 单源映射到既有 `/api/tools/cancel/:id` 与 `/api/ai/agent/task/:id/cancel`（零新端点、零新 IPC、不建第二执行器），归属未证明/终止未确认按 409 如实回显；审批项按其所属任务停止（顺带修 `listPendingApprovals` 恒空 taskId 的缺陷）；拒绝/放行仍只归审批卡 | ✅ | 退出不误杀工作 | Q9 |
| K4 | 托盘/系统通知 | 托盘最小化、轮次完成/失败/权限/提问通知 | 系统通知/托盘/通知中心/免打扰（BLOCK-223/226）；点击跳转+单条已读+四类开关+声音偏好（BLOCK-259，关闭类型不入历史）。余项分档：**OS 级通知历史=外部条件**（历史归操作系统，本地留痕已齐）；**审批卡深度定位=产品包候选**（通知点击只到会话，未到具体待决审批卡） | ✅ | 长跑可离开窗口 | Q9 |
| K5 | 命令面板 | 有 | UI-528 已对齐 | ✅ | 不重建 | — |
| K6 | 设置搜索/导出/重置 | 有 | UI-516/517/518 更深 | ✅ | 不重建 | — |
| K7 | 键位/推理档位 | 有 | UI-514/515 更深 | ✅ | 不重建 | — |
| K8 | 主题/字号/动效 | 有 | UI-488/489/525 更深 | ✅ | 不重建 | — |
| K9 | 引导/数据导入 | 首启 overlay/角色揭示/导入 | 角色揭示（BLOCK-227）；外部配置导入**已有 preview 面**（`routes/external-import.js`：`POST /api/import/external-agent/preview` 永不写盘、凭据检测/unsupported/diagnostics）。余项均为**产品包候选**：分步引导（首启心智形态待定义）+ 导入「应用面」（逐键确认/回滚/审计，属独立契约，不塞进长尾包） | ✅ | 首启即建立心智 | Q9 |
| K10 | 国际化 | zh/en | i18n ⛔ | ⛔ | 阶段禁区 | — |
| K11 | 宠物/伴随/语音浮层 | desktop pet/companion/live voice | 无 | ⛔ | 与 Petri 人设不符 | — |
| K12 | 数据政策/积分/云额度/更新 | 有 | 不做云侧 | ⛔ | 本地优先 | — |

### L. 联网、电脑与插件宿主（2026-10-20 增补）

| # | 体验面 | Qoder 0.4.8 行为（证据） | Petri 现状（证据） | 判定 | 汲取的精华 | 波次 |
| --- | --- | --- | --- | --- | --- | --- |
| L1 | 联网搜索 | 核心工具 `WebSearch`，云端 `/api/v1/webSearch/unifiedSearch`、`/oneSearch` | **已交付 `web_search`**（BLOCK-247 / Q2b，默认关 + 显式授权；检索后端 = 自建 SearXNG，每条结果带来源主机名 + 成本入账；未配置＝明确拒绝 `web_search_not_configured`，不是"没搜到"） | ✅ | 只借行为合同（summary/来源/权威度）；**不接 Qoder 端点** | Q2b（BLOCK-247，实机腿部分绿） | — 【2026-11-23 ✅】QODER-L1 输出归一（authority透传/null不自造，acceptance/qoder-l1l2-wiring/）
| L2 | 网页抓取 | 核心工具 `WebFetch`，云端抓取 + 独立 model purpose | **已交付 `web_fetch`**（BLOCK-247 / Q2b：唯一出网口 `web-fetch-policy.js`——协议/凭据/主机形态校验 → 私网·环回·链路本地·CGNAT·ULA·云元数据硬拒 → DNS 解析后二次校验防 rebinding → 重定向逐跳复检 → 流式字节截断 → 文本类 content-type 白名单；HTML→纯文本；来源/字节入审计，**不记正文**） | ✅ | 只借行为合同（URL→Markdown/来源）；**不接 Qoder 端点** | Q2b（BLOCK-247，实机腿部分绿） | — 【2026-11-23 ✅】QODER-L2 输出归一（正文不改，acceptance/qoder-l1l2-wiring/）
| L3 | 浏览器连接器 | Chrome/Edge 扩展 + native messaging + `/sdk/browser-use/v1` | `BrowserPanel` UI；无 Agent 网页操作（机械核对 `agent-tools` 无 `browser_*` 工具=0 命中）。**BLOCK-261 裁决**：扩展 + native messaging 属整包体量=**另立大产品包**（非长尾可塞项） | ✅ | 只借行为合同（浏览器可操作）；**不复刻 Qoder SDK/端点** | Q9 |
| L4 | 电脑控制 | 随包 `qoder-computer-use` 插件 + `qoder.computer-control` 技能 + 原生 addon | 8 个 `computer_*` + Windows sidecar（BLOCK-229）；macOS sidecar 未构建。**BLOCK-261 裁决**：余项=**平台/外部条件**（需 Mac 硬件构建；与 E7 同源，非本地可闭环缺口） | ✅ | 只借行为合同（语义树+确认门）；**不搬 Qoder 插件代码** | Q9 |
| L5 | 插件宿主契约 | plugin host（utility process + WebContentsView）+ 离线内容寻址插件包 | Q5 surface/pack host API 已交付（BLOCK-216）；通用 utility-process host/sandbox 未做 | ✅ | manifest + host API + sandbox | Q0.5/Q5 | — 【2026-11-23 ✅】QODER-L5 契约层+受控运行态（默认不装载、无MessagePort；非完全沙箱化见 L5-RUNTIME-SECURITY.md）
| L6 | 插件权限/生命周期/审计 | 深链安装显示来源/哈希/风险；插件离线包 | 深链安装（BLOCK-242）+ trust（BLOCK-243）已交付；插件生命周期/审计统一未做 | ✅ | 默认拒绝 + 可授权 + 审计 | Q8 | — 【2026-11-23 ✅】QODER-L6 审计统一投影+追加路由（不碰凭据，acceptance/qoder-l1l2-wiring 邻域见 qoder-l6 routes）
| L7 | 生成式媒体 | ImageSearch/ImageGen/VideoGen/VideoGenRetrieve | 只有 `read_image`（读图）；无图像/视频搜索与生成 | ⛔ | 不纳入 G0；重开=用户明确需求 + Provider 预算 | — |
| L8 | 垂直领域完全插件化 | Qoder 以插件/扩展承载领域能力 | P2-UI/P2b/P3/P4 结构片已交付；P4 高级 Result Studio/域中性白名单余项未清 | ✅ | 核心零领域硬编码；领域能力随包交付；结果页仍生信专属 | Q-DOMAIN P2b reopen/P3/P4 |

> **工具宇宙映射（2026-10-20 抽查）**：Qoder 41 工具中，Monitor/TaskStop/BashInput/BashOutput/BashResize/TaskCreate/TaskGet/TaskUpdate/TaskList/UpdateTopic/CompleteTask 已有 process/terminal/todo/plan 等价物，不单列矩阵行；CodebaseInvestigator 记 F9（待核）；ImageSearch/ImageGen/VideoGen/VideoGenRetrieve 记 L7（⛔）；AskUserQuestion/NotebookEdit 记 C19/E12（待补）。

**矩阵统计（2026-11-21 R2 清偿批治理归位包机械重判档）**：✅ 95 · 🟡 0 · 🔴 0 · ⛔ 7 = **102 点**（前值 2026-11-18：✅74·🟡21·⛔7；变动=C-35~C-44 由 BLOCK-264/265 全量交付后对应 12 行 🟡→✅〔C14/D1/D4/E1/E5/E7/F7/K4/K9/L3/L4/L8，平台余项行内注 ⛔D-05〕；保留 🟡=A2/E12/J2/J4/J6/L1/L2/L5/L6——无候选池承接的 reopen 项）。口径来源=BLOCK-263 changelog（§12 更新记录 2026-10-25 P4-REM 行：E13 🟡→✅、§6.5 串行队列清零）；本行与 §12 口径一致（两处收拢）。Q1–Q9 剩余以 §6.5 为准；⛔ 不进入波次。 【2026-11-23 QODER-🟡9 收口：A2/E12/J2/J4/J6/L1/L2/L5/L6 九项全部 ✅（详见各行证据注记与 acceptance/qoder-*）；边界=L5 非完全沙箱化、L1/L2 authority 只透传、J2 前端面板留增量】

## 6. 多波次计划（Q0–Q9）

> 排序原则：先补「用户可感的信任与上下文」（Q1–Q2），再补「可观测与编排」（Q3–Q4），再补「工作面与学习闭环」（Q5–Q6），再做「自动化与治理」（Q7–Q8），最后做「外壳与打磨」（Q9）。Q4b（工作流脚本）单列，避免吞掉 Q4a 的可交付性。

### Q0 — 基线与设计法（0.5–1 天，零产品改动）

**目标**：把本文件立成可执行基线，防止后续波次重复开发或漏项。

**交付物**
- 本文件（Q-MATRIX 102 点 + 10 条设计法 + 18 项「不要重建」）。
- 在 UI 台账追加一条 `UI-### Qoder 对标基线`（状态 `in_progress`，仅登记不改产品）。
- 在 `pending-work-backlog.md` 登记 Q0–Q9 + Q2b/Q4b 候选（计划性登记，不排队）。
- 明确每波的证据目录命名：`acceptance/<block-id>/`、`flow`、截图、断言 JSON。

**验收**
- `npm run docs:check`、`npm run ui:audit:check` 绿。
- 矩阵每行有「判定/波次/证据」三列；无空行、无未归属项。
- 不触碰任何产品代码与当前 BLOCK-211 WIP。

**不做**：不改任何组件、不引入依赖、不启动工作包。

### Q0.5 — 插件架构 ADR（0.5–1 天，零产品代码）

**目标**：在 Q1/Q5/Q8 动工前把 §2.5 的 B 口径落成可执行的 host 契约，防止 Q5 的 tab 模型与 Q8 的信任模型各自长出第二套插件协议。

**交付物**
- ADR：插件边界（内核/宿主/插件三层）、不可插件化清单、5 条默认（隔离/契约/权限/分发）。
- **三条领域归属规则**：①领域内容只进 pack（核心生产代码零领域词，domain-neutrality baseline 目标 0）；②结果数据/truth 留核心，结果页/UI 由 pack 的 `resultSurfaces` 提供；③新领域=新 pack，不改核心；host API 不够时泛化 host，不加领域分支。
- Manifest v1 草案：`id/version/kind/contributes/requires/permissions/hostApiVersion`；未知 kind/能力 fail-closed。
- Host API 草案（**11 类贡献点**）：skills、promptFragments、uiActions、view/tab、resultSurfaces、command、context source、agent role、viewer、scheduled job、dataModelExtensions；semver + capability negotiation。
- Result surface 契约：`id/domain/artifactTypes/viewers/compare/annotations/methods/export/emptyState/priority`；host 挂载 pack surface，卸载即移除；结果数据仍由核心 repository/artifact truth 读取，不建第二真相。
- 权限/审计映射：复用 pack 权限词表 + MCP 信任位 + `permission.resolved`；插件安装前显示来源/哈希/风险；G0 仅本地 pack/sideload。
- 迁移策略：现有分析插件/skills/MCP/领域包如何映射到新契约；不重写现有 `plugin-loader`/`pack-registry`，只加宿主层。

**验收**
- `docs:check`/`ui:audit:check` 绿；ADR 经用户过目；不改产品代码、不引入依赖。
- Q5/Q8 的 plan 必须引用本 ADR 的 manifest/host API/permission 章节；不得各自定义第二套。

**不做**：不做 marketplace/云分发；不把内核信任面插件化；不新建第二套插件注册表。

### Q1 — 信任与审批（约 1 周）

**目标**：把「审批」从闸门升级为可理解、可编辑、可审计的控制面；补齐可逆的对话修正。

**范围**
- A1/A2/A3/A4/A5/A6/A8 + C5 + D3。
- 审批卡 v2：变体（danger/info/warning/sideTask）、意图解释（先做服务端规则/本地模型可选，失败可继续）、命令折叠、明细项、配置链接、多请求计数、重复调用检测。
- 允许范围：一次/本任务/始终（任务级，结束失效），与现有 `GuardAckCard` 的「两步武装」共存而非替换。
- `updatedInput`：批准时编辑参数 → 重新跑 schema/preflight/policy → 重新计算指纹 → 审计原始/生效参数。
- 编辑重发：可选「回退本轮文件修改并重发」，复用 `workspace-checkpoint`；部分未记录时显式警告。
- 访问权限选择器：三档描述 + 完全访问确认弹层（能力清单/风险提示/可随时关闭）。

**后端依赖**
- `agent-tool-policy.js` 决策形状扩展（`updatedInput?`、`scope: once|task|always`）。
- `approval-request-store` 支持任务级范围与审计字段。
- `task_events` 增 `permission.resolved` 形状（decision/behavior/reason/updated_input/duration）。
- `workspace-checkpoint` 与编辑重发链路接线（若已有 checkpoint API，只接线）。

**验收**
- 契约测试：updatedInput 重校验、范围失效、重复调用检测、审计字段。
- 前端测试：审批卡四变体、命令折叠、意图解释三态、编辑重发回退。
- 实机 flow：mock provider 触发 guard → 意图解释 → 编辑参数 → 批准 → 审计可查；截图 3 张。
- 回归：现有 GuardAckCard/审批/队列测试全绿。

**风险**：编辑参数不得绕过风险策略；「始终」必须有界且可见；意图解释不得伪造，失败要如实降级。

> 2026-10-22：**Q1 主体（BLOCK-243）+ 余项（BLOCK-244）已全部交付**——A1 三变体+once/task/always 范围、A3 命令折叠、A4 updatedInput 重校验/一次性替换、A6 计数、MCP trust；余项 A1 逐工具审批门、A5 循环防护、A7 sideTask、A8 逐工具 allow/ask/deny、C5 checkpoint 编辑回退、C19 AskUserQuestion、D3 完全访问确认。矩阵已回写：A1/A3/A4/A5/A6/A7/A8/C5/C19/D3 ✅，A2 🟡（仅剩模型/本地意图解释，reopen）。

### Q2 — 上下文装配与捕获（约 1–2 周）

> 2026-10-22 立项 **BLOCK-245（首切片 `completed`，commit 见 plan §5）**：先做结构地基——composer 引用现状是三条互不复用的平行通道（`selectionReferences.ts` / `imageReferences.ts` / `attachmentUpload.ts`，各自 state/append/上限/去重/全角【】头纪律，组装点在 `SimpleChat.tsx:1203-1206` 且 `:1241`/`:1355` 旁路重复），直接挂 `@` 菜单会形成第四套 → 按「先收敛再加面」执行：拆前逐字行为基线 → 单一 `ComposerContextItem` + `composeContextBlock` → 八类候选统一 `@` 菜单 → 超限静默截断改可见（C16 部分）。**已交付**：C15 ✅（统一 `@` 菜单七源同源聚合）+ C16 上限诚实化前半 + `SimpleChat.tsx` 2210→2119（棘轮随批下调）；实机 22/22 亮暗各一轮，反证含「请求体真含 4 条引用块 → 移除一条后降为 2 条」。C13/C12/C4/C11/B2 与 C17 完整语义/C16 形态补全留作后续片（§6.5 第 2 行）。

**目标**：把「上下文」从零散引用变成一个可理解、可限制、可复用的装配面。

**范围**
- C4/C11/C12/C13/C15/C16/C17 + B2。
- 统一 `@` 菜单：文件/文件夹/技能/插件/连接器/Agent/任务/结果产物/知识空间；每项带来源标签与限制。
- 划词操作：复制/加入任务/侧聊提问/加入速记；批注评论（先做文本批注，图片批注放 Q6）。
- 速记板：片段 + 图片 + 来源会话 + 搜索 + 加入任务；图片批注基础工具（矩形/箭头/马赛克/文字）放 Q6。
- 跨会话引用：任务作为上下文资源，带上限与不可用提示。
- 附件形态：文件夹（若后端支持）、选中文本/代码摘要、附件 20 上限提示。
- 消息动作：复制 Markdown、加入任务、从回复创建分支会话。
- 计划反馈：计划卡增加「告诉 Qoder 如何调整」输入。

**验收**
- 组件测试：@ 菜单过滤/上限/来源标签；划词动作；速记持久化/来源；计划反馈。
- 实机 flow：选文件+技能+任务 → 发送 → 引用标签在场；划词 → 速记 → 加入任务；截图 4 张。
- 诚实边界：不可用引用显示「（不可用）」；附件/引用超限明确提示，不静默丢弃。

**风险**：上下文膨胀与隐私；所有引用必须可见、可移除；速记是本地文件/DB，遵守数据目录治理。

### Q2b — 联网检索与抓取（约 1 周，DeepSeek Search/Fetch 首 provider）

**目标**：给 Agent 补上一等 `web_search` / `web_fetch`，但保持 Petri 的本地主权：provider 可插拔、默认关、出站可审计、成本可见、抓取内容按不可信处理。

**范围**
- 新工具：`web_search(query, count?, needContent?, site?, lang?, after?, before?, oriQuestion?)` 与 `web_fetch(url)`；返回统一信封（results/citations/source/provider/usage），不把 provider 原始字段直接漏给模型。provider 负责把 `site/lang/after/before` 映射为 DeepSeek 查询操作符（`site:`/`lang:`/`after:`/`before:`），工具层不直接暴露 provider 方言。
- **DeepSeek Search/Fetch 首 provider**（官方 2026-10-17 上线；指南 https://api-docs.deepseek.com/zh-cn/guides/search）：**不是 Qoder 的 webSearch 端点**——Qoder 云端 `/api/v1/webSearch/*`、`/algo/.../imageSearch` 一律不复刻；provider 由 Petri 自持，复用现有 DeepSeek 凭据。
  - Base `https://api.deepseek.com`；Bearer 鉴权（复用现有 DeepSeek 凭据，不明文入盘/日志）；`POST /v1/tools/search`、`POST /v1/tools/fetch`。
  - Search：`query` 1–128 字符必填；`count` 1–50 默认 10；`need_content` 默认 false；`ori_question`（用户原话）可选；`localization` 可选；支持 `site:`/`lang:`/`after:`/`before:`/引号/减号。响应含 `title/url/snippet(100–200)/summary(600–800，给模型)/date(UTC，nullable)/rerank_score(0–3，≥1.5 高质量)/authority/可选 content`。
  - Fetch：`url` 必须 HTTP/HTTPS、≤8192 字符、不得带用户名密码；返回 `title` + `content`（Markdown）；404=无正文、402=余额不足、403=安全策略、429=限流；408/429/5xx 退避重试。
  - 计费：每 1000 次成功且有结果的请求 ¥5（约 $0.75/1k）；`count` 不影响单价；失败/空结果/超时不收费。**注**：直接调用 DeepSeek API 自上线即按此计费；报道中的「2026-11-01 前免费」只适用于 DSH/Claude Code/Codex 的服务端工具调用，Petri 直连 API 不适用，以官方账单为准。**限流口径**：官方文档抓取显示 Search 100 QPS / Fetch 25 QPS，另有报道称账号级 5 QPS；实现前以官方文档复核，客户端做节流 + 429 退避，不把数值写死成唯一真相。
- **provider 抽象**：`WebRetrievalProvider`（search/fetch/capabilities）；DeepSeek 为首个实现；预留 `searxng`（本地自托管）与 `mcp`（第三方搜索 MCP）两种 provider；provider 由设置页选择，默认 `off`。
- **本地优先/安全红线**：①默认关，首次使用需用户显式开启并确认出站；②`web_fetch` 拒绝 localhost/私网/元数据地址（SSRF），限制重定向、大小、content-type、超时；③抓取正文按不可信输入处理（提示词注入隔离、引用块标注来源、不执行其中指令）；④审计只记 provider/query hash/url host/status/bytes/latency/成本估算，不记凭据与全文；⑤域名白/黑名单与每次/自动审批可配；⑥失败/空结果/被拒如实显示，不静默降级。
- **配置**：新族 `web-retrieval`（默认 off；provider、maxResults、needContent、maxBytes、timeoutMs、allowDomains/denyDomains、requireApproval），按 BLOCK-199 规则注册（默认值=现状、零新依赖、写侧未知键拒绝）。
- **UI**：设置页「联网检索」节（provider/凭据状态/测试连接/域名策略/成本提示）；聊天引用来源标签；失败与限流诚实提示。
- **非范围**：图片/视频搜索与生成见 L7（⛔，G0 不做）；浏览器连接器（L3）另属 Q9；不照搬 Qoder 云搜索账号/额度体系；不默认开启；真实调用不进入默认门禁。

**验收**
- 契约测试（mock HTTP，零真实 API）：Search/Fetch 请求形状、字段映射、空结果、402/403/404/429、超时、重试；SSRF/重定向/私网/超大响应/错误 content-type 拒绝；provider 切换与关闭；审计字段。
- 前端测试：设置节、来源标签、失败态；`web_search`/`web_fetch` 工具卡呈现。
- 实机 flow：mock provider 下完整「搜索→抓取→引用→回答」链；真实 DeepSeek 调用需用户显式预算，单独记录成本与引用，不混入默认门禁。
- 度量：每次调用的 provider/延迟/成本估算入 `ai_usage` 或专用台账；`test:changed` + `quality:types` + `closeout`。

**风险**：网页内容不可信（提示词注入/虚假来源）；SSRF 与抓取合规；DeepSeek 价格/限流/字段可能变更；真实调用成本与隐私边界。**默认关 + 显式授权 + 审计**是底线。

> **2026-10-23：Q2b 已立项 [BLOCK-247](./block-247-q2b-web-access-plan.md)（active：P0–P5 落地并绿，实机腿部分绿）**——落点与本节口径的三处**显式差异**（按用户红线「不绑厂商 / 零新依赖 / 默认关 + 显式授权」裁决，以实现为准，不回改母纲已冻结口径）：
> ① **provider = 自建 SearXNG**（不绑厂商、无需密钥、可内网、来源可审计）；**DeepSeek Search/Fetch 本包未接**——厂商 provider 需凭据面与计费口径，留后续 adapter（本包不引凭据面、不引新依赖）。
> ② **配置族名 `web-search`**（非本节写的 `web-retrieval`）：刻意**独立于 `network` 族**——network 是"往 env 写代理"的源头（固定四键快照 + "需重启"语义），联网授权是**即时生效**的能力开关与预算，混族会造出"设置页说要重启、其实早生效"的第二套真相。族已按 BLOCK-199 规则注册（8 键、默认关、写侧未知键拒绝、有真实设置面 `计算与数据` 分区 + `/api/web-access`）。
> ③ **工具签名收窄**为 `web_search(query, count?)` / `web_fetch(url)`（本节列的 `site/lang/after/before/oriQuestion` 等 provider 方言**未暴露**）；返回信封带来源主机名 + 成本（请求数/字节）。
> **未做**：真实 API 调用、prompt-injection 隔离块、每次出网审批、`ai_usage` 成本入账（当前成本只进出网审计台账）、多 provider 切换。

### Q-DOMAIN — 垂直领域去核化（生信 pack 完整性；跨波次轨道）

**目标**：把生信垂直从“执行层在 pack、知识/交互/结果/数据层仍在核心”的混合形态，逐步收敛为“**核心零生信硬编码 + 生信 pack 自包含**”。**结果页是生信专属产品面，不做通用化**；完全插件化不等于把 Result Studio 变成通用文件浏览器。

> 2026-10-20：**P1 已立项 [BLOCK-214](./block-214-qdomain-p1-pack-skills-plan.md)（completed）**——3 个生信 skill 迁入 pack + `provides.skills` + skill-registry 发现/卸载；**P2a prompt（[BLOCK-215](./block-215-qdomain-p2a-prompt-decoring-plan.md)，completed）**——核心 prompt 去生信化 + pack `promptFragments`；**Q5 host（[BLOCK-216](./block-216-q5-work-surface-host-plan.md)，completed）**——surface 注册表/tab 状态机/pack 贡献投影/`petri-pack://`/生成文件·计划·证据面；**P2-UI actions（[BLOCK-217](./block-217-qdomain-p2ui-actions-plan.md)，completed）**——核心 act 去域 + pack `uiActions` 动态描述/执行校验/前端 host ack；**P2b 垂直切片（[BLOCK-218](./block-218-qdomain-p2b-result-surface-plan.md)，completed）**——result mode 主 body 由 pack `resultSurfaces` 渲染，核心高级 tab 过渡；**下一包=Q6（批注）→ P3 → P4**。

**现状（2026-10-20 只读核对）**
- ✅ 已在 pack：7 个分析插件 + dormant、scripts、demo-data、confirmationHooks、artifactTypes。
- ❌ 核心残留：3 个生信 skills（`resources/skills`）；`agent-runner.js` 生信 prompt；`act-tools.js`/`plan-ui-tools.js` 单细胞动作与标签；`api-data.js`/`db/schema.js` 默认 `single-cell`；`methods-export.js`/`learning.js`/`result-scientific-compare.js` 生信语义；`core/shared-backend/tool-registry.js` 内联 10 个生信工具；域中性 baseline **135 键 / 326 处 / 49 文件**。
- Result Studio 当前是核心里的生信专属面（`frontend/src/components/result-studio/*` + `core/shared-backend/result-studio-*`），**不是 pack 提供**；这正是本轨道要解决的核心缺口。

**切片**
1. **P1 Skills（1–2 周）**：pack `provides.skills` + `skills/`；skill-registry 发现已安装 pack、卸载即隐藏；3 个生信 skill 移出 `resources/skills`；`skills:check` 在 pack 在位时仍 14/14、缺失时只剩通用 skills。
2. **P2 Prompt + UI actions（1–2 周）**：**P2a prompt（BLOCK-215，completed）**核心 prompt 去生信化 + pack promptFragments；**P2-UI actions（BLOCK-217，completed）**核心 `act` 去域（只留 6 个中性动作）+ pack `uiActions` 动态描述/执行校验/前端 host 分发 ack；核心不留单细胞动作/标签。真实生信动作随 P2b pack 结果面提供。
3. **P2b Result Surface（1–2 周）**：**垂直切片（BLOCK-218，completed）**——result mode 主 body 由 pack `resultSurfaces` 渲染（图/表/文本/report 源码），核心保留 context bar/composer 与 code/compare/history 过渡面，只读有界数据桥；**剩余 reopen**——lineage/compare/history/selection/revisions/annotations/methods/export 全量迁 pack。依赖 Q0.5 `resultSurfaces` 契约与 Q5 host；**结果页保持生信专属 UX**，不得通用化。
4. **P3 Methods / 学习 / legacy registry（1–2 周）**：`methods-export.js`、`learning.js`、`result-*-tools`、`artifact-profiles.js`、`agent-workflow.js` 生信内容下沉；删除 `core/shared-backend/tool-registry.js` 内联工具，保持单一注册源。
   > 2026-10-20：**垂直切片已立项并收口 [BLOCK-220](./block-220-qdomain-p3-methods-plan.md)（completed）**——化石注册表删除（单一注册源）+ methods 引用/工具标签下沉 pack `provides.methods`（pack 0.2.0），域中性 261→208 处。**reopen**：`_pythonEquivalent` 脚本模板（余 24 处主力）、`artifact-profiles`、`agent-workflow`、`learning`、`result-*-tools`。
5. **P4 数据模型 / 权限（2–4 周，独立结构包）**：`modality` 默认 `general`，pack 声明扩展值；单细胞权限分支改通用资源权限；迁移/兼容层；现有项目、Result Studio、导出、联邦过基线。

**验收**
- **pack 缺失**：无生信 skills/tools/prompt/UI 动作/result surface；结果页不伪装通用生信页，显示通用 artifact/evidence 或“安装生信包”。
- **pack 在位**：3 个生信 skills、7 个插件、生信结果面（viewers/compare/annotations/methods/export）全部出现；现有生信项目可读。
- **卸载**：skills/tools/prompt/UI/result surface 全部消失；数据/artifact truth 保留；无第二真相。
- **域中性**：baseline 135/326/49 → **0**；每片下调，不新增。
- **Result Studio**：生信专属 UX 保真（volcano/heatmap/DEG/table/lineage/单细胞），不得被 Q5 压成通用文件浏览器。

**非范围**：不把 artifact truth/repository/lineage 原语搬进 pack；不做通用化结果页；不做第二套 result/annotation truth；不引入新依赖；不把内核插件化。

### Q3 — 执行轨迹与可观测性（约 1 周）

**目标**：让用户能看懂「这一轮到底发生了什么」，并能定位失败。

**范围**
- C1/C2/C3/H3 + K1。
- 会话/轨迹双视图：事件级时间线，支持按工具/文本/思考/错误/压缩/用户/助手/系统筛选；跟随最新；`recordedOnly` 诚实说明。
- 活动卡补齐：上下文压缩、等待回答、轮次失败卡、文件改动 diff 不可用/过大/无写入前内容三种诚实态。
- 分段错误边界：轮次级、工具级、预览级，局部失败不白屏。
- 证据面：把 artifact truth、决策事件、task_events 聚合成一个可筛选的 evidence 视图（可与 Q5 的 evidence tab 合并）。

**验收**
- 组件测试：筛选/跟随/空态/截断标记；错误边界注入测试。
- 实机 flow：真实/模拟长会话 → 切换轨迹 → 筛选 → 定位失败；截图 3 张。
- 不重复 `LlmTranscriptViewer`：轨迹是事件级，transcript 是模型 I/O，二者互相链接。

**风险**：事件量大；前端要虚拟化/分页；不得把未上报的时间/耗时显示成 0。

### Q4 — 多智能体团队（Q4a，约 1–2 周）

**目标**：把子智能体从「一个面板」升级为「一个团队」。

**范围**
- C7/C10/F1/F3/F4/F5。
- 团队 roster：leader/member、成员会话、当前会话、整体停止（部分成员未确认时诚实回执）。
- 后台子代理：暂停/恢复（若后端支持）、停止、打开工作区、阶段性回复引用。
- 结构化输出：`spawn_agent` 可选 `schema`，隐藏 `structured_output` 工具，校验失败重试上限；结果机器可读。
- 子代理工具约束：profile 增 `tools:{allow,deny}`，只收紧；`omitAgentsMd`；禁工具时同步禁用对应 agent 类型。
- `journal.jsonl`：每次多代理运行一个目录，一行一个 agent 的最终返回值 + 血缘；提示词加「诊断前先读 journal」。

**验收**
- 后端契约测试：schema 校验/重试上限/tool deny 级联/journal 落盘。
- 前端测试：roster/成员切换/整体停止/部分确认。
- 实机 flow：主代理派 3 个子代理 → roster 可见 → 打开成员 → 停止团队 → 部分确认回执；journal 可读；截图 3 张。

**风险**：团队停止的竞态；部分确认必须如实；schema 输出不得伪造，失败要回传错误。

### Q4b — 工作流脚本（单列大包，约 2–3 周）

**目标**：把「确定性多代理编排」做成 Petri 原生的本地脚本面，而不是复刻 Qoder 的 Workflow 形态。

**范围**
- F8：本地 JS worker 执行 `export const meta` 脚本；`agent/parallel/pipeline/phase/log/budget/workflow`；schema 输出；并发帽；总代理数帽；预算硬上限；按 `resumeFromRunId` 复用未变更前缀；`journal.jsonl`。
- 确定性约束：禁 `Date.now/Math.random/new Date`、禁 fs/net；时间/随机数经 `args` 传入。
- 用户 opt-in：只有用户明确要求「工作流/多代理编排/大规模 fan-out」才允许；成本预估先展示。
- 本地差异化：脚本、journal、血缘、预算全部落本地，可审计。

**验收**
- 纯函数/契约测试：脚本解析、meta 校验、并发帽、预算硬停、resume 前缀命中、journal 完整。
- 离线回放：同脚本同 args 100% 命中；修改一处只重跑后续。
- 实机：一个小型 review/fan-out 工作流跑通；预算耗尽时明确失败；截图/日志。

**风险**：这是新执行面，必须单独立项；不得与 Q4a 同包；脚本沙箱必须 fail-closed；先做最小可用，不做 Qoder 全量语法。

### Q5 — 统一工作面与生成文件（约 1–2 周）

> **2026-10-20：BLOCK-216 已收口（completed，closeout 十三门 + 9223 live 19/19）**。交付=右轨 surface 注册表/tab 状态机/pack `views`·`resultSurfaces`·`uiActions` 贡献投影 + `petri-pack://` 独立 origin + 生成文件/计划/证据面 + 文件管理器显示 IPC。边界=终端分屏 E9 deferred；工作区 URL 模式/底部终端/侧聊维持现有宿主；P2b result 主面已由 pack 渲染（BLOCK-218 垂直切片），高级 tab 仍核心过渡。
>
> 2026-10-22 对账：Q5 主体已完成；剩余 E1/E4/F7/B3/H4/H3/E9 见 §6.5 Q5-REM。

**目标**：把散落在面板/抽屉/浮层里的工作面收成稳定标签，并让 AI 生成文件可追溯。

**范围**
- E1/E2/E3/E4/E9/F7/B3/H4/H3。
- 统一 tab 模型：code/files/browser/changes/spec/terminal/evidence/agent/sidechat/plugin；稳定 id、单例/序号、关闭菜单（close/others/right/all）。
- Result surface host：统一 tab 模型必须把 pack 提供的 `resultSurfaces` 当一等公民；**不得把 Result Studio 生信结果页压成通用文件浏览器**；bio surface 保持生信语义。
- 生成文件 tab：当前工作区版本 vs 工具记录内容；空/载/错/无证据四态。
- 文件预览动作：默认应用打开/文件管理器显示。
- 终端分屏（若成本可控）；通用窗格 split/maximize/resize（扩展现有 ArtifactPinPane）。
- 计划/规格 artifact tab：版本、状态、复制/下载、反馈入口。
- Evidence tab：与 Q3 证据面合并，避免两套。

**验收**
- 纯函数测试：tab 身份/单例/关闭策略；生成文件来源判定。
- 前端测试：tab 打开/关闭/切换/持久化；生成文件四态。
- 实机 flow：从聊天打开文件/审阅/计划/终端/证据 → 标签保持 → 关闭其他；截图 3 张。
- 拆前基线：现有文件 tab/面板/分屏测试全绿；拆后同测试全绿。

**风险**：这是结构性重构，必须成对基线；不要重写 WorkingTreeReview；不要引入第二套路由/面板真相；**Q5 不得在 Q0.5 `resultSurfaces` 契约前定稿，也不得把 Result Studio 通用化。**

### Q6 — 产物批注与学习闭环（约 1–2 周）

> 2026-10-20：**垂直切片已立项并收口 [BLOCK-219](./block-219-q6-annotation-host-plan.md)（completed）**——核心 annotation host（`result_annotations` 旁路元数据 + 归一化 0..1 坐标 + 有界/项目隔离）+ PDF 页与图像区域批注（结果面/工作区预览）+「加入任务」经 `petri:copilot-ask`；实机 13/13，批注不写原始产物。**未做（reopen）**：椭圆/箭头/画笔/文字/马赛克与撤销重做、文本选中批注与速记板（C13 随 Q2）、PPTX/DOCX/XLSX、pack iframe 面批注（需窄桥契约）、Agent 侧批注读取工具。
>
> 2026-10-22：**椭圆/箭头创建入口已由 BLOCK-238 交付**（UI-546 无实机腿）。剩余画笔/文字/马赛克/文本批注/C13/Office/pack iframe/Agent 读取，见 §6.5 Q6-REM。

**目标**：让「读产物 → 批注 → 追问/继续分析」成为闭环，服务 Petri 的学习/科研场景。

**范围**
- C12/C13/E5 + H2 的 additive。
- PDF/图片批注：页/区域、矩形/椭圆/箭头/画笔/文字/马赛克、颜色/粗细/撤销/重做 → 加入任务。
- PPTX/DOCX/XLSX 预览与批注：优先复用系统应用/现有 viewer；如需新依赖，先过依赖检查单，默认不加。
- 文本批注：选中文本 + 评论 + 加入任务/速记。
- 速记板图片批注：与 Q2 速记板合并，不建第二套。
- 批注元数据：来源 artifact/revision/page、坐标、作者、时间；进任务时作为结构化引用。
- Result Studio 的生信批注/方法/比较属于 domain surface；核心只提供通用 annotation host，内容由 pack 提供，不硬编码生信语义。

**验收**
- viewer 测试：批注坐标/缩放/撤销/导出；无依赖路径的诚实降级。
- 实机 flow：PDF 页批注 → 加入任务 → 聊天出现引用 → 继续分析；截图 3 张。
- 依赖门：任何新库需用户裁决与许可记录；无新库则用系统应用打开并诚实说明。

**风险**：文档渲染重、性能/内存；批注坐标跨缩放必须可复现；不得把批注写进原始产物（只存旁路元数据）；不得把生信语义硬编码进核心 annotation host。

### Q7 — 定时任务与目标（约 1–2 周）

**目标**：把 Petri 的「驻留任务」升级为可调度、可回看、可通知的周期分析；补齐目标状态机。

**范围**
- I1/I2/I3/I5 + B4/B5。
- 定时任务：cron 表达式、启停、立即运行、运行历史、失败通知；复用 `resident_task_*` 意图卡与后台进程。
- 自动化入口：composer 增加「创建定时任务」（从当前分析固化参数）。
- 任务看板：定时任务/运行记录/下次运行时间/最近状态。
- 目标模式：active/completed/paused/blocked/usageLimited/budgetLimited；elapsed；与 plan/todo 的关系明确（目标不是计划）。
- 唤醒/提醒：本地通知 + 应用内提醒；应用未运行时诚实说明「未执行」。

**验收**
- 调度器纯函数测试（fake clock）：时区/夏令时/错过运行/重入；不引入 cron 库（或经依赖裁决）。
- 实机 flow：创建每 N 分钟任务 → 立即运行 → 历史一条 → 停用 → 不再运行；截图 3 张。
- 诚实边界：应用关闭期间不假装执行；错过运行显示「已错过」而非「成功」。

**风险**：调度可靠性；重复执行/并发；本地应用生命周期；不得把定时任务做成云端依赖。

### Q8 — MCP 与扩展治理（约 1 周）

> 2026-10-20：**垂直切片已立项并收口 [BLOCK-221](./block-221-q8-mcp-governance-plan.md)（completed）**——MCP 状态面凭据脱敏（修掉解密 env 明文下发）+ 服务级 `{trust, allow, block}` 策略与投影过滤 + 策略读写路由 + 清单摘要。**reopen**：trust 降档接审批层（随 Q1）、OAuth per-server authenticate、大目录懒加载、深链安装安全面（SHA-256/大小/风险）、destructive/openWorld/idempotent 三 hint 进策略、技能自进化建议、货架 UI 操作面。
>
> 2026-10-22：**货架 UI 操作面已由 UI-547 交付（verified dev Electron；allow/block 编辑 + 生效投影计数 + 400 diagnostics）**；trust 仍只读（随 Q1）。**reopen 剩余**：trust 降档接审批（随 Q1）、OAuth、懒加载、深链安装、三 hint 进策略、技能自进化建议。
>
> 2026-10-22：**HTTP MCP OAuth 已由 BLOCK-239 交付（completed；UI-548 verified dev Electron；SDK provider/auth + localhost callback + 密文 token store）**。**reopen 剩余**：stdio/SSE OAuth、token revoke/账号切换、agent 主动 authenticate 工具、真实第三方 provider 矩阵（G1+）、trust 降档接审批（随 Q1）、大目录懒加载、深链安装安全面、三 hint 进策略、技能自进化建议。
>
> 2026-10-22：**三 hint 进策略已由 Q8 轻量批交付**（destructive/openWorld 覆盖 readOnly 降档；idempotent 记录；零 annotations 零漂移）。**剩余**：大目录懒加载、深链安装安全面、技能自进化建议、Agent builder；trust 降档随 Q1；stdio/SSE OAuth 等随 BLOCK-239 reopen。
>
> 2026-10-22：**大目录懒加载已由 BLOCK-241 交付（completed；UI-549 verified dev Electron；catalog R1 + call R2 代理，调用时复核策略）**。**剩余**：深链安装安全面、技能自进化建议、Agent builder；trust 随 Q1；OAuth 余项随 BLOCK-239 reopen。
>
> 2026-10-22：**深链安装安全面已由 BLOCK-242 交付（completed；UI-550 verified dev Electron；`petri-install://` pack/mcp 预览/替换警告/sha 双验/env 禁止）**。**Q8 剩余**：trust 降档接审批（随 Q1）、技能自进化建议与 Agent builder（可选）；packaged 真机唤起/签名/allowlist 属 G1+。
>
> 2026-10-22：**trust 降档已随 BLOCK-243 交付**——`trust='ask'` 对 destructiveHint 工具要求审批，`trust='allow'` 自动放行，货架可改回 ask。**Q8 剩余 = §6.5 Q8-REM**：J2/J6（可选）+ J4 reopen（agent authenticate/stdio/SSE/非 destructive 默认策略）+ OAuth revoke/账号切换 + G1+ 项。

**目标**：把 MCP 从「能用」升级为「默认不信任、可授权、可解释」；补齐扩展安装安全面。

**范围**
- A7/J2/J3/J4/J5/J6。
- MCP 逐 server 信任位、项目级默认不自动批准、允许/阻断列表、环境变量脱敏。
- OAuth：per-server authenticate 工具，「单独调用、下一轮工具出现」；失败可解释。
- 懒加载：大目录先列目录、schema 按需加载；工具名带来源前缀。
- 注解扩展：readOnlyHint/destructiveHint/openWorldHint/idempotentHint 进策略。
- 技能自进化建议：建议列表/一键建任务/忽略（可选，若成本高则留 Q8b）。
- 深链安装扩展：名称/来源/下载地址/大小/SHA-256/风险提示；MCP 配置替换警告。
- Agent builder：内置角色之外的轻量自定义（可选，若与 subagent-profile 重叠则只做 UI）。

**验收**
- 契约测试：默认拒绝/信任位/注解映射/OAuth 状态机/配置替换警告。
- 实机 flow：添加一个需 OAuth 的 mock server → authenticate → 下一轮工具出现；截图 2 张。
- 安全：未信任 server 不自动执行；环境变量不出现在日志/导出。

**风险**：安全面最大；默认拒绝优先；任何自动批准都要有用户可见的信任来源。

### Q9 — 外壳可靠性与打磨（约 1 周）

> 2026-10-21：**Q9 续项垂直切片已立项并收口 [BLOCK-223](./block-223-q9-desktop-shell-plan.md)（completed）**——系统通知（回合完成/失败/待审批；聚焦抑制 + 3s 去重）+ 托盘最小化（`closeToTray` 默认关，关窗=隐藏）+ 退出摘要（活动计数 → 取消 / 最小化到托盘 / 停止并退出）。**reopen**：模型选择器深度（D1/D2/D4）、电脑控制 sidecar（E7/L4）、崩溃同意（K2）、首启揭示（K9）、通知中心/免打扰、摘要逐项操作。
>
> 2026-10-21：**模型选择器 D1+D2 已立项并收口 [BLOCK-224](./block-224-q9-model-selector-depth-plan.md)（completed）**——目录状态诚实（加载/发现失败/缺密钥/隐藏逐行可见）+ 每模型可见性/上下文/默认思考档；**reopen**：D4 Auto（按任务/附件自动选模）、低峰折扣、Workspace 权限、价格用量、发现缓存 TTL。
>
> 2026-10-21：**D4 Auto 已立项并收口 [BLOCK-225](./block-225-q9-auto-model-plan.md)（completed）**——有图→vision 绑定/能力；无图→agent 绑定/tools；回落当前；`userPrefs.autoModel` 默认关，发送时解析不改手动选择。**reopen**：复杂度分级/成本权重/审计落盘/自动档覆盖确认。
>
> 2026-10-21：**通知中心/免打扰已立项并收口 [BLOCK-226](./block-226-q9-notification-center-plan.md)（completed）**——标题栏铃铛/未读/列表（回合终态/待审批留痕）+ `quietHours` 只压系统 toast；**reopen**：点击跳转/系统历史/审批穿透/声音/类型开关/跨设备。
>
> 2026-10-21：**K9 首启角色揭示已立项并收口 [BLOCK-227](./block-227-q9-onboarding-role-reveal-plan.md)（completed）**——欢迎页一次性三卡 + 显式「开始使用」，`roleRevealSeen` 落盘；**reopen**：分步引导/数据导入/动画/重播/插画。
>
> 2026-10-21：**K2 崩溃同意/本地提示已立项并收口 [BLOCK-228](./block-228-q9-crash-consent-plan.md)（completed）**——crashReporter 仅本地、session-health 异常退出检测、dump 文件名清单、`crashNotice` 偏好与横幅；**reopen**：minidump 栈解析/上传/崩溃率/版本聚合/自动诊断包。
>
> 2026-10-21：**E7 电脑控制（Windows 边界内）已立项并收口 [BLOCK-229](./block-229-e7-computer-use-plan.md)（completed）**——sidecar/axfixture 构建、host status、后端 status/probe、设置面板；**reopen**：macOS 构建/权限、PiP、真实 click/type 端到端。
>
> 2026-10-21：**P4 数据模型第一片已立项并收口 [BLOCK-230](./block-230-qdomain-p4-modality-plan.md)（completed）**——modality 默认 general + pack `provides.modalities` + 未知回落；**reopen**：权限通用化/域中性归零/RS 保真/导出联邦基线/dataModelExtensions。
>
> 2026-10-21：**P4-C S5 已收口 [BLOCK-234](./block-234-qdomain-p4c-tail-plan.md)（active）**——result/RS 科学语义（compare/rerun/cohort/planner/selection/heavy/interpret）下沉 pack `provides.scientificProfiles`（pack 0.2.6），核心只留有界引擎与不变量；域中性 **103→48 处**；剩余 S6 前端/桌面 + 兼容白名单。**P4 仍 open**：权限/域中性归零/RS 保真/导出联邦基线/dataModelExtensions（其中权限已于 BLOCK-232 收口）。
>
> 2026-10-21：**P4-C 收尾 [BLOCK-234](./block-234-qdomain-p4c-tail-plan.md) completed（S2–S6）**——S6 前端/桌面 37 处清零，剩余 11 处 / 6 键为显式兼容白名单（permissions/guest/modality/schema/runtime-bundle/security-extension，门禁逐键一致）；pack 0.2.7 `provides.examplePrompts`。域中性 **179→11 处 / 85→6 键**。**无 active 工作包**；P4 余项=导出/联邦基线、dataModelExtensions（需独立阶段发令）。
>
> 2026-10-21：**P4-D 余项 [BLOCK-235](./block-235-qdomain-p4d-datamodel-plan.md) completed**——`dataModelExtensions` additive 扩展契约（pack 可新增 artifact 类型/字段，canonical SDC-0 profile 不可覆盖；bounded loader + SDC-0 校验；冲突/非法 fail-closed）+ 导出/联邦域中性基线。域中性保持 **11 处 / 6 键 compat**。**P4 数据模型/权限轨道结构余项收口；无 active 工作包；下一包需用户发令**。G0 开发期常态 · 不外推 packaged/Provider/GA。
>
> 2026-10-22 对账：Q9 八个垂直切片已完成；剩余 K1/K2/K3/K4/K9/D1/D4/E7/C14/L3/L4 见 §6.5 Q9-REM。

**目标**：把「长跑、离开窗口、出错、首启」这些边缘体验补到第一梯队。

**范围**
- D1/D2/D4/C14/E7/K1/K2/K3/K4/K9。
- **电脑控制启用（E7 扩展）**：构建 macOS/Windows sidecar；首调权限引导（屏幕录制/辅助功能）；PiP/控制面板；复用现有 8 个 `computer_*` 工具与 `ackToken` 两段确认；sidecar 缺失时诚实报错。输入注入属于信任内核，不交给第三方插件；自动化配方/视图可作为插件贡献。
- 模型选择器深度：逐模型 effort/context/visible、失效原因、加载失败、自动选择。
- 后续建议/提示词润色：本地启发式或小模型；失败保留草稿。
- 电脑使用画中画：实时屏幕 + 显示/隐藏/会话级隐藏。
- 分段错误边界：应用/页面/预览/轮次/工具。
- 退出摘要：运行/后台/排队/等待交互计数；停止并退出/最小化到托盘。
- 系统通知：轮次完成/失败/权限/提问；托盘最小化。
- 崩溃同意 + 本地解析（可选，机制借、代码不搬）。
- 首启角色揭示/数据导入：只做 Petri 版本，不做 Qoder 复刻。

**验收**
- 组件/纯函数测试：退出计数、通知路由、错误边界、模型状态。
- 实机 flow：长任务运行中退出 → 摘要 → 最小化 → 完成通知；截图 3 张。
- 诚实边界：崩溃解析不可用时只报文件名，不伪造栈。

**风险**：托盘/通知跨平台差异；不要在 G0 碰更新/Provider；崩溃 wasm 许可需另行评估。

### 6.5 剩余队列（2026-10-22 对账，串行）

> 本表把「已立项包未覆盖 / 整波未开工 / 已交付面收尾」收敛为一处；排队序以本表为准，执行仍按单工作包串行与立项检查单。量级继承母纲颗粒度，不含返工与 G1+。

| 序 | ID | 剩余内容 | 依赖/边界 | 量级 |
| --- | --- | --- | --- | --- |
| 1 | Q1-REM **（completed · BLOCK-244 · 2026-10-22）** | 已交付：A1 逐工具审批门；A5 同参连续 N 次循环检测+继续/终止；A8 逐工具 allow/ask/deny 完整面；C5 workspace-checkpoint 编辑重发；C19 AskUserQuestion；D3 完全访问确认层；A7 sideTask 变体。仍 reopen：A2 模型/本地意图解释（本轮为确定性解释）；PAT/Lark/协作按 §2.6 不复刻 | BLOCK-243/244 已闭环；A9/A10 不重建 | 2–4 天 |
| 2 | Q2 **completed（首切片 BLOCK-245；余项 BLOCK-246；Q2-REM BLOCK-255 · 2026-10-25 全闭环）** | 已交付：三通道并一 + `@` 八源同源聚合（C15 ✅）、上限诚实化 + 文件夹/选中代码/应用快照（**C16 ✅**）、速记板（016）、划词动作生产者、消息动作注册表（+加入上下文/评价 017）、图片预览（保存/多图/预设，**C11 ✅**）、计划反馈（**B2 ✅**）、会话摘要。**已全部闭环**：C4 逐消息统计（**BLOCK-255**：统计动作/面板 + `meta_json.usage` + 实时 `runUsage` 累加）、C17 会话拖入 composer（**BLOCK-255**：唯一 `ComposerContextItem` 通道 + 有界摘要；当前会话拒自引用）；C12/C13 已随 BLOCK-254 → ✅ | 后续条目一律挂单一 ContextItem 通道；批注类并入 Q6，不另立捕获通道 | 已完成 |
| 3 | Q2b **（completed · BLOCK-247 · 2026-10-23）** | 已交付：`web_search` + `web_fetch`（实际 provider=SearXNG，未配置=明确拒绝而非空结果）+ 唯一出网口（协议/凭据/私网·云元数据拒绝/DNS 二次校验/重定向逐跳/字节截断/content-type）+ 设置页 + 默认关授权族 + 来源/成本审计 + 实机亮暗各 23/23；UI-557 verified；L1/L2 保持 🟡（provider 方言/权威度未做） | Q2 来源标签最小投影已兑现 | 已完成 |
| 4 | Q3 **completed（BLOCK-248 · 2026-10-23）** | C1 对账（MessageRail 已在）；C2 活动卡对账 + 无 diff 诚实态；C3 事件级轨迹+筛选+recordedOnly；H3 证据面事件聚合；K1 轮次/工具级边界（应用级仍缺） | Q1/Q2b 事件；与 Q5 evidence tab 合并 | 已完成 |
| 5 | Q4a **completed（BLOCK-249 · 2026-10-23）** | C7 暂停/恢复；C10 团队活动；F1 roster/stop-all/部分回执；F3 结构化输出；F4 工具约束；F5 journal；F9 CodebaseInvestigator | Q3 团队活动可见 | 已完成（UI-559 已 verified · BLOCK-250 拆重渲染环；亮/暗各 20/20） |
| 6 | Q7 **（completed · BLOCK-256 · 2026-10-25）** | goal 持久状态机 + `create_goal`/`get_goal`/`update_goal` 三工具；goal 用量取真实 `ai_usage`，80% usageLimited / 100% budgetLimited，关联 schedule 提交前跳过（不硬熔断运行中 loop）；schedule 持久计划 + 10s runner 复用既有 `POST /api/ai/agent` + 任务看板 + `/schedule` composer 入口 + reminder 进通知中心；隔离 9223 亮/暗各 **21/21**（`acceptance/block-256/q7-live{,-dark}.json`）。reopen=cron/时区/跨设备/overlap/失败重试/agent 唤醒 | Q4a 已完成 | 已完成 |
| 7 | Q4b **（completed · BLOCK-262 · 2026-10-25）** | F8 已交付：node:vm 确定性沙箱（13 类禁词静态扫描 fail-closed + realm 摘除真 Date/Math.random；ESM 子集仅 export const meta/export default）+ runner 六原语（agent/parallel/pipeline/phase/log/budget；agent() 唯一经导出的 launchSubAgent，不建第二执行器）+ 并发帽/总代理数帽/预算硬停（超出拒绝、运行中不强杀）+ journal.jsonl 血缘 + resumeFromRunId 前缀复用 + opt-in env 默认关 + dryRun 成本预估；零新依赖零迁移（run 状态落 <dataDir>/workflows/<runId>/）。证据=Node 契约 25+12+7 全绿 + 邻域 85/85（team/spawn/工具计数/spawn 深度）+ 隔离后端 mock provider 实机 **11/11**（fan-out 全链/伞 task 血缘/真实 runAgentLoop 打 mock/预算硬停/cancel/dryRun 零执行；acceptance/block-262/workflow-live.json）+ closeout 十三门。reopen=DAG 可视化编辑面/Qoder 全量语法/worker_threads 进程隔离/schedule 触发接线/run_workflow agent 工具 | Q4a 后单列 ✓；P0 对账已划清与 workflowTemplates 数据面的隔离 | 已完成 |
| 8 | Q5-REM **（completed · BLOCK-253 + BLOCK-257 · 2026-10-25 尾包收口）** | 已交付：B3/H4 计划修订 tabs（实机 14/14）、E4 文件管理器 bridge/IPC 实机、E1 入口统一第一步（标题栏菜单聚合）、F7 ArtifactPinPane 主区/副栏最大化（6/6 测试）；**BLOCK-257 尾包**：宿主「更多工具」菜单 portal 修复（终端打开后可再次弹出）、**E9 终端双 pane 分屏**（active+secondary 独立 tab/xterm/pty）、**F7 钉住/最大化实机腿**（亮/暗各 17/17）；H3 已随 Q3。仍 reopen：E1 跨宿主渲染合并（**另立设计包**=backlog 🗃 C-41）、通用 pane 模型与三 pane/拖拽比例/会话恢复（=🗃 C-42） | BLOCK-216 主体已完成；BLOCK-253/257 已闭环 Q5 可安全项 | 尾包已完成 |
| 9 | Q6-REM **（completed · BLOCK-254 · 2026-10-25 P8 收口：A 档 + B-1～B-5 全闭环 + 实机亮/暗 + closeout 十三门 PASS）** | 已销项（母纲滞后项）：C13 速记板本体（BLOCK-246 已交付）、UI-546 实机腿（BLOCK-252 verified）。**A 已闭环**：E5 文字（`text` 契约/渲染/工具条/列表 + placeholder 语义分支）、Agent 批注读取工具（`result_annotations_list`，projectId 必填 fail-closed、有界、只读 R1；工具 84→85）。B 档五项已全闭环并过实机（B-1=**E5 马赛克**：`MOSAIC_DISCLOSURE` 单一措辞源 + hint/overlay title/prompt/placeholder 四处一致 + `backdrop-filter` 缺失时不透明色块降级 + 反向措辞守卫；实机视觉留 P8）、**撤销重做**（B-2 已闭环=仅本次会话/仅当前 scope/最近 10 次的前端补偿栈，删除补偿按原内容重建为新 id 并如实标注；**redo 非范围**，理由=不对称补偿会产生 id 漂移链）、**文本选中批注**（B-3 已闭环=`text-selection` + `anchor(text-range)`，与 rect 契约级互斥；迁移 018 只加 `anchor_json`；选区「批注」按「有路径+有行号+有出口」解禁，无行号视图禁用并说明；**v1 不做行内高亮**）、**速记板图片批注**（B-4 已闭环=surface `scratchpad-entry` + `entryId`，与 filePath/artifactId/revisionId 互斥；迁移 019 只加 `entry_id`；速记面板缩略图→大图叠加层复用批注宿主；**删除条目不清批注**留 reopen）、**PPTX/DOCX/XLSX**（B-5 已闭环=锚点加 `unit(line/paragraph/row)`，docx/pptx/odt/odp 按段落批注、xlsx/ods 按行批注；零新依赖不做版式渲染；无回调时退回 `<pre>` 零回归；**段落/行序会随文档改动漂移**，无失效检测留 reopen）。C 阻塞（另立契约包）：E5 画笔（rect-only 几何需契约 v2）=backlog 🗃 C-43、pack iframe 批注窄桥（契约冻结 + 写权限边界）=🗃 C-44 | BLOCK-219/238 主体已完成；P2b/Q5 已就绪；逐项判定见 [BLOCK-254 §2–§3](./block-254-q6-rem-plan.md)，执行记录见 §9 | B 档 1 周+实机；C 档另包 |
| 10 | Q8-REM **（completed · BLOCK-258 · 2026-10-25）** | 已交付：**SSE 传输**（SDK 自带 SSEClientTransport，零新依赖）+ **HTTP/SSE 自定义凭据 headers**（AES 密文落盘、状态仅键名、导出剥离、导入按 id 保留、CRLF/保留头拒绝）+ **OAuth 本地撤销/重新授权**（清 tokens/pending/verifier，默认保留 client；服务端令牌过期前可能仍有效如实声明）；隔离 9223 亮/暗各 **18/18**（`acceptance/block-258/q8rem-live{,-dark}.json`）。仍 reopen：J2 技能自进化建议 / J6 Agent builder（可选、另包）、RFC 7009 服务端令牌撤销、多账号并存、SSE server 端、J4 agent 侧 authenticate 工具与项目级默认策略；真实 provider 矩阵/packaged 签名=G1+ | Q8 主体已完成；G1+ 不计 | 已完成（2–4 天实际） |
| 11 | Q9-REM **（closed-as-adjudicated · BLOCK-259 + BLOCK-260 + BLOCK-261 · 2026-10-25）** | 已交付：**K4** 通知点击/单条已读/四类开关/声音、**C14** 「润色/建议追问」+ chips 按结果/代码/失败切换、**D1** 模型价格显示、**K3** 退出摘要逐项查看 + **逐项取消/停止**（复用既有取消端点，零新 IPC；409 如实回显）、**K2** 本地 minidump 摘要（零上传）。**BLOCK-261 十一项逐条判档**：K1/K2/K3 → ✅；余项分三档不再混写「未做」——①**平台/外部条件**（入册 [backlog ⛔ D-05](./pending-work-backlog.md)）：E7 macOS 与真实 click-type、L4 macOS sidecar（需 Mac 硬件；非交互桌面 UIA `target_not_found`）、K4 OS 级通知历史（归操作系统）、D1 低峰计价（provider 侧无本地真值）；②**G1+ 出籍**：K2 dump 上传（`uploadToServer:false` 常驻）；③**产品包候选（启动需裁决+立项，入册 [backlog 🗃 C-35～C-40](./pending-work-backlog.md)）**：C-35=K9 分步引导与外部配置导入「应用面」（preview 面已在 `routes/external-import.js`）、C-36=C14 模型生成建议/自动润色 + D4 复杂度·成本权重·审计·覆盖确认、C-37=D1 Workspace 权限规则来源与定价缓存、C-38=E7 PiP、C-39=K4 审批卡深度定位、C-40=L3 浏览器连接器（整包体量）。隔离 9223 亮/暗各 11/11（BLOCK-259）、14/14（BLOCK-260）、**18/18**（BLOCK-261）。漂移纠正：§6.5 曾漏记 K4 余项 | Q8 后；可与 Q5/Q6 余项互换；平台/G1+ 项不计 | **长尾已裁决完毕**；下一包只从上面三档另立项 |
| 12 | P4-REM **（completed · BLOCK-263 · 2026-10-25）** | 已交付：history tab 全链（有界端点 6/6 + 桥 17/17 + pack 0.2.3 声明渲染器 + 实机 contributions 透出）；裁决落档=写面四 tab（selection/revisions 写/annotations/export）出籍 C-44、域中性 11 处/6 键**保留**（schema 回填/legacy 别名/安全边界/制品契约——清零即破坏存量，基线=显式兼容终态）、methods 数据面已达成；真实结果页实机腿 R 未装如实顺延（UI-526 重开条件不变，r.installed=false 实测登记）。证据=Node 6/6 + 前端 17/17 + 隔离后端实机 6/6（acceptance/block-263/p4rem-live.json）+ closeout 十三门。**§6.5 串行队列就此清零** | 母纲硬约束=最后 ✓（串行队列最后一项收口） | 已完成 |
| V | V-REM **（completed · BLOCK-252 · 2026-10-24）** | 已交付：UI-544/545/546 实机腿（pack tabs、结果面 compare、图形批注亮暗各 23/23） | 代码+单测已绿；纯验证债已清 | 已完成 |

> 推荐执行序（2026-11-24 纠错：本行写于收口前未随收口更新，系过期推荐——**Q4b（BLOCK-262）/Q9-REM（BLOCK-259/260/261）/P4-REM（BLOCK-263）均已收口，§6.5 串行队列清零**，见 §6.5 表与 §12；后续候选走 backlog/候选池逐项裁决，不再按本行排队。

## 7. 波次依赖与排序

```
Q0（基线）
 ├─▶ Q1（信任/审批）──┐
 ├─▶ Q2（上下文/捕获）─▶ Q2b（联网检索/抓取）──┴─▶ Q3（轨迹/证据）
 ├─▶ Q4a（团队）──▶ Q4b（工作流，单列）
 │        └─▶ Q7（定时/目标）
 ├─▶ Q5（统一工作面）──▶ Q6（批注/学习闭环）
 └─▶ Q8（MCP/治理）──▶ Q9（外壳/打磨）

Q-DOMAIN（垂直去核化，跨波次）
 Q0.5（插件 ADR）
  ├─▶ P1（skills）─▶ P2（prompt/UI actions）
  ├─▶ P3（methods/learning/legacy registry）
  └─▶ Q5（view/result surface host）─▶ P2b（生信 Result Surface）─▶ Q6
                                                   P4（data model/permissions）最后
```

- **硬依赖**：Q0→全部；**Q0.5（插件 ADR）→ Q5/Q8 的 host 契约**（不占产品波次、零产品代码）；**Q0.5→Q-DOMAIN P1/P2**；Q2→Q2b（上下文标签/来源展示）；Q1→Q3（审批事件进轨迹）；Q2b→Q3（检索/抓取事件进轨迹）；Q3→Q4a（团队活动可见）；Q4a→Q7（定时多代理任务）；**Q-DOMAIN P2→Q5（UI action contribution）；Q5→P2b（result surface host）→Q6（批注）**；Q8→Q9（扩展安装安全面）；**Q-DOMAIN P4 必须最后**。
- **软依赖**：Q1 与 Q2 可并行（文件面不同）；Q2b 与 Q8 的 provider 信任/凭据治理协同（DeepSeek 单 provider 可先落地，多 provider/OAuth 等 Q8）；Q-DOMAIN P1/P2 可独立于 Q1/Q2b 推进；Q4b 可在 Q4a 后独立立项；Q9 最后。
- **推荐顺序**：Q0 → Q0.5 → **Q-DOMAIN P1** → Q1 → Q2 → Q2b → **Q-DOMAIN P2** → Q3 → Q4a → Q7 → Q5 → **Q-DOMAIN P2b** → Q6 → **Q-DOMAIN P3** → Q8 → Q9 → **Q-DOMAIN P4**；Q4b 在 Q4a 收口后另行发令。
- **插队规则**：若用户实机反馈「审批看不懂/上下文引用丢/任务停不下来」，优先 Q1/Q2；若联网检索/抓取是当前痛点，Q2b 可紧跟 Q1，但必须先有来源标签与抓取安全门（Q2 最小投影）；**若生信结果页是当前产品重点，Q5→P2b 可提前到 Q2b 之后，但 P2b 不得早于 Q5 host，Q6 不得早于 P2b**；若定时分析是当前科研痛点，Q7 可提前到 Q4a 后。

## 8. 每波验收与证据规范

| 项 | 要求 |
| --- | --- |
| 立项 | 独立 BLOCK（或 UI 轨，若单面单会话可收口）；plan 写明范围/非范围/依赖/验收/完成语义；用户发令留痕 |
| 测试 | 后端契约/纯函数测试 + 前端组件测试；定向 `npm run test:changed`；`quality:types`/`quality:lint` 绿 |
| 实机 | `dev-verify` flow + 9223 测试实例；截图/断言 JSON 落 `acceptance/<block-id>/`；无实机证据不得 `verified` |
| 台账 | 同提交更新 `docs/ui-productization-audit.md` 的 `UI-###`；状态 `in_progress` → `verified` 必须有实机证据 |
| 矩阵 | 收口时回写 Q-MATRIX 对应行：状态、证据、波次；不得删行；⛔ 需写理由 |
| 门禁 | `npm run docs:check`、`npm run ui:audit:check`、`npm run hygiene:check`；收口跑 `npm run closeout` |
| 诚实 | 空/载/错/部分态必须可见；不得把未跑/跳过/复用证据写成 freshly passed |

## 9. 度量与棘轮

- **Q-MATRIX** 是对标检查表，不是第二套评分卡；外层分数仍用 `scripts/block195-anchors.mjs` 的竞争力锚点。
- 每波至少新增 1 条机械锚（unit/frontend/evals/live）覆盖该波的核心行为；锚点加入 `evals/anchors/competitiveness-8d.json` 的对应点位，跑 `--update` 后 `--check` 对账。
- UI 变化必须有 1 条 dev-verify flow；flow 覆盖「打开 → 操作 → 状态可见 → 失败/空态」至少两条路径。
- 矩阵状态变更纳入 `docs:check` 人工复核；任何「从 🔴 直接标 ✅」必须附实机证据，否则视为虚假收口。

## 10. 明确不做（阶段禁区与反模式）

1. **不做 Qoder 视觉复刻**：不复制其配色/布局/字体/组件皮肤；一律 Petri design token。
2. **不做云侧**：账号/额度/积分/数据政策/云自动化/remote worker/Cosy 签名/UMID/更新流水。
3. **不做 G1+**：Provider 矩阵/公证签名/GA/packaged 验证/远程发布。
4. **hooks 产品化**：仍按 `stage-3-4-execution-runlist.md` ⛔，需用户显式解锁才立项；Q3 只渲染已有事件，不建 hook 系统。
5. **i18n 资源层**：⛔，需用户显式解锁。
6. **Worktree**：G0 deferred，不重启；Q4 只用进程内子代理隔离。
7. **桌面宠物/伴随活动/实时语音浮层/速记浮窗**：与 Petri 人设不符；速记只做应用内面板，不做独立浮窗。
8. **不做 Qoder 的 13 个 model purpose、BYOK 多模型顾问、Advisor 工具**：Petri 已有 model role bindings；不重复造。
9. **不做无限「加映」**：每波范围以 plan 为准；新想法进 Q-MATRIX 候选或 backlog，不夹带。
10. **不为转绿造锚/删行**：矩阵只增不删；状态变更必须有证据。
11. **不做 Qoder 云搜索照搬**：DeepSeek Search/Fetch 是用户自配的可选外部 provider（默认关、出站审计、成本可见），不是 Petri 云服务；不引入 Qoder 账号/额度/数据政策。真实调用需用户显式预算，失败/空结果不伪装成成功。
12. **不把信任内核插件化**：审批/策略、事件账本、数据/产物真值、模型网关/凭据、IPC 安全边界不可由第三方插件替换；插件只做边缘贡献（§2.5 B 口径）。
13. **不复刻 Qoder 专属外部接口**：Qoder webSearch/imageSearch 端点、`/sdk/browser-use/v1`、`@qoder-space/browser-use`、云模型路由/账号/额度、marketplace、cloud collaboration/QMind/Sites/cloud-automation、update/signing/UMID/SecurityGuard、ImageGen/VideoGen 一律不复刻；只借行为合同，改用 Petri 自有实现或用户自配第三方 provider（默认关、可审计）。
14. **不做通用化结果页**：Result Studio 是**生信专属产品面**；由 pack 提供 `resultSurfaces`，核心只做 artifact/truth/evidence/repository host；pack 缺失时不伪装通用结果页，不得把生信结果页压成通用文件浏览器；结果真相永在核心，不搬进 pack。

## 11. 立项与下一步

- **Plan ID**：`QODER-ESSENCE-ABSORPTION`；kind=`vision`；status=`planned`；truthDomain=`qoder-essence-absorption`；entrypoint=`docs/README.md`。
- **母纲**：`AGENT-COMPETITIVENESS-PROGRAM`（方向）；本文件是 Qoder 样本的增量，不重开 CP-1–CP-22。
- **建议首波**：**Q0.5（插件 ADR，0.5–1 天）+ Q-DOMAIN P1（skills 去核，1–2 周）**——先把 host 契约和生信 skills 落进 pack，再按 Q1（信任与审批）→ Q2b（联网检索）→ Q5（工作面 host）→ Q-DOMAIN P2b（生信 Result Surface）→ Q6 推进；Q-DOMAIN P2/P3 可穿插，P4 最后。
- **发令方式**：Q-DOMAIN P1 可独立立项为 BLOCK（P0 ADR / P1 实现）；Q1/Q2b 各自独立发令；**结果页 P2b 不得早于 Q5 host，Q6 不得早于 P2b**。
- **当前状态（2026-11-24 对齐注记：本行「P4 剩余结构项仍 open」系滞后文本，§6.5/§12/矩阵 ✅95 与 BLOCK-263 收口为准——P4-REM 已 completed、§6.5 串行队列清零）**：本文件为 planned（方向母纲）；**Q5（BLOCK-216）、P2-UI（BLOCK-217）、P2b 垂直切片（BLOCK-218）、Q6 批注垂直切片（BLOCK-219）、P3 垂直切片（BLOCK-220）、Q8 治理垂直切片（BLOCK-221）、Q9 边界垂直切片（BLOCK-222）、Q9 续项垂直切片（BLOCK-223）、模型选择器 D1+D2（BLOCK-224）、D4 Auto（BLOCK-225）、通知中心/免打扰（BLOCK-226）、首启角色揭示（BLOCK-227）、崩溃同意/本地提示（BLOCK-228）、E7 电脑控制 Windows 切片（BLOCK-229）、P4 数据模型第一片（BLOCK-230）均已收口（completed）**。P4 剩余结构项（权限通用化/域中性归零/RS 保真/导出联邦基线/dataModelExtensions）仍 open，需独立阶段发令。P3 余项（`_pythonEquivalent` 脚本模板/`artifact-profiles`/`agent-workflow`/`learning`/`result-*-tools`）、Q6 余项（六种图形工具/文本批注与速记板/Office/pack 面批注）、P2b 全量高级 tab 迁移、E7 的 macOS/PiP/端到端控制为 reopen。G0 开发期常态 · 不外推 packaged/Provider/GA。

## 12. 附：Q-MATRIX 更新记录

| 日期 | 波次 | 变更 | 证据 |
| --- | --- | --- | --- |
| 2026-10-25 | P4-REM | BLOCK-263 收口：**E13 🟡→✅**（result body + code/compare/lineage/history 四只读 tab 由 pack 渲染；methods 数据面已 pack 化；写面四 tab 出籍 C-44；域中性 6 键裁决保留为显式兼容终态）；history=补有界端点 + 桥 + pack 0.2.3；实机=真实 pack contributions 透出/端点真实 DB 倒排/job 隔离/R 未装如实登记；矩阵 **✅74 / 🟡21 / 🔴0 / ⛔7 = 102**；**§6.5 串行队列清零** |  §6 +  |
| 2026-11-21 | 治理归位包 | **Q-MATRIX 机械重判档**：C-35~C-44 经 BLOCK-264/265 全量交付（backlog ✅ 在案+定向 95/95+前端 51/51），对应 11 行 🟡→✅；矩阵 **✅86 / 🟡9 / 🔴0 / ⛔7 = 102**；保留 🟡=A2/E12/J2/J4/J6/L1/L2/L5/L6（无候选池承接 reopen） | §3 + |
| 2026-10-25 | Q4b | BLOCK-262 收口：**F8 工作流脚本 🔴→✅**（node:vm 确定性沙箱 + agent/parallel/pipeline/phase/log/budget 六原语 + 帽/journal/resume + opt-in 默认关 + dryRun；launchSubAgent 唯一执行路径零旁路）；证据=Node 25+12+7 + 邻域 85/85 + 隔离后端 mock 实机 11/11（acceptance/block-262/）；矩阵 **✅73 / 🟡21 / 🔴0 / ⛔7 = 102**（🔴 清零） | `docs/block-262-q4b-workflow-scripts-plan.md` §9 + `acceptance/block-262/workflow-live.json` |
| 2026-10-25 | Q9-REM | BLOCK-261 余项逐条裁决与出籍（十一项：K1/K2/K3/K4/K9/C14/D1/D4/E7/L3/L4）：**K1 🟡→✅**（应用级边界=主窗与 `/window/*` 两棵树外层，五级齐）、**K2 🟡→✅**（行定义 consent+本地解析已齐；上传= G1+ 阶段禁区出籍）、**K3 🟡→✅**（逐项取消/停止复用既有 `/api/tools/cancel/:id` + `/api/ai/agent/task/:id/cancel`，零新端点零新 IPC；409 如实回显；顺带修 `listPendingApprovals` 恒空 taskId）；其余八项保持 🟡 并列明归属档（OS 通知历史/低峰计价/macOS 构建/真实 click-type=外部或平台；K9 引导与导入应用面/C14 模型生成建议/D4 成本·复杂度·审计·覆盖确认/D1 权限与缓存/E7 PiP/K4 审批卡定位=产品包候选；L3=另立大产品包）。同批纠正 §6.5 漏记 K4 余项。矩阵 **✅72 / 🟡22 / 🔴1 / ⛔7 = 102**；实机亮/暗各 **18/18**（`acceptance/block-261/q9rem-adjudication-live{,-dark}.json`；截图 unavailable，审批项与 K1 边界不在实机腿内并留痕） | `docs/block-261-q9-rem-adjudication-plan.md` §0/§1/§1b + `test/block261-q9-rem-adjudication.test.mjs`（6/6） |
| 2026-10-25 | Q9-REM | BLOCK-260 余项切片：**K3** 退出摘要逐项查看（有界、无参数正文、跳转结果面/会话）、**K2** 本地 minidump 摘要（模块/异常/系统/进程，零上传）、**C14** 追问按结果/代码/失败切换；隔离 9223 亮/暗各 **14/14**；K2/K3/C14 保持 🟡（上传/逐项停止/模型生成建议未做）；矩阵 **✅69 / 🟡25 / 🔴1 / ⛔7 = 102**（计数不变） | `docs/block-260-q9-rem-tail-plan.md` §2 + `acceptance/block-260/q9rem-tail-live{,-dark}.json` |
| 2026-10-25 | Q9-REM | BLOCK-259 最小切片：**K4** 通知点击跳转/单条已读/四类开关/声音偏好、**C14** 消息「润色/建议追问」（有界模板只填输入框）、**D1** 模型价格显示（`/api/ai/pricing` 单一源）；隔离 9223 亮/暗各 **11/11**；三项保持 🟡（余项列明）；矩阵 **✅69 / 🟡25 / 🔴1 / ⛔7 = 102**（计数不变） | `docs/block-259-q9-rem-slice-plan.md` §2 + `acceptance/block-259/q9rem-live{,-dark}.json` |
| 2026-10-25 | Q8-REM | BLOCK-258 收口：**SSE 传输**（SDK 自带 SSEClientTransport，零新依赖；SSE GET/POST 全链）+ **HTTP/SSE 自定义 headers**（AES 密文、状态仅键名、导出剥离、导入按 id 保留、CRLF/保留头拒绝）+ **OAuth 本地撤销/账号切换**（清 tokens/pending/verifier，默认保留 client；UI 断开/重新授权）；隔离 9223 亮/暗各 **18/18**；**J4 保持 🟡**（agent 侧 authenticate 工具与项目级默认策略未做）；矩阵 **✅69 / 🟡25 / 🔴1 / ⛔7 = 102**（计数不变） | `docs/block-258-q8-rem-mcp-tail-plan.md` §4 + `acceptance/block-258/q8rem-live{,-dark}.json` |
| 2026-10-25 | Q5-REM | BLOCK-257 尾包收口：**E9 🟡→✅**（底部终端双 pane：active+secondary 独立 tab/xterm/pty；无第二 tab 自动补开；点分屏 tab 交换；关闭/切换收敛）、宿主「更多工具」菜单 portal 修复（终端打开后可再次弹出）、**F7 钉住/最大化实机腿**（合成 job → 钉住 → 主/副最大化 → 恢复，亮/暗各 17/17）；F7 保持 🟡（通用 pane 模型 reopen）；矩阵 **✅69 / 🟡25 / 🔴1 / ⛔7 = 102** | `docs/block-257-q5-rem-tail-plan.md` §4 + `acceptance/block-257/q5rem-live{,-dark}.json` |
| 2026-10-25 | Q7 | BLOCK-256 收口：**B4/B5/B6 → ✅**（goal 持久状态机 + 三工具 + 真实 ai_usage 用量/预算 + 调度提交前预算跳过）、**I1/I2/I3/I5 → ✅**（schedule 持久计划 + 10s runner 复用既有 agent task 链 + 看板 + `/schedule` + 提醒通知）；矩阵 **✅68 / 🟡26 / 🔴1 / ⛔7 = 102** | `docs/block-256-q7-automation-goals-plan.md` §7 + `acceptance/block-256/q7-live{,-dark}.json` |
| 2026-10-25 | Q2-REM | BLOCK-255 收口：**C4 🟡→✅**（消息统计动作/面板 + loop usage 合计落 `meta_json.usage` + 实时 `runUsage` 累加）、**C17 🟡→✅**（会话行拖入 composer，唯一 `ComposerContextItem` 通道 + 有界摘要；当前会话拒自引用）；矩阵 **✅61 / 🟡30 / 🔴4 / ⛔7 = 102** | `docs/block-255-q2-rem-plan.md` §7 + `acceptance/block-255/q2rem-live{,-dark}.json` |
| 2026-10-25 | Q6-REM | BLOCK-254 收口：**C12 🟡→✅**（文本选中批注 `text-selection` + 行号锚点）、**C13 🟡→✅**（速记图片批注 `scratchpad-entry`）；E5 保持 🟡（已补文字/马赛克/文本锚点/Office/撤销/Agent 读取，仍缺画笔契约 v2 与 pack iframe 桥）；另回写 Q2b（BLOCK-247）与 V-REM（BLOCK-252）completed；矩阵 **✅59 / 🟡32 / 🔴4 / ⛔7 = 102** | `docs/block-254-q6-rem-plan.md` §9 + `acceptance/block-254/` |
| 2026-10-20 | Q0 | 初始 89 点矩阵落档；✅24 / 🟡40 / 🔴19 / ⛔6（机械计数） | 本文件 §5；Qoder 反编译树 + Petri UI 台账/组件核对 |
| 2026-10-20 | Q0.5/Q2b | 增补插件架构 B 口径（§2.5）、L 组矩阵 L1–L7（联网搜索/抓取、浏览器、电脑控制、插件宿主/权限、生成式媒体 ⛔）、C19/E12/B6/F9 补漏、Q2b DeepSeek Search/Fetch provider 合同与安全红线；矩阵 **89→100**（✅24 / 🟡46 / 🔴23 / ⛔7） | 本文件 §2.5/§5-L/§6-Q2b；DeepSeek 官方 Search/Fetch 指南 + Qoder 反编译树 + Petri 实码 |
| 2026-10-20 | Q-DOMAIN/E13/L8 | 用户强调结果页必须生信专属：新增 E13 Result Studio 生信结果面 + L8 垂直领域完全插件化；Q-DOMAIN P1–P4（P2b resultSurface，结果页保持生信 UX，核心只做 artifact/truth host）；矩阵 **100→102**（✅24 / 🟡47 / 🔴24 / ⛔7） | 本文件 §3-15/§6-Q-DOMAIN；Result Studio 实码 + domain-neutrality baseline 135/326/49 |
| 2026-10-20 | Q5 | BLOCK-216 收口：E2/E3 → ✅；E1 🔴→🟡（右轨统一，工作区模式/终端/侧聊仍各宿主）；矩阵 **✅26 / 🟡46 / 🔴23 / ⛔7 = 102**；E9 明确 deferred | `docs/block-216-q5-work-surface-host-plan.md` §7 + `acceptance/block-216/`（9223 live 19/19） |
| 2026-10-20 | Q-DOMAIN P2-UI | BLOCK-217 收口：L8 🔴→🟡（act 去域 + pack uiActions host；result/data model 仍核心）；矩阵 **✅26 / 🟡47 / 🔴22 / ⛔7 = 102** | `docs/block-217-qdomain-p2ui-actions-plan.md` §6 + `acceptance/block-217/`（9223 live 8/8） |
| 2026-10-20 | Q-DOMAIN P2b | BLOCK-218 垂直切片收口：E13/L8 更新（result mode 主 body 由 pack resultSurface 渲染；高级 tab 核心过渡）；矩阵不变 **✅26 / 🟡47 / 🔴22 / ⛔7**；真实 job live rider | `docs/block-218-qdomain-p2b-result-surface-plan.md` §6 |
| 2026-10-20 | Q9 | BLOCK-222 垂直切片收口：段落级错误边界（预览段）+ 可定位标注；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——K1/K2 部分落地（轮次/工具/应用级未做） | `docs/block-222-q9-segment-boundary-plan.md` §5 |
| 2026-10-21 | Q9/K3/K4 | BLOCK-223 续项垂直切片收口：系统通知 + 托盘最小化 + 退出摘要（活动计数 → 取消/托盘/停止并退出）；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——K3/K4 部分落地（通知中心/免打扰、摘要逐项操作未做） | `docs/block-223-q9-desktop-shell-plan.md` §7 |
| 2026-10-21 | Q9/D1/D2 | BLOCK-224 收口：模型目录状态诚实（加载/发现失败/缺密钥/隐藏逐行可见）+ 每模型可见性/上下文/默认思考档；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——D1/D2 部分落地（D4 Auto、低峰折扣、权限、价格未做） | `docs/block-224-q9-model-selector-depth-plan.md` §7 |
| 2026-10-21 | Q9/D4 | BLOCK-225 收口：按任务/附件每轮解析模型（vision/agent 绑定→能力→回落），`autoModel` 默认关、发送时解析不改手动选择；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——D4 部分落地（复杂度/成本权重未做） | `docs/block-225-q9-auto-model-plan.md` §7 |
| 2026-10-21 | Q9/K4 | BLOCK-226 收口：通知中心（铃铛/未读/列表/全部已读）+ `quietHours` 只压系统 toast、应用内留痕；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——K4 进一步落地（点击跳转/系统历史/审批穿透/声音未做） | `docs/block-226-q9-notification-center-plan.md` §7 |
| 2026-10-21 | Q9/K9 | BLOCK-227 收口：首启角色揭示（三卡 + 显式确认 + `roleRevealSeen` 落盘）；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——K9 部分落地（分步引导/数据导入未做） | `docs/block-227-q9-onboarding-role-reveal-plan.md` §7 |
| 2026-10-21 | Q9/K2 | BLOCK-228 收口：本地崩溃记录（不上传）+ 异常退出横幅 + dump 文件名清单 + `crashNotice`；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——K2 部分落地（栈解析/上传未做） | `docs/block-228-q9-crash-consent-plan.md` §7 |
| 2026-10-21 | Q9/E7 | BLOCK-229 收口：Windows sidecar 构建 + 状态/probe + 设置面板；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——E7 部分落地（macOS/PiP/端到端未做） | `docs/block-229-e7-computer-use-plan.md` §7 |
| 2026-10-21 | Q-DOMAIN/P4 | BLOCK-230 收口：modality 默认 general + pack provides.modalities + 未知回落；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——P4 第一片（权限/域中性/RS 保真/导出联邦未做） | `docs/block-230-qdomain-p4-modality-plan.md` §7 |
| 2026-10-20 | Q8 | BLOCK-221 垂直切片收口：MCP 凭据脱敏 + 服务级 allow/block + 投影过滤 + 策略路由；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——J3/J4 部分落地（无 OAuth、无深链安装、trust 未接审批） | `docs/block-221-q8-mcp-governance-plan.md` §5 |
| 2026-10-20 | Q-DOMAIN P3 | BLOCK-220 垂直切片收口：legacy 化石注册表删除（单一注册源）+ methods 引用/工具标签下沉 pack `provides.methods`；域中性基线 **261→208 处**（tool-registry 31 归零、methods-export 62→24）；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——L8 仍 🟡（data model 与脚本模板未下沉） | `docs/block-220-qdomain-p3-methods-plan.md` §8 |
| 2026-10-20 | Q6 | BLOCK-219 垂直切片收口：E5/C12 部分落地（PDF/图像**矩形**批注 + 加入任务；批次外=椭圆/箭头/画笔/文字/马赛克、文本选中批注、速记板 C13 随 Q2、PPTX/DOCX、pack 面）；**矩阵计数不变 ✅26 / 🟡47 / 🔴22 / ⛔7 = 102**——E5 仍 🟡（PPTX/DOCX 未覆盖），C12 仍 🟡（无速记/批注进侧聊） | `docs/block-219-q6-annotation-host-plan.md` §6 + `acceptance/block-219/`（13/13） |
| 2026-10-22 | Q6/Q8/Q1 汇总回写 | BLOCK-238 椭圆/箭头；BLOCK-239 HTTP OAuth；BLOCK-240 四 hint；BLOCK-241 懒加载；BLOCK-242 深链；BLOCK-243 审批契约+trust；A3/A4/A6/D2/J3/J5→✅，A2/A5/J4/L5→🟡，E5/E13/K*/D*/E7/L6/L8 现状更新；矩阵 **✅32 / 🟡47 / 🔴16 / ⛔7 = 102**；剩余队列 §6.5 | 各 BLOCK plan §收口 + `acceptance/block-243/`、`acceptance/ui-551/` |
| 2026-10-22 | Q1-REM | BLOCK-244 收口：逐工具审批策略 allow/ask/deny（A1/A8）、同参循环防护 `loop_guard`（A5，交互运行由 `repeated_tool_call` 硬停交棒审批层）、确定性意图 + sideTask 变体（A2 部分/A7）、AskUserQuestion（C19）、完全访问确认层（D3）、编辑重发 + checkpoint 回退（C5）；A1/A5/A7/A8/C5/C19/D3→✅，A2 仍 🟡（模型解释 reopen）；矩阵 **✅39 / 🟡42 / 🔴14 / ⛔7 = 102** | `docs/block-244-q1-rem-approval-tail-plan.md` §5 + `acceptance/block-244/`、`acceptance/ui-552/`（亮/暗 28/28） |
| 2026-10-24 | Q5-REM | BLOCK-253 收口：B3/H4 计划修订 tabs（批准后步骤替换 + 按版本复制/下载）、E4 文件管理器 bridge→IPC 实机（测试实例干跑 + 可见状态）、F7 ArtifactPinPane 主区/副栏最大化与恢复（6/6 测试）、E1 入口统一第一步（标题栏菜单聚合中心模式/终端/侧聊/右轨面，实机开合）；**B3/H4/E4 → ✅**，E1/F7 保持 🟡（跨宿主渲染合并/通用 pane 模型 reopen），E9 deferred；矩阵 **✅57 / 🟡33 / 🔴5 / ⛔7 = 102** | `docs/block-253-q5-rem-live-plan.md` §4 + `acceptance/ui-544-547-q5rem/`（亮/暗 14/14） |
| 2026-10-23 | Q2 余项 | BLOCK-246 收口：C13 速记板（迁移 016 旁路表 + store/route/面板）、C12 划词动作生产者（`selectionQuote` 首产）、C4 动作注册表（+加入上下文/评价，017 表）、C11 图片预览（保存/多图/预设）、B2 计划反馈（keep-planning 带意见）、C16 形态补全（文件夹/代码/快照）、C17 会话摘要；**B2/C11/C16 → ✅**，C4/C12/C13/C17 保持 🟡（余：结果统计 / 文本批注 / 图片批注 / 拖放）；矩阵 **✅43 / 🟡39 / 🔴13 / ⛔7 = 102** | `docs/block-246-q2-rem-plan.md` §5/§6 + `acceptance/ui-554/`、`acceptance/block-246/`（亮/暗各 19/19） |
| 2026-10-22 | Q2 首切片 | BLOCK-245 收口：三通道并一（拆前基线逐字不变）+ `@` 七源同源聚合 + 超限可见提示；**C15 🟡→✅**（一个入口装配上下文），**C16 保持 🟡**（上限诚实化已落地，文件夹整体/选中代码/应用快照仍缺）；矩阵 **✅40 / 🟡41 / 🔴14 / ⛔7 = 102**（同时纠正 §5 统计句仍停在 BLOCK-243 的 32/47/16 的漏回写） | `docs/block-245-q2-context-assembly-plan.md` §5 + `acceptance/ui-553/`、`acceptance/block-245/`（亮/暗各 22/22） |
| 2026-10-23 | Q2b | BLOCK-247 收口：**L1 联网搜索 🔴→🟡**（`web_search` 已交付：自建 SearXNG、默认关 + 显式授权、每条结果带来源主机名 + 成本入账、未配置＝明确拒绝 `web_search_not_configured`）、**L2 网页抓取 🔴→🟡**（`web_fetch` 已交付：唯一出网口 + SSRF 硬边界 + 重定向逐跳复检 + 流式字节截断 + 文本类 content-type）；与 §6-Q2b 口径三处差异（provider=SearXNG 不绑厂商 / 配置族名 `web-search` / 工具签名收窄）已就地标注；矩阵 **✅43 / 🟡41 / 🔴11 / ⛔7 = 102**（来源标签屏幕可见性已在收口补齐，UI-557 verified；实机亮/暗各 23/23） | `docs/block-247-q2b-web-access-plan.md` §5 + `acceptance/ui-557/`、`acceptance/block-247/`（亮/暗各 21/21） |
| 2026-10-23 | Q3 | BLOCK-248 收口：事件级轨迹——后端 `helpers/trajectory-events.js`（8 组分类/有界摘要/查询编排单源）+ `GET /api/ai/agent/trajectory`（会话+任务双鉴权、limit≤500、recordedOnly/availability）+ 右栏「轨迹」surface（9 筛选/跟随最新/失败定位/加载更早/模型 I/O 互链）+ 证据面执行事件聚合 + 写工具无 diff 诚实态 + 轮次/工具行 `SegmentBoundary`；**C1/C2/C3/H3 → ✅**（C1 对账=MessageRail 已在，不重复造），**K1 保持 🟡**（轮次/工具已补、应用级仍缺），C4 逐消息统计 reopen；矩阵 **✅47 / 🟡38 / 🔴10 / ⛔7 = 102**；实机亮/暗各 20/20（**离屏无窗**；截图如实 `unavailable`） | `docs/block-248-q3-execution-trace-plan.md` §6 + `acceptance/ui-558/`、`acceptance/block-248/` |
| 2026-10-23 | Q4a | BLOCK-249 收口：团队 roster（leader+members/角色/最近事件/结构化与 journal 徽标）+ 整体停止逐成员回执（实机 requested=1/alreadyFinished=2）+ 迭代边界暂停/恢复（实机 paused/running）+ profile tools.allow/deny（只收紧）+ 结构化输出（schema 子集/终态校验/纠正 ≤2）+ 运行级 journal（实机 3 行）+ investigator 角色；**C7/C10/F1/F3/F4/F5/F9 → ✅**；矩阵 **✅54 / 🟡36 / 🔴5 / ⛔7 = 102**；实机两会话亮/暗各 19/20（停止回执 UI 的 DOM 被既有重渲染环拖超时 → UI-559 in_progress） | `docs/block-249-q4a-agent-team-plan.md` §6 + `acceptance/ui-559/`、`acceptance/block-249/` |
