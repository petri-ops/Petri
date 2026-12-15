# HOST-SDK-H1：host-protocol + host-run-state 抽取（2026-12-15）

- **工作包**：`HOST-SDK-H1`（用户发令「开工 host-sdk H1」，按 `docs/host-sdk-public-api-draft-2026-12-15.md` §9 D1–D9 草案默认值推进）
- **前置**：`HOST-SDK-PUBLIC-API-DRAFT-2026-12-15`（草案 `89b44454a`）；`PETRI-SERVER-KERNEL-TOOLS-POLICY` 已收口（代码 `f0fab04eb`、收口 `708026b32`）
- **状态**：`completed`（代码 `351ae1db3` + 本收口提交；`DONE-VERIFIED`）
- **范围**：仅 H1——抽取 `@petri/host-protocol` + `@petri/host-run-state` 两个 0.x 包（CJS + `.d.ts`，`private: true`），收敛重复 protocol 实现，Petri 旧路径改薄 shim；**不启动 H2/H3**，不改 protocol v1 冻结 schema，不发布/不建仓/不操作阿里云。

## 1. 交付边界

1. **`core/packages/host-protocol`（0.1.0-preview.0）**
   - Public exports：`createHostProtocolClient`、`createNodeHttpTransport`、`HOST_PROTOCOL_API_VERSION`、`HOST_PROTOCOL_VERSION`、`HOST_PROTOCOL_KINDS`、`TERMINAL_EVENT_TYPES`、`HOST_PROTOCOL_ERROR_CODES`。
   - 能力：`connect()` 握手（describe/capabilities、protocolVersion=1、kernel contractVersion=1、requiredFeatures fail-closed）、RPC、`runTaskStream`、`streamTaskEvents`（SSE `after` 重连/seq 校验）、`tool_call` dispatcher/旧式回调（权限复核/幂等/超时/取消）、`tokenProvider`（每次请求取 token、脱敏）、TLS/SNI/CA、`close()`。
   - 不依赖 `@petri/kernel` 运行时；不读 env；不回落进程内内核。
2. **`core/packages/host-run-state`（0.1.0-preview.0）**
   - Public exports：`createRunStateStore`、`createEventBridge`、`HOST_RUN_STATE_API_VERSION`、`RUN_PHASES`、`RUN_STATUSES`、`TERMINAL_RUN_STATUSES`。
   - 内核事件 `source:'kernel'`（SSE `seq`）与宿主本地事件 `source:'host'`（`localSeq`）分离；阶段/状态/工具活动/审批/产物/用量 reducer；stale/gap/task_mismatch/terminal fail-closed；`stalled`/`requiresSnapshot` 不伪造终态；事件桥接 410→`snapshot_required`、断流→`stream_disconnected`。
   - 无 React/DOM/网络/存储依赖；UI 摘要（`tool-events.js` / `conversationRunStore.ts`）留在 Petri。
3. **协议实现收敛**
   - 新增 `core/packages/kernel-sdk-ts/protocol.js` + `protocol.d.ts`（零依赖 protocol v1 wire core：常量/请求响应信封校验/事件信封校验/错误形状）；`kernel-sdk-ts/index.ts` 薄 TS client 与 `host-protocol` 共用。
   - `core/petri-server/kernel-protocol/client.js` 改为薄 shim（旧 `createKernelProtocolClient`/`createKernelProtocolClientFromEnv`/`runTaskWithEvents`/`exportState(data)` 形状保留）；实现全在 `host-protocol`。
   - `core/packages/kernel/sdk/protocol.js` 与 `protocol.v1.schema.json` / `protocol.v1.freeze.json` 不改。
4. **门禁与测试**
   - 新增 `scripts/host-sdk-boundary-check.mjs`（host-protocol 禁 kernel 运行时/petri-server/express/electron/DB/env；host-run-state 无外部 require），并入 `scripts/kernel-boundary-gates.mjs` 统一入口。
   - 新增 `test/host-sdk-h1.test.mjs`（包面/握手/事件流/dispatcher/reducer/桥/shim）；复跑 `test/kernel-protocol-loopback.test.mjs` 等受影响回归。
   - `test/impact-map.json` 新增 `host-sdk-h1` 规则（新脚本恰一规则分类；新测试入 tests）。

