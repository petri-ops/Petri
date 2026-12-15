# petri-server 内核工具扩展（云端对齐 · 2026-12-15）

- 工作包：`PETRI-SERVER-KERNEL-TOOLS-EXTEND`（用户发令「按照计划开整」）
- 前置：`PETRI-SERVER-CLOUD-CUTOVER`（commit `ce3e223fb`，云端 release `03cface0f`）
- 代码提交：`b783a4ea5`（工具目录/宿主回调/client 取消传播/测试）
- 云端当前 release：`/opt/petri/releases/b783a4ea5`（上一版 `03cface0f` 保留可回滚）
- 证据：[`acceptance/petri-server-kernel-tools-extend-2026-12-15/PETRI-SERVER-KERNEL-TOOLS-EVIDENCE.json`](../acceptance/petri-server-kernel-tools-extend-2026-12-15/PETRI-SERVER-KERNEL-TOOLS-EVIDENCE.json) · [`PETRI-SERVER-KERNEL-TOOLS-EVIDENCE.md`](../acceptance/petri-server-kernel-tools-extend-2026-12-15/PETRI-SERVER-KERNEL-TOOLS-EVIDENCE.md)
- 约束：不改冻结 protocol v1 schema；0 新依赖；未发布；未触碰无关 WIP。

## 1. 对齐范围（工具目录）

共享单源：`core/shared-backend/kernel-protocol-tools.js`（云端 protocol server 与 petri-server 宿主共同消费；petri-server 测试逐项比对 `tool-defs/workspace.js` 的 description/parameters，防漂移）。

| 工具 | capability | idempotency | 说明 |
| --- | --- | --- | --- |
| `echo` | read | pure | 保留最小诊断/兼容工具 |
| `workspace_list` | read | pure | 列出项目工作区目录（相对路径、隐藏/敏感过滤） |
| `workspace_find` | read | pure | 按 glob 查找文件（跳过 .git/node_modules 等） |
| `workspace_search` | read | pure | 文本搜索（支持取消信号检查） |
| `workspace_read` | read | pure | 分段读取文本文件并返回 sha256 |

**不在最小只读目录（危险/写/执行类）**：`workspace_write`、`workspace_replace`、`workspace_exec`、`workspace_exec_background`、`process_status`、`process_stop`、`resident_task_create` 等。云端按 `tool_not_found` 拒绝（任务 `failed`），宿主不注册回调；`host-tools` 内真实工具执行固定 `accessMode='read'`，不允许远端任务提升本地权限。后续如需写入/执行，应在目录中逐项加入 capability（write/exec）并配套本地审批通道后单独发令。

## 2. 代码改动

- `core/shared-backend/kernel-protocol-tools.js`（新增）：`PROTOCOL_TOOL_NAMES` / `listProtocolToolDescriptors()` / `getProtocolToolCatalogEntry()`；描述与 JSON Schema 单源。
- `scripts/kernel-protocol-loopback-server.mjs`：`createLoopbackToolRegistry` 改由共享目录构建 descriptor Map；保留 capability 权限检查（缺 `read` → `tool_denied:missing_permission:read`）与 D9 tool_call 事件（idempotencyKey/permissions/timeoutMs/expiresAt）。云端 tool registry 配置随 release `b783a4ea5` 更新。
- `core/petri-server/kernel-protocol/host-tools.js`：
  - 从共享目录构建宿主注册表；`echo` 保留，4 个 workspace 工具经 petri-server `executeToolCall` 在 `ctx={projectId, userId:LOCAL_USER.id, accessMode:'read', taskId, conversationId, toolCancelSignal}` 下真实执行（复用 petri-server 参数 chema 校验、工作区 preflight、路径逃逸/敏感文件防护、工具 trace）。
  - D9 宿主守卫：权限复核（`meta.permissions.granted` 必须含 required 或 `*`）、幂等缓存（`taskId:idempotencyKey`，TTL 10min、上限 256，超时/取消/权限拒绝不缓存）、宿主超时（`meta.timeoutMs` 竞速并 abort `AbortSignal`）、取消（外部 `signal` 传播到 `ctx.toolCancelSignal`）、结构化错误（`ENOENT→file_not_found`、`ENOTDIR/EISDIR→not_a_file`、`EACCES/EPERM→permission_denied`，不泄漏绝对工作区路径）。
  - 缺少 `context.projectId` 或项目不存在返回 `project_required`/`project_not_found` 结构化错误。
- `core/petri-server/kernel-protocol/service.js`：`runTask` 从 `context.projectId`（回退 `task.projectId`）绑定 `hostContext`（userId=`local-user`、taskId/conversationId）传给宿主回调。
- `core/petri-server/kernel-protocol/client.js`：外部 `options.signal` 传播到 tool callback 的 `AbortSignal`；取消返回结构化 `tool_cancelled`（不误报为 `tool_execution_failed`）。
- 测试：
  - 新增 `test/kernel-protocol-host-tools.test.mjs`（5/5）：目录/schema 对齐与危险工具排除、真实 `workspace_list/find/search/read`、结构化错误、权限拒绝、幂等缓存、宿主超时/取消/异常、service 绑定 projectId。
  - `test/kernel-protocol-loopback.test.mjs`：新增外部取消信号传播 E2E（host callback 收到 abort）；原有超时 E2E 保留（2/2）。
  - `test/kernel-protocol-cutover.test.mjs`：5/5 保持通过。

## 3. 云端 server 更新与回滚（小范围运维）

