# petri-server 内核工具策略与本地审批通道（2026-12-15）

- 工作包：`PETRI-SERVER-KERNEL-TOOLS-POLICY`（用户发令「按建议继续推进，并按 host-sdk API 草案推进（D1–D9 视为按草案默认）」）
- 前置：`PETRI-SERVER-KERNEL-TOOLS-EXTEND`（commit `1c926c773`，云端 release `b783a4ea5`）
- 代码提交：`f0fab04eb`（目录/policy/approval/host-tools/routes/tests）+ 本次收口提交（route JSON abort 补充、文档、证据、回写）
- 云端当前 release：`/opt/petri/releases/f0fab04eb`（上一版 `/opt/petri/releases/b783a4ea5` 保留回滚）
- 证据：[`acceptance/petri-server-kernel-tools-policy-2026-12-15/PETRI-SERVER-KERNEL-TOOLS-POLICY-EVIDENCE.json`](../acceptance/petri-server-kernel-tools-policy-2026-12-15/PETRI-SERVER-KERNEL-TOOLS-POLICY-EVIDENCE.json) · [`PETRI-SERVER-KERNEL-TOOLS-POLICY-EVIDENCE.md`](../acceptance/petri-server-kernel-tools-policy-2026-12-15/PETRI-SERVER-KERNEL-TOOLS-POLICY-EVIDENCE.md)
- 边界：不改冻结 protocol v1 schema（审批完全在宿主工具回调边界完成）；0 新依赖；未发布；未触碰无关 WIP。

## 1. 设计要点（host-sdk 草案 D1–D9 默认对齐）

1. **目录/注册表单源**（`core/shared-backend/kernel-protocol-tools.js`）：
   - 每个工具带 `capability`（read/write/exec）、`readOnly`、`destructive`、`needsApproval`、`riskTier`、`sideEffect`、`idempotency` 元数据；
   - 云端 server 的 tool registry 与 petri-server `host-tools` 共用同一目录；descriptor 同时暴露 `metadata` 与 `contract`；
   - 本次开放 `workspace_write`（`capability=write`、`readOnly=false`、`needsApproval=true`、`riskTier=R2`、`sideEffect=workspace-write`、`idempotency=keyed`）；只读工具 `echo/workspace_list/workspace_find/workspace_search/workspace_read` 保持原语义；`workspace_replace/workspace_exec/workspace_exec_background/process_*/resident_*` 等仍不进入目录（云端 `tool_not_found` 拒绝、宿主无回调）。
2. **宿主最终策略门**（`core/petri-server/kernel-protocol/host-policy.js`）：
   - 能力上限：`meta.permissions.granted` 必须含工具 `capability` 或 `*`（只收紧不放宽）；云端 server 只做 task capability 上限检查，最终副作用门在宿主回调；
   - 只读工具默认 `allow`；写/执行工具默认 `approval`（安全默认，`PETRI_KERNEL_PROTOCOL_TOOL_POLICY=deny` 可全部关闭写/执行；非法值 fail-closed）；`R3` 恒 `deny`；
   - 决定函数同步、无 I/O；等待在审批服务。
3. **本地审批通道**（`core/petri-server/kernel-protocol/approval.js` + `/api/kernel-protocol/approvals`）：
   - 请求字段：`requestId`、`taskId`、`toolName`、`fingerprint`（`sha256(canonical({name,args}))` 前 32 hex，与既有 approval-request-store 同算法）、`capability/riskTier/sideEffect`、`argsPreview`（脱敏有界字符串，不存结构化原始 args）、`status`、`expiresAt/decidedAt/decidedBy/decisionReason/consumedAt`；
   - 同 `taskId+fingerprint+guardKey` 的 pending 请求幂等复用；
   - 状态机：`pending → approved | denied | expired | cancelled`；仅 pending 可决定；过期惰性 sweep→`expired`；取消→`cancelled`；
   - **持久化**：写穿既有 SQLite `approval_persistence` 表（`kind=protocol_approval`，`task_id/request_id/value_json`），跨 petri-server 重启 `loadAll` 恢复；不新增 migration；
   - **指纹/防篡改/一次性消费**：执行前按实际 `toolName+args` 重算指纹并要求等于批准时的 original/effective 指纹；批准后 `consumeApproved` 原子写入 `consumedAt`，重复消费返回 `approval_already_used`；不提供 `updatedInput`（编辑参数 400 `approval_updated_input_not_allowed`）；
   - 宿主结果/错误（结构化）：`approval_denied` / `approval_timeout` / `approval_cancelled` / `approval_fingerprint_mismatch` / `approval_already_used` / `approval_unavailable` / `policy_denied`；成功后结果 `data.approval={requestId,status,fingerprint,scope,capability,riskTier}` 便于审计。
