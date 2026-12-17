# 主仓未抽层：分层细化与设计模式梳理（2026-12-17）

- **文档定位**：`reference`（在册 canonical · truthDomain `host-remaining-design-map`）——Petri 主仓中**未迁入七独立仓**部分的细化清单与设计模式梳理
- **目的**：先了解其设计模式与耦合点，为后续「工程化高效开发 / 后续迭代可能需要的重构」提供依据；**本轮只读分析，零代码改动、零重构**（2026-12-17 `BLUEPRINT-CLEANUP-2026-12-17` 同步 MAIN-REPO-EXTRACT 后的七仓十九包口径）
- **依据**：2026-12-17 现读主仓代码与架构文档（`docs/architecture/petri-architecture-overview-2026-12-17.md`、`host/README.md`、`host/server/ARCHITECTURE.md`、`docs/development-module-map.md`、`docs/shim-retirement-ledger.md`、`docs/parallel-development-guide.md`）；计数为本机现读
- **边界**：`host/packages/` 19 包（7 独立仓：kernel 6 + host-sdk 7〔含 host-executors〕+ runtime-kit 1 + pack-sdk 1 + electron-backend/electron-security 2 + skill-sdk 1 + copilot-ui 1）属于七独立仓；本文其余均为 Petri 宿主专属。

## 0. 结论摘要

1. **主仓剩下的不是「没抽完的内核」**，而是**产品宿主业务**：Electron 壳层（窗口/菜单/安全/IPC/进程/更新/运行时适配）、服务层 `petri-server`（路由/Agent 循环/MCP/工具/审批/包与插件/持久化）、共享后端（领域服务/执行器/模型网关/Result 服务/G0）、前端 SPA。内核、Host SDK、运行时引擎等已迁出为七独立仓：`../petri-kernel`、`../petri-host-sdk`、`../petri-runtime-kit`、`../petri-pack-kit`、`../petri-shell-kit`、`../petri-skill-kit`、`../petri-copilot-ui`（2026-12-17 MAIN-REPO-EXTRACT E1–E6 后共 19 包）。
2. **设计模式主线**：`薄入口 + composition root 装配`、`注册表模式`（IPC 通道表 / 路由表 / MCP 工具表 / 执行器与 pack registry）、`工厂 + 依赖注入`（`createXxx({deps})` / `createToolsExecutorModule(host)`）、`facade / adapter / shim`（旧路径兼容转发、Host SDK 薄适配）、`单写入 SQLite DAO`、`领域 helper 按子目录分组`、`单一真源契约`（tool-defs/capability catalog/SSE 事件/approval 台账）。
3. **重构信号（先记录、不擅动；2026-12-17 HOST-REMAINING-REFACTOR / HOST-REFACTOR-BF·F2·F3 后现状）**：① 壳层 IPC 通道表与 `preload.js` 双写（sandbox 约束，已有机 Gate 守护）；② `server-main.js` 319 行 composition root（非顺序敏感块已抽 `host/server/boot/*`）+ `routes/index.js` 54 组挂载 + `plugin-loader.js` 678 / `mcp/registry.js` 596（B 去单体后）；③ 历史 shim/binder：纯 re-export 薄 shim 46 项已退场删除，保留 24 项 host binder（宿主 adapter）+ H2 宿主适配 3 + H5 已退役 client 1，处置期限 2027-06-30 / v2.0（见 `docs/shim-retirement-ledger.md`）；④ `helpers/` 30 子目录、`shared-backend/` 经 `arch-cycles` 门禁约束；⑤ 前端 `frontend/src` 是最大单体面（页面壳拆分后 `project-workspace.tsx` 619 行、13 个超预算文件全 ≤700）。
4. **重构判据（治理 skill）**：只有出现「同处叠层修 ≥2 次」「同概念第二变体/近似重复 helper」「必须绕过既有抽象」才升级为重构；先有行为基线（拆前绿→拆后绿）再动手，扩范围需发令。

