# Petri Desktop（格物）架构总览（2026-12-17）

> 软件架构师视角的整体介绍：定位、原则、分层、运行视图、独立仓与单源挂载、数据、扩展、治理与边界。
> 唯一工程指令见 `AGENTS.md`；服务层细节见 `host/server/ARCHITECTURE.md`；运行时宿主契约见 `docs/runtime-kit-host-contract-adr-2026-12-17.md`。
> 阶段口径：**G0 永久 maintained · G1 进行中（六序按令推进）**。

## 1. 定位与一句话架构

Petri Desktop（格物）是跑在本机的通用 agent 内核 + 按需安装的垂直领域内容：**本地主权 · 全链可审计 · 证据自证**。

- **形态**：Electron 壳（窗口/IPC/进程管理/热切换编排）+ 本地唯一业务后端 `petri-server`（Express + SQLite）+ React SPA 渲染层；通用能力沉淀在七个本地独立仓（`../petri-kernel`、`../petri-host-sdk`、`../petri-runtime-kit`、`../petri-pack-kit`、`../petri-shell-kit`、`../petri-skill-kit`、`../petri-copilot-ui`），Petri 作为第一宿主。
- **数据与运行时都在本机**：`userData/`（SQLite、版本槽 `runtimes/`、状态/证据）+ 项目 workspace；不部署 Web/云服务、不引入 Postgres/Redis、无厂商中继。

## 2. 架构原则

1. **本地主权**：推理循环、工具、记忆、编排全链本机可运行；外部依赖只有模型 Provider API（以及可选 MCP 服务）。
2. **分层单向依赖**：渲染层只经 `preload` / `desktopBridge.ts` 走 IPC，不直引 node/electron 内建；壳层管生命周期与装配；服务层承载业务；内核与 SDK 宿主无关、不反向依赖壳。
3. **单一真源（G5）**：任何事实只有一个 canonical 家；不造第二套 executor / Job / Artifact / Workflow / Loop / 项目状态 / UI 真值。内核/SDK/运行时引擎源码真源在独立仓，Petri 通过包级符号链接 + pin + 门禁引用，零副本。
4. **可审计与证据自证**：审批/审计/编排血缘/产物事实链（`run_tool → registered tool → tool_job → artifact truth`）+ `acceptance/` 证据 + `docs/AUDIT-LOG.md`、`DOC-REGISTRY.json`。
5. **治理即工程**：`closeout` 31 项聚合门禁（fail-fast）、`test:changed` 影响面 fail-closed、`docs:check`、`ui:audit:check`、`hygiene:check`；回归第二次出现即转机械门禁（G6）。
6. **复用优先**：通用能力抽独立仓（`petri-kernel` / `petri-host-sdk` / `petri-runtime-kit` / `petri-pack-kit` / `petri-shell-kit` / `petri-skill-kit` / `petri-copilot-ui`），宿主只保留 adapter；新宿主按契约接入。

## 3. 系统上下文（C4-L1）

```text
                  ┌──────────────────────────────┐
   用户  ────────▶│  Petri Desktop（Electron）    │──────▶ 外部 LLM Provider API
                  │  本机单机 · 本地数据 · 无中继  │──────▶ 可选 MCP 服务（本地/远端）
                  └──────────────┬───────────────┘
                                 │ 读写本机
        ┌────────────────────────┼─────────────────────────┐
        ▼                        ▼                         ▼
  SQLite petri.db       userData/runtimes/         项目 workspace / results
  （单写入方）           （版本槽/证据/状态）          （用户产物）
```

同级本地独立仓（无远端、不发布、本地 tag 版本控制）：`../petri-kernel`（6 包）、`../petri-host-sdk`（7 包：6 个 1.0 冻结包 + `@petri/host-executors` preview + 自包含 kernel 快照）、`../petri-runtime-kit`（1 包）、`../petri-pack-kit`（1 包）、`../petri-shell-kit`（2 包）、`../petri-skill-kit`（1 包）、`../petri-copilot-ui`（1 包）——共 7 仓 19 包。

## 4. 分层架构（C4-L2/L3）

