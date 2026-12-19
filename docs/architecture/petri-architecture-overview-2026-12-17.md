# Petri Desktop（格物）架构总览（基线 2026-12-17 · 校准 2026-12-18）

> 软件架构师视角的完整视图：定位与意图、C4 四层、关键运行视图、部署拓扑、仓-包工程架构、数据、扩展、质量属性与设计决策、治理与边界。
> 2026-12-18 追加校准：后端由 `host/server/` 提升为项目根 `server/`，与 `src/`/`frontend/` 平级（SERVER-PROMOTE-2026-12-18）。
> 校准基线：`main@17d18cccb`，工作区干净；本次校准吸收 2026-12-18 的 `SHARED-BACKEND-*` 四包与 `FEATURE-SLIMMING-S4`（共享层归位 `libs/`、工具按需加载）。
> 权威源：唯一工程指令 `AGENTS.md`；服务层细节 `server/ARCHITECTURE.md`（其中 shared-backend 段落已过时，以本文为准）；运行时宿主契约 `docs/runtime-kit-host-contract-adr-2026-12-17.md`。
> 阶段口径：**G0 永久 maintained · G1 进行中（六序按令推进）**。

## 1. 定位与架构意图

Petri Desktop（格物）= Electron 壳 + 本地唯一业务后端 `petri-server` + React SPA，承载**跑在本机的通用 agent 内核 + 按需安装的垂直领域内容**；价值主张：**本地主权 · 全链可审计 · 证据自证**。场景资产是放大器，通用 agent 能力是主线。

架构意图（架构师视角 = 一组优先级排序的质量属性）：

| 质量属性 | 架构落点 | 可检验判据 |
| --- | --- | --- |
| 本地主权 | 推理循环/工具/记忆/编排全链本机；外部仅模型 Provider API 与可选 MCP | 断网可运行；无厂商中继；不部署 Web/云 |
| 可审计 | 审批/审计/编排血缘 + 事实链 `run_tool → registered tool → tool_job → artifact truth` | 未知工具不得预建 `tool_job`；下游只绑校验通过的 artifact |
| 可进化 | 版本槽 + Ed25519 信任链 + 双端口零排队切换 + 观察窗回滚 | 隔离构建/验签/探活/排空/回滚闭环；fail-closed |
| 可复用 | 通用能力抽 7 个同级独立仓，Petri 为第一宿主，经 adapter 注入 | kernel 零宿主依赖；第二宿主 `examples/minimal-host` 可脱离业务运行 |
| 可维护 | 分层单向依赖 + 单一真源（G5）+ 机械门禁（closeout 聚合） | 新增违规即红；`test:changed` 影响面 fail-closed |

## 2. 架构原则与设计决策（ADR 摘要）

| # | 决策 | 理由 | 后果 / 约束 |
| --- | --- | --- | --- |
| A1 | 渲染层只经 `preload` / `desktopBridge.ts` 走 IPC 或直连 server，不直引 node/electron 内建 | 最小权限 + 可替换渲染栈 | `channels.js` 唯一注册表 + 双向守护测试 |
| A2 | 壳层管装配与生命周期，不挡业务请求；主进程不在对话数据路径上 | 降低主进程成为瓶颈/单点 | 前端持 token 直连 server（REST + SSE），主进程只注入 `backendConfig` |
| A3 | 单一真源：内核/SDK/运行时引擎源码在独立仓，`host/packages` 零副本挂载 | 多宿主复用 + 版本可追溯 | 包级符号链接 + `*-repo.pin.json` + pin gate；Windows 需 `core.symlinks true` |
| A4 | `libs/`（Petri 自有共享库）与 `host/packages/`（宿主无关 SDK）分属两层 | 前者被 src 与 server 双边消费、允许 `PETRI_*`/electron 降级；后者须宿主无关 | `libs/libcore` + 2 个 `shared-*` 归项目根；`domain/governance/compat` 留 `server` |
| A5 | shared-backend 层彻底移除（2026-12-18） | 横切子库方案被依赖图否决（169 模块含 103 模块巨型连通块） | 纵向归位：`server` 子域 + `libs/`；无 pin/gate，历史仓不引用 |
| A6 | SQLite 单写入方 + expand-contract 迁移 | 双端口切换期数据一致性 | 只允许 expand-only；`backups/` + `runtimes/snapshots/` |
| A7 | 可判据的偏好项走预审闭环，观感零代签 | 用户偏好 canonical（2026-11-20） | `pending_human_eye` 不代签；`verified` 须实机证据 |