4. **宿主回调执行顺序**（`host-tools.js`）：
   - `tool_call` → 能力复核 → 幂等缓存（命中直接复用，不重复审批/执行）→ host-policy（deny/approval/allow）→ 需要审批：`approval.requestAndWait(..., {signal})` → approved 且指纹匹配并一次性消费 → `executeToolCall`（只读 `accessMode=read`；`workspace_write` 经批准后 `accessMode=workspace-write`，`approvedFingerprints`/`dynamicGuardAcks` 仅绑定本次指纹与 `tool:workspace_write`）→ 归一化 tool-result 回传；
   - 取消/超时：客户端/路由 `AbortSignal` 传播到审批等待与宿主执行；审批 TTL 到期返回 `approval_timeout` 并持久化 `expired`；请求取消持久化 `cancelled`；重复/重放由幂等缓存 + 一次性消费挡住。
5. **本地审批 HTTP 面**（仅 petri-server 本地回环/既有 Host+本地身份边界）：
   - `GET /api/kernel-protocol/approvals?status=pending|all&taskId=&limit=` → 列表（脱敏预览，不含原始参数正文）
   - `GET /api/kernel-protocol/approvals/:requestId` → 单条
   - `POST /api/kernel-protocol/approvals/:requestId/decide` → `{decision:'approve'|'deny', reason?}`；`updatedInput` 被拒 400；不存在 404；过期/已决定 409。
   - `POST /api/kernel-protocol/tasks` JSON/SSE 两种模式均支持本地请求断开 → `AbortController.abort()` 传播取消（本轮补齐 JSON 模式）。

## 2. 配置（env，均不含真实 secret）

```bash
# 继承 PETRI-SERVER-CLOUD-CUTOVER 的 KERNEL_PROTOCOL_* 配置（TLS/SNI/CA_FILE/TOKEN）
PETRI_KERNEL_PROTOCOL_TOOL_POLICY=approval          # approval(默认) | deny（关闭所有写/执行工具）
PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS=45000     # 审批 TTL/等待超时（默认 45s，需小于云端 tool timeout 60s；测试可调小）
```
- 修改 env 后重启 petri-server 生效；审批状态/历史存于同一 petri-server SQLite DB（`PETRI_DB_PATH`），重启不丢。
- 云端 server 的 `KERNEL_PROTOCOL_*` env 无新增；工具目录随 release `f0fab04eb` 更新。

## 3. 云端 server 更新与回滚

- 备份：`/root/backup-petri-policy-20261215-155624/`（`release-before.txt`=`/opt/petri/releases/b783a4ea5`、`state-backup.txt`=`/var/lib/petri-kernel-protocol/backups/state-20261215T075624Z.json`）；state 备份权限 `600`。
- 发布：`git archive f0fab04eb` 最小运行集 → `/opt/petri/releases/f0fab04eb` → `node --check` → symlink `/opt/petri/current` → `systemctl restart petri-kernel-protocol`；`/healthz` ok、`active/enabled`、6 容器正常；未改 nginx/env/证书/白名单/安全组。
- 回滚：`ln -sfn /opt/petri/releases/b783a4ea5 /opt/petri/current && systemctl restart petri-kernel-protocol`（旧 release 保留；state schema 未变；如需回滚 state，将 `state-20261215T075624Z.json` 复制回 `/var/lib/petri-kernel-protocol/state.json` 保持 `600 petri:petri` 后重启）。

## 4. 验收结果（证据见 `acceptance/petri-server-kernel-tools-policy-2026-12-15/`）

