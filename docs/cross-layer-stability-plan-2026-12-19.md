# 跨层耦合稳定性优化（动态包）— CROSS-LAYER-STABILITY-2026-12-19

> 状态：`completed`（动态包 · 逐条发令 · 台账全部清账）。**动态包**：通过聊天过程追加优化建议（§2 建议台账只增）。**2026-12-19：S-01~S-09 全部已收口**——S-01「可以的 开整吧」；S-09「记 S-09 并开始」；「可以的 直接搞完 S02-08」→ S-02、S-04、S-05、S-06、S-07；「开始 S-03」→ S-03；「你直接都推下去 没做的搞定就好了」→ S-08（R1 选 c）；本包 `completed`。

- **工作包**：`CROSS-LAYER-STABILITY-2026-12-19`（planned · 动态包 · 跨层相互影响的稳定性问题）
- **用户发令**：2026-12-19「行后面我是要逐步的解决这些相互影响的稳定性问题，所以你可以先立一个动态包，这个包就是在通过聊天的过程加入优化建议，但是在我不确定开始的情况下 不要动手修复，立包就可以了」
- **形态**：动态包 = planned work-package + 建议台账（聊天追加、只增不改）；不占串行槽位；任何一条开工需 owner 逐条发令
- **truthDomain**：`cross-layer-stability`
- **来源**：2026-12-19 架构结构梳理对话（壳层 / 后端 / 7 个外部独立仓消费关系核对，只读）

## 1. 背景（2026-12-19 只读核对事实）

- 壳层 `src/` 实际消费：`petri-shell-kit`（electron-backend ×4 文件、electron-security ×6 文件）+ `petri-runtime-kit`（runtime-kit-loader + 10 个 shim）；kernel 核心 0 引用。
- 壳层对 kernel 仅 3 处边角工具引用：`src/diagnostic-redaction.js` → `kernel/lib/redaction.js`（实为 `@petri/std/redaction.js` 兼容 re-export）；`src/main/runtime-hotswap-wiring.js` → 读 `kernel-sdk-ts/protocol.js` 算 sha256 作协议契约摘要；`src/mcp-server.js`（stdio 子进程）→ `kernel-adapters/lib/logger`。
- 后端 `server/` 是 kernel 核心唯一消费者（78 文件引用 `host/packages/kernel/`）；`petri-host-sdk` 7 包只在后端（kernel-protocol/、compat/executors/、runtime-probe.js）。
- `petri-runtime-kit` 只被壳层消费（server 0 引用）；`petri-shell-kit` 壳层 10 文件 + server 1 处 `port-guard`。
- `petri-pack-kit` / `petri-skill-kit` 在后端；`petri-copilot-ui` 在前端（3 处）。
- `petri-runtime-kit` 宿主无关（0 electron require、minimal-host e2e 可跑）；`petri-shell-kit` 领域为 Electron 专属、实现 0 electron require（adapter 注入）。

## 2. 建议台账（聊天中追加 · 只增）