## 3. 系统上下文（C4-L1）

```mermaid
flowchart LR
  U[用户] -->|GUI| APP
  subgraph EXT[外部系统]
    LLM[LLM Provider API<br/>openai-compatible / DeepSeek / Ark]
    MCP[可选 MCP 服务<br/>本地或远端]
  end
  APP["Petri Desktop<br/>Electron 本机单机 · 本地数据 · 无中继"] -->|推理| LLM
  APP -->|工具扩展| MCP
  APP -->|读写本机| DATA["userData/ · petri.db<br/>runtimes/ 版本槽<br/>项目 workspace / results"]
```

同级本地独立仓（无远端、不发布、本地 tag 版本控制）：`../petri-kernel`（6 包）、`../petri-host-sdk`（7 包：6 个 1.0 冻结 + `@petri/host-executors` preview + vendored kernel 快照）、`../petri-runtime-kit`（1 包）、`../petri-pack-kit`（1 包）、`../petri-shell-kit`（2 包）、`../petri-skill-kit`（1 包）、`../petri-copilot-ui`（1 包）——共 **7 仓 19 包**。

## 4. 分层架构（C4-L2）

```mermaid
flowchart TB
  subgraph L1["① 体验层 frontend/src（React 18 + Vite + TS strict）"]
    A1["12 主路由 + 5 窗口路由 · 36 page / 253 component / 29 hook<br/>lib/desktopBridge.ts → window.petri"]
  end
  subgraph L2["② 壳层 src/（Electron 主进程）"]
    B1["main.js + src/main/*（46）· src/ipc/*（29 域 185 通道）<br/>窗口/生命周期/后端监管/安全/更新/热切换控制面"]
    B2["src/preload.js（生成式）· channels.js 唯一注册表"]
  end
  subgraph L3["③ 服务层 server（Express · 唯一业务后端）"]
    C1["routes/*（55）· mcp/registry.js（listTools/callTool 单入口）<br/>agent-tools/（50 + 14 域 tool-defs）· 内置工具 124"]
    C2["agent-runner → loop-orchestrator → agent-task-store / db.js（单写入）<br/>后端子域 domain(114) · governance(33) · compat(14)"]
  end
  subgraph L3b["④ Petri 自有共享库 libs/（双边消费，允许宿主耦合）"]
    D1["libcore（22 JS + barrel）· shared-pack-assets · shared-telemetry"]
  end
  subgraph L4["⑤ 内核与 SDK 层 host/packages/（19 包级符号链接 → 7 独立仓）"]
    E1["kernel 6 · host-sdk 7 · runtime-kit 1 · pack-kit 1 · shell-kit 2 · skill-kit 1 · copilot-ui 1"]
  end
  subgraph L5["⑥ 运行时层 @petri/runtime-kit"]
    F1["slots/trust/snapshot/slot-builder/feed/slot-controller/<br/>dual-port/self-evolve/backend-bridge + defaults"]
  end
  subgraph L6["⑦ 数据与产物层"]
    G1["petri.db（migrations 001–029）· backups · runtimes/{slots,staging,snapshots,quarantine}<br/>项目 workspace / results · acceptance/ · docs/ 治理台账"]
  end

  A1 -->|"REST + SSE（Bearer 本地 token，直连）"| C1
  A1 --> B2 --> B1
  B1 -->|"spawn / 监管 + 注入端口与 token"| C1
  C1 --> C2
  C2 --> D1
  B1 --> D1
  C1 --> E1
  B1 --> E1
  E1 --> F1
  C2 --> G1
  B1 --> G1
```