## 1. 未抽层规模实测（2026-12-17 本机现读）

| 区域 | 路径 | 文件数 | 行数 | 角色 |
| --- | --- | ---: | ---: | --- |
| 壳层入口 | `src/main.js`、`src/preload.js` | 2 | 1724 | 主进程入口 / 沙箱预加载桥 |
| 壳层主进程模块 | `src/main/`（含 `runtime-*.js` 12 个 241 行：10 个 2 行 shim + loader/wiring、`gen-ui/`、`pack-ui/`） | 53 | 6431 | 窗口/菜单/安全/进程/运行时适配/自绘 UI 协议 |
| 壳层 IPC | `src/ipc/`（`channels.js` 注册表 + 6 个 `_` 基础设施 + 23 个域模块） | 36 | 5899 | `setupXxxIpc({deps})` 通道注册 |
| 壳层其它 | `src/plugin/`（9 文件 963 行）、`src/database/`（317 行）、顶层更新/迁移/遥测/静态服务等 | 28 | ~4100 | 插件管理/迁移/更新/遥测 |
| 服务层 | `host/server/`（顶层 21 文件 8845；`routes/` 87/14275；`helpers/` 265/41014（30 子目录+60 顶层文件）；`agent-tools/` 66/19098；`mcp/` 24/6454；`packs/` 25/7366；`mobile-gateway/` 8/2074；`kernel-protocol/` 6/1692；`db/` 4/1049；`jobs/` 1/368） | 507 | 102235 | 唯一本地业务后端 |
| 共享后端 | `host/shared-backend/`（顶层 138 文件 34468；`executors/`、`llm-providers/`、`result-*-service/`、`g0/`、`governance/`、`git-adapter/`、`storage/`；含 25 个历史 shim） | 176 | 41182 | 领域服务与纯逻辑，被 server/脚本共用 |
| 宿主共享包 | `host/shared-packages/`（shared-pack-assets / shared-telemetry；shared-copilot 已迁 `../petri-copilot-ui`） | 4 | 52 | 前端/脚本共享与单源白名单 |
| 前端 SPA | `frontend/src/`（`pages/`、`components/`、`hooks/`、`lib/`、`themes/`、`desktopBridge.ts`） | 1028 | 166200 | React 18 + Vite + TS strict |
| **七独立仓挂载** | `host/packages/` 19 个包级符号链接（kernel 6 / host-sdk 7 / runtime-kit 1 / pack-sdk 1 / shell-kit 2 / skill-sdk 1 / copilot-ui 1） | 19 链接 | — | 非主仓代码（pin 挂载） |

## 2. 壳层（Electron 主进程）设计模式

### 2.1 结构

```text
src/main.js（1037 行，单入口）
 ├─ 模块加载期：installGlobalIpcSenderGuard(ipcMain) + installGlobalIpcTrace(ipcMain)
 ├─ main() 惰性 require 子系统
 ├─ src/main/*（窗口/菜单/安全/进程/运行时 adapter/更新/自绘 UI）
 ├─ src/ipc/*（23 域 setupXxxIpc({deps}) 注册）
 └─ src/preload.js（自包含字面量 contextBridge → window.petri / petriDesktop）
```

### 2.2 设计模式