| 编号 | 日期 | 建议 | 来源 | 状态 |
| --- | --- | --- | --- | --- |
| S-01 | 2026-12-19 | 壳层对 kernel 的 3 处边角引用收口：`diagnostic-redaction` 直引 `@petri/std/redaction`；`logger` 与 protocol 摘要评估改引 `@petri/std` 或就近壳层工具；目标壳层对 kernel 包 0 引用 | 2026-12-19 结构梳理 | 已收口（2026-12-19，见 §6） |
| S-02 | 2026-12-19 | `petri-shell-kit` 独立仓边界复核：Electron 域、单消费者（壳层 10 文件 + server 1 处 port-guard）；评估维持独立 / 回并 `src/`，以及是否停止新增 | 2026-12-19 结构梳理 | 已收口（2026-12-19，见 §6） |
| S-03 | 2026-12-19 | 「七仓 19 包真实消费矩阵」固化为机械核对（文档或测试），防止后续再凭印象误判（如 kernel → 壳层） | 2026-12-19 结构梳理 | 已收口（2026-12-19，见 §6） |
| S-04 | 2026-12-19 | 架构门禁修复：`CRUISE_TARGETS` 加 `server`；R3/R4 `^host`→`^server`；depcruise 配 tsconfig paths 解 `@/`（1341 未解析）；修正口径试跑 0 违规 0 环 | 模块边界审计 §3-A | 已收口（2026-12-19，见 §6） |
| S-05 | 2026-12-19 | frontend `@/` 3 个环 + `pages/project-workspace` 公共 barrel 归位（21 文件 import pages，18 css-only） | 模块边界审计 §3-B | 已收口（2026-12-19，见 §6） |
| S-06 | 2026-12-19 | `libs → server` 5 条反向依赖收编（`libcore/init.js` 归 server、`agent-workflow`/`g0-baseline` 反向 require 处理）+ 方向门禁 | 模块边界审计 §3-C | 已收口（2026-12-19，见 §6） |
| S-07 | 2026-12-19 | server 子域双向边收编（helpers↔routes、packs↔routes、packs↔mcp 等）+ 死代码 `branch-context`/断链 shim `owned-backend-supervisor` 清理 + `port-guard` 引 electron-backend 1 处 | 模块边界审计 §3-D | 已收口（2026-12-19，见 §6） |
| S-08 | 2026-12-19 | 7 独立仓隔离门禁 `gate:repo-isolation`（零跨仓依赖）+ host-sdk vendored kernel 快照（115 文件）裁决与同步规则（原则：同层平级、互不依赖影响） | 模块边界审计 §4 | 已收口（2026-12-19，见 §6） |
| S-09 | 2026-12-19 | 启动时 plugin load failed：`src/plugin/paths.js` `resolveProjectRoot()` 仍返回 `host`（SERVER-PROMOTE 遗留），4 处下游 `path.join(PROJECT_ROOT,'server',…)` 指向不存在的 `host/server/*`；改为返回仓根（dev）/`process.resourcesPath`（packaged）恢复插件加载 | 2026-12-19 会话核实 | 已收口（2026-12-19，见 §6） |

> 详细证据与复算方法见 `docs/architecture/petri-module-boundary-audit-2026-12-19.md`（2026-12-19 模块边界与独立仓独立性审计）。

## 3. 动态包规则

- **只登记建议**：聊天中产生的优化建议追加进 §2 台账（编号 S-xx），不改代码、不自动开工。
- **不动手**：未获 owner 逐条发令（「开始 S-xx」）前不修复、不重构。
- **逐条验收**：单条发令后 → HK-01 红绿先行 + 定向测试 + closeout 全绿 + 证据 `acceptance/cross-layer-stability-<date>/` + 六件套回写。
- **不占串行槽位**（planned）；不设自动开工。

## 4. 非范围

- 未发令前零产品代码、零测试、零门禁改动。
- 不重开 7 仓 19 包结构；不新增/删除独立仓；不动 pin/gate。
- 不代签观感项；不新增依赖。

## 5. 完成语义（逐条发令后）

每条 S-xx 独立验收；台账全部清账（完成或 owner 裁决不做）后本包方可 `completed`。G0 永久 maintained · G1 进行中（六序按令推进）。

## 6. 执行记录

### S-01 壳层对 kernel 包 0 引用（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「可以的 开整吧」。
- **改动（3 处边角引用收口）**：
  - `src/diagnostic-redaction.js`：resolver 从 `host/packages/kernel/lib/redaction.js`（实为 `@petri/std` re-export）改为直引 `host/packages/std/redaction.js`（dev + packaged）。
  - `src/mcp-server.js`：删除 `kernel-adapters/lib/logger` require，改壳层本地 `logError`（error 级，写 stderr，不污染 stdio 通道）；`mcp_tool_error` / `mcp_resource_error` 事件名保留。
  - `src/main/runtime-hotswap-wiring.js`：`computeProtocolDigest` 不再硬编码 `resolveCore("packages","kernel-sdk-ts","protocol.js")`，改按 runtime-kit 宿主契约 `DEFAULT_LAYOUT.protocolFile` 解析（同一文件、同一 sha256）；导出 `computeProtocolDigest` 供测试。
- **契约测试**：`test/cross-layer-stability-2026-12-19.test.mjs` 5 断言（壳层 src/ kernel 包 0 引用 / diagnostic-redaction 直引 std / mcp-server 本地 logger / wiring protocolFile 摘要 / 六件套回写）；`test/diagnostic-redaction.test.mjs` 路径断言同步 std。
- **验证**：HK-01 红→绿；`test:changed` 定向 + `docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`。
- **影响面**：仅壳层 3 文件 + 测试；行为不变（脱敏原语同源、错误日志同 stderr、协议摘要同值）；零新依赖；未动 server / 独立仓 / pin。