| 层 | 载体 | 关键模块 | 职责与纪律 |
| --- | --- | --- | --- |
| ① 体验 | `frontend/src` | `pages/`（welcome/home/project-workspace/settings/extensions/knowledge/overview/review/window…）、`components/`（253）、`hooks/`（29）、`lib/`、`themes/` | 界面渲染；经 preload 桥调 IPC 或 `backendConfig.rApiBase` 直连 server |
| ② 壳 | `src/main.js` + `src/main/*` + `src/ipc/*` + `src/preload.js` | `backend-proc-manager` / `owned-backend-supervisor`、CSP/权限/外链策略、自动更新、`runtime-*` adapter、`runtime-kit-loader` | Electron 生命周期与装配；后端 spawn/监管/排水；IPC；热切换与自进化控制面 |
| ③ 服务 | `server`（Express） | `server.js`、`bootstrap.js`、`db.js`、`agent-runner`、`loop-orchestrator`、`agent-task-store`、`agent-tools/`、`mcp/registry.js`、`routes/`、`packs/`、`plugin-loader`、`kernel-protocol/`、`migrations` | 唯一本地业务后端：路由、Agent 循环、MCP 工具、审批审计、SQLite 持久化、插件/领域包加载 |
| ④ 自有共享库 | `libs/` | `libcore`（22 JS + barrel）、`shared-pack-assets`、`shared-telemetry` | 被 src 与 server 双边消费的真共享内核与宿主共享包；不依赖 petri-server，允许宿主注入 |
| ⑤ 内核与 SDK | 7 独立仓 → `host/packages/*` | kernel：`@petri/kernel`（Loop/Harness/Ports/State/Runtime）、`kernel-adapters`、`kernel-cli`、`kernel-sdk-ts`、`shared-config`、`std`；host-sdk：`host-protocol`/`host-run-state`/`host-policy`/`host-tools`/`host-runtime`/`host-sdk`/`host-executors` | 宿主无关 Agent 内核与协议/策略/工具/运行态 SDK；协议 v1 冻结 schema |
| ⑥ 生态共享 | 4 独立仓 → `host/packages/*` | `@petri/pack-sdk`、`@petri/electron-backend`/`electron-security`、`@petri/skill-sdk`、`@petri/copilot-ui`（TS/TSX 源码包） | 领域包 SDK、壳层基建与安全基线、技能引擎核心、Copilot 共享 UI；零宿主字面量，经 adapter 注入 |
| ⑦ 运行时 | `../petri-runtime-kit` → `host/packages/runtime-kit` | 10 引擎模块 + `defaults.js` + `index.js` + migration-lint | 版本槽、Ed25519 信任链 v2、槽构建器、feed 安装、双端口切换、自进化闭环；宿主 adapter 注入契约 |
| ⑧ 数据产物 | `userData/` + 项目 workspace + `acceptance/`/`docs/` | `petri.db`、`runtimes/`、`results/`、`acceptance/<pkg>/`、治理台账 | 状态、版本、证据与用户产物 |

依赖方向：**上层可依赖下层，反向禁止**；`kernel` 严格零宿主依赖，`kernel-adapters` 只经显式依赖注入触达宿主；边界由 `gate:kernel-boundaries` 守护。

**7 独立仓同层原则（2026-12-19 owner 裁决）**：7 个独立仓（kernel / host-sdk / runtime-kit / pack-kit / shell-kit / skill-kit / copilot-ui）在架构层面同属 SDK 层、互为平级 peer，**互不依赖、互不影响**；宿主（Petri）是唯一组合点。§4/§7 的 ⑤⑥⑦ 为用途分组而非依赖层级。审计见 `docs/architecture/petri-module-boundary-audit-2026-12-19.md`。

## 5. 关键运行视图（C4-L3 / 动态）

### 5.1 一次对话（业务请求链）

```mermaid
sequenceDiagram
  participant UI as SimpleChat (SPA)
  participant S as petri-server routes
  participant R as agent-runner / loop-orchestrator
  participant K as kernel Loop + host-policy/runtime
  participant T as agent-tools + mcp/registry
  participant DB as SQLite 单写入
  participant P as LLM Provider
  UI->>S: POST + Bearer（backendConfig.rApiBase）
  S->>R: 起任务
  R->>K: runLoop（推理循环 / harness）
  K->>P: 流式推理
  P-->>UI: SSE 事件流（不经主进程）
  R->>T: dispatchTool（写/执行类先走人工审批）
  T->>DB: tool_jobs（事实链）
  T-->>UI: SSE 工具结果与产物
```

主进程**不在业务路径上**：只注入 `backendConfig`（端口/token）并监管 server 进程；`src/mcp-server.js` 仅 stdio 壳，不声明任何工具，工具统一经 `server/mcp/registry.js` 的 `listTools()`/`callTool()` 单入口发现与执行。

### 5.2 主进程控制面

