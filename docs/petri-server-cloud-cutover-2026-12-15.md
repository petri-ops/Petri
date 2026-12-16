# petri-server 云端 protocol 接入（2026-12-15）

- 工作包：`PETRI-SERVER-CLOUD-CUTOVER`（用户发令「开始 PETRI-SERVER-CLOUD-CUTOVER 工作包」）
- 前置：协议 server 已部署阿里云并经 TLS/DeepSeek 验收（`docs/aliyun-deployment-implementation-2026-12-15.md`，commit `5169c820e`）；protocol v1 冻结 schema 未改。
- 证据：[`acceptance/petri-server-cloud-cutover-2026-12-15/PETRI-SERVER-CLOUD-CUTOVER-EVIDENCE.json`](../acceptance/petri-server-cloud-cutover-2026-12-15/PETRI-SERVER-CLOUD-CUTOVER-EVIDENCE.json) · [`PETRI-SERVER-CLOUD-CUTOVER-EVIDENCE.md`](../acceptance/petri-server-cloud-cutover-2026-12-15/PETRI-SERVER-CLOUD-CUTOVER-EVIDENCE.md)
- 约束：不动无关 WIP、不 npm publish、不建独立仓、0 新依赖、不暴露 47890/petri-server 公网、不打印任何密钥/token。

## 1. 改动范围

**新增（petri-server 本地内核协议入口）**
- `core/petri-server/kernel-protocol/config.js`：env 解析与公开配置脱敏（`PETRI_KERNEL_EXECUTION_BACKEND`、`KERNEL_PROTOCOL_*`）。
- `core/petri-server/kernel-protocol/host-tools.js`：petri-server 宿主 `tool_call` 回调注册表（`echo` 最小闭环，可扩展注入本地实现；不接收远端函数）。
- `core/petri-server/kernel-protocol/service.js`：复用 `./client.js`（TLS/SNI/CA、Bearer、SSE、tool_call 回调、重连、幂等）；懒加载 client，错误脱敏，配置/CA 缺失结构化报错；`status/describe/capabilities/exportState/runTask`。
- `core/petri-server/routes/kernel-protocol.js`：本地 HTTP 路由（见 §2）。
- `core/petri-server/routes/index.js`：注册 `Kernel protocol` 路由（additive；默认未配置云端点时本地回退，不影响既有路由/本地 agent 主路径）。
- `test/kernel-protocol-cutover.test.mjs`：env 解析、服务封装、路由 JSON+SSE、401/503 映射、token 脱敏、local 回退测试（5/5）。

**云端改动**：无。当前出口 IP `117.147.47.60` 命中既有 nginx 白名单；验收中按状态恢复需要仅执行了 `systemctl restart petri-kernel-protocol`；未改 nginx/证书/白名单/其他服务/容器。

## 2. 配置方式（env；示例不含真实 secret）

```bash
# petri-server 进程环境（由部署/启动物注入；不要写进仓库或日志）
PETRI_KERNEL_EXECUTION_BACKEND=protocol      # auto(默认) | protocol | local
KERNEL_PROTOCOL_HOST=47.110.228.168
KERNEL_PROTOCOL_PORT=443
KERNEL_PROTOCOL_TOKEN=<从密钥管理/受限 env 注入；不落仓库不打印>
KERNEL_PROTOCOL_TLS=1
KERNEL_PROTOCOL_TLS_SERVERNAME=kernel-protocol.petri.internal
KERNEL_PROTOCOL_CA_FILE=/etc/petri-client/kernel-protocol-ca.crt   # 仓库外路径，建议 0600
KERNEL_PROTOCOL_REQUEST_TIMEOUT_MS=60000
KERNEL_PROTOCOL_RECONNECT_MAX_ATTEMPTS=4
KERNEL_PROTOCOL_RECONNECT_DELAY_MS=80
```

- `PETRI_KERNEL_EXECUTION_BACKEND`：
  - `auto`（默认）：未出现任何 `KERNEL_PROTOCOL_*` 时为 `local`；出现任一 `KERNEL_PROTOCOL_*` 即进入 `protocol`（半配置 fail-closed 报缺失项，不静默忽略）。
  - `protocol`：显式要求云端端点；缺 `KERNEL_PROTOCOL_PORT`/`KERNEL_PROTOCOL_TOKEN`/TLS IP 场景缺 `KERNEL_PROTOCOL_TLS_SERVERNAME` 时结构化报错。
  - `local`：**回退开关**——即使保留云端点 env 也强制本地模式（`status.backend=local`、`upstream.enabled=false`；协议路由返回 503 `kernel_protocol_backend_local`；petri-server 既有本地路径不变）。改 env 后重启 petri-server 生效。