- 备份：`/root/backup-petri-tools-20261215-154815/`（`release-before.txt`=`/opt/petri/releases/03cface0f`、`server-sha-before.txt`、`state-backup.txt`）；新增 state 备份 `/var/lib/petri-kernel-protocol/backups/state-20261215T074815Z.json`（`600`）。
- 发布：`git archive b783a4ea5` 最小运行集（server + `core/packages` + `core/shared-backend`）→ `/opt/petri/releases/b783a4ea5`（root:root 只读）→ `node --check` → `ln -sfn /opt/petri/current` → `systemctl restart petri-kernel-protocol`；`/healthz` `ok`、`active/enabled`、6 容器不变。
- 未改 nginx / `/etc/petri/kernel-protocol.env` / 白名单 / 证书 / 安全组；当前出口 `117.147.47.60` 命中既有白名单。
- 回滚：`ln -sfn /opt/petri/releases/03cface0f /opt/petri/current && systemctl restart petri-kernel-protocol`（旧 release 仍在；state schema 未变；如需回滚 state 可复制 `state-20261215T074815Z.json` 回 `/var/lib/petri-kernel-protocol/state.json` 后重启，保持 `600 petri:petri`）。

## 4. 使用方式（无真实 secret）

```bash
# 环境同 PETRI-SERVER-CLOUD-CUTOVER
PETRI_KERNEL_EXECUTION_BACKEND=protocol
KERNEL_PROTOCOL_HOST=47.110.228.168
KERNEL_PROTOCOL_PORT=443
KERNEL_PROTOCOL_TLS=1
KERNEL_PROTOCOL_TLS_SERVERNAME=kernel-protocol.petri.internal
KERNEL_PROTOCOL_CA_FILE=<仓库外 CA 路径>
KERNEL_PROTOCOL_TOKEN=<secret env>

# 任务需绑定本地项目工作区；permissions 需含 read
POST /api/kernel-protocol/tasks
{
  "task": {
    "id": "t-read",
    "goal": "Use workspace_read to read notes.md, then reply OK.",
    "tools": ["workspace_read"],
    "permissions": ["read"]
  },
  "context": { "projectId": "<petri-server 项目 id>", "maxSteps": 4 }
}
```
- SSE 模式（`Accept: text/event-stream`）返回 `kernel_event`（含 `tool_call`/`tool_result`）→ `done`（含 `hostToolCallbacks`）→ `[DONE]`。
- 危险工具请求（如 `workspace_write`）→ 任务 `failed` / `error.code=tool_not_found`，不触发宿主回调、不落盘。

## 5. 验收结果（证据见 `acceptance/petri-server-kernel-tools-extend-2026-12-15/`）

- **真实本地工具 + DeepSeek（云端 TLS 端点）**：`workspace_read {path:"notes.md"}` 经 petri-server 宿主回调返回内容含 `TP53 is important.` + 64-hex sha256；事件 `task_started→model_requested→tool_called→tool_call→tool_result→model_requested→task_completed` 连续；`completed / OK / 800ms`；`hostToolCallbacks=['workspace_read']`；idempotencyKey 64-hex。
- **错误路径**：`workspace_read {path:"missing.md"}` → `tool_result.ok=false`、`error=file_not_found`、`message=文件或目录不存在`（不含绝对路径）；任务完成。
- **权限拒绝**：`workspace_read` 仅授予 `permissions:['write']` → `tool_denied {tool:workspace_read,error:permission_denied,reason:missing_permission:read}`；`tool_call` 次数 0。
- **危险工具排除**：`tools:['workspace_write']` → 任务 `failed / tool_not_found`，目标文件未创建。
- **状态查询**：`/api/kernel-protocol/state` 200，含 read 任务（当前 state 39 任务）。
- **泄漏审计**：petri-server 日志/响应/证据无 token/CA PEM；CA 临时文件在仓库外并已清理。
- **本地回归**：`node --test test/kernel-protocol-host-tools.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-loopback.test.mjs` exit 0（12/12），覆盖目录对齐、真实 workspace_*、权限/幂等/超时/取消/结构化错误、客户端超时/取消、SSE/route。

## 6. 限制与未解决项

1. **仅只读最小集**：写入/替换/执行/后台进程/驻留任务等危险工具未进入云端目录，也不在宿主注册表；需要本地审批通道与 capability 设计后逐项扩展，当前请求返回 `tool_not_found`/无回调。
2. **项目上下文要求**：真实 workspace 工具需要 `context.projectId` 指向 petri-server 本地有效项目；缺项目或项目无本地工作区返回结构化 `project_required`/`project_not_found`/`workspace_unavailable`。用户固定本地管理员 `local-user`，未做多用户/远端身份映射。
3. **幂等缓存边界**：宿主幂等缓存为进程内内存（TTL 10min、上限 256），client 侧按 run 缓存 + 可选 `idempotencyStore`；petri-server 重启后宿主缓存清空（只读工具天然幂等，无副作用重放风险）。超时/取消/权限拒绝不缓存。
4. **超时/取消**：客户端超时返回 `tool_timeout`；宿主按 `meta.timeoutMs` 竞速并返回 `tool_timeout`；外部/SSE 取消通过 `AbortSignal` 传播（`workspace_search` 每文件检查，快速只读工具可能已完成）。本地 SSE 断开只中止本次等待，云端任务可能继续，可经 `/state` 查询。
5. **云端目录更新需重新部署**：目录静态内置于 release；后续新增工具需改共享目录 + 测试 + 按本部署/备份/回滚流程发布。未改协议 schema。
6. **平台/环境限制不变**：内部 CA/SNI 无公网 DNS/公共 CA；静态单 Bearer token/单实例/在途崩溃恢复未实现；本地 `dist/mac-arm64/Petri.app` 旧打包产物缺 multer/busboy 的既有环境问题仍在（与本包无关）。

G0 永久 maintained · G1 进行中（六序按令推进）。