| 模式 | 位置 | 说明 |
| --- | --- | --- |
| **启动期全局拦截器** | `src/main.js:39-44`、`src/ipc/_ipc-trust.js`、`src/ipc/_ipc-trace.js` | 任何 `ipcMain.handle/on` 注册前先装 sender 信任门（fail-closed）与 IPC trace 包装器；老 handler 签名不变（rid 尾参摘除） |
| **薄入口 + composition root** | `src/main.js` | 只做模块装配与启动顺序（env → 单实例/迁移 → 后端 spawn/attach → 窗口 → IPC 注册）；模块级加载期锚点（`PROCESS_START`）冻结启动时间线 |
| **注册表模式（IPC）** | `src/ipc/channels.js`（29 组 / 185 通道） | 唯一通道注册表；主进程 handler 一律引用 `CHANNELS.*`，禁止手写字符串 |
| **自包含 preload 镜像** | `src/preload.js` | sandbox 下不能 require 本地模块 → 字面量镜像通道名；`test/ipc-channels-registry.test.mjs` 双向守护（注册表 ⊆ preload、消费方零残留） |
| **工厂 + 依赖注入** | `src/ipc/hotswap.js`、`src/main/desktop-shell.js`、`src/main/*` | `setupXxxIpc({ controller, dualSwitcher, orchestrator })` / `createDesktopShell({ app, getMainWindow, ... })`；测试可直接注入替身 |
| **模块级状态持有者** | `src/main/backend-proc-manager.js` | 集中后端子进程/日志流 `let` 状态，对 IPC 暴露 `getProcs()` / `getLogDir()` 快照（历史从 main.js 抽出） |
| **所有权身份判据** | `src/main/backend-ownership.js`、`host/server/server.js`、`host/server/port-guard.js` | `server.js` 先占端口（失败 exit 77 零副作用）→ `/api/health` 返回 `instanceId/pid/dataDir` → main 探活决定 attach（复用进程）或 spawn（避免脑裂） |
| **监督器** | `src/owned-backend-supervisor.js`、`src/main/backend-proc-manager.js` | spawn/健康/退出码策略（77 no-retry）/重试退避；排水端点 `/api/_internal/shutdown` |
| **安全分层** | `src/main/security-hardening.js`、`csp-config.js`、`external-url-policy.js`、`subframe-navigation.js`、`_ipc-trust.js` | CSP、webview 加固、权限收紧、外链策略、子框架导航、IPC sender 门；渲染进程禁直引 node/electron |
| **运行时 adapter** | `src/main/runtime-kit-loader.js`、`runtime-hotswap-wiring.js`、`src/ipc/hotswap.js`、10 个 `runtime-*.js` 2 行 shim | 引擎在 `@petri/runtime-kit`；wiring 注入 `storeRoot/layout/runner/verification/hooks`，IPC 域注册 hotswap 控制面，shim 保证旧 require 路径零变化 |
| **桌面外壳产品态** | `src/main/desktop-shell.js`、`desktop-shell-model.js` | 通知网关/托盘/退出协调器三职责，纯模型（`desktop-shell-model.js`）与副作用分离 |
| **自绘子窗口协议** | `src/main/gen-ui/`、`pack-ui/` | 独立 scheme/CSP/guest-bridge 的受控子页协议 |

### 2.3 耦合点 / 观察

- `src/main.js` 1037 行仍承担大量装配顺序与生命周期钩子（退出守卫、排水、后端回收、窗口 IPC）；子系统已抽到 `src/main/*` 与 `src/ipc/*`，但**启动顺序本身是隐式契约**（退出守卫必须先于后端 kill、trust guard 必须最先安装）。
- `channels.js` ↔ `preload.js` 双写是 sandbox 的硬约束，由测试守护而非共享模块；新增通道有固定两步纪律。
- `backend-proc-manager` 使用模块级可变 `let`（非 DI），IPC 读快照；测试靠注入/进程级替换。

## 3. 服务层 `host/server`（petri-server）设计模式

### 3.1 结构

```text
server.js（薄 bootstrap：先占端口，失败 exit 77 零 DB 副作用）
  → server-main.js（startPetriServer(portHandle)：469 行 composition root）
      ├─ 进程错误桥接/监督器钩子（error-log / external-supervisor）
      ├─ db.js（单写入 SQLite 门面 + db/ 子模块）
      ├─ shared-backend init/configure（注入 config / ai-usage 实现）
      ├─ bootstrap.js（requestId、LOCAL_USER 本地身份、Origin 门、鉴权路由）
      ├─ routes/index.js（54 组路由模块注册表，独立 try/catch + routeLoadFailures）
      ├─ jobs/（retention sweeper）、automation runner、plugin-loader、ai-bridge
      └─ 错误中间件（helpers/runtime/async-handler）
```