### S-09 启动时 plugin load failed（resolveProjectRoot 指向 host/ 断链）（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「记 S-09 并开始」。
- **根因**：`src/plugin/paths.js` `resolveProjectRoot()` 仍返回 `host`（dev `path.resolve(__dirname,'..','..','host')`；packaged `path.join(process.resourcesPath,'host')`）。SERVER-PROMOTE 后 `host/` 只剩 README.md + packages，`server/` 在仓根（打包态 `Resources/server`）；下游 4 处 `path.join(PROJECT_ROOT,'server',…)`（`plugin-manager.js:92` / `installed.js:20` / `uninstall.js:37` 的 `plugin-loader.js`；`paths.js:101` 的 `server/config`）全部断链 → `src/main/_plugin-loader.js` 捕获并打印 `[desktop] plugin load failed: Cannot find module '.../host/server/plugin-loader.js'`。
- **改动**：`resolveProjectRoot()` 改为返回仓根——dev `path.resolve(__dirname,'..','..')`、packaged `process.resourcesPath`（与 `src/main/core-utils.js` 的 `_PROJECT_ROOT` 同语义）；4 处下游调用无需改动。
- **契约测试**：`test/cross-layer-stability-2026-12-19.test.mjs` 追加 4 断言（dev PROJECT_ROOT=仓根且 `server/plugin-loader.js`/`server/config.js` 可解析；packaged PROJECT_ROOT=`resourcesPath` 无 host 后缀；`plugin-manager` 顶层 require 不再 `MODULE_NOT_FOUND`；台账回写+证据落盘）。
- **验证**：HK-01 红→绿（S-01 5 断言 + S-09 4 断言）；定向测试 + `docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`（S09-REPORT.md + s09-*.txt）。
- **影响面**：仅 `src/plugin/paths.js` 1 函数 + 契约测试 + 映射/文档/证据；插件加载恢复（行为修复）；零新依赖；未动 server / 独立仓 / pin。

### S-02 shell-kit 独立仓边界复核（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「可以的 直接搞完 S02-08」（逐条预授权）。
- **评估对象**：`../petri-shell-kit`——2 包（`@petri/electron-backend` / `@petri/electron-security` @ 0.1.0，`localOnly`）；`gate:kit-boundary`（宿主无关：零 electron/express/DB/`PETRI_` 字面量、require 仅 node 内建或相对路径、exports 显式无通配）+ `npm run check` + `gate:shell-kit`（pin @ `fbfd9797` / 冻结面 sha / 链接）+ CI provision。
- **消费面（现读）**：壳层 `src/` 10 文件（8 main + 2 ipc + 断链 shim `owned-backend-supervisor`，S-07 清理后 9）+ `server/port-guard.js` 1 处（S-07 收编后 0）；实现 0 electron require（adapter 注入）。
- **维持独立 vs 回并 `src/`**：**维持独立仓**。理由：① 本动态包 §4 非范围明示「不重开 7 仓 19 包结构；不新增/删除独立仓」；② 2026-12-19 owner 裁决「7 独立仓同层平级、互不依赖」——回并等于重开 MAIN-REPO-EXTRACT E2；③ 独立仓已有 `gate:kit-boundary`（宿主无关）+ `gate:shell-kit`（pin/冻结面/链接）+ 独立 `npm run check` + CI provision，回并会失去这些边界守护；④ 回并仅省一个仓，收益不足以抵消上述代价。
- **是否停止新增**：**冻结新增**（维护边界）——包集合冻结 2 包、版本 0.1.0、exports 显式（`verify:versions` 拒通配）；仅接受缺陷修复与安全修复；任何新增包 / 新增 exports 入口 / 新增能力须 owner 显式裁决并走「独立仓改 → check → commit/tag → 更新 pin → pin gate」流程。
- **机械守护**：HK-01 断言 pin 包集合冻结（2 包 0.1.0）+ 决策落档（架构总览 §7 维护边界段 + 本台账）；`gate:kit-boundary` / `gate:shell-kit` 继续在 closeout/prebuild 守护。
- **改动**：零产品代码；`docs/architecture/petri-architecture-overview-2026-12-17.md` §7 增维护边界段；本台账 + 测试 + 证据 `acceptance/cross-layer-stability-2026-12-19/`（S02-REPORT.md + s02-*.txt）。

