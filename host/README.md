# Host 结构

`host/` 是 Petri 宿主侧代码根（通用内核与 Host SDK 已迁出到 `../petri-kernel`），按依赖方向分为三层（上层可依赖下层，反向禁止）：

| 层 | 路径 | 职责 | 约束 |
| --- | --- | --- | --- |
| 共享包层 packages | `host/packages/`（目录，内含 19 个包级符号链接：kernel 6 包 → `../../../petri-kernel/packages/<pkg>`，host 7 包 → `../../../petri-host-sdk/packages/<pkg>`，runtime-kit 1 → `../../../petri-runtime-kit/packages/runtime-kit`，pack-sdk 1 → `petri-pack-kit`，skill-sdk 1 → `petri-skill-kit`，copilot-ui 1 → `petri-copilot-ui`，electron-backend/security 2 → `petri-shell-kit`） | 可被桌面主进程、后端、前端/脚本共同消费的纯模块与契约；源码真源在 7 个同级独立仓（kernel / host-sdk / runtime-kit / pack-kit / skill-kit / copilot-ui / shell-kit），各有 `*-repo.pin.json` + gate，Petri 仅挂载消费 | 不依赖 `petri-server` / Electron / Express；`kernel` 严格零宿主依赖；`kernel-adapters` 只经显式依赖注入触达宿主 |
| 后端域层 petri-server | `host/server/`（含 `domain/` 114、`governance/` 33、`compat/` 14、`libcore/` 22 实体子域；原 `shared-backend` 层已彻底移除） | HTTP 路由、MCP registry、Agent runner、工具执行器、存储、插件与任务编排；旧路径保留薄 shim/binder 兼容层 | 通过 `packages/` 与 `host/server` 子域消费共享能力，不反向依赖 Electron/前端；边界由门禁守护 |
| 共享内核子域 libcore | `host/server/libcore/`（22 JS 真共享内核 + `index.js` barrel；原 `shared-backend/core` 归位） | 后端、主进程与脚本共用的真共享内核（数据路径 / 存储 / 运行时探测等） | 不依赖 `petri-server`；允许 `PETRI_*` 注入 / electron 降级（**宿主耦合是允许的**，与 packages 层的宿主无关纪律不同，见下节） |
| Petri 共享包（不迁内核仓） | `host/shared-packages/` | `shared-pack-assets`、`shared-telemetry` 两个 Petri 宿主共享包（`shared-copilot` 已于 MAIN-REPO-EXTRACT E5 抽离至 `../petri-copilot-ui` → `host/packages/copilot-ui`） | 留在 Petri；不随内核/Host 包迁出 |

## 内核/Host 12 包 + Petri 共享 3 包

- `kernel`：通用 Agent 内核（Loop/Harness/Ports/State/Runtime/Orchestration/SDK），零宿主依赖；见 [`kernel/README.md`](./packages/kernel/README.md)。
- `kernel-adapters`：宿主 adapter 层（providers/storage/loop persistence/tools/approval/observability/agent/memory），工厂注入宿主依赖；见 [`kernel-adapters/README.md`](./packages/kernel-adapters/README.md)。
- `kernel-cli`：第二宿主最小 CLI（mock/openai-compatible provider、自动规划、protocol JSON-lines）；见 [`kernel-cli/README.md`](./packages/kernel-cli/README.md)。
- `kernel-sdk-ts`：Protocol v1 薄 TS client 与共享 protocol core（零依赖 transport 注入）；见 [`kernel-sdk-ts/README.md`](./packages/kernel-sdk-ts/README.md)。
- `host-protocol`：Host SDK protocol v1 网络 client（RPC/SSE/tool_call/握手，不依赖 kernel 运行时）；见 [`host-protocol/README.md`](./packages/host-protocol/README.md)。
- `host-run-state`：Host SDK headless run 状态机/reducer/事件桥（无 UI 框架）；见 [`host-run-state/README.md`](./packages/host-run-state/README.md)。
- `host-policy`：Host SDK 宿主策略规则引擎/信任天花板/异步审批服务/一次性执行准入；见 [`host-policy/README.md`](./packages/host-policy/README.md)。
- `host-tools`：Host SDK 工具 manifest v1/registry/通用 workspace 工具包/协议 tool_call 分发器；见 [`host-tools/README.md`](./packages/host-tools/README.md)。
- `host-runtime`：Host SDK 宿主无关本地持久化与生命周期（SQLite driver 注入、迁移/备份恢复、runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit）；见 [`host-runtime/README.md`](./packages/host-runtime/README.md)。
- `host-sdk`：Host SDK 组合装配包（装配五个能力包、start/close 生命周期、requiredFeatures 合并、兼容矩阵；含最小 Web 第二宿主示例）；见 [`host-sdk/README.md`](./packages/host-sdk/README.md)。
- `shared-config`：配置键注册表与形状校验以及推理档位默认数据单源；见 [`shared-config/README.md`](./packages/shared-config/README.md)。
- `shared-copilot`：已于 E5 抽离至本地独立仓 `../petri-copilot-ui`（`@petri/copilot-ui`，`host/packages/copilot-ui` 符号链接）；见 [`host/packages/copilot-ui/README.md`](./packages/copilot-ui/README.md)。
- `shared-pack-assets`：pack 资产路径安全判定与 MIME 映射单源；见 [`shared-pack-assets/README.md`](./shared-packages/shared-pack-assets/README.md)。
- `shared-telemetry`：本地漏斗事件白名单唯一真相；见 [`shared-telemetry/README.md`](./shared-packages/shared-telemetry/README.md)。
- `std`：无依赖基础原语（`atomic-file` 原子 JSON 写、`is-plain-object`）；见 [`std/README.md`](./packages/std/README.md)。

