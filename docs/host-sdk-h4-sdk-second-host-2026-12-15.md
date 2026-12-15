# HOST-SDK-H4：host-sdk 组合 + 第二宿主 Web smoke（2026-12-15）

- **工作包**：`HOST-SDK-H4`（用户发令「H3 已验收，继续按草案推进 H4」，按 `docs/host-sdk-public-api-draft-2026-12-15.md` §6/§7/§9 D3 草案默认值推进）
- **前置**：`HOST-SDK-PUBLIC-API-DRAFT-2026-12-15`（草案 `89b44454a`）；`HOST-SDK-H3` 已收口（代码 `3d7d8a0`、收口 `e1d95fe`）
- **状态**：`completed`（代码 `19a54cda7` + 本收口提交；`DONE-VERIFIED`）
- **范围**：仅 H4——抽取 `@petri/host-sdk` 组合包（装配 host-protocol / host-tools / host-policy / host-runtime / host-run-state；`start`/`close` 生命周期、默认配置、兼容矩阵/API RC 契约）+ 第二宿主 smoke（独立最小 Web/HTTP 宿主 + 浏览器极简 UI + `node:sqlite` driver 适配，仅依赖 host-* 公共入口与 Node 内置）；**不启动 H5**，不做 1.0 冻结/不发布/不建仓/不操作阿里云/不改 protocol v1 schema。

## 1. 交付边界

1. **`core/packages/host-sdk`（0.1.0-preview.0）**
   - Public exports：`HOST_SDK_API_VERSION=1`、`HOST_SDK_PROTOCOL_VERSIONS=[1]`、`HOST_SDK_KERNEL_CONTRACTS=[1]`、`HOST_SDK_COMPATIBILITY_MATRIX`、`createHostSdk`。
   - 装配顺序：校验 options（无 I/O；`host_sdk_invalid_options`）→ runtime/policy/approvals/tools（workspace pack + extraTools）/toolDispatcher/protocol；合并 `requiredFeatures`（默认 `['task_events']`，配置 tools 追加 `'tool_call_callbacks'`）；默认把 runtime.idempotency 接到 protocol 与 dispatcher、runtime.audit 接到 dispatcher、runtime.approvals 接到审批服务；透传 policy presenter/onEvent（及可选 `approval` 扩展）。
   - `start()`：幂等；默认 `runtime.migrate()` → `protocol.connect()`；失败 `host_sdk_start_failed`（details.phase `migrate`/`connect`）；connect 失败回滚关闭协议与 runtime，可重试（重建会话资源）；`autoMigrate:false`/`autoConnect:false` 按草案跳过对应步骤。
   - `close()`：幂等逆序（停止 `state` 创建的 bridge → protocol.close → runtime.close）；错误汇总抛 `host_sdk_close_failed` 且所有步骤都执行。
   - `state.createStore()` / `state.createEventBridge()`：注入当前 protocol/toolDispatcher，不自动持久化快照；`close()` 停止通过 state 创建的 bridge。
2. **第二宿主（独立最小 Web/HTTP + 独立 UI）**
   - `core/packages/host-sdk/examples/web-host/`：`server.js`（HTTP API + SSE + 独立 HTML UI，`fetch` + `EventSource`，无 React/Electron）、`ui.js`、`sqlite-driver.js`（Node 内置 `node:sqlite` 实现 `HostSqliteDriver`，支持事务/backup/pragma）；仅 require `host-sdk` / `host-tools` 公共入口 + Node 内置，不依赖 Petri 项目代码/Express/better-sqlite3/`PETRI_*` env。
   - 真实 protocol v1 loopback 端到端（`test/host-sdk-h4.test.mjs`）：独立 loopback server 进程 + 断线重连 drop proxy + 第二宿主子进程；覆盖握手/SSE/工具/审批/取消/重连/resume/410/迁移备份/审计/独立 UI。
3. **API RC 契约/兼容信息**
   - API RC snapshot 固化：H4 测试锁定 `HOST_SDK_*` 导出/常量/矩阵、五能力包 `0.1.0-preview.0` 版本与入口、protocol v1 冻结 sha（`ffcb842c...e483`）、`host-runtime` schema v1、error codes/lifecycle 断言；证据目录输出 `API-RC-SNAPSHOT.json` + 复验记录。
   - 兼容矩阵：`^0.1.0-preview.0` / hostApiVersion 1 / protocolVersion 1 / kernelContractVersion 1 / stateSchemaVersion 1 / status `preview`；本阶段不做 H5 1.0 冻结。