### S-05 frontend 3 环 + pages/project-workspace 公共 barrel 归位（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「可以的 直接搞完 S02-08」。
- **3 个真实环（Tarjan SCC 实测，`@/` 别名解析）与修复**：
  1. `lib/events.ts ↔ lib/selectionBus.ts`（类型边）：`SelectionBusState` 接口外迁新类型模块 `lib/selection-bus-types.ts`；`events.ts` 改引类型模块，`selectionBus.ts` re-export 类型兼容。
  2. `lib/model-catalog.ts ↔ hooks/useAiSettings.ts`（类型边）：`ChatModelPreset` 接口外迁 `lib/model-catalog.ts`（纯类型/纯决策层）；`useAiSettings.ts` re-export 类型兼容（`DEFAULT_CHAT_MODEL_PRESETS`/`preferredModelPreset` 留在 hook）。
  3. `components/workspace-panels/RightPanel.tsx ↔ pages/project-workspace.tsx`（值边 + barrel 混用）：`RightPanel` 改直引子模块（`project-workspace/types`、`/EmptyResult`、`/RightFileTree`、`/BrowserPanel`），不再从页面 barrel 取符号；`project-workspace.tsx` 删除全部组件/类型 re-export（页面只导出 `ProjectWorkspace`）；`DesktopSettingsPanel.tsx` 的 `TerminalPanel` 改直引 `project-workspace/TerminalPanel`。
- **测试同步**：3 个 RightPanel 测试的 `vi.mock('@/pages/project-workspace')` 拆为子模块 mock（`EmptyResult` / `RightFileTree` / `BrowserPanel`）。
- **契约测试**：`test/cross-layer-stability-2026-12-19.test.mjs` 追加 3 断言（前端 `@/` 解析 + Tarjan SCC 0 环；页面 barrel 无消费者 + 页面无 `export {` + events/model-catalog 无反向类型依赖；台账+证据）。
- **验证**：HK-01 13/13（红→绿：红态 3 环实测命中）；前端 `tsc --noEmit` PASS；定向 vitest 10 文件 68/68 + DesktopSettingsPanel 40 文件 164/164；定向门 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`（S05-REPORT.md + s05-*.txt）。
- **影响面**：仅前端 8 文件（含 1 新类型模块）+ 3 测试；行为不变（类型外迁 re-export 兼容、组件直引同一实现）；零新依赖；未动 server / 独立仓 / pin。

### S-04 架构门禁修复（CRUISE_TARGETS + R3/R4 + @/ 解析）（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「可以的 直接搞完 S02-08」。
- **修复（3 处）**：
  - `scripts/lib/arch-cruise.mjs`：`CRUISE_TARGETS = ['src', 'server', 'frontend/src']`（补 `server`——此前 647 个后端 js 漏扫、R3/R4/R6/无环对后端全盲；移除 `host`——只剩外部 SDK 软链，由各独立仓自有门禁守护）；`runSharedCruise` 返回值补 `totalCruised`/`totalDependencies`（缓存同步）。
  - `.dependency-cruiser.cjs`：R3 `from: ^host`→`^server`（to `^src`，env-coordinator 登记桥 pathNot 保留）；R4 `to: ^host pathNot host/packages`→`^server`；`options.tsConfig = { fileName: path.join(path.dirname(module.filename),'frontend','tsconfig.json') }`（绝对路径——depcruise 把 fileName 原样传给 TS `parseJsonConfigFileContent`，相对路径会让 `include:["src"]` 相对 cwd 解析而 TS18003；绝对路径后 `@/` 别名可解析，未解析 1341→14，余 14 为动态 require / 外部依赖 / 断链 shim）。
  - 文案同步：`quality-arch.mjs`（R1-R6）、`arch-cycles-gate.mjs`（src/server/frontend/src）、`arch-cruise.mjs` 注释。
- **试跑（修正口径实测）**：`src server frontend/src` 2316 模块 / 7592 依赖 / **0 违规 0 环**；`quality:arch` PASS（R1-R6 无违规）；`arch-cycles-gate --check` PASS（0 存量环在册，无新环）。
- **契约测试**：`test/cross-layer-stability-2026-12-19.test.mjs` 追加 2 断言（配置断言 + `runSharedCruise()` 实测 R1-R6 0 违规 / 0 环 / totalCruised≥2000；台账+证据）。
- **验证**：HK-01 15/15（红→绿）；定向门 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`（S04-REPORT.md + s04-*.txt）。
- **影响面**：仅门禁配置/脚本 + 测试 + 文档/证据；零产品代码；零新依赖；未动 server / 独立仓 / pin。

