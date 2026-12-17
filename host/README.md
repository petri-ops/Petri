# Host 结构

`host/` 是 Petri 宿主侧代码根（通用内核与 Host SDK 已迁出到 `../petri-kernel`），按依赖方向分为三层（上层可依赖下层，反向禁止）：

| 层 | 路径 | 职责 | 约束 |
| --- | --- | --- | --- |
| 共享包层 packages | `host/packages/`（目录，内含 13 个包级符号链接：kernel 6 包 → `../../../petri-kernel/packages/<pkg>`，host 6 包 → `../../../petri-host-sdk/packages/<pkg>`，runtime-kit 1 包 → `../../../petri-runtime-kit/packages/runtime-kit`） | 可被桌面主进程、后端、前端/脚本共同消费的纯模块与契约；源码真源在三个独立仓：[petri-kernel](../petri-kernel)（`kernel`、`kernel-adapters`、`kernel-cli`、`kernel-sdk-ts`、`shared-config`、`std`，pin 见 `kernel-repo.pin.json`）与 [petri-host-sdk](../petri-host-sdk)（`host-protocol`、`host-run-state`、`host-policy`、`host-tools`、`host-runtime`、`host-sdk`，pin 见 `host-sdk-repo.pin.json`；该仓自包含，另含按 `vendor.lock.json` 迁入的 kernel 侧快照，仅供其自身契约/测试，Petri 不挂载这份快照）与 [petri-runtime-kit](../petri-runtime-kit)（`runtime-kit` 1 包，运行时热更新/自进化引擎，pin 见 `runtime-kit-repo.pin.json`），Petri 仅挂载消费（门禁 `gate:kernel-repo` + `gate:runtime-kit`） | 不依赖 `petri-server` / Electron / Express；`kernel` 严格零宿主依赖；`kernel-adapters` 只经显式依赖注入触达宿主 |
| 后端域层 petri-server | `host/server/` | HTTP 路由、MCP registry、Agent runner、工具执行器、存储、插件与任务编排；旧路径保留薄 shim/binder 兼容层 | 通过 `packages/` 与 `shared-backend/` 消费共享能力，不反向依赖 Electron/前端；边界由门禁守护 |
| 共享后端层 shared-backend | `host/shared-backend/` | 后端与脚本共用的领域服务与纯逻辑（交付清单、结果回放、科学任务契约、基线校验等）；含 29 个历史 shim | 不依赖 `petri-server`；旧路径 shim 仅作兼容转发，新代码直连 `packages/` |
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

## 兼容层与门禁

- 旧 shim / 宿主旧路径处置清单与复核期限见 [`../docs/shim-retirement-ledger.md`](../docs/shim-retirement-ledger.md)。不擅删在用兼容层；新代码直连 `packages/`。
- 边界门禁：`node scripts/kernel-boundary-gates.mjs`（kernel 零宿主 + adapter 注入边界 + host SDK 边界统一入口）；测试入口 `test/kernel-boundary-gates.test.mjs`。

G0 永久 maintained · G1 进行中（六序按令推进）。