- **进程生命周期**：`backend-proc-manager` / `owned-backend-supervisor` 负责 spawn/健康/排水；端口与本地 token 注入；退出回收（含双端口候选子进程）；`port-guard`。
- **IPC 控制面**：`src/ipc/*`（29 域 / 185 通道）经 `channels.js` 唯一注册表 + 生成式 `preload.js`；窗口、设置、热切换（`hotswap:status/switch/evolve-status/evolve-run`）、SSH/终端、自动更新等。
- **安全**：CSP、权限策略、外链与子框导航策略、本地请求 token、子进程 env 白名单、IPC trust/trace。

### 5.3 运行时热更新与自进化

- **版本槽**：`userData/runtimes/{slots/<version>, deps/<digest>, staging, snapshots, quarantine, current.json, runtime-state.json}`；壳与 server 都从活动槽解析代码与前端 `dist`（`PETRI_RUNTIME_ROOT`），打包态 loader 从 `Resources/host/packages/runtime-kit` 加载。
- **闭环**：信号（incident/lesson/指令）→ 隔离构建（`slot-builder` 产槽 + feed 签名）→ 校验（manifest 逐文件 sha256、迁移 expand-only 门禁、probe、隔离端口健康）→ 双端口切换（备用端口上线 → 切指针 → 旧进程按在途排空退役）→ 观察窗（达标保留；异常自动回滚 + 坏槽隔离）→ evidence 落盘。
- **信任链 v2**：manifest/feed Ed25519 签名 + 公钥 pin + 撤销表；验签失败 fail-closed。
- **复用边界**：引擎在 `@petri/runtime-kit`；Petri 仅保留 `runtime-hotswap-wiring.js`（adapter）、`src/ipc/hotswap.js`、`runtime-kit-loader.js` 与 10 个 2 行 shim。

### 5.4 事实链与审批

`run_tool → registered tool → tool_job → artifact truth`：重操作确认在正式执行前；未知工具不得预建 `tool_job`；R/Python 执行器（`host-executors`）写同一 `tool_jobs` 表；下游只绑通过校验的 artifact。审批策略由 `host-policy` 信任天花板与一次性执行准入约束（细节见 `server/ARCHITECTURE.md`）。

## 6. 部署视图

- **开发**：`npm run dev`（Vite + Electron）；后端由壳 spawn，端口/token 注入；前端 HMR。
- **打包**：`electron-builder.yml` 的 `extraResources` 复制 `./server`、`./libs → Resources/libs`、`../petri-*/packages → Resources/host/packages`、`./frontend/dist`、`resources/{skills,built-in-packs,runtime → Resources/}`；`build/afterPack.js` 断言 `Resources/libs/libcore/index.js` 并注入整棵 `libs`。
- **本地运行时**：`sidecars/`（`computer-use` Swift、`computer-use-windows` C#、`sand3d-runner`、`three-live-runner`）；`occt-import-js`/`sherpa-onnx-node` 等原生依赖随包。
- **数据落点**：`userData/`（SQLite、版本槽、状态/证据）+ 项目 workspace；单机本地部署，不提供云端运行时/多租户。

## 7. 独立仓与单源挂载（工程架构）

```mermaid
flowchart TB
  ROOT[Petri 主仓 · 第一宿主]
  ROOT -->|host/packages 包级符号链接| K["../petri-kernel · 6 包"]
  ROOT --> HS["../petri-host-sdk · 7 包"]
  ROOT --> RT["../petri-runtime-kit · 1 包"]
  ROOT --> PK["../petri-pack-kit · 1 包"]
  ROOT --> SH["../petri-shell-kit · 2 包"]
  ROOT --> SK["../petri-skill-kit · 1 包"]
  ROOT --> CU["../petri-copilot-ui · 1 包（源码经 Vite 进 dist）"]
  K & HS & RT & PK & SH & SK & CU -. "改→check→commit/tag→更新 *-repo.pin.json→pin gate（并入 prebuild/closeout）" .-> ROOT
```