| 层 | 载体 | 关键模块 | 职责 |
| --- | --- | --- | --- |
| **体验层** | `frontend/src`（React 18 + Vite + TS strict） | `pages/`（23 个路由页：welcome/home/project-workspace/settings/extensions/knowledge/window…）、`components/`、`hooks/`、`lib/`、`themes/`、`desktopBridge.ts` | 对话/工作区/审阅/设置等界面；经 preload 桥调 IPC 或经 `backendConfig.rApiBase` 直连 server（REST + SSE） |
| **壳层** | `src/main.js` + `src/main/*`（43 文件）+ `src/ipc/*`（31 域）+ `src/preload.js` | 窗口管理、`ipc/channels.js` 唯一注册表、`backend-proc-manager`/`owned-backend-supervisor`、安全加固（CSP/权限/外链策略）、自动更新、`runtime-*` 热切换/自进化/信任链 adapter、`runtime-kit-loader` | Electron 生命周期与装配；后端进程 spawn/监管/排水；IPC 通道；热切换与自进化控制面；不挡业务请求 |
| **服务层** | `host/server`（Express）+ `host/shared-backend` + `host/shared-packages` | `server.js`、`bootstrap.js`、`db.js`（SQLite 单写入）、`agent-runner`、`agent-task-store`、`agent-tools/`、`mcp/registry.js`、`routes/`、`helpers/`（tools-executor/artifact-truth/plans）、`packs/`、`plugin-loader`、`kernel-protocol/`、`mobile-gateway/`、`runtime-probe.js`、`migrations/` | 唯一本地业务后端：路由、Agent 循环、MCP 工具、审批与审计、工具执行、SQLite 持久化与迁移、插件/领域包加载 |
| **内核与 SDK 层**（独立仓） | `../petri-kernel`（6 包）+ `../petri-host-sdk`（7 包 + vendored 快照）→ `host/packages/*`（13 包级链接） | kernel：`@petri/kernel`（Loop/Harness/Ports/State/Runtime）、`kernel-adapters`、`kernel-cli`、`kernel-sdk-ts`、`shared-config`、`std`；host-sdk：`host-protocol`、`host-run-state`、`host-policy`、`host-tools`、`host-runtime`、`host-sdk`、`host-executors`（R/Python 执行器 + 进程池 + 子进程 env 剥离，0.1.0-preview.0） | 宿主无关 Agent 内核与协议/策略/工具/运行态/持久化 SDK + 语言执行器；协议 v1 冻结 schema |
| **生态/壳层/技能/UI 共享层**（独立仓） | `../petri-pack-kit`（1 包）+ `../petri-shell-kit`（2 包）+ `../petri-skill-kit`（1 包）+ `../petri-copilot-ui`（1 包）→ `host/packages/*`（5 包级链接） | pack-kit：`@petri/pack-sdk`（pack/plugin 生命周期 + pack 资产）；shell-kit：`@petri/electron-backend`（后端所有权/监督器/端口守卫/ready-signal）、`@petri/electron-security`（CSP/外链/子框导航/IPC trust/trace/加固）；skill-kit：`@petri/skill-sdk`（技能 schema/registry/runtime/sdk/preflight/prefs）；copilot-ui：`@petri/copilot-ui`（actions/actionBus/api-inject/chat-file-references/copilotMarkdown/ActionCard/error，TS/TSX 源码包） | 领域包 SDK、Electron 壳层基建与安全基线、技能引擎核心、Copilot 共享 UI/纯逻辑；均零宿主字面量，宿主经 adapter/configure 注入 |
| **运行时层**（独立仓） | `../petri-runtime-kit`（1 包）→ `host/packages/runtime-kit` | 10 引擎模块（slots / trust / snapshot / detach / slot-builder / feed / slot-controller / dual-port / self-evolve / backend-bridge）+ `defaults.js` + `index.js` + migration-lint | 版本槽与清单校验、Ed25519 信任链 v2、槽构建器、feed 安装、双端口零排队切换、自进化闭环、快照与 detach；宿主 adapter 注入契约（storeRoot/layout/runner/verification/hooks） |
| **数据与产物层** | `userData/` + 项目 workspace + 仓内 `acceptance/`/`docs/` | `petri.db`（+备份/快照）、`runtimes/{slots,deps,staging,snapshots,quarantine,current.json,runtime-state.json,evolution/evidence}`、项目 `results/`、`acceptance/<pkg>/`、`docs/` 治理台账 | 状态、版本、证据与用户产物 |