4. **门禁与测试**
   - `scripts/host-sdk-boundary-check.mjs` 扩展扫描 host-sdk（含第二宿主示例）：仅允许五能力包公共 index 白名单 + Node 内置（含 `node:sqlite`）；禁 petri-server/shared-backend/kernel runtime/better-sqlite3/electron/express/`PETRI_*` env/`process.env`。
   - 新增 `test/host-sdk-h4.test.mjs`；复跑 H1–H3、host-tools、cutover、loopback、S3/S10/S11、boundary、closeout-cleanup。
   - `test/impact-map.json` 新增 `host-sdk-h4` 规则；`test/knip-baseline.json` 登记 `host-sdk/index.d.ts`；`test/kernel-boundary-gates.test.mjs` host 文件门限更新为 34+。

## 2. 非目标

- H5（1.0 冻结 + Petri 纯净版迁移）；1.0 API 冻结；对外独立仓/npm 发布；阿里云操作。
- 不改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`；不改 Petri 产品/服务端行为与既有旧 shim；不新增依赖；不提交并发 WIP。

## 3. 验收

| 验收项 | 判据 |
| --- | --- |
| H4 HK-01 | `node --test test/host-sdk-h4.test.mjs` 全绿（包面/边界/API RC 快照、host-sdk 生命周期/失败回滚/关闭聚合、装配接线、第二宿主真实 loopback smoke） |
| Petri/既有包无回归 | H1–H3、`kernel-protocol-host-tools/cutover/loopback`、`agent-kernel-sdk-s3/s10/s11`、`kernel-boundary-gates`、`closeout-cleanup-2026-12-15` 全绿 |
| 边界门禁 | `node scripts/kernel-boundary-gates.mjs`：kernel / adapters / host 三域 0 违规（host 34 文件） |
| 冻结协议 | `protocol.v1.schema.json` sha256 === `protocol.v1.freeze.json`；git diff 无 schema/freeze 改动 |
| 静态门 | ESLint 新改动 0 error/0 新增 warning；`gate:code-size` PASS；`quality:knip:check` PASS；`docs:check` PASS；`closeout` 全绿 |
| 收口回写 | plan/roadmap/handoff/audit、registry/readings、impact-map、evidence + API RC snapshot 同步；代码 commit + 收口 commit 分离（并发 WIP 不误提交） |

## 4. 证据与状态

- 证据目录：`acceptance/host-sdk-h4-2026-12-15/`（`HOST-SDK-H4-EVIDENCE.md` + `HOST-SDK-H4-EVIDENCE.json` + `API-RC-SNAPSHOT.json`）。
- 收口结果（代码 `19a54cda7`）：HK-01 `test/host-sdk-h4.test.mjs` **4/4**；受影响定向回归 12 文件 **63/63**（含 H1 7/7、H2 6/6、H3 7/7、host-tools 9/9、cutover 5/5、回环 E2E 2/2、S3/S10/S11、boundary 3/3、closeout-cleanup 5/5）；第二宿主 smoke 经独立 loopback 进程 + drop proxy 覆盖握手/SSE/工具/审批/取消/重连/resume/410/迁移备份/审计/独立 UI；`kernel-boundary-gates` PASS（kernel 75 / adapters 41 / host 34，0 违规）；`gate:code-size`/`quality:knip:check`/`quality:lint:ledger`/`gate:checkjs` PASS；protocol v1 schema sha256 未变；`closeout` 29/29（见收口提交与证据）。并发 WIP 保持未提交。
- 遗留限制：0.x 预览、`private: true`（未发布/未建仓，H5 1.0 冻结未开始）；第二宿主为最小 Web/HTTP 示例（无账号/多租户/生产鉴权；独立 UI 为极简演示页，非产品前端）；host-runtime 仍由宿主注入 driver（第二宿主用 Node 内置 `node:sqlite`）；Petri 既有宿主/服务端代码未切换为 host-sdk（H5 范围）；仅通过公共 API/结构接口集成验证；未操作阿里云。

G0 永久 maintained · G1 进行中（六序按令推进）。