- **审批通过（真实 petri-server + DeepSeek + 云端 TLS）**：`workspace_write` 产生 pending 请求（`requestId=apr_...`、fingerprint 32-hex、capability write / R2 / workspace-write），`POST /decide {decision:'approve'}` 后工具执行写盘 `approval-approved.txt` 内容 `approved-content\n`，tool_result `ok=true`、`data.approval.requestId` 匹配、`consumedAt>0`，任务 `completed/OK`，事件 seq 连续；`updatedInput` 尝试返回 400 `approval_updated_input_not_allowed`。
- **审批拒绝**：`/decide deny` → `approval_denied`，`approval-denied.txt` 未创建；审批记录 `denied` + reason。
- **权限拒绝**：`workspace_write` 仅 `permissions:['read']` → `tool_denied {reason:'missing_permission:write'}`，`tool_call` 0 次，无审批请求，未写盘。
- **审批取消**：本地请求 abort 中断 JSON 任务 → 审批记录 `cancelled`（`approval_cancelled`），`approval-cancelled.txt` 未创建。
- **审批超时**：独立实例 `PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS=1200`，未决定 → `tool_result.ok=false / error=approval_timeout`，审批 `expired`，未写盘；任务完成。
- **重启恢复**：pending 任务在决定前重启 petri-server → 新进程 `GET /approvals?status=pending` 仍可列出同一 requestId 并成功 `deny`；再次重启后 `GET /approvals?status=all` 仍能看到已批准（含 `consumedAt`）与已拒绝（reason）记录；已批准写文件仍在。说明：原 in-flight 协议任务的 SSE 连接随进程重启断开，不自动续跑（限制见 §5）。
- **本地回归**：`node --test test/kernel-protocol-host-tools.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-loopback.test.mjs` exit 0（16/16）：host-policy allow/approval/deny/R3、approval 服务指纹/去重/决定/重启实例恢复/超时/取消/防篡改/一次性消费、workspace_write 审批通过/幂等缓存/拒绝/超时/取消/策略关闭/审批不可用、审批 HTTP 路由、只读工具回归、协议回环。
- **泄漏审计**：petri-server 日志/响应/证据无 cloud/local token、无 CA PEM；CA 文件在仓库外临时路径并清理；云端快照 release `f0fab04eb`、`active/enabled`、6 容器。
- 门禁：新文件 ESLint 0；`gate:kernel-boundaries`/`gate:code-size` PASS；`docs:check` 提交树 PASS；`closeout` 29/29。

## 5. 限制与未解决项

1. **在途任务跨重启不续跑**：审批请求/决策/消费状态持久化并可跨重启查询/决定；但 petri-server 进程重启会断开原协议任务的 SSE/host callback 连接，原任务不会自动恢复（云端按自身 tool timeout 收尾）；需要自动续跑须后续做任务/连接恢复能力。
2. **只开放 workspace_write**：`workspace_replace`、`workspace_exec`、`workspace_exec_background`、`process_*`、`resident_*` 等仍未进入目录（云端拒绝）；执行类/危险命令默认关闭，后续逐项开放需补命令风险/权限设计与测试。
3. **审批编辑参数不支持**：协议模式拒绝 `updatedInput`（400），批准严格绑定原参数指纹；如需参数编辑需接入既有 `approval-input-revalidation` 并保证指纹/一次性语义。
4. **审批 TTL 与云端 tool timeout 关系**：默认 45s，需小于云端 `KERNEL_PROTOCOL_TOOL_TIMEOUT_MS=60000`；调大审批 TTL 需同步评估/调整云端 tool timeout 与代理超时；超时返回 `approval_timeout`。
5. **审批等待/通道范围**：审批服务与 petri-server 共用 SQLite；单实例假设不变（多实例需共享 DB/队列并做锁/通知）；本地审批面为 HTTP 列表/决定（无专用 UI 弹窗/SSE 推送；可由前端轮询/扩展）；`PETRI_KERNEL_PROTOCOL_TOOL_POLICY=deny` 关闭所有写/执行。
6. **幂等边界**：宿主幂等缓存仍为进程内（TTL 10min/256 项）；审批状态/`consumedAt` 持久化可阻止已消费审批重复使用；跨重启同 taskId/callId 重放不会命中旧工具结果缓存（需重新审批），但不会重复使用已消费审批。
7. **既有云端边界不变**：内部 CA/SNI 无公网 DNS/公共 CA、静态单 Bearer token、单实例/在途崩溃恢复未实现、CA 文件需仓库外分发；工具目录静态内置于 release，变更需按部署/回滚流程发布。
8. **并发 WIP**：`docs/README.md`、registry/readings 工作树并发 WIP 与未跟踪文件未触碰、未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