## 2. 非目标

- H2（`host-tools` / `host-policy`）、H3（`host-runtime`）、H4（`host-sdk` 组合 + 第二宿主 smoke）、H5（1.0 冻结 + Petri 纯净版）。
- 不改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`，不改云端部署/服务器，不 npm publish，不建独立仓，不提交并发 WIP（`docs/general-agent-sdk-notes-2026-12-15.md` 及其 registry/README 工作树变更保持未提交）。
- 不新增依赖；不改变 Petri 既有 HTTP 路由/审批/工具策略语义。

## 3. 验收

| 验收项 | 判据 |
| --- | --- |
| H1 HK-01 | `node --test test/host-sdk-h1.test.mjs` 全绿（包面、握手 fail-closed、token 脱敏/轮换、dispatcher 工具回调、410/断流、reducer/桥、旧 shim） |
| 回环 E2E | `node --test test/kernel-protocol-loopback.test.mjs` 全绿（独立 server 进程 + Petri shim 走 host-protocol：鉴权/事件/tool_call/重启/重连/410） |
| Petri 无回归 | `test/kernel-protocol-cutover.test.mjs`、`test/kernel-protocol-host-tools.test.mjs`、`test/agent-kernel-sdk-s3.test.mjs`、`test/agent-kernel-sdk-s10.test.mjs`、`test/agent-kernel-sdk-s11.test.mjs`、`test/kernel-boundary-gates.test.mjs`、`test/closeout-cleanup-2026-12-15.test.mjs` 全绿 |
| 边界门禁 | `node scripts/kernel-boundary-gates.mjs`：kernel / adapters / host 三域 0 违规 |
| 冻结协议 | `protocol.v1.schema.json` sha256 === `protocol.v1.freeze.json`；git diff 无 schema/freeze 改动 |
| 静态门 | ESLint 新改动 0 error/0 新增 warning；`gate:code-size` PASS；`docs:check` PASS；`closeout`（见收口证据） |
| 收口回写 | plan/roadmap/handoff/audit、registry/readings、impact-map、evidence 文档同步；代码 commit + 收口 commit 分离（并发 WIP 不误提交） |

## 4. 证据与状态

- 证据目录：`acceptance/host-sdk-h1-2026-12-15/`（`HOST-SDK-H1-EVIDENCE.md` + `HOST-SDK-H1-EVIDENCE.json`）。
- 收口结果（代码 `351ae1db3`）：HK-01 `test/host-sdk-h1.test.mjs` **7/7**；受影响定向回归 9 文件 **46/46**（含回环 E2E 2/2、cutover 5/5、host-tools 10/10、S3 6/6、S10/S11 9/9、边界 3/3、清理契约 5/5）；`kernel-boundary-gates` PASS（kernel 75 / adapters 41 / host 5，0 违规）；`gate:code-size` PASS；`quality:knip:check` PASS；lint ledger PASS（0 新增 warning/error）；protocol v1 schema sha256 未变；`closeout` 29/29（见收口提交与证据）。并发 WIP（`docs/general-agent-sdk-notes-2026-12-15.md` 及 registry/README/readings 差异、未跟踪目录）保持未提交。
- 遗留限制：0.x 预览、`private: true`（未发布/未建仓）；`host-protocol` 自动握手只按 `requiredFeatures` 检查，流式隐含要求 `task_events`/`tool_call_callbacks`；`host-run-state` 目前只做 headless 投影（Petri UI 摘要未迁移，按草案留在 Petri）；H2/H3/H4/H5 未开始；Kernel `sdk/protocol.js` 服务端实现仍保留其内核侧常量（host 侧 wire core 已单源到 `kernel-sdk-ts/protocol.js`，冻结 schema 未动）。

G0 永久 maintained · G1 进行中（六序按令推进）。
