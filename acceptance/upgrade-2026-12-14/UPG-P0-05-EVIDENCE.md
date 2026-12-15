# UPG-P0-05 产品主路径收敛 — 收口证据

- 日期：2026-12-15；基线：`main@b458c800d`（UPG-P0-04 收口后）；用户发令：「UPG-P0-05 产品主路径收敛待发令 搞定这个」。
- 约束：不删历史/不重写 Git 历史；18 项未跟踪 WIP 零触碰；观感零代签（无逐项偏好裁决的保持 in_progress→明确 deferred）；不新增并列入口、不改既有裁决（主面外入口仅出裁决材料）；G1+ 不碰；0 新依赖。
- 证据：本文件 + `UPG-P0-05-GOLDEN-PATH.json`（+ `upg-p0-05-golden-path/*.webp` 13 张截图）+ `UPG-P0-05-LEDGER-DISPOSITION.json` + `UPG-P0-05-MAINPATH-CONVERGENCE.json` + `UPG-P0-05-DEFAULTS-AUDIT.json`。

## 1. Golden Path 实测 flow（任务 1）

**定义（8 阶段）**：安装/首启 → 模型配置 → 项目/任务 → 目标 → 执行 → 审批 → 产物 → 审计/复现。
**实现**（可重复 · 隔离数据 · 9223 离屏无窗纪律）：

- `scripts/upg-p0-05-golden-gateway.mjs`：本地确定性 OpenAI-compatible 脚本适配器（**不冒充真实 Provider**）：`create_goal` → `workspace_write(.petri/MEMORY.md)`（触发动态防护审批）→ 放行后同参重试 → `workspace_write(golden-deliverable.md)` → 终句；审批未决时挂起 90s 上限。
- `scripts/upg-p0-05-golden-path.mjs`：自管隔离栈——临时数据根（mkdtemp + `src/migrations` 建库）+ 隔离 `core/petri-server`（自由端口）+ 脚本网关 + Vite `:3000` + Electron 离屏测试实例（`PETRI_TEST_INSTANCE=1` → `show:false`，CDP 9223，**不设 PETRI_TEST_ONSCREEN**）；跑完 kill 全部子进程并删除临时根，不触碰 `.petri-dev-user-data` / 用户主实例。
- `scripts/upg-p0-05-ui-probes.mjs`：收尾只读探针（DOM/computed style/截图），供台账处置取证。

**实测结果**（`UPG-P0-05-GOLDEN-PATH.json`，`allPass=true`，断言 **29/29**）：

| 阶段 | 实测断言（节选） | 阶段时刻 (ms since welcome) |
| --- | --- | --- |
| 1 首启 | 欢迎页+composer 可见；首启身份揭示点「开始使用」关闭；未配模型发送被 `no-model-block` 前置拦截 + 直达 `/settings`；「打开项目管理」入口在场 | 0 → 1193 |
| 2 模型配置 | `POST /api/ai/settings` 写预设+凭据 → `onboarding-status.steps.modelConfigured` false→true | 1210 |
| 3 项目/任务 | API 建项目 → 欢迎页选择器点选项目（触发显示项目名） | 1827 |
| 4 目标 | 发送目标 → 自动导航 `/project/<id>`；会话自建；Agent `create_goal` 落库（wb_goals 标题命中） | 2260 |
| 5 执行 | 工具调用 `workspace_write(.petri/MEMORY.md)` 命中动态防护（guardKey=`memory:.petri/memory.md`）→ 审批卡可见；审批前文件不存在 | 3260 |
| 6 审批 | 点「放行一次」→ `permission.resolved`（decision=approve,scope=once）入审计；`.petri/MEMORY.md` 写入=脚本内容 | 审批后 |
| 7 产物 | `golden-deliverable.md` 落盘（164 B，sha256 `83203fcb…`）；终句「黄金路径完成：…」渲染于对话区 | 4.1s |
| 8 审计/复现 | `task_events` 26 条（guard_ack/permission.resolved/tool_result success/done）；trajectory 两次读取 digest 相同；对话消息落库；产物 sha256 与脚本常量一致 | 同轮 |