## shared-backend 层已彻底移除（SHARED-BACKEND-REMOVE-2026-12-18）

2026-12-18 收口终态：`libs/`（含 `libs/shared-backend` 与 `libs/packages` 软链）、`host/shared-backend` 旧路径软链全部删除；原 shared-backend 四区成为 `host/server/` 实体子域，消费者全量改写为 `host/server/...` 路径：

- `host/server/libcore/`：core 22 JS + barrel `index.js`（`configure` + `initSharedBackend`），原 `shared-backend/core` 与 `index.js` 归位；
- `host/server/domain/`（114 文件）、`host/server/governance/`（33 文件）、`host/server/compat/`（14 文件）；
- 2 个确认零引用治理 JS 已删（`g0-capability-supply-chain.js`、`g0-security-permission.js`），对应 JSON 治理数据保留（g0-baseline 仍消费）；
- `host/packages/` 实体仍在原位，`libs/packages` 软链已删除，`host/server/domain` 已改回直连 `host/packages`；
- 历史：曾短暂抽到本地独立仓 `../petri-shared-backend`，同日按 owner 裁决回迁随行；当前不再被引用/维护，无 pin/gate，是否删除等 owner 单独发令；
- 参考 [`../docs/shared-backend-remove-plan-2026-12-18.md`](../docs/shared-backend-remove-plan-2026-12-18.md) 与 [`../docs/shared-backend-decompose-plan-2026-12-18.md`](../docs/shared-backend-decompose-plan-2026-12-18.md)。

判定依据：

- **与 `packages/` 不是一类**：`packages/` 19 包全是 `@petri/*` 命名空间的宿主无关 SDK（kernel@0.3.0、host-protocol@1.0.0…），可被第二宿主复用，受 kit-boundary 门禁约束。原 shared-backend 是 `petri-shared-backend@1.0.0 private`、**仅 Petri 本宿主**消费，允许宿主耦合（`PETRI_*` 注入 / `require('electron')` 降级 / `host/petri-server/R` 路径）。并入 `packages/` 会让"宿主无关"的层纪律失效。
- **不新建顶层 `backend/`**：其消费者跨 `host/server` / 主进程 `src` / `scripts` / `test` / `frontend`，是**服务层共用标准库**；归位 `host/server` 实体子域后与消费者同树，`host/` 仍是"本机运行侧"容器，与 `frontend/`（渲染侧）、`src/`（壳装配侧）并列。

## 兼容层与门禁

- 旧 shim / 宿主旧路径处置清单与复核期限见 [`../docs/shim-retirement-ledger.md`](../docs/shim-retirement-ledger.md)。不擅删在用兼容层；新代码直连 `packages/`。
- 边界门禁：`node scripts/kernel-boundary-gates.mjs`（kernel 零宿主 + adapter 注入边界 + host SDK 边界统一入口）；测试入口 `test/kernel-boundary-gates.test.mjs`。

G0 永久 maintained · G1 进行中（六序按令推进）。