### 3.2 设计模式

| 模式 | 位置 | 说明 |
| --- | --- | --- |
| **薄 bootstrap + 端口先占** | `host/server/server.js`、`port-guard.js` | 端口绑定先于任何业务模块加载；`PETRI_INSTANCE_ID` 写入环境供健康检查判 identity；绑定失败 exit 77、其它失败 exit 1（可重试） |
| **Composition root** | `host/server/server-main.js`（469 行） | 顶部统一装错误桥/监督钩子/网络 env → init shared-backend → 插件装配 → bootstrap 中间件 → 路由 → jobs；模块副作用集中可控 |
| **路由注册表** | `host/server/routes/index.js`（54 组挂载，236 行） | 数组 `[name, factory]` 顺序注册；单路由失败不影响其它并记入 `routeLoadFailures`，`/api/health` 暴露 `readiness=false` 与清单；子域 `routes/ai-agent/*`、`routes/harness/*`、`routes/_helpers` |
| **路由模块工厂** | `routes/automation.js` 等 | `module.exports = function registerXxxRoutes(app)`；内部 user-scoped、调用 `helpers/*` 业务模块；重 IO 路由走独立子模块（`tools-platform.js` / `tools-metadata.js`） |
| **Facade + 委托** | `agent-runner.js`（972 行）、`loop-orchestrator.js`（962 行）、`conversation-adapter.js`（459 行）、`helpers/agent-loop-helpers.js` | `agent-runner` 维护对外签名（`runAgentLoop`）并聚合 prompt 构建；状态机在 `loop-orchestrator`；会话持久化在 `conversation-adapter`；纯函数聚宝盆在 helper（顶层改名/迁位零行为变化） |
| **单一工具真相链** | `mcp/registry.js`（984 行）`listTools()/callTool()` + `agent-tools/`（tool-defs、registry、tool-contract-v2、tool-capability、agent-tool-policy、agent-tool-interceptor、execution、tool-events、tool-metadata） | 所有执行统一 `run_tool → tool_job → artifact truth`；能力/风险元数据单源；未知工具不得预建 `tool_job`；MCP 分支 `mcp/registry/` 子目录（`run-plugin-script` 等） |
| **Host SDK 薄适配** | `host/server/kernel-protocol/{service,config,host-policy,host-tools,host-tools-exec,approval}.js` | 只保留 Petri 旧输出形状/环境开关映射/项目工作区桥接；策略/工具/审批/协议客户端委托 `host/packages/host-policy|host-tools|host-protocol`；审批持久化复用 `approval_persistence` 表 |
| **兼容 shim / binder** | `host/server/helpers/` 22 个薄 shim + 24 个 kernel-adapters binder；`host/shared-backend/` 25 个 shim | 旧 require 路径零破坏，转发到 `host/packages/*`；台账 `docs/shim-retirement-ledger.md` 登记引用数与处置期限；新代码必须直连 packages |
| **单写入 DAO 门面** | `host/server/db.js` + `db/{connection,users,...}` | `db.js` 保持 `module.exports` 符号面逐符号不变，拆出的子模块统一 re-export；`better-sqlite3` 唯一库，不做存储模式选择 |
| **中间件与本地边界** | `host/server/bootstrap.js`、`helpers/local-request-boundary.js` | 本地单管理员身份（无 Web 登录/JWT）；Origin 白名单门（无 Origin 放行、可信桌面 Origin 放行、其它 403）；`CORS` 仅本机回环；requestId 贯穿 |
| **领域 helper 分组** | `host/server/helpers/` 30 个子目录 | agent / approval / artifact / automation / config / decision / devtools / git / godot / harness / knowledge / learning / loop-orchestrator / media / memory / model / model3d / observability / pack / remote-execution / runtime / storage / task / tools / tools-executor / trust / ui / web / workbench + 60 顶层 helper |
| **领域包/插件加载** | `host/server/plugin-loader.js`（906 行）、`packs/`、`agent-tools/plugins/`、`tool-registry.js` | 读取已装插件 → 注册工具定义 → 绑定脚本路径；`resolveInstalledPluginsDir` 单源（env → dataDir → 旧默认）；pack 生命周期与 manifest 校验 |
| **观测/自愈** | `helpers/observability/`（error-log 单源、funnel-log、incident-log、job-events）、`helpers/runtime/early-loop-guard`、`external-supervisor`、`runtime-probe.js` | `installConsoleErrorBridge` 让 console.error 落 error-log；加载期同步阻塞可见化；外部监督器只观测（A5 C 先行） |
| **路由与协议运行时桥** | `routes/kernel-protocol.js` → `kernel-protocol/service.js` | env 注入（`PETRI_KERNEL_EXECUTION_BACKEND` 等）驱动 protocol 后端（`local` 回退）；token/CA 仅内存使用；SSE 流式透传；错误脱敏 |
| **扩展协议组** | `routes/ai-agent/*`（18 文件）、`routes/harness/*`（8 文件）、`mobile-gateway/`、`helpers/remote-execution/` | Agent 会话/决定/暂停/恢复/团队/工作流；Harness 上下文/循环/修复/资源；移动网关；SSH/远程执行 |

