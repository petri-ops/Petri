# @petri/host-protocol

Host SDK protocol v1 网络客户端（`0.1.0-preview.0`，CJS + `.d.ts`，`private: true`）。

- RPC：`describe / capabilities / run_task / export_state / import_state`
- SSE：`/protocol/v1/events`（`after` 游标重连、seq 连续性校验、心跳注释帧忽略）
- 宿主 Tool 回调：`tool_call` → dispatcher 或旧式 `tools` 回调 → `/protocol/v1/tool-result`（幂等/超时/取消/权限复核）
- 握手与能力协商：`connect()` 校验 `protocolVersion=1`、`kernel.contractVersion=1` 与 `requiredFeatures`，不兼容 fail-closed（`capability_missing` / `compat_mismatch`）
- 鉴权：`tokenProvider()` 每次请求/SSE 取 token，仅驻内存，错误/日志脱敏；TLS/SNI/CA 由 `endpoint` 配置

协议信封/常量复用 `core/packages/kernel-sdk-ts/protocol.js`（protocol v1 冻结 schema 未改动），本包不依赖 `@petri/kernel` 运行时。Petri 旧路径 `core/petri-server/kernel-protocol/client.js` 为薄 shim（保留 `createKernelProtocolClient`/`createKernelProtocolClientFromEnv`/`runTaskWithEvents` 旧面）。

```js
const { createHostProtocolClient } = require('./core/packages/host-protocol');

const client = createHostProtocolClient({
  endpoint: { host: '127.0.0.1', port: 47890 },
  tokenProvider: async () => readToken(),
  requiredFeatures: ['task_events', 'tool_call_callbacks'],
});
await client.connect();
const result = await client.runTaskStream(task, { onEvent: (e) => console.log(e.seq, e.type) });
await client.close();
```

边界：不做状态机/UI 投影（`@petri/host-run-state`）、策略/审批（H2）、本地持久化（H3）、env 解析（Petri 适配层）。对外发布/独立仓由 owner 另裁。

G0 永久 maintained · G1 进行中（六序按令推进）。
