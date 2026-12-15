# petri-server 云端 protocol 接入验收证据（2026-12-15）

- 工作包：`PETRI-SERVER-CLOUD-CUTOVER`
- 机器证据：同目录 `PETRI-SERVER-CLOUD-CUTOVER-EVIDENCE.json`（元数据级，无 token/CA 内容）
- 云端端点：`https://47.110.228.168:443`，SNI/Host `kernel-protocol.petri.internal`，内部 CA，来源白名单 `117.147.47.60/32`（当前出口命中，未改云端配置）
- 云服务器：service `active/enabled`，release `/opt/petri/releases/03cface0f`，Node v24.24.0，6 容器正常；验收中仅执行一次 `systemctl restart petri-kernel-protocol` 验证状态恢复。

## 执行内容与结果

真实 `petri-server`（`core/petri-server/server.js`，隔离临时 dataDir/DB，按 `src/migrations` 初始化）通过 env 接入：
- `PETRI_KERNEL_EXECUTION_BACKEND=protocol`
- `KERNEL_PROTOCOL_HOST=47.110.228.168`、`KERNEL_PROTOCOL_PORT=443`、`KERNEL_PROTOCOL_TLS=1`、`KERNEL_PROTOCOL_TLS_SERVERNAME=kernel-protocol.petri.internal`、`KERNEL_PROTOCOL_CA_FILE=<仓库外临时文件 0600>`、`KERNEL_PROTOCOL_TOKEN=<从服务器受限 env 读入内存，未打印/未落仓库>`

1. **本地路由/状态**：`GET /api/health` `ok/readiness=true`；`GET /api/kernel-protocol/status?probe=0` → `backend=protocol`、`endpoint={host:47.110.228.168,port:443,tls:true,servername:kernel-protocol.petri.internal,caConfigured:true}`、`authConfigured=true`；`GET /api/kernel-protocol/status` → upstream ok、`@petri/kernel` contract 1、9 项特性；`GET /api/kernel-protocol/describe` / `capabilities` 200。
2. **run_task + SSE + tool_call 宿主回调**：`POST /api/kernel-protocol/tasks`（`Accept: text/event-stream`）→ 7 个 `kernel_event`：`task_started, model_requested, tool_called, tool_call, tool_result, model_requested, task_completed`；seq 连续；`done` 帧 `status=completed/output=OK/duration=1284ms/hostToolCallbacks=['echo']`；`tool_result.data.echoed='cutover-ok'`；idempotencyKey 64-hex；`data: [DONE]`。
3. **真实 DeepSeek smoke**：`POST /api/kernel-protocol/tasks`（`Reply with the single word OK.`, tools=[]）→ `completed/OK/deepseek-flash/423ms`；`/api/kernel-protocol/state` 任务 usage `input=37/output=12/total=49`。
4. **云端重启恢复/resume**：`ssh aliyun systemctl restart petri-kernel-protocol` 后 `waitUpstream` 成功；`/state` 查到 tool/smoke 任务 `completed`；`context.resumeTaskId=<toolTaskId>` 新任务 `completed`，state `resumedFrom=<toolTaskId>`（当前 state 任务数 34）。
5. **401 鉴权**：错误 token 的 petri-server 实例 `/status` `ok:false/upstream.error.code=unauthorized`，`/describe` HTTP 401 `unauthorized`；响应/日志无 token。
6. **TLS 断线重连**：petri-server → 本地 TLS 终止 drop proxy → 云端 443 nginx SNI → protocol server；`reconnectAttempts=1`、proxy SSE 请求 2 次、TLS 连接 3 次、seq 连续、`tool_call`/`tool_result` 各 1 次、宿主回调执行 1 次、`toolResultEchoed='reconnect-ok'`、`completed`。
7. **本地回退**：`PETRI_KERNEL_EXECUTION_BACKEND=local` + 云 env 保留 → `/status` `backend=local/upstream.enabled=false`；`/describe` HTTP 503 `kernel_protocol_backend_local`；`/api/health` `readiness=true`。
8. **泄漏审计**：各 petri-server 进程日志无 cloud token、无 `BEGIN CERTIFICATE`、无 `Authorization: Bearer`；响应与证据无 token；CA 文件在仓库外临时路径，验收后清理；临时 DB/代理证书清理。
9. **回归**：`node --test test/kernel-protocol-cutover.test.mjs` 5/5；`test/kernel-protocol-loopback.test.mjs` 2/2；`gate:kernel-boundaries` PASS；`gate:code-size` PASS；新文件 ESLint 0 警告；closeout 见收口提交。

## 限制

- 既有本地 Copilot agent-loop 未整体切换；本包提供 petri-server 的 `/api/kernel-protocol/*` 云端协议主入口与 `local` 回退开关；宿主回调目前仅 `echo` 最小闭环。
- 内部 CA/SNI 无公网 DNS/公共 CA；CA 文件需部署方放仓库外路径；证书 2029-03-19 到期；nginx 白名单为当前出口 `/32`。
- 单静态 Bearer token、单实例 stateFile、在途崩溃恢复未实现的云端限制不变；env 修改需重启 petri-server；未新增 Electron 设置面。
- 本地 SSE 客户端断开仅中止本次等待，云端任务可能继续，需 `/state` 或 `resumeTaskId` 查询/续跑。
- 完整说明见 `docs/petri-server-cloud-cutover-2026-12-15.md`。
