# @petri/host-sdk（0.1.0-preview.0）

Petri Host SDK 组合装配包：把 `@petri/host-protocol` / `@petri/host-tools` / `@petri/host-policy` / `@petri/host-runtime` / `@petri/host-run-state` 按草案 §6 装配为可启动/关闭的宿主句柄。

公开入口：`index.js` / `index.d.ts`。

- 常量：`HOST_SDK_API_VERSION=1`、`HOST_SDK_PROTOCOL_VERSIONS=[1]`、`HOST_SDK_KERNEL_CONTRACTS=[1]`、`HOST_SDK_COMPATIBILITY_MATRIX`（预览矩阵：hostSdkRange `^0.1.0-preview.0` / protocol 1 / kernel contract 1 / state schema 1）。
- `createHostSdk(options)`：无 I/O 构造与校验（`host_sdk_invalid_options`）；装配 runtime/policy/approvals/tools/toolDispatcher/protocol；合并 `requiredFeatures`（默认 `['task_events']`，配置 tools 时追加 `'tool_call_callbacks'`）；默认把 runtime.idempotency 接到 protocol 与 dispatcher，runtime.audit 接到 dispatcher，runtime.approvals 接到审批服务。
- `start()`：幂等；默认 `runtime.migrate()` → `protocol.connect()`；失败抛 `host_sdk_start_failed`（details.phase `migrate`/`connect`），连接失败回滚关闭协议与 runtime，可在条件修复后重试。
- `close()`：幂等逆序（停止 `state` 创建的 bridge → protocol.close → runtime.close）；错误汇总后抛 `host_sdk_close_failed`，但所有步骤都执行。
- `state.createStore()` / `state.createEventBridge()`：注入 protocol / toolDispatcher 的 run-state 投影入口，不自动持久化快照。
- `host.approval` 可选扩展：透传 presenter/onEvent 等审批服务配置（草案 "policy presenter/onEvent 透传" 落点）。

第二宿主示例（最小 Web/HTTP + 浏览器极简 UI，仅依赖 host-* 公共入口 + Node 内置 `node:sqlite`，不依赖 Petri 项目代码）见 `examples/web-host/`。