- CA 文件只在进程内按路径读取；`status` 仅暴露 `caConfigured: true` 与端点 host/port/tls/servername，不返回 token、不返回 CA 路径/内容；错误消息对 token 做 `[REDACTED]`。
- TLS/SNI 复用 `client.js`：`tls=true` + `servername`（同时作为 Host 头）+ `ca` 校验内部 CA；不信任跳过证书校验（未提供 insecure 开关）。

## 3. petri-server 本地接口（仅回环 / 既有 petri-server 本地边界）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/kernel-protocol/status` | 配置摘要 + 上游 `describe/capabilities` 探测（`?probe=0` 只返回配置）；不泄漏 token/CA |
| GET | `/api/kernel-protocol/describe` | 云端 `describe`（`protocolVersion`/kernel/sdk） |
| GET | `/api/kernel-protocol/capabilities` | 云端 `capabilities`（9 项特性） |
| GET | `/api/kernel-protocol/state` | 云端 `export_state`（重启后任务/状态查询） |
| POST | `/api/kernel-protocol/tasks` | 云端 `run_task` + SSE；默认 JSON 返回；`Accept: text/event-stream` 或 `{stream:true}` 流式返回 `kernel_event` / `done` / `[DONE]`，含 15s 本地注释心跳 |

- 请求体：`{ task: { id?, goal, messages?, tools?, permissions?, ... }, context?: { maxSteps?, resumeTaskId?, ... } }`；缺 `task` 对象 400 `invalid_task_payload`。
- 宿主工具回调：`task.tools` 中的名字映射到 `host-tools.js` 注册表（当前 `echo`）；未注册工具不传 callback，client 返回 `tool_not_available` 结构化结果。回调在 petri-server 进程内执行（验收中 `tool_result.data.echoed` 来自 petri-server 回传）。
- 错误映射：上游 `unauthorized` → HTTP 401；本地回退/配置非法/CA 不可读 → 503；超时/流重连失败 → 504；其他上游错误 → 502；错误体 `{ok:false,error,message}`，token 脱敏。
- 状态/恢复：`POST /api/kernel-protocol/tasks` 的 `context.resumeTaskId` 透传 protocol v1 续跑；云端重启后通过 `GET /api/kernel-protocol/state` 查询既有任务。

## 4. 验收结果（证据见 `acceptance/petri-server-cloud-cutover-2026-12-15/`）

- 真实 `petri-server` 进程（隔离临时 DB）经 env 连 `https://kernel-protocol.petri.internal:443`（SNI + 内部 CA + 现有白名单）：
  - `/api/health` `ok/readiness=true`；`/api/kernel-protocol/status?probe=0` 返回 `backend=protocol`、`endpoint={host:47.110.228.168, port:443, tls:true, servername:kernel-protocol.petri.internal, caConfigured:true}`、`authConfigured:true`；probe 返回 `@petri/kernel` / contract 1 / 9 项特性；响应无 token/CA 路径。
  - `run_task + SSE` + `tool_call` 宿主回调：POST `/api/kernel-protocol/tasks`（`Accept: text/event-stream`）7 个 `kernel_event`（`task_started→model_requested→tool_called→tool_call→tool_result→model_requested→task_completed`），seq 连续，`hostToolCallbacks=['echo']`，`tool_result.data.echoed='cutover-ok'`，`done.status=completed/output=OK/<duration 1284ms>`，idempotencyKey 64-hex，`[DONE]`。
  - 真实 DeepSeek smoke（与 G-10 同配置）：`completed / output OK / model deepseek-flash / 423ms / usage 37+12=49`（经 petri-server JSON 模式 + `/state` 任务记录）。
  - 云端协议 server `systemctl restart` 后经 petri-server `/state` 查到 tool/smoke 任务仍在；`context.resumeTaskId=<toolTaskId>` 任务 `completed`，state `resumedFrom=<toolTaskId>`。
  - 401 鉴权（经 petri-server，错 token 实例）：`/status` 返回 `ok:false/upstream.error.code=unauthorized`；`/describe` 返回 HTTP 401 `unauthorized`；错误体不含 token。
  - TLS 断线重连（petri-server → 本地 TLS 终止 drop proxy → 公网 443 nginx SNI → 协议 server）：`reconnectAttempts=1`、SSE 请求 2 次、TLS 连接 3 次、事件 seq 连续、`tool_call`/`tool_result` 各 1 次、callback 1 次（重放不重复执行）、`completed`。
  - 本地回退：`PETRI_KERNEL_EXECUTION_BACKEND=local` 时 `/status` `backend=local/upstream.enabled=false`，`/describe` HTTP 503 `kernel_protocol_backend_local`，`/api/health` `readiness=true`。
  - 泄漏审计：所有 petri-server 进程日志无 cloud token、无 `BEGIN CERTIFICATE`、无 `Authorization: Bearer`；响应/证据无 token；CA 文件位于仓库外临时路径并在验收后清理；临时 DB/证书清理。