| 独立仓 | 包数 | Petri 挂载 | pin / 门禁（现读） |
| --- | --- | --- | --- |
| `../petri-kernel` | 6 | `host/packages/<pkg>` → `../../../petri-kernel/packages/<pkg>` | `kernel-repo.pin.json` @ `6cbe9751` + `gate:kernel-repo` |
| `../petri-host-sdk` | 7 | `host/packages/host-*` → `../../../petri-host-sdk/packages/<pkg>` | `host-sdk-repo.pin.json` @ `827edd9c` + `gate:kernel-repo` |
| `../petri-runtime-kit` | 1 | `host/packages/runtime-kit` | `runtime-kit-repo.pin.json` @ `672ada59`（v0.1.2）+ `gate:runtime-kit` |
| `../petri-pack-kit` | 1 | `host/packages/pack-sdk` | `pack-kit-repo.pin.json` @ `d860f09a`（v0.1.0）+ `gate:pack-kit` |
| `../petri-shell-kit` | 2 | `host/packages/electron-*` | `shell-kit-repo.pin.json` @ `fbfd9797`（v0.1.0）+ `gate:shell-kit` |
| `../petri-skill-kit` | 1 | `host/packages/skill-sdk` | `skill-kit-repo.pin.json` @ `ef52271f`（v0.1.0）+ `gate:skill-kit` |
| `../petri-copilot-ui` | 1 | `host/packages/copilot-ui` | `copilot-ui-repo.pin.json` @ `8184f446`（v0.1.0）+ `gate:copilot-ui` |

**统一流程**：独立仓改 → `npm run check` 绿 → 本地 commit + tag → 更新 Petri pin（commit + 冻结面 sha）→ 跑对应 pin gate；全部并入 `prebuild` 与 `closeout`。`host/packages` 为 19 个包级符号链接目录；CI/镜像按 kernel 先例用 `.provisioned-from-mirror.json` 供给。
**维护边界（2026-12-19，S-02 复核）**：`../petri-shell-kit` 维持独立仓（Electron 域、单消费者——仅壳层 `src/` 消费；不并入 `src/`）；**冻结新增**——包集合固定 2 包（`@petri/electron-backend` / `@petri/electron-security` @ 0.1.0）、exports 显式无通配，仅接受缺陷修复与安全修复；任何新增包 / 新增 exports 入口 / 新增能力须 owner 显式裁决，并走「独立仓改 → check → commit/tag → 更新 pin → pin gate」流程。机械守护：`gate:kit-boundary` + `gate:shell-kit` + HK-01 冻结包集断言（`test/cross-layer-stability-2026-12-19.test.mjs`）。
**独立仓隔离与快照规则（2026-12-19，S-08）**：7 仓同层平级、零跨仓依赖，由 `gate:repo-isolation`（`scripts/repo-isolation-gate.mjs`，并入 closeout）机械守护——扫描 7 仓 `package.json` 与源码，禁跨仓 `@petri/*` 依赖/import 与 sibling 仓路径引用。host-sdk 的 vendored kernel 快照裁决（**R1 选 c**）：维持 self-contained 快照（`packages/vendor.lock.json` 声明 115 文件；白名单只认该范围，源码 sibling 引用唯一例外 `scripts/vendor-sync.mjs` 同步工具），**仅快照范围文件变更才需同步**——门禁逐文件比较 host-sdk 快照与 kernel pin 内容（local `git show <pin>:<rel>` / CI 供给态读 pin 产出的 `packages/`），快照范围外 kernel 变更（如 `kernel-adapters/routing/tool-router.js`）不要求重同步；同步流程：kernel 提交 → host-sdk `npm run vendor:sync` → `npm run check` → commit → 更新 `host-sdk-repo.pin.json`。
**运行时宿主契约（ADR）**：`storeRoot` · `layout` · `runner` · `verification` · `hooks`；留宿主：wiring、IPC 注册、窗口/菜单/业务、preload `backendConfig`、loader。第二宿主样例 `examples/minimal-host` 证明可脱离 Petri 业务运行。

## 8. 数据视图

- **SQLite**：`petri.db` 单写入方（`server/db.js`）；迁移 `src/migrations/` 编号 001–029（最新 `029_drop_do_tables.sql`）+ `server/db/*` 子模块 + `migration-runner`（expand-contract，双端口期只允许 expand-only）；`backups/` 与切换前快照 `runtimes/snapshots/`。
- **运行时状态**：`userData/runtimes/`（槽、依赖树、指针、隔离区、`runtime-state.json`、`evolution/evidence/`）。
- **用户/项目**：项目 workspace 与 `results/`（产物沙盒布局）、导出。
- **治理数据**：`docs/DOC-REGISTRY.json`、`docs/AUDIT-LOG.md`、`docs/next-steps-roadmap.md`、`docs/project-workspace-handoff.md`、`acceptance/<package>/`。

## 9. 扩展机制