### 3.3 关键文件尺寸（重构热点观察，非缺陷）

`server-main.js` 469 · `routes/index.js` 236 · `agent-runner.js` 972 · `loop-orchestrator.js` 962 · `conversation-adapter.js` 459 · `mcp/registry.js` 984 · `plugin-loader.js` 906；`host/server/` 合计 507 文件 / 102235 行。

## 4. 共享后端 `host/shared-backend` 与 `host/shared-packages`

| 模式 | 位置 | 说明 |
| --- | --- | --- |
| **配置/依赖注入初始化** | `shared-backend/init.js`、`index.js`（barrel） | `initSharedBackend()` 注册执行器与存储适配器；`configure({ getConfig, recordAiUsage })` 由 server-main 注入真实 config/ai-usage，避免 env 兜底 |
| **执行器注册表** | `shared-backend/executors/`（`LanguageExecutor` 接口、R/Python 池、`buildPoolWorker` 钩子） | 新增语言只扩 executor；`tools-executor` 运行时经 `getExecutor` 取实现 |
| **模型网关/Provider 层** | `shared-backend/llm-providers/`（多为指向 `host/packages/kernel-adapters|kernel/model` 的 shim；`model-gateway` 等） | 业务只经统一 Gateway；Provider 失败不静默换模型；凭据引用与能力声明走 config/credential-store |
| **领域服务** | `result-changeset-service/`（7 文件 2692 行）、`result-replay-service/`、`result-studio-lifecycle/`、`result-studio-repository/`、`g0/`、`governance/`、`pack-*`/`plugin-sdk`、`execution-context/provenance`、`artifact-*`、`delivery-manifest`、`capability-*`、`federation-*`、`learning/*` | 被 server 与脚本复用；Result Studio 已退役但相关历史服务仍在库（产品语义另案） |
| **历史 shim 兼容层** | `shared-backend/*.js` 25 项（如 `canonical-json` / `redaction` / `logger` / `loop-*` / `llm-providers/*`） | 指向 `host/packages/kernel|kernel-adapters|std` 的薄转发；台账期限 2027-06-30 / v2.0；新代码直连 packages |
| **共享包** | `shared-packages/shared-pack-assets`（路径安全 + MIME 单源）、`shared-telemetry`（白名单单源）；`shared-copilot` 已迁 `../petri-copilot-ui`（`@petri/copilot-ui`） | 被前端/脚本跨层相对 import；不是 npm 发布包 |

## 5. 前端 `frontend/src`（简述）