- 云端快照：service `active`/`enabled`、release `/opt/petri/releases/03cface0f`、Node `v24.24.0`、6 个容器运行；协议 server 仅 `127.0.0.1:47890`。

## 5. 限制与未解决项

1. **接入面边界**：本包为 petri-server 新增独立 `/api/kernel-protocol/*` 本地入口并 env 驱动接入云端；既有 Copilot `/api/ai/agent` 的本地 agent-loop 未整体替换为远端内核执行（远端协议 server 目前仅暴露 `echo` 工具，宿主回调注册表当前只有 `echo`；扩展真实工具需在 `host-tools.js` 注册并在云端工具目录对齐）。既有本地路径与回退开关保留。
2. **TLS 证书/域名**：仍为内部 CA + 内部 SNI 名 `kernel-protocol.petri.internal`，无公网 DNS/公共 CA；`KERNEL_PROTOCOL_CA_FILE` 需部署方放到仓库外路径并分发；证书 2029-03-19 到期。nginx 来源白名单仍为 `117.147.47.60/32`（本次出口命中，未改云端），出口变化需按既有运维流程更新白名单并 `nginx -t`/reload。
3. **鉴权/状态边界**：沿用云端静态单 Bearer token（无热轮换/多 token/短期令牌）；单实例 stateFile / 在途任务崩溃恢复未实现的限制不变；本包不新增 token 存储/UI 配置，env 变更需重启 petri-server。
4. **本地 SSE 断连**：petri-server `POST /api/kernel-protocol/tasks` SSE 入口在本地客户端断开时通过 `AbortController` 结束本次等待；云端任务本身可能继续运行（可通过 `/state` 查询/按 `resumeTaskId` 续跑）。上游到云端协议的断线重连由 `client.js` 处理（已实测）。
5. **运行面**：验收使用隔离临时 DB 直接启动 `core/petri-server/server.js`（按 `src/migrations` 初始化）；真实桌面开发栈需在启动 petri-server 的进程环境注入上述 env（未新增 Electron 设置面/配置文件写入仓库）。未对本机现有 dev 栈/petri-server 进程做切换。
6. **范围红线**：0 新依赖、冻结 protocol v1 schema 未改、未发布/未建独立仓；未触碰并发 WIP 文档改动。

G0 永久 maintained · G1 进行中（六序按令推进）。

## 6. 本地默认云端配置（2026-12-16）

- 桌面端 `setupDesktopEnv` 启动时加载 `<PETRI_LOCAL_DATA_DIR>/kernel-protocol.env`（0600，位于数据目录、不进仓库）；只接受 `PETRI_KERNEL_*` / `KERNEL_PROTOCOL_*` 键，已有环境变量优先，不覆盖显式注入。
- 当前本机已写入云端配置（`PETRI_KERNEL_EXECUTION_BACKEND=protocol` + 阿里云端点/TLS/SNI/CA/受限 token 文件），因此 `npm run dev` / 桌面启动默认走云端 protocol 后端；删除该文件或设 `PETRI_KERNEL_EXECUTION_BACKEND=local` 回退本地。
- 范围不变：该开关作用于 `/api/kernel-protocol/*`；普通对话 agent 主路径仍走本地内核包（未整体替换为远端执行）。