- **MCP 工具**：`server/mcp/registry.js`（`listTools()`/`callTool()` 单入口）+ `server/agent-tools/`（内置 124、`tool-defs/` 14 域）；`src/mcp-server.js` 仅 stdio 壳。S4 起工具按需加载：`domain-availability` manifest 驱动 + kernel `TOOL_FAMILIES` 19 域。
- **插件**：`src/plugin-manager.js` + `src/plugin/*` + `server/plugin-loader.js`；zip = `plugin.json` + tool-definition + scripts + packages。
- **领域包**：`server/packs/*`（computer/godot/media/model3d/result/svg）+ `src/pack-lifecycle.js` + `pack-sdk`；按需安装的垂直领域内容。
- **Skills**：`.agents/skills/`（canonical，7 个）+ `.claude/skills`、`.codebuddy/skills` 同名符号链接桥；`resources/skills/`（14 项）为随包技能；引擎在 `@petri/skill-sdk`。
- **新宿主接入**：引入 `@petri/runtime-kit` + 实现 host adapter（见 ADR 与 `examples/minimal-host`）。

## 10. 治理与质量门禁

- `npm run closeout`：36 项聚合门禁（fail-fast；含 `gate:kernel-boundaries`、`gate:kernel-repo`、`gate:repo-isolation`、`gate:runtime-kit`、`quality:lint`、`knip`、`code-size`、`arch-cycles`、`tracked-consistency`、`post-h9-contracts` 等；`skills:check` 等为报告级，`quality:perf`/`quality:ear` 报告级非阻塞）。
- `npm run test:changed`：`test/impact-map.json` 影响面定向；未知路径 fail-closed 升全量。
- `docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check`；观感零代签（`pending_human_eye` 不代签）；收口需证据 + canonical 回写 + `docs:reconcile`。
- 回归第二次出现即转机械门禁（G6）；单工作包串行，同一时间只有一个 active 包。

## 11. 已知约束、债务与风险

- 阶段常态：G0 永久 maintained；`qualificationEligible:false` 是 G0 常态；历史版本标签不是 GA；`Result Studio` 已退役（产物回 core 原生 viewer）；不把 G1+ 事项写成待办/阻塞。
- 独立仓为同级本地 checkout 依赖：CI/镜像需 provision；Windows 符号链接需 `core.symlinks true`。
- 既有红清零（KNOWN-RED-CLEANUP-2026-12-19）：`quality:perf`（coreSha 重锚 `73efa42a445ece55`，跨主机 skipped-not-judged 退出 0）/ `quality:ear`（manifest builder 重锚 884/2013=43.9%，K-26 保持）/ `test/host-sdk-h5.test.mjs` / `test/upg-p0-05-product-convergence.test.mjs` stale 归位 / knip 保留面 247；台账 `in_progress` UI 项以 `docs/ui-productization-audit.md` 现读为准，观感不代签。
- 兼容层旧 shim 按 `docs/shim-retirement-ledger.md` 复核，不擅删在用兼容层；新代码直连 `packages/` / `libs/`。
- `server/ARCHITECTURE.md` 仍含 shared-backend 时代描述（最后更新 2026-09-03），服务层事实以本文为准；其校准另案。

## 12. 演进索引

| 主题 | 文档 |
| --- | --- |
| 服务层架构 | `server/ARCHITECTURE.md`（部分过时，见 §11） |
| 内核/SDK 迁出独立仓 | `docs/agent-kernel-sdk-plan-2026-12-15.md`、`kernel-repo.pin.json`、`host-sdk-repo.pin.json` |
| 运行时热更新 / 自进化 / 抽库 | `docs/runtime-hotswap-plan-2026-12-16.md`、`docs/self-evolve-runtime-plan-2026-12-17.md`、`docs/runtime-kit-extract-plan-2026-12-17.md` |
| 运行时宿主契约 | `docs/runtime-kit-host-contract-adr-2026-12-17.md` |
| 共享层归位 / shared-backend 移除 | `docs/libs-shared-layer-2026-12-18.md`、`docs/shared-backend-remove-plan-2026-12-18.md`、`docs/shared-backend-decompose-plan-2026-12-18.md` |
| 产品瘦身 / 工具按需加载 | `docs/feature-slimming-s4-plan-2026-12-18.md` |
| 技能层架构 | `docs/architecture/skills-architecture.md` |

G0 永久 maintained · G1 进行中（六序按令推进）。