```text
体验层   SPA（React 18 + Vite）── desktopBridge/preload ──▶ IPC
   │  HTTP + SSE（Bearer 本地 token，backendConfig.rApiBase）
   ▼
壳层     Electron 主进程（main.js + src/main/* + src/ipc/*）
   │  spawn / supervise · 注入端口+token · 活动槽解析
   ▼
服务层   petri-server（host/server）─ import ─▶ 内核与 SDK 层（host/packages 19 包级链接）
   │                                              ├─ petri-kernel 6 包
   │                                              ├─ petri-host-sdk 7 包（含 host-executors preview）
   │                                              ├─ runtime-kit 1 包（壳层 adapter 注入契约）
   │                                              ├─ pack-kit 1 包 / shell-kit 2 包 / skill-kit 1 包 / copilot-ui 1 包
   ▼
数据层   userData/（petri.db · runtimes/ · evidence/）· 项目 workspace · acceptance/
```

## 5. 关键运行视图

### 5.1 业务请求链路（一次对话）

1. 用户在渲染层发起（`SimpleChat` → `conversationRunStore`），前端从 `window.petriDesktop.backendConfig` 取 `rApiBase` 与 token，**直连 `petri-server`**（REST 发起 + SSE 收流，`Authorization: Bearer <本地 token>`）。
2. `petri-server` 路由到 `agent-runner`：经内核（`@petri/kernel` Loop/Harness）与 Host SDK（`host-tools`/`host-policy`/`host-run-state`）驱动 LLM Provider、MCP 工具执行（`host/server/mcp/registry.js` + `agent-tools/`，R3 类走人工审批）与 SQLite 持久化（`db.js` 单写入）。
3. SSE 事件流回 SPA 渲染；主进程**不在业务路径上**——它只负责注入 `backendConfig`（端口/token）并监管 server 进程。

### 5.2 主进程控制面

- **进程生命周期**：`backend-proc-manager` / `owned-backend-supervisor` 负责 spawn/健康/排水；端口与本地 token 注入；退出回收（含双端口候选子进程）。
- **IPC 控制面**：`src/ipc/*`（31 域）经 `src/ipc/channels.js` 唯一注册表 + `preload.js` 包装；窗口、设置、热切换（`hotswap:status/switch/evolve-status/evolve-run`）、自动更新等。
- **安全**：CSP、权限策略、外链策略、本地请求 token、子进程 env 白名单。

### 5.3 运行时热更新与自进化（RUNTIME-HOTSWAP → SELF-EVOLVE-RUNTIME → RUNTIME-KIT-EXTRACT）

- **版本槽**：`userData/runtimes/{slots/<version>, deps/<digest>, staging, snapshots, quarantine, current.json, runtime-state.json}`；壳与 server 都从活动槽解析代码与前端 `dist`（`PETRI_RUNTIME_ROOT`）。
- **闭环**：信号（incident/lesson/指令）→ 隔离构建（`slot-builder` 产槽 + feed 签名）→ 校验（manifest/逐文件 sha256、迁移 expand-only 门禁、probe、隔离端口健康）→ 双端口切换（备用端口上线 → 切指针/activePort → 旧进程按在途排空退役）→ 观察窗（达标保留；异常自动回滚 + 坏槽隔离）→ evidence 落盘。
- **信任链 v2**：manifest/feed Ed25519 签名 + 公钥 pin + 撤销表；验签失败 fail-closed。
- **控制面**：设置「关于」区 `RuntimeEvolutionPanel`（UI-763，`in_progress`，观感待 owner）。
- **复用边界**：引擎在 `@petri/runtime-kit`；Petri 仅保留 `runtime-hotswap-wiring.js`（adapter）+ `src/ipc/hotswap.js` + `runtime-kit-loader.js` + 10 个 2 行 shim。

