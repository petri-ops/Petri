# Vendor 结构（外部 SDK 挂载点）

`vendor/` 是 Petri 的**外部 SDK 挂载点**：7 个同级独立仓的 19 个包以包级符号链接直挂于此（零副本单源，pin 见各 `*-repo.pin.json`，provenance 汇总见 [`VENDORED.lock.json`](./VENDORED.lock.json)）。owner 2026-12-21 裁决：这些是后面独立运行的包，暂时按 vendor 处理；7 个包的真实依赖情况以后逐个核对再拆解。原 `host/packages/` 已归位此处（VENDOR-LAYOUT-2026-12-21）。

原 Host 结构说明（历史沿革，路径已按 vendor 归位）：

| 层 | 路径 | 职责 | 约束 |
| --- | --- | --- | --- |
| 外部 SDK 挂载点 vendor | `vendor/`（目录，内含 19 个包级符号链接：kernel 6 包 → `../../petri-kernel/packages/<pkg>`，host 7 包 → `../../petri-host-sdk/packages/<pkg>`，runtime-kit 1 → `../../petri-runtime-kit/packages/runtime-kit`，pack-sdk 1 → `petri-pack-kit`，skill-sdk 1 → `petri-skill-kit`，copilot-ui 1 → `petri-copilot-ui`，electron-backend/security 2 → `petri-shell-kit`） | 可被桌面主进程、后端、前端/脚本共同消费的纯模块与契约；源码真源在 7 个同级独立仓（kernel / host-sdk / runtime-kit / pack-kit / skill-kit / copilot-ui / shell-kit），各有 `*-repo.pin.json` + gate，Petri 仅挂载消费 | 不依赖 `petri-server` / Electron / Express；`kernel` 严格零宿主依赖；`kernel-adapters` 只经显式依赖注入触达宿主 |
| 后端域层 petri-server | `server/`（含 `domain/` 114、`governance/` 33、`compat/` 14 后端子域；共享内核与共享包已归位项目根 `libs/`） | HTTP 路由、MCP registry、Agent runner、工具执行器、存储、插件与任务编排；旧路径保留薄 shim/binder 兼容层 | 通过 `packages/`、`libs/` 与 `server` 子域消费共享能力，不反向依赖 Electron/前端；边界由门禁守护 |
| 共享内核子域 libcore | `libs/libcore/`（22 JS 真共享内核 + `index.js` barrel；原 `shared-backend/core` 归位） | 后端、主进程与脚本共用的真共享内核（数据路径 / 存储 / 运行时探测等） | 不依赖 `petri-server`；允许 `PETRI_*` 注入 / electron 降级（**宿主耦合是允许的**，与 packages 层的宿主无关纪律不同，见下节） |
| Petri 自有共享包 | `libs/`（`libs/shared-pack-assets/`、`libs/shared-telemetry/`；原 `host/shared-packages` 迁入） | `shared-pack-assets`（pack 资产路径安全 + MIME 单源）、`shared-telemetry`（本地漏斗事件白名单单源）两个双边共享包（`shared-copilot` 已于 MAIN-REPO-EXTRACT E5 抽离至 `../petri-copilot-ui` → `vendor/copilot-ui`） | 留 Petri 项目根 `libs/`；与外部独立仓 `vendor` 区分，不随内核/Host 包迁出 |

## 内核/Host 12 包 + Petri 共享 3 包