- **形态**：React 18 + Vite + TypeScript strict；`pages/`（23 路由页，含 `project-workspace` 三栏工作台及其 `.parts`）、`components/`、`hooks/`、`lib/`、`themes/`、`styles/`；共 1028 文件 / 166200 行。
- **模式**：组件函数式 + 命名导出；状态 `useState` + 自定义 hooks（**禁 zustand**）；路由页在 `pages/`，非页面组件 `_` 前缀；样式 CSS Modules + token；主题在 `themes/`。
- **桥接**：所有主进程调用经 `lib/desktopBridge.ts` 类型化访问 `window.petriDesktop`（形状来自 `lib/electron.d.ts`）；渲染进程禁直引 node/electron。
- **数据面**：渲染层经 `backendConfig.rApiBase` + 本地 Bearer token 直连 `petri-server`（REST + SSE），不经主进程转发；会话流状态在 `SimpleChat.tsx` + `conversationRunStore`。
- **重构观察**：与未抽层后端错配主要经由 HTTP API 契约；前端体量最大，改动需遵守 UI 台账 / 观感零代签 / CSS Modules 门禁。

## 6. 跨层契约与单一真源

1. **IPC 契约**：`src/ipc/channels.js` ⇄ `src/preload.js`（字面量镜像）⇄ `frontend/src/lib/electron.d.ts` + `desktopBridge.ts` ⇄ `test/ipc-channels-registry.test.mjs` 双向守护。
2. **执行事实链**：`run_tool → registered tool → tool_job → artifact truth`；`mcp/registry.js` 是唯一工具真源；`tool-defs`/能力与风险元数据单源；R/Python 共享 `tool_jobs`。
3. **审批**：`approval_persistence` 单表（含 `protocol_approval` kind）、指纹幂等/一次性消费；`host-policy` 规则引擎在独立仓，Petri 仅做决策形状映射。
4. **Agent 循环**：`agent-runner` facade → `loop-orchestrator` 状态机 → `conversation-adapter` 持久化；内核 Loop/Harness 纯模块在 `@petri/kernel`。
5. **配置/环境**：`src/main/env-coordinator.js` 注入桌面 env（数据目录/端口/token/受信 origin）；`host/shared-config` 配置键与推理默认单源。
6. **治理入口**：`docs/AUDIT-LOG.md`、`docs/DOC-REGISTRY.json`、`acceptance/`、`docs/shim-retirement-ledger.md`。

## 7. 重构评估（只记录，不动手）

### 7.1 判据与原则

- 治理 skill 的重构信号：① 同处第二次以上叠层修；② 同概念出现第二变体/近似重复 helper；③ 必须绕过既有抽象或重复已有知识。
- 无信号 → 就地 patch；有信号 → 先行为基线（拆前绿→拆后绿）再拆，扩范围需 owner 裁决，单真源（G5），零新依赖。
- 候选按「收益 × 风险 × 改动面」排序，下一包是否立项另行发令。

### 7.2 候选清单（评估用，非承诺）

| 候选 | 观察 | 性质 | 前置/风险 |
| --- | --- | --- | --- |
| A. `server-main.js` 装配拆分 | 469 行集中启动顺序、错误桥、插件装配、路由、jobs、中间件；改动容易误碰加载顺序（`early-loop-guard` 必须早于 db） | 中等收益 / 中风险 | 需先有启动序列 characterization 测试（health/ready/插件装配/路由失败隔离） |
| B. `mcp/registry.js` / `plugin-loader.js` 去单体 | 984 / 906 行承担多职责（注册/策略/包加载/工具注入） | 中高收益 / 高风险（执行事实链核心） | 需 HK-01 事实链测试与真插件 smoke 先行；不得造第二 registry |
| C. 71 项 shim/binder 退场 | 25 + 22 + 24 项均在用/测试引用；台账有期限 | 低风险 / 机械收益 | 按 `shim-retirement-ledger.md` 台账逐项迁移引用，到期限或 v2.0 批量评估；不擅删在用兼容层 |
| D. `helpers/` 30 子目录边界与重复 | 265 文件靠约定分组 + `arch-cycles` 门禁；可能存近似 helper | 需先扫描证据 | 只有抓到第二变体或叠层修才立项，先补依赖图/重复扫描 |
| E. 壳层 IPC 桥代码生成 | `channels.js` 与 `preload.js` 双写（185 通道）由测试守护 | 待观察 | sandbox 约束下当前模式稳定；除非通道漂移再次发生（G6）再转生成器 |
| F. 前端工作台拆分 | `frontend/src` 1028 文件 / 16.6 万行，`project-workspace` 已有 `.parts` 拆分 | 另行评估 | 受 UI 台账、观感零代签、既有尺寸门禁约束；不与后端重构混包 |