- **TTFR（time-to-first-verified-result）**：`firstVerifiedResultAt − welcomeReadyAt` = **4735 ms（4.74 s）** < 300 000 ms（5 分钟目标）→ PASS。
- 截图（全部离屏 CDP 成功）：`01-welcome-first-run.webp`（首启身份揭示）、`01b-welcome-ready.webp`、`02-no-model-guard.webp`、`03-approval-card.webp`、`04-final-result.webp`、`10-prompt-enhance-inline.webp`、`11-context-menu.webp`、`05-settings.webp`、`12-settings-resized.webp`、`06-knowledge.webp`、`07-extensions.webp`、`08-review.webp`、`09-overview.webp`。
- 复现命令：`node scripts/upg-p0-05-golden-path.mjs`（要求 `:3000`/`:9223` 空闲；退出码 0=allPass）。
- 诚实边界：脚本网关为协议级确定性适配器（无推理、无真实模型调用），验证的是产品审批/工具/审计真实链路；**不代表真实 Provider 质量/资格**。

## 2. 主界面收敛（任务 2）

`UPG-P0-05-MAINPATH-CONVERGENCE.json`（由 `scripts/upg-p0-05-mainpath-convergence.mjs` 从 `ui-design-entry-registry.mjs` 现读生成）：

- **Golden Path 五主面**（全部映射到 canonical 路由）：对话（`/` welcome + `/project/:id` chat）、任务工作台（`/project/:id/*`）、产物查看器（workspace result 子态 + 文件/结果查看器；旧 `/project/:id/results` 已回落工作区）、评审（`/review` + 右栏 review dock 同 canonical）、设置（`/settings`）。
- **主面外入口 4 个 → ownerDecision=pending（本包不改导航、不翻既有裁决）**：`/projects`（U-01 已裁定不增左栏入口）、`/extensions`（BLOCK-156 单入口）、`/knowledge`、`/overview`（item 88 已裁定升一级导航）。建议=**保留现状**（不挡 Golden Path，多数已有既有裁决）；收敛需 owner 明示。`coveredAllMainEntries=true`（10 main entries：kept 5 + outside 4 + fallback 1）。
- `navChangeThisPackage = none`（不改入口/路由/功能语义；无新增并列入口）。

## 3. 观感挂账处置（任务 3）

`UPG-P0-05-LEDGER-DISPOSITION.json`（逐条判据/标准原话/证据指针）；台账头部新增「UPG-P0-05 挂账处置」广播块并更新段首状态：

- **verified 9**（2026-11-20 偏好标准原话「简单文字少，布局和谐」「文字精简、默认收敛、不占空间、列宽克制」「动作语义明确」+ 各条 owner 原始反馈原话；实机探针逐条判据 + 截图）：
  - UI-733（两处分隔线 computed 同色/opacity 1）、UI-735（三栏背景分化 + agent svg mark）、UI-736（mic aria/图标 + 位于速记板后）、UI-737（默认隐藏→输入出现→清空隐藏；错误 alert 腿=组件测试）、UI-739（右键菜单三件 + 点击「✓ 已复制会话 ID」+ z=10000 + 旧导出入口 0 匹配）、UI-755（首启守卫全链）、UI-754（三页 h1 + 向量面板 3 选项 + 截图）、UI-730（知识空间向量面板 live；识图退役=组单测面）、UI-732（设置页无意图 UI live；默认设置下 Golden Path 跑通）。
- **superseded 3**：UI-743/744/745（原生标题栏路径已被 UI-746 方向纠正回退，自绘顶层栏为现行）。
- **明确 deferred 10（保持 in_progress，零代签，转 owner 集中过目批）**：UI-697/699（机械腿已过，余观感）、UI-726（纯诊断，失败注入实机未做）、UI-734（悬浮态离屏未挂载）、UI-738（backBtn border 0 + 拖拽 264→324 实机过；但 `settings-redesign.css` 的 `input[type=search]` 边框规则覆盖 `.searchInput border:0`，computed 仍 0.625px → 根因登记，不冒 verified）、UI-740/741/742/747（单测/代码完成，观感待 owner）、UI-746（正常态自绘三灯 live；最大化隐藏仅契约测试 4/4）。
- `ui-ledger-triage`：verified 485→494、closed 13→16、blocked+live-missing 债 **43→32**（22 条处置后 31；新登记 UI-757 状态视觉待过目 +1）（同构快照 `acceptance/block-332/ui-ledger-triage.json` 已重生成；`test/ui-ledger-status-contract.test.mjs` 5/5 绿）。

