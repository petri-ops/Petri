# Host SDK Web 第二宿主示例（最小 Web/HTTP）

只依赖 `@petri/host-*` 公共入口（`host-sdk` + `host-tools`）与 Node 内置（`http`/`node:sqlite`/`fs`/`path`/`crypto`），不依赖 Petri 项目代码/Express/Electron。

- `server.js`：`createHostSdk` 装配（默认 requiredFeatures `task_events` + `tool_call_callbacks`、默认 host_* 迁移、echo 审批演示工具、policy 读只放行/echo ask/其余 approval、approval onEvent 写入 `runtime.localEvents` 与 run-state store）；`node:sqlite` driver 适配器；HTTP API（`/api/health`、`/api/start`、`/api/tasks`、`/api/tasks/:id/events` SSE、`/api/approvals`、`/api/approvals/:id/decide`、`/api/audit`、`/api/audit/export`、`/api/backup`、`/api/backups`、`/api/restore`、`/api/protocol/events`、`/api/protocol/state`）与独立极简 HTML UI（fetch + EventSource）。
- 运行：`node core/packages/host-sdk/examples/web-host/server.js --port 0 --data-dir /tmp/web-host --workspace /tmp/web-host/ws --protocol-host 127.0.0.1 --protocol-port <loopback port> --token <bearer token>`；stdout 输出 `{"event":"listening","port":...}`，不打印 token。
- 测试中由 `test/host-sdk-h4.test.mjs` 连接真实 protocol v1 loopback server（独立进程 + 断线重连 proxy），验证握手/SSE/工具/审批/取消/重连/resume/410/迁移备份/审计/独立 UI。