- `kernel`：通用 Agent 内核（Loop/Harness/Ports/State/Runtime/Orchestration/SDK），零宿主依赖；见 [`kernel/README.md`](./kernel/README.md)。
- `kernel-adapters`：宿主 adapter 层（providers/storage/loop persistence/tools/approval/observability/agent/memory），工厂注入宿主依赖；见 [`kernel-adapters/README.md`](./kernel-adapters/README.md)。
- `kernel-cli`：第二宿主最小 CLI（mock/openai-compatible provider、自动规划、protocol JSON-lines）；见 [`kernel-cli/README.md`](./kernel-cli/README.md)。
- `kernel-sdk-ts`：Protocol v1 薄 TS client 与共享 protocol core（零依赖 transport 注入）；见 [`kernel-sdk-ts/README.md`](./kernel-sdk-ts/README.md)。
- `host-protocol`：Host SDK protocol v1 网络 client（RPC/SSE/tool_call/握手，不依赖 kernel 运行时）；见 [`host-protocol/README.md`](./host-protocol/README.md)。
- `host-run-state`：Host SDK headless run 状态机/reducer/事件桥（无 UI 框架）；见 [`host-run-state/README.md`](./host-run-state/README.md)。
- `host-policy`：Host SDK 宿主策略规则引擎/信任天花板/异步审批服务/一次性执行准入；见 [`host-policy/README.md`](./host-policy/README.md)。
- `host-tools`：Host SDK 工具 manifest v1/registry/通用 workspace 工具包/协议 tool_call 分发器；见 [`host-tools/README.md`](./host-tools/README.md)。
- `host-runtime`：Host SDK 宿主无关本地持久化与生命周期（SQLite driver 注入、迁移/备份恢复、runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit）；见 [`host-runtime/README.md`](./host-runtime/README.md)。
- `host-sdk`：Host SDK 组合装配包（装配五个能力包、start/close 生命周期、requiredFeatures 合并、兼容矩阵；含最小 Web 第二宿主示例）；见 [`host-sdk/README.md`](./host-sdk/README.md)。
- `shared-config`：配置键注册表与形状校验以及推理档位默认数据单源；见 [`shared-config/README.md`](./shared-config/README.md)。
- `shared-copilot`：已于 E5 抽离至本地独立仓 `../petri-copilot-ui`（`@petri/copilot-ui`，`vendor/copilot-ui` 符号链接）；见 [`copilot-ui/README.md`](./copilot-ui/README.md)。
- `shared-pack-assets`：pack 资产路径安全判定与 MIME 映射单源；见 [`../libs/shared-pack-assets/README.md`](../libs/shared-pack-assets/README.md)。
- `shared-telemetry`：本地漏斗事件白名单唯一真相；见 [`../libs/shared-telemetry/README.md`](../libs/shared-telemetry/README.md)。
- `std`：无依赖基础原语（`atomic-file` 原子 JSON 写、`is-plain-object`）；见 [`std/README.md`](./std/README.md)。

## shared-backend 层已彻底移除；Petri 自有共享库归位 `libs/`（LIBS-SHARED-LAYER-2026-12-18）

2026-12-18 终态：shared-backend 层与 `host/shared-backend`/`libs/packages` 软链已删除；Petri 自有共享库统一归位项目根 `libs/`，`server` 只留后端子域：

- `libs/libcore/`：22 JS 真共享内核 + barrel `index.js`（`configure` + `initSharedBackend`）；主进程 `src` 与后端共同消费；
- `libs/shared-pack-assets/`、`libs/shared-telemetry/`：原 `host/shared-packages` 的两个宿主共享包；
- `server/domain/`（114 文件）、`server/governance/`（33 文件）、`server/compat/`（14 文件）保留为后端子域；
- 2 个确认零引用治理 JS 已删（`g0-capability-supply-chain.js`、`g0-security-permission.js`），对应 JSON 治理数据保留（g0-baseline 仍消费）；
- `vendor/` 实体仍在原位（外部独立仓 SDK 挂载点），无 `libs/packages` 软链；
- 历史：shared-backend 曾短暂抽到本地独立仓 `../petri-shared-backend`，同日按 owner 裁决回迁随行；当前不再被引用/维护，无 pin/gate，是否删除等 owner 单独发令；
- 参考 [`../docs/libs-shared-layer-2026-12-18.md`](../docs/libs-shared-layer-2026-12-18.md)、[`../docs/shared-backend-remove-plan-2026-12-18.md`](../docs/shared-backend-remove-plan-2026-12-18.md) 与 [`../docs/shared-backend-decompose-plan-2026-12-18.md`](../docs/shared-backend-decompose-plan-2026-12-18.md)。

判定依据：

- **与 `vendor/` 不是一类**：`vendor/` 19 包全是 `@petri/*` 命名空间的宿主无关 SDK（kernel@0.3.0、host-protocol@1.0.0…），可被第二宿主复用，受 kit-boundary 门禁约束。原 shared-backend 是 `petri-shared-backend@1.0.0 private`、**仅 Petri 本宿主**消费，允许宿主耦合（`PETRI_*` 注入 / `require('electron')` 降级 / `host/petri-server/R` 路径）。并入 `packages/` 会让"宿主无关"的层纪律失效。
- **为何归位 `libs/`**：`libcore` 与两个 shared-* 包被主进程和后端双边消费，项目根 `libs/` 作为 Petri 自有共享库根；`domain/governance/compat` 是后端领域/治理/适配子域，留 `server`。`host/` 仍是"本机运行侧"容器，与 `frontend/`（渲染侧）、`src/`（壳装配侧）并列。

## 兼容层与门禁

- 旧 shim / 宿主旧路径处置清单与复核期限见 [`../docs/shim-retirement-ledger.md`](../docs/shim-retirement-ledger.md)。不擅删在用兼容层；新代码直连 `vendor/`。
- 边界门禁：`node scripts/kernel-boundary-gates.mjs`（kernel 零宿主 + adapter 注入边界 + host SDK 边界统一入口）；测试入口 `test/kernel-boundary-gates.test.mjs`。

G0 永久 maintained · G1 进行中（六序按令推进）。
