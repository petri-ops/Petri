# 本地 protocol 回环验证（2026-12-15）— 证据

- 前置：KERNEL-SDK S0–S11、G-10 smoke、收尾整理已收口；本轮仅本地回环，不上云、不发布、不改无关 WIP。
- 协议边界：**未修改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`**（schema SHA-256 仍为 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483`）；复用冻结 v1 kind 集合与 envelope，扩展均落在 `payload`/`result` 开放对象与传输层事件帧（SSE）。

## 1. 组件与启动/连接

- **独立 server 进程**：`scripts/kernel-protocol-loopback-server.mjs`（基于 `kernel/sdk/protocol.js` 的 `createKernelServer`，注入 `stateStore` 与 `features`；默认仅 loopback host）。

```bash
KERNEL_PROTOCOL_TOKEN=<local-token> \
  node scripts/kernel-protocol-loopback-server.mjs --port 47890 --state-file /tmp/petri-protocol-state.json
```

- **petri-server 网络 client**：`core/petri-server/kernel-protocol/client.js`（只用 Node `http` + SSE；**不 require kernel**，无进程内回落）。支持 `describe/capabilities/runTask/runTaskWithEvents/exportState/importState` 与 `createKernelProtocolClientFromEnv`（`KERNEL_PROTOCOL_HOST/PORT/TOKEN`）。
- **SDK 类型**：`core/packages/kernel-sdk-ts/index.ts` 补齐 `KernelProtocolEvent` / `KernelToolCallRequest` / `KernelToolCallback` / `KernelRunTaskStreamOptions` 类型（wire envelope 仍为 protocol v1）。
- **协议层补齐（不改 schema）**：
  - 鉴权：所有 `/protocol/v1/{rpc,events,tool-result}` 校验 `Authorization: Bearer <KERNEL_PROTOCOL_TOKEN>`；token 仅 env 内存读入、常量时间比较、不落盘/不打印/不进入错误体。
  - task 事件流：`POST /protocol/v1/rpc` `run_task` 带 `context.async=true` → `{taskId,status:'accepted'}`；`GET /protocol/v1/events?taskId=&after=` SSE（`id/event/data`），事件 seq 单调、终态自动收流、`after`/`Last-Event-ID` 重放；游标越界返回 `410 events_unavailable` 明确错误。
  - tool_call 宿主回调：server toolRegistry 发出 `tool_call` 事件并挂起；client 在事件流中执行本地 `tools` 回调后 `POST /protocol/v1/tool-result` 回传结果；结果幂等缓存，重放不重复执行。
  - 状态落盘：server `stateStore` + `atomicWriteJson(stateFile)` 持久化 kernel state data 与事件日志；`export_state`/`import_state` 走持久化 store；`context.resumeTaskId` 基于既有任务继续。
  - 断线重连：client 自动以 `after=lastSeq` 重连（默认 3 次，测试注入 4 次）；事件 seq 连续校验、`tool_call` 结果缓存避免重复执行；不丢事件或返回明确错误码。

## 2. 自动化验证

- 命令：`node --test test/kernel-protocol-loopback.test.mjs` → **1/1 pass，exit 0**（约 0.4s）。
- Mock 场景通过独立子进程 server 实测：
  1. 无 token / 错误 token → `unauthorized`（HTTP 401）；正确 token → `describe` 返回 `@petri/kernel`/contract v1，`capabilities.features` 含 `protocol_auth/task_events/tool_call_callbacks/state_persistence/reconnect`。
  2. `t1`（goal `loopback-echo`，tools `['echo']`）：事件 seq 1..N 无缺口，含 `task_started/model_requested/tool_called/tool_call/tool_result/task_completed`；客户端本地 tool callback 执行 1 次，最终输出 `tool:loopback-echo`。
  3. `export_state` 返回 checksum 与 tasks `t1`（completed/output）；token 未出现在 server stdout/stderr、stateFile、export_state 响应。
  4. 停止并重启 server（同端口 + 同 stateFile）：`export_state` 仍可查询 `t1`；`t2` 以 `context.resumeTaskId='t1'` 继续，输出包含 `[resume:t1:tool:loopback-echo]`。
  5. 故障 HTTP proxy 在首个 SSE data chunk 后切断连接：客户端自动重连（`reconnectAttempts>=1`），`t3` completed、seq 无缺口、`tool_call` 本地回调仅执行 1 次；`/events?taskId=t3&after=999` 返回 410 `events_unavailable`。
- 静态门禁：`npm run gate:kernel-boundaries` PASS（kernel 75 文件 / adapters 41 文件，0 违规）；client 源不含 `packages/kernel` 且 client 加载进程未加载 kernel；`closeout` PASS（见提交）。

## 3. 限制与未解决项

- 仅本地 loopback（HTTP/SSE，无 TLS/网关/源 IP 限制）；阿里云部署需在服务器前置 TLS 反向代理与私有网络。
- server 使用确定性 loopback mock provider（无真实线上模型/凭据）；真实 Provider 仍是 G-10 既有外部条件。
- 事件日志/状态为单进程 + stateFile JSON；无多副本 HA、事件总线或跨进程锁；重启恢复以同 stateFile 为条件。
- token 通过 env 注入且常量时间比较；无 token 轮换/短时令牌/审计落盘（可作为部署侧网关职责）。
- 若未来必须修改冻结 schema（新 kind/必需字段），按 G-09 红线先停下等待裁决；本次无需改 schema。

## 4. 阿里云部署建议（模型配置放服务器端）

1. 模型凭据/配置（apiKey/baseUrl/model）只放服务器端 env/密钥管理（如 KMS/环境变量/挂载 secret），petri-server 只持有协议 token，不接触模型 key。
2. 协议 server 绑私网/容器地址，由 TLS 反向代理暴露 `/protocol/v1/*`；SSE 需关闭代理缓冲并允许长连接；如做多副本，需将事件日志与状态外置（Redis/DB/对象存储）并保证 `after` 游标跨副本可重放。
3. 鉴权在网关与 server 双层：短期 bearer/会话轮换、来源限制、审计日志（不含 token）；状态卷持久化 stateFile，定期备份。
4. 客户端（petri-server/宿主）负责本地 tool callback 的权限、超时与幂等保护；`tool_result` 重试保持幂等。

G0 永久 maintained · G1 进行中（六序按令推进）。