### 5.4 Agent 执行与产物事实链

`run_tool → registered tool → tool_job → artifact truth`：重操作确认发生在正式执行前；未知工具不得预建 `tool_job`；R/Python 执行器写入同一 `tool_jobs` 表；下游只绑定通过校验的 artifact（细节见 `host/server/ARCHITECTURE.md`）。

## 6. 独立仓与单源挂载（工程架构）

| 独立仓（同级） | 包 | Petri 挂载 | pin / 门禁 | 打包 |
| --- | --- | --- | --- | --- |
| `../petri-kernel` | 6 包（kernel / kernel-adapters / kernel-cli / kernel-sdk-ts / shared-config / std） | `host/packages/<pkg>` → `../../../petri-kernel/packages/<pkg>` | `kernel-repo.pin.json` + `gate:kernel-repo` | extraResources 复制 `../petri-kernel/packages` → `host/packages` |
| `../petri-host-sdk` | 7 包（host-protocol / host-run-state / host-policy / host-tools / host-runtime / host-sdk + `@petri/host-executors` 0.1.0-preview.0）+ vendored kernel 快照 | `host/packages/host-*` → `../../../petri-host-sdk/packages/<pkg>` | `host-sdk-repo.pin.json` + `gate:kernel-repo` | extraResources 复制 `../petri-host-sdk/packages`（`host-*/**`） |
| `../petri-runtime-kit` | 1 包（`@petri/runtime-kit`） | `host/packages/runtime-kit` → `../../../petri-runtime-kit/packages/runtime-kit` | `runtime-kit-repo.pin.json` + `gate:kernel-repo`（三仓统一）+ `gate:runtime-kit`（专项） | extraResources 复制 `../petri-runtime-kit/packages`（`runtime-kit/**`） |
| `../petri-pack-kit` | 1 包（`@petri/pack-sdk`） | `host/packages/pack-sdk` → `../../../petri-pack-kit/packages/pack-sdk` | `pack-kit-repo.pin.json` + `gate:pack-kit` | extraResources 复制 `../petri-pack-kit/packages`（`pack-sdk/**`） |
| `../petri-shell-kit` | 2 包（`@petri/electron-backend` / `@petri/electron-security`） | `host/packages/electron-*` → `../../../petri-shell-kit/packages/<pkg>` | `shell-kit-repo.pin.json` + `gate:shell-kit` | extraResources 复制 `../petri-shell-kit/packages`（`electron-*/**`） |
| `../petri-skill-kit` | 1 包（`@petri/skill-sdk`） | `host/packages/skill-sdk` → `../../../petri-skill-kit/packages/skill-sdk` | `skill-kit-repo.pin.json` + `gate:skill-kit` | extraResources 复制 `../petri-skill-kit/packages`（`skill-sdk/**`） |
| `../petri-copilot-ui` | 1 包（`@petri/copilot-ui`，TS/TSX 源码包） | `host/packages/copilot-ui` → `../../../petri-copilot-ui/packages/copilot-ui` | `copilot-ui-repo.pin.json` + `gate:copilot-ui` | 无 extraResources（源码经 Vite 打包进 `frontend/dist`） |

**统一流程**（七仓一致）：独立仓改 → `npm run check` 绿 → 本地 commit + tag → 更新 Petri pin（commit + 冻结面 sha）→ 跑对应 pin gate（`gate:kernel-repo` 校验 kernel/host-sdk/runtime-kit 三 pin 与自身链接；`gate:runtime-kit` / `gate:pack-kit` / `gate:shell-kit` / `gate:skill-kit` / `gate:copilot-ui` 各自校验专项 pin 与链接；全部并入 `prebuild` 与 `closeout`）。`host/packages` 现为 19 个包级符号链接目录（kernel 6 + host-sdk 7 + runtime-kit 1 + pack-kit 1 + shell-kit 2 + skill-kit 1 + copilot-ui 1）；Windows 需 `core.symlinks true`（`hygiene:check` 兜底）；CI/镜像环境按 kernel 先例用 `.provisioned-from-mirror.json` 供给。