## 4. 统一空/载/错/恢复态 + 默认值（任务 4）

- **单源组件**：`frontend/src/components/ui/controls/Status.tsx` 新增 `RecoveryNotice`（默认「重试」文案内置，`data-state="recovery"`），与既有 `EmptyState / LoadingBlock / ErrorNotice` 组成四件套；新增 `StatusStates.test.tsx` 4/4。
- **主路径接入（保留原文本/testid，不大改布局）**：`home.tsx`（项目列表加载失败→RecoveryNotice）、`GuardAckCard.tsx`（审批历史 载/错/空）、`LlmTranscriptViewer.tsx`（无会话/载/错/空/详情载）、`ScratchpadPanel.tsx`（载/错+重试）、`ResultsLibrary.tsx`（空态）、`ResultArtifactShell.tsx`（空结果）。
- **台账**：新增 `UI-757`（in_progress：状态组件统一；代码+单测+Golden Path 路由不破，逐组件状态视觉待过目→零代签；+1 债，故 43→32）。
- **默认值写进默认**：`UPG-P0-05-DEFAULTS-AUDIT.json` 8 项全 pass——accessMode 默认 `full`、thinkingLevel 默认 `standard`、generation 默认自动（无设置 UI）、无 env 后门、模型激活默认/显式配置、landing `/`、项目不自动选中（既有裁决）、状态组件默认文案内置；Golden Path 除模型配置（+首启一次点击）外零手设。

## 5. 验证

- `node --test test/upg-p0-05-product-convergence.test.mjs`：**6/6 PASS**（Golden Path 证据 / 台账处置 / 预审判据 / 状态单源 / 主界面收敛 / 默认值审计）。
- 定向前端：`StatusStates / LlmTranscriptViewer / ScratchpadPanel / GuardAckCard / home` 5 文件 **37/37 PASS**；`ui-ledger-status-contract.test.mjs` **5/5 PASS**。
- Golden Path：`node scripts/upg-p0-05-golden-path.mjs` → **ALL PASS 29/29**，TTFR 4.74s。
- 定向：`npm run gate:code-size` PASS（台账 72 文件/总行 70,760，较 P0-04 70,762 再降 2 行）；`quality:types` PASS；`quality:lint` 0 errors（warnings 2,386；lint ledger PASS，scripts 528 未涨）；`quality:knip:check` PASS；`gate:asset-weight` PASS（仓内可提交证据 **48.57MiB / 50MiB**）；`docs:check` PASS（688）；`ui:audit:check` PASS（671 个带实现证据编号）；`hygiene:check` PASS。
- 如实缺口：①脚本网关非真实 Provider；②主面外 4 入口保持 pending（未改导航）；③10 条观感仍 deferred（无逐项偏好裁决零代签）；④UI-738 输入框边框残留根因已登记未修（需 owner 决定是否接受 redesign 边框）；⑤未跑全量 `test:all` / `closeout:full` / packaged。

## 6. 收口门禁结果

- `npm run closeout`：**PASS — 28/28 阻塞门全绿**；报告级 `quality:perf` / `quality:ear` 存量红（不改变退出码，本包零触碰）。
- `npm run test:changed`：node **1,273 tests（1,264 pass / 0 fail / 9 skipped）**；前端 **122 文件 / 1,025 tests 全 PASS**；随后 docs:check / ui:audit:check / tsc 全过。
- `npm run docs:reconcile`：unregistered **0** / validation issues **0**；archive candidates 136 项为既有存量（存在未知 WIP 不批量搬，本轮零新增本包候选、未处理任何旧候选）。
- `audit:compact`：closeout 首步自动归档剪切——淘汰链行原文搬入 `docs/archive/checkpoints/audit-log-through-2026-12-14.md`（8 行，搬移不改写）。