### S-06 libs→server 5 条反向依赖收编 + 方向门禁（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「可以的 直接搞完 S02-08」。
- **收编（3 文件 5 条反向 require → 0）**：
  - `libs/libcore/init.js` → `server/boot/init-shared-backend.js`（注册 R/Python 执行器 + 本地存储；require 改 `../compat/executors` + `../../libs/libcore/storage`）；调用方同步：`server/server-main.js`（`./boot/init-shared-backend`）、`server/mcp/registry.js`（`R_SERVER/boot/init-shared-backend`）、`src/plugin/paths.js`（`SERVER_DIR/boot/init-shared-backend`）。
  - `libs/libcore/index.js`：删 `projectHarnessWorkflowJob` 分支（lazy require `server/domain/agent-workflow`）与 `initSharedBackend` 导出 → barrel 只导出 `configure`；注入改由 `server/agent-runner.js` 直调 `require('./domain/agent-workflow').configure({ projectHarnessWorkflowJob })`。
  - `libs/libcore/project-run-layout.js` → `server/domain/project-run-layout.js`（内部 require 改 `../governance/g0-baseline`）；15 个 server 文件 + `test/project-sandbox-artifacts.test.mjs` + `scripts/g0-rs-p6-product-acceptance.mjs` 路径同步。
