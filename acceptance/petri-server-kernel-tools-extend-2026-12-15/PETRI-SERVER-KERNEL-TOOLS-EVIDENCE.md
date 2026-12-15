# petri-server 内核工具扩展验收证据（2026-12-15）

- 工作包：`PETRI-SERVER-KERNEL-TOOLS-EXTEND`
- 机器证据：同目录 `PETRI-SERVER-KERNEL-TOOLS-EVIDENCE.json`（元数据级，无 token/CA 内容）
- 代码提交：`b783a4ea5`；云端 release：`/opt/petri/releases/b783a4ea5`（上一版 `03cface0f` 保留）
- 对齐目录：`echo` + 只读 `workspace_list` / `workspace_find` / `workspace_search` / `workspace_read`（共享单源 `core/shared-backend/kernel-protocol-tools.js`）
- 云端更新：仅发布新 release 并重启 `petri-kernel-protocol`；备份 `/root/backup-petri-tools-20261215-154815/` + state 备份 `state-20261215T074815Z.json`；未改 nginx/env/白名单/证书；6 容器正常。

## 云端 TLS 端到端（真实 petri-server 进程 + 隔离临时 DB/工作区）

1. **真实本地工具 + DeepSeek**：SSE `POST /api/kernel-protocol/tasks`，`task={tools:['workspace_read'],permissions:['read']}`、`context={projectId,maxSteps:4}`：
   - 事件：`task_started → model_requested → tool_called → tool_call → tool_result → model_requested → task_completed`，seq 连续
   - `tool_call`：`tool=workspace_read`、`arguments={path:'notes.md'}`、idempotencyKey 64-hex
   - `tool_result`：`ok=true`、`data.path='notes.md'`、`data.content` 含 `TP53 is important.`、`data.sha256` 64-hex
   - `done`：`status=completed/output=OK/duration=800ms/hostToolCallbacks=['workspace_read']`；`[DONE]` 哨兵
2. **错误路径**：`workspace_read {path:'missing.md'}` → `tool_result.ok=false`、`error=file_not_found`、`message=文件或目录不存在`（无绝对路径）；任务 `completed`。
3. **权限拒绝**：`workspace_read` + `permissions:['write']` → `tool_denied {tool:'workspace_read',error:'permission_denied',reason:'missing_permission:read'}`；`tool_call` 数 0；任务 `completed`。
4. **危险工具排除**：`tools:['workspace_write']` → 任务 `failed`、`error.code=tool_not_found`、未创建 `should-not-exist.txt`。
5. **状态查询**：`GET /api/kernel-protocol/state` 200，含 read 任务；state 任务数 39。
6. **泄漏审计**：petri-server 日志/响应/证据无 cloud token/CA PEM；CA 文件在仓库外临时路径并已清理。

## 本地回归（超时/取消/幂等/目录对齐）

```
node --test test/kernel-protocol-host-tools.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-loopback.test.mjs
```
→ exit 0（12/12）：
- 目录与 petri-server `tool-defs/workspace.js` description/parameters 逐项一致；危险工具不在目录。
- 真实 `workspace_list/find/search/read` 经宿主回调执行（只读）。
- 结构化错误（file_not_found/project_required/tool_permission_denied/tool_failed）、权限拒绝、幂等缓存不重复执行。
- 宿主超时 `tool_timeout`、宿主取消 `tool_cancelled`、客户端外部取消信号传播 E2E、客户端超时 E2E。

## 限制

- 仅只读工具；写入/执行类未暴露（需本地审批通道与 capability 扩展）。
- 需要 `context.projectId` 绑定本地项目；用户固定 local-user。
- 宿主幂等缓存为进程内内存（TTL 10min/256 项）；超时/取消不缓存。
- 云端内部 CA/SNI、静态单 token、单实例/在途崩溃恢复限制不变；目录变更需重新部署（按备份/回滚流程）。
- 完整说明见 `docs/petri-server-kernel-tools-extend-2026-12-15.md`。