**运行时宿主契约（ADR）**：`storeRoot` · `layout`（槽布局）· `runner`（进程/健康/排水/注入）· `verification`（probe/迁移门禁/观察窗）· `hooks`（notify/snapshot/restore/allocatePort 等）。留宿主：wiring、IPC 注册、窗口/菜单/业务、preload backendConfig、loader。第二宿主样例 `examples/minimal-host` 证明可脱离 Petri 业务运行。

## 7. 数据与状态

- **SQLite**：`petri.db` 单写入方（`host/server/db.js`）；迁移 `host/server/db` + `src/migrations` + `migration-runner`（expand-contract，双端口期只允许 expand-only）；`backups/` 与切换前快照 `runtimes/snapshots/`。
- **运行时状态**：`userData/runtimes/`（槽、依赖树、指针、隔离区、`runtime-state.json`、`evolution/evidence/`）。
- **用户/项目**：项目 workspace 与 `results/`（产物沙盒布局）、导出。
- **治理数据**：`docs/DOC-REGISTRY.json`、`docs/AUDIT-LOG.md`、`docs/next-steps-roadmap.md`、`docs/project-workspace-handoff.md`、`acceptance/<package>/`。

## 8. 扩展机制

- **MCP 工具**：`host/server/mcp/registry.js`（`listTools()`/`callTool()` 单入口）+ `host/server/agent-tools/`；`src/mcp-server.js` 仅 stdio 壳。
- **插件**：`src/plugin` + `plugin-manager.js` + `plugin-schema.js` + `host/server/plugin-loader.js`。
- **领域包**：`host/server/packs/` + `pack-lifecycle.js`（按需安装的垂直领域内容）。
- **Skills**：`.agents/skills/`（canonical）+ `.claude/skills`、`.codebuddy/skills` 同名符号链接桥。
- **新宿主接入**：引入 `@petri/runtime-kit` + 实现一个 host adapter（见 ADR 与 `examples/minimal-host`）。

## 9. 治理与质量门禁

- `npm run closeout`：31 项聚合门禁（fail-fast；含 `gate:kernel-repo`、`gate:runtime-kit`、`quality:lint`、`knip`、`code-size`、`arch-cycles`、`tracked-consistency`、`post-h9-contracts` 等；报告级 perf/ear 非阻塞）。
- `npm run test:changed`：`test/impact-map.json` 影响面定向；未知路径 fail-closed 升级全量。
- `npm run docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check`。
- 观感零代签（`pending_human_eye` 不代签）；收口需证据 + canonical 回写 + `docs:reconcile`。

## 10. 关键演进与文档索引

| 主题 | 文档 |
| --- | --- |
| 服务层架构 | `host/server/ARCHITECTURE.md` |
| 内核/SDK 迁出独立仓 | `docs/agent-kernel-sdk-plan-2026-12-15.md`、`kernel-repo.pin.json`、`host-sdk-repo.pin.json` |
| 运行时热更新 | `docs/runtime-hotswap-plan-2026-12-16.md` |
| 自进化运行时 | `docs/self-evolve-runtime-plan-2026-12-17.md` |
| 运行时抽库与宿主契约 | `docs/runtime-kit-extract-plan-2026-12-17.md`、`docs/runtime-kit-host-contract-adr-2026-12-17.md` |
| 技能层架构 | `docs/architecture/skills-architecture.md` |

## 11. 已知边界与风险

- 当前阶段 G0：`qualificationEligible:false` 是常态，不把 G1+ 事项写成待办/阻塞。
- 独立仓为同级本地 checkout 依赖：CI/镜像需按先例 provision；Windows 符号链接需 `core.symlinks true`。
- 打包态在 RUNTIME-KIT-EXTRACT 对齐后尚未重建重跑（`electron-builder` extraResources 已配置，待下次打包构建验证）。
- UI-763（RuntimeEvolutionPanel 观感）维持 `in_progress`，待 owner 实机过目。
- 单机本地部署；不提供云端运行时服务/多租户。