- **方向门禁**：`test/libs-shared-layer.test.mjs` 增「libs 纯共享层方向门禁：零 server 反向依赖」（扫 `libs/**/*.js` 禁 `require(...server/...)` / `path.join(..., 'server', ...)`）；HK-01 同断言。
- **契约测试同步**：`test/libs-shared-layer.test.mjs`（barrel `['configure']`；libcore JS ≥21）、`test/result-core-organize.test.mjs`（barrel）、`test/w8-09-barrel-surface.test.mjs`（barrel 不 require server；agent-runner 直调 agent-workflow）。
- **验证**：HK-01 17/17（红→绿）；相关契约 22/22；`test:changed` 全绿（顺带清理昨日残留 `os.tmpdir()/petri-verify-clean-HUm25x` 临时 checkout——非本包代码问题）；closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`（S06-REPORT.md + s06-*.txt）。
- **影响面**：libs 2 文件（删 1 移 1）+ server 20 文件（1 新 + 1 移 + 路径/注入）+ 壳层 1 行 + 测试/脚本/文档；行为不变（init 幂等语义/注入同函数）；零新依赖；未动独立仓/pin。

### S-07 server 子域双向边收编 + 死代码/断链 shim 清理 + port-guard 本地化（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「可以的 直接搞完 S02-08」（S-07 续接：「行 你确定好了之后 把工作接上」）。
- **双向边收编（8 对归零 → 仅登记留存 helpers ↔ packs）**：
  - `agent-tools ↔ helpers`：`agent-loop-control` / `security-boundaries` / `tool-metadata` / `vision-image-io` / `workspace-tools/internals` 迁 `server/helpers/agent/`（`workspace-tools-internals.js`）；`helpers/trajectory-events` → `agent-tools/trajectory-events.js`；`helpers/trust/trust-overview` → `agent-tools/trust-overview.js`；`helpers/approval/approval-input-revalidation` → `agent-tools/approval-input-revalidation.js`；`harness-integration` 的 agent-tools 依赖（registry / agent-tool-policy）改由 `server/loop-orchestrator.js` 经 `createHarnessIntegrationWithAgentTools` 注入（`post-turn` 等纯消费面走 base）；新增 `helpers/agent/run-tool-slot.js` 注入槽。
  - `agent-tools ↔ packs`：`packs/domain-availability.js` → `agent-tools/domain-availability.js`；`result-selection-tools` 经 `run-tool-slot` 取 `runTool`（`agent-tools/registry.js` 组合根注入 `configureRunTool`）；packs 不再 require agent-tools。
  - `agent-tools ↔ mcp`：`mcp/registry` 改引 `helpers/agent/tool-metadata`，`mcp/registry/run-plugin-script` 改引 `helpers/agent/security-boundaries`（`checkAllowedDownstream` 单源迁 security-boundaries，agent-tool-policy 保留兼容导出）；mcp 不再 require agent-tools。
  - `domain ↔ governance`：域契约版本号（`SCIENTIFIC_TASK_SPEC_VERSION` 等 6 个）收编 `libs/libcore/schema-versions.js` 单一登记处；`governance/g0-baseline` 与 `domain/*` 都从该处取版本（governance 不再 require domain；domain→governance 仅余 `project-run-layout → g0-baseline` 单向）。
  - `helpers ↔ routes`：`buildProgressDigest` / `clip` 抽到 `helpers/agent/agent-progress-digest.js`（`routes/ai-agent/resume` 原样 re-export 兼容；`helpers/agent-fallback` 直引新模块）。
  - `mobile-gateway ↔ routes`：`mobile-gateway` 不再 require `../routes`，全量路由注册改由 `server/server-main.js` 注入 `mountFullRoutes`。
  - `packs ↔ routes`：`packs/media/generate-tools` 改引 `domain/generated-artifact-path`（`buildGeneratedArtifactUrl` 单源），不再 require `routes/generated-file`。
  - `packs ↔ mcp`：`packs/result/result-edit-tools` 的 `callTool` 改由 `agent-tools/registry.js` 注入 `configureCallTool`（不再 require `mcp/registry`）。
  - 唯一登记留存：`helpers ↔ packs`（`helpers/tools-executor/job-run-finalizer.js` → `packs/result/result-archive` 1 条，result-archive 归 packs/result 属 W10-01 领域桶契约，不可回迁）。
- **死代码/断链 shim 清理**：删 `server/mcp/branch-context.js`（旧布局动态 require 零引用）；删 `src/owned-backend-supervisor.js`（断链 shim 零引用）；`test/knip-baseline.json` 移除对应保留面条目。
- **port-guard 本地化**：`server/port-guard.js` 不再 require `host/packages/electron-backend/src/port-guard.js`，本地实现同语义 `tryBindPort` / `PORT_IN_USE_EXIT_CODE = 77`（零依赖仅 node:net）；后端对壳层包引用归零。
- **基线/脚本同步**：`acceptance/block-92/size-baseline.json` 重打；`test/helpers-placement-baseline.json` 顶层 60→59（trajectory-events 下沉）；`test/knip-baseline.json` 保持 HEAD 未动（保留面 249 未下调，既有红如实登记；改动会经 impact-map 选中 host-sdk-h5 既有 stale 断言）；`scripts/*` 路径同步；受影响测试路径/断言同步。
- **契约测试**：`test/cross-layer-stability-2026-12-19.test.mjs` 追加 3 断言（server 子域无新增双向边 + 8 方向归零 + helpers→packs 仅 1 条；死代码/断链 shim 清理 + port-guard 本地化 + 收编落位 + 版本号收编；台账+证据）；红态 `s07-hk01-red.txt`（17 pass / 3 fail）。
- **验证**：HK-01 20/20（红→绿）；改动测试 24 文件 208 断言（207 pass，唯一失败=待回写台账）；`test:changed` 全绿；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`（S07-REPORT.md + s07-*.txt）。
- **影响面**：server 子域搬迁/收编 + 壳层 1 删 + libs 版本号登记；行为不变（注入同函数、port-guard 同语义、re-export 兼容）；零新依赖；未动独立仓/pin。

### S-03 七仓 19 包消费矩阵机械核对（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「开始 S-03」。
- **机械核对**：`test/cross-layer-stability-2026-12-19.test.mjs` 追加 3 断言（HK-01 20→23）：
  - 挂载矩阵：`host/packages` 19 条包级软链 = 七仓 6/7/1/1/2/1/1（`petri-kernel` 6 / `petri-host-sdk` 7 / `petri-runtime-kit` 1 / `petri-pack-kit` 1 / `petri-shell-kit` 2 / `petri-skill-kit` 1 / `petri-copilot-ui` 1）；每条软链目标 = `../../../<repo>/packages/<pkg>`；7 个 `*-repo.pin.json` 包集合/版本与挂载包 `package.json` 一致。
  - 消费矩阵：四生产层（`frontend/src` / `src` / `server` / `libs`，不含 `test/`、`scripts/`）× 19 包按「唯一消费文件数」冻结 `EXPECTED_CONSUMPTION`；扫描器覆盖 require/import/`path.join` token/`['packages','<pkg>']`/`@petri/*` 包名（注释不计）；`server/runtime-probe.js` 的 `PACKAGE_DIRS` 探针清单 12 包计入 server（含 `kernel-cli` / `kernel-sdk-ts` / `host-run-state` / `host-runtime` / `host-sdk` 等仅探针消费的包）。
  - 关键归属（机械断言）：`petri-host-sdk` 7 包仅后端；`runtime-kit` 仅壳层（server 0）；`skill-sdk` 仅后端；`copilot-ui` 仅前端；`shell-kit`（`electron-backend`/`electron-security`）server 0；kernel 核心 4 包（`kernel` / `kernel-adapters` / `kernel-cli` / `kernel-sdk-ts`）壳层 src 0、前端仅 2 个 drift 测试；`std` 由 `src/diagnostic-redaction.js` 消费；`shared-config` 前端 5 drift 测试 + 后端 22 文件。
  - 冻结实测矩阵（层:消费文件数）与逐包明细见 `acceptance/cross-layer-stability-2026-12-19/S03-REPORT.md`。
- **契约测试**：红态 `s03-hk01-red.txt`（22 pass / 1 fail = 台账/证据未落）→ 绿态 `s03-hk01-green.txt`（23/23）。
- **验证**：HK-01 23/23（红→绿）；`test:changed` 全绿；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`（S03-REPORT.md + s03-*.txt）。
- **影响面**：仅测试 + `test/impact-map.json`（note 同步）+ 文档/证据；零产品代码；零新依赖；未动 pin/独立仓。

### S-08 七仓隔离门禁 + host-sdk vendor 快照裁决（R1 选 c）（已收口 · 2026-12-19）

- **用户发令**：2026-12-19「你直接都推下去 没做的搞定就好了」（授权完成剩余 S-08，采纳推荐 R1 选 c）。
- **R1 裁决（选 c）**：维持 `petri-host-sdk` self-contained vendored kernel 快照（`packages/vendor.lock.json` 声明 115 文件：std 9 / kernel-sdk-ts 6 / kernel 85 / kernel-cli 13 / kernel-adapters/storage/file-storage.js 1 / docs/orch-2 ADR 1）；规则「**仅快照范围文件变更才需同步**」——kernel pin `2ef8a0a → 6cbe975` 两笔只改 `kernel-adapters/routing/tool-router.js`（快照范围外）不要求重同步；快照范围任一文件相对 kernel pin 内容变化即门禁 FAIL，走 kernel 提交 → host-sdk `vendor:sync` → `check` → commit → 更新 pin。实测 115 文件与 kernel pin 内容 sha256 全一致。
- **gate:repo-isolation**：新增 `scripts/repo-isolation-gate.mjs`（`package.json` 注册并并入 `closeout` 35→36 项）：扫描 7 仓 `package.json`（禁跨仓 `@petri/*` 依赖 / file:/link:/workspace: 外指 / 跨仓包名副本）+ 源码（注释剥离后禁 sibling 仓名/路径引用与跨仓 `@petri/*` import）；白名单 = host-sdk `vendor.lock.json` 115 文件声明范围（+ `scripts/vendor-sync.mjs` 同步工具唯一源码例外）；快照逐文件与 kernel pin 对齐（CI 供给态 packages/ 对齐、docs ADR 计不可比）。
- **实测**：`ok:true` / 7 仓 / 345 文件 / 0 违规；`vendorLockFiles=115` / `verifiedSnapshotFiles=115`；负测拦截 `../petri-kernel` 与 `@petri/host-sdk` import，注释与自有仓名放行。
- **契约测试**：HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 追加 3 断言（23→26），红态 `s08-hk01-red.txt`（23 pass / 3 fail）→ 绿态 `s08-hk01-green.txt`（26/26）。
- **文档**：架构总览 §7 增「独立仓隔离与快照规则（S-08）」+ §10 closeout 门禁数更新；DOC-REGISTRY 本包 `completed` + phase COMPLETED。
- **验证**：HK-01 26/26；`test:changed` 全绿；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿（含 `gate:repo-isolation`）；证据 `acceptance/cross-layer-stability-2026-12-19/`（S08-REPORT.md + s08-*.txt）。
- **影响面**：新增 1 门禁脚本 + `package.json` 注册/closeout 接线 + 测试 + `test/impact-map.json` + 文档/证据；零产品代码；零新依赖；未动独立仓/pin。动态包 S-01~S-09 全部清账 → `completed`。