> 2026-12-17 进展：候选 A 首 slices 已由 `HOST-REMAINING-REFACTOR-2026-12-17` 落地（`server-main.js` 469→319 行，抽 `host/server/boot/{exit-lifecycle,startup-recovery,event-loop-monitor}.js`）；B/C/D/E/F 仍为候选、未开工。

> 2026-12-17 后续：`HOST-REFACTOR-BF-2026-12-17` 已完成候选 B–F（registry/plugin-loader 去单体、46 薄 shim 退场/24 binder 归类宿主 adapter、helpers 重复收编+门禁、preload 单一来源生成、ToolActivityList/project-workspace 拆分）；本表保留为评估记录。
>
> 2026-12-17 F2：`HOST-REFACTOR-F2-2026-12-17` 继续拆分 `project-workspace.tsx`（1071→619 行，8 hook + 3 展示组件，行为零变化；降至 700 预算内并移除尺寸例外）。

### 7.3 与七仓的分工提醒

- 内核/Host SDK/runtime-kit/pack-sdk/shell-kit/skill-sdk/copilot-ui 的行为改动只落其独立仓 + pin + 对应 `gate:*-repo`；主仓只保留薄 adapter/binder。
- 主仓剩余层重构不得把业务重新塞回通用包（避免第二真源/复用倒退）。

## 8. 证据与来源（只读现读，2026-12-17）

- 计数：`find`/`wc -l` 本机现读（排除 `node_modules`）；IPC 通道 `src/ipc/channels.js` 29 组 / 185 通道；路由注册表 `host/server/routes/index.js` 54 组；helpers 30 子目录 / 265 文件。
- 规范与台账：`host/README.md`、`host/server/ARCHITECTURE.md`、`docs/development-module-map.md`、`docs/parallel-development-guide.md`、`docs/shim-retirement-ledger.md`、`docs/architecture/petri-architecture-overview-2026-12-17.md`。
- 关联规划：`docs/tri-repo-residual-plan-2026-12-17.md`（三仓残余收尾，completed）；`docs/main-repo-extract-plan-2026-12-17.md`（主仓抽离 E0–E6，completed，7 仓 19 包）。

> **2026-12-17 MAIN-REPO-EXTRACT E1–E5 后续注记**（本表保留为抽离前评估记录，不改写原数据）：主仓可独立件已按 D-1～D-6 抽离——E1 `pack-sdk` + pack 资产 → `../petri-pack-kit`；E2 后端所有权/监督器/端口守卫/ready-signal + 安全基线 → `../petri-shell-kit`；E3 技能引擎核心 → `../petri-skill-kit`；E4 `executors/*`（R/Python 执行器 + PyPool + child-env/runtime-paths）→ `../petri-host-sdk` 新包 `@petri/host-executors`（0.1.0-preview.0）；E5 `shared-copilot` → `../petri-copilot-ui`。`host/shared-packages/` 现仅余 `shared-pack-assets` / `shared-telemetry`；`host/packages` 现为 19 个包级符号链接（7 独立仓 19 包），`host/shared-backend/executors/*` 为薄 adapter（注入见 `executors-config.js`）。架构总览已同步。
