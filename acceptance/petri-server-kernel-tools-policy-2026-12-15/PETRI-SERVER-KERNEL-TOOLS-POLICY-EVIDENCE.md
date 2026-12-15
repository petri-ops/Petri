# petri-server 内核工具策略/审批验收证据（2026-12-15）

- 工作包：`PETRI-SERVER-KERNEL-TOOLS-POLICY`
- 机器证据：同目录 `PETRI-SERVER-KERNEL-TOOLS-POLICY-EVIDENCE.json`（元数据级，无 token/CA 内容）
- 代码提交：`f0fab04eb` + 收口提交（route JSON abort 补充/文档/证据）；云端 release：`/opt/petri/releases/f0fab04eb`（上一版 `/opt/petri/releases/b783a4ea5` 保留）
- 云端更新：备份 `/root/backup-petri-policy-20261215-155624/` + state 备份 `state-20261215T075624Z.json`；仅发布新 release 并重启 `petri-kernel-protocol`；未改 nginx/env/白名单/证书；6 容器正常。
- 工具目录：开放 `workspace_write`（capability=write / riskTier=R2 / sideEffect=workspace-write / needsApproval=true / idempotency=keyed）；只读工具不变；危险/执行类（replace/exec/process/resident 等）仍关闭。

## 云端 TLS 端到端（真实 petri-server 实例 + 隔离临时 DB/工作区 + DeepSeek）

1. **审批通过**：`workspace_write {"path":"approval-approved.txt","content":"approved-content\n"}`：
   - 产生 pending 审批（`apr_33acf6ffee78a57006`、fingerprint `079d2f2cfc0d04addaa834f0e0c4894b`、capability write/R2、inputEditable=false）
   - `POST /approvals/:id/decide {decision:"approve"}` → `approved`；`updatedInput` 尝试 400 `approval_updated_input_not_allowed`
   - 工具执行落盘内容 `approved-content\n`；tool_result `ok=true`、`data.approval.requestId` 匹配；审批 `consumedAt>0`
   - 任务 `completed / OK`，事件 `task_started→model_requested→tool_called→tool_call→tool_result→model_requested→task_completed`，`hostToolCallbacks=['workspace_write']`
2. **审批拒绝**：`approval-denied.txt` → pending → decide deny → `tool_result.error=approval_denied`，文件未创建，任务 completed；审批 record `denied` + reason。
3. **权限拒绝**：`workspace_write` + `permissions:['read']` → `tool_denied {error:permission_denied, reason:missing_permission:write}`，`tool_call` 0 次，无审批请求，未写盘。
4. **审批取消**：本地 JSON 请求 AbortController 中断 → 审批 `cancelled`（`approval_cancelled`），`approval-cancelled.txt` 未创建。
5. **审批超时**：独立实例 `PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS=1200`，不决定 → `tool_result.ok=false / error=approval_timeout`，审批 `expired`，未写盘，任务 completed。
6. **重启恢复**：pending 请求创建后重启 petri-server → 新进程 `GET /approvals?status=pending` 仍列出同一请求并 `deny` 成功；再重启后 `GET /approvals?status=all` 仍见之前的 approved（含 consumedAt）与 denied（reason）记录；已批准文件保留。
   - 说明：in-flight 协议任务 SSE 连接随进程重启断开，不自动续跑（限制已登记）。
7. **泄漏审计**：各 petri-server 日志/响应/证据无 cloud/local token、无 CA PEM；CA 临时文件在仓库外并已清理。

## 本地回归（策略/审批/幂等/取消/超时/防篡改/重启服务 + 协议回环）

```
node --test test/kernel-protocol-host-tools.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-loopback.test.mjs
```
→ exit 0（16/16）：目录元数据与 schema 对齐、host-policy allow/approval/deny/R3、approval 指纹/去重/决定/重启实例恢复/超时/取消/防篡改/一次性消费、workspace_write 审批通过/幂等缓存/拒绝/超时/取消/策略关闭/审批不可用、审批 HTTP 路由、只读工具回归、协议回环取消 E2E。

## 限制

- 在途协议任务跨重启不续跑（审批状态/历史持久化，可查询/决定；旧任务云端按自身超时收尾）。
- 只开放 `workspace_write`；`workspace_replace/exec/...` 仍关闭；不支持审批编辑参数（`updatedInput` 400）；审批 TTL 默认 45s 需小于云端 tool timeout 60s；本地审批面为 HTTP 列表/决定（轮询）；宿主幂等缓存进程内；内部 CA/静态单 token/单实例限制不变。
- 完整说明见 `docs/petri-server-kernel-tools-policy-2026-12-15.md`。
