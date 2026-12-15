# HA-1 主备 + 独占状态卷（2026-12-15）

- **工作包**：`HA-1-ACTIVE-PASSIVE-HA-2026-12-15`
- **输入**：用户发令「按 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` §P3 HA-1 原文与验收执行，落实主备路线」+ Q8 拍板（主备 + 独占状态卷，不引入 Postgres/Redis；云上资源 quote_first，先出方案与成本估算再逐项发令；本轮不得新增/变更阿里云资源、不得动现有生产部署）。SEC-1 仍 hold；PROTO-2 wait_feedback。Q9 未触发 PROTO-2。
- **状态**：`completed`（代码 `1374af4dd` + 本收口提交；`DONE-VERIFIED`）
- **冻结边界**：不改 protocol v1 冻结 schema（SHA-256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483`）；不改 host-sdk 1.x freeze exports；0 新依赖；不发布/不建独立仓/不操作阿里云；不启动 SEC-1/PROTO-2 等其他包；并发 notes WIP 不提交。

## 1. 范围与交付

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| HA 状态卷协调模块 | `scripts/kernel-protocol-ha.mjs` | 主备 + 独占状态卷：单写者租约/续租/release、epoch/fencing token、`state.json` 状态抽象（保留 `schemaVersion/data/events`，追加可选 `ha` 元数据）、工具调用/幂等台账、审批一次性消费台账（同卷 `approvals.json`）、文件锁（`.ha-volume-lock`，陈旧锁清理）、fencing 错误码（`lease_held`/`fenced_out`/`state_volume_locked`） |
| protocol server 接入 | `scripts/kernel-protocol-loopback-server.mjs` | 可选 `--ha-volume-dir` / `--ha-role primary\|standby` / `--ha-lease-ttl-ms`（默认 15000）/ `--ha-promote-poll-ms`（默认 100）/ `--ha-instance-id`；未传 `--ha-volume-dir` 保持原单实例行为零变化；HA 模式声明 `ha_active_passive` feature（不改 protocol v1 schema）；standby 对 `/protocol/v1/{rpc,events,tool-result}` 返回 503 `not_leader`，fenced 返回 503 `fenced_out`；`/healthz` 输出 `ha` 角色/lease/fencing（standby 503 `status=standby`，active 200）；promotion 重载状态卷并恢复 |
| 工具回调/幂等台账 | 同上 | `callHostTool` 把 `callId/taskId/idempotencyKey/tool/status/createdAt/expiresAt/resolvedAt/resultOk/failureCode`（不含参数/输出/token）写入 `ha.toolCalls`；tool-result 先校验 taskId/idempotencyKey；切换后重复回调返回 200 `duplicate:true`（interrupted 记录附 `interrupted:true`）且不新增事件、不重发 `tool_call`；旧主写请求被 fencing 拒绝 |
| 切换/恢复行为 | 同上 | 新主 promotion 重载 `state.json` 与事件日志；对 running 任务：若末条事件已是终态则只对账任务记录，否则追加 `task_failed`（`phase=ha_failover`、`error.code=failover_interrupted`）并标记 pending toolCall 为 interrupted；事件 seq 连续、SSE `after` 游标重放保留；健康/启动日志含 `ha` 信息 |
| 审批跨实例原语 | `scripts/kernel-protocol-ha.mjs` | `approvalCreate/approvalDecide/approvalConsume`：审批状态/fingerprint/过期/一次性消费写入同卷 `approvals.json`，受同一 lease/fencing 保护；重复消费返回 `approval_already_used`；旧主消费 `fenced_out`；不存原始参数/预览 |
| REL-1 演练 staging | `scripts/host-sdk-release-drill.mjs` | 本地 release drill 同步复制 `kernel-protocol-ha.mjs` |
| HK-01 测试 | `test/ha-1-active-passive.test.mjs` | 4 tests：租约/fencing/状态抽象/审批一次消费；主备 SIGKILL 切换 + SSE 游标重放 + standby 拒写；在途工具回调/幂等跨实例（不重复执行工具、running 有 failover 终态）；回滚单实例 |
| 治理回写 | plan/registry/README/readings/impact-map/roadmap/handoff/audit | `ha-1-active-passive` impact 规则；本计划文档 + evidence |

## 2. 架构语义（本地/仓库实现）

- **状态卷目录**：`state.json`（现有协议状态+事件，附加 `ha.{revision,epoch,fencingToken,updatedAt,updatedBy,toolCalls[]}`）、`lease.json`（`ownerId/epoch/fencingToken/acquiredAt/renewedAt/expiresAt`）、`approvals.json`（审批台账，独立于 state 写入避免互相覆盖）、`.ha-volume-lock`（短临界区目录锁，陈旧锁 5s 清理）。文件 0600、卷目录 0750；每写入 `atomicWriteJson`（同目录 tmp+rename）。
- **单写者租约/隔离**：active 以独占锁读取 lease，空闲/过期才可获取；获取时 epoch 与 fencing token 在 `max(旧 lease epoch, state.ha.epoch)+1` 递增；active 每 `ttl/3` 续租；每次 `persistState` / `approval*` / `renewLease` 前校验 lease 文件 owner/epoch/fencingToken 与未过期；旧主（lease 被新的 epoch 覆盖或过期）所有写入/续租/审批消费返回 `fenced_out`，不会覆盖新主状态；standby 只读并轮询接管。
- **任务/事件游标协调**：事件日志与任务状态同 `state.json` 原子写；SSE `after`/`Last-Event-ID` 持久化游标在切换后重放一致；promotion 时先重载最新状态卷再服务。
- **在途工具回调/幂等/审批**：见上表；切换时在途 task 按 failover 终态收敛，不重放工具调用；重复回调幂等接受；审批台账 once-only 消费并校验 fingerprint。宿主侧既有 SQLite `approval_persistence` 不改；本包验证的是状态卷上的跨实例审批消费原语。
- **单实例降级**：不传 `--ha-volume-dir` 走原 `persist()` 路径、单文件 `state.json`、无 lease/HA feature；HA 写入的 `state.json` 可被单实例模式读取（忽略 `ha` 字段，任务/事件保留；单实例写回时不保留 `ha` 台账）。回滚步骤：停 HA 进程 → 保留最新 `state.json`（可忽略/移除 `lease.json`）→ 以单实例参数启动 → 校验任务/事件/新任务。

## 3. 验收结果（2026-12-15）

- **HK-01**：`test/ha-1-active-passive.test.mjs` **4/4 PASS**（状态卷租约/fencing/状态抽象/审批跨实例一次消费；SIGKILL 主备切换 + SSE 游标重放 + standby 拒写；在途工具回调/幂等跨实例不重复执行；回滚单实例）。
- **定向回归**：HA + `kernel-protocol-loopback/cutover/host-tools` + `orch-1/orch-2` + `host-sdk-release-drill` + `host-sdk-eval` 共 34/34 PASS。
- **closeout（代码阶段）**：`closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=109 / nodeTests=61：node **415 tests（414 pass / 0 fail / 1 skip）** + 前端 1 文件 7/7；post-h9 11 文件/187 项 PASS；boundary kernel 77 / adapters 41 / host 35 0 违规；lint ledger 181 实际 / 98 文件 116 条、warnings 2371 未涨；knip 351；code-size 73 文件/70824 行；tracked-consistency 5270；checkjs 131/131；asset-weight 49.98MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红。
- **约束核对**：protocol v1 schema SHA `ffcb842c…e483` 不变；host-sdk 1.x freeze exports 不变；0 新依赖；未操作阿里云/未创建或变更云资源/未启动 SEC-1 或 PROTO-2；并发 notes WIP 未提交。
- **证据**：`acceptance/ha-1-active-passive-2026-12-15/`（`HA-1-EVIDENCE.md`/`.json`）。

## 4. 容量与成本评估（quote_first，估算非报价）

- **容量**：当前 protocol server 验收快照 RSS ≈20MiB，state 为单 JSON 文件（任务/事件内嵌；`KERNEL_PROTOCOL_EVENT_RETENTION_DAYS` 默认 30 仅剪枝终态事件，`state.tasks` 随任务增长）；20–40GiB 独占状态卷对当前轻负载充足；需监控 `state.json` 大小、备份份数（保留 7 份）与磁盘余量。切换只读重载 state/events；未做压测/长稳，容量为分析估计。无 Postgres/Redis/外部服务。
- **成本估算（人民币，量级，需阿里云控制台按账号/地域实时询价）**：

| 资源 | 建议配置（方案） | 估算/月 | 说明 |
| --- | --- | --- | --- |
| 备用 ECS | 同地域/同 VPC，2 vCPU / 2 GiB，Ubuntu 24.04，系统盘 20–40GiB | ¥60–150 | 仅作备机，不承载公网业务前不产生公网流量 |
| 独占 ESSD 状态盘 | 20–40 GiB PL1（挂载到 active 单实例） | ¥10–30 | 存 `state.json`/`lease.json`/`approvals.json`；禁止 NFS 多副本共享 |
| 状态盘快照/备份 | 定期快照，保留 7 份 | ¥5–20 | 复用既有备份策略思路；恢复演练待授权 |
| 公网入口切换资源 | 现有公网 IP 若为 EIP 则迁移绑定；否则新增 EIP 或 ALB/SLB（另询价） | ¥0–100 | 需先核实现有 `47.110.228.168` 是否 EIP（本轮未探测）；不新增域名/DNS（SEC-1 hold） |
| 合计 | — | **约 ¥75–300/月（约 ¥900–3,600/年）** | 不含公网流量/一次性费用；以 owner 询价为准；本轮 0 支出 |

## 5. 云上资源待授权清单（本轮仅文档/方案，不动云上）

每项均需 owner 逐项发令后才执行；当前均未授权、未创建、未变更：

1. **备用 ECS**：地域/可用区、规格（建议 2 vCPU/2 GiB 或与现机同等轻量）、Ubuntu 24.04、系统盘（20–40GiB）、安全组（仅必要内网/管理入口；不公网暴露 47890）。
2. **独占 ESSD 数据盘**：容量/性能级别（建议 20–40GiB PL1）、挂载点（状态卷路径）、快照策略、是否复用现有备份 timer。
3. **公网入口切换方式**：先核实 `47.110.228.168` 是否 EIP；若 EIP 授权解绑/绑定到备机；若否，授权新增 EIP 或 ALB/SLB（另询价）或接受人工改入口（有停机窗口）；不新增域名/DNS。
4. **备机 nginx 与证书配置同步**：复制现有 443 独立 SNI 虚拟主机/内部 CA leaf/来源白名单到备机（仅备机配置，SEC-1 hold 不改现有生产入口）；token/模型 key 通过安全通道注入 env，不入状态/日志。
5. **Node 24 运行时与发布同步**：最小运行集增加 `scripts/kernel-protocol-ha.mjs`；按现有 release symlink/systemd 方式同步；不新增系统依赖。
6. **监控与告警**：复用现有监控/日志轮转，补 `ha.role/lease`、备份/快照、磁盘与 `state.json` 增长告警；不新增 SaaS 治理依赖。
7. **云 API / 运维权限**：状态盘 detach/attach、EIP/入口切换、备机资源创建/变更的操作授权与维护窗口；用于切换/恢复演练与回滚。
8. **备份/快照恢复演练**与回滚到单实例的窗口授权。

## 6. 云上部署切换方案（待 owner 逐项发令；本轮未执行）

- **阶段 0（quote/授权）**：按 §5 清单询价并由 owner 逐项拍板；核实公网 IP 类型/入口方式；本轮只落文档。
- **阶段 1（准备备机，不改生产）**：创建备机 ECS/独占状态盘（或先仅备机与本地卷）；安装 Node 24；同步 release（含 `kernel-protocol-ha.mjs`/core/shared-backend）与 env（安全注入）；部署复制的 nginx 配置（内部 CA/SNI/白名单）与 systemd；备机不接生产流量。
- **阶段 2（初次接管/维护窗口）**：通知客户端暂停提交并等待在途任务终态（当前无 drain API，靠维护窗口）；备份/快照状态盘；停止主实例服务；确保状态盘仅挂到 active（跨机时 detach/attach）；在 active 上以 `--ha-volume-dir <状态卷路径> --ha-role primary` 启动；验证 `/healthz`、`export_state`、SSE 重放、鉴权、新任务；切换入口（EIP/ALB/SLB/人工）并观察；原主机转为冷备或保留回滚路径。
- **阶段 3（故障切换/恢复演练，授权后）**：模拟 active 故障（停止/失联）→ 确认 lease 过期/旧主 fencing → 状态盘 attach 到备机 → 以 primary 启动 → 校验任务/事件/游标回放/新任务；重复旧回调验证幂等；记录证据。说明：独占块盘不能被两台主机同时挂载；仓库实现与本地故障注入覆盖同卷双进程自动接管与 fencing；跨主机切换依赖云盘 detach/attach 编排（由授权运维/脚本执行），并在旧主恢复时由 fencing 阻止覆盖。
- **阶段 4（回滚到单实例）**：停止 HA active/standby → 保留最新 `state.json`（并清理/忽略 `lease.json`）→ 切回单实例启动参数（无 `--ha-volume-dir`）→ 验证任务/事件保留与新任务 → 切回原入口/回滚快照。任何云上步骤需 owner 逐项发令。

## 7. 限制与未完成项

- 仅完成仓库/本地主备实现、故障注入与方案文档；**未操作阿里云、未创建/变更任何云资源、未部署生产备机**（Q8 quote_first）。
- 跨主机独占块盘无法同时挂载两台主机：本地测试用共享目录模拟状态卷与双进程接管；云上跨主机 failover 需额外授权 detach/attach/EIP 入口切换编排（已列清单）。
- 不是活动-活动/多副本；不建议共享 NFS；Postgres/Redis 未引入（Q8 拍板）。
- 在途任务不做热迁移：切换时 running 任务收敛为 `task_failed/failover_interrupted`；已完成的工具调用幂等台账与 interrupted 回调幂等收敛不重放；新主不恢复旧任务执行循环。
- 审批跨实例一致性通过状态卷 `approvals.json` 台账原语与测试覆盖；Petri 宿主现有 SQLite `approval_persistence` 未改；宿主侧接入共享卷需后续主机级部署配套。
- 未做容量压测/长稳与跨机实网演练；成本为估算，需 owner 阿里云控制台 quote_first 后再逐项授权。
- SEC-1 仍 hold（保持内部 CA，不做云上变更）；PROTO-2 wait_feedback（不启动），Q9 未触发。

- **最终 closeout**：收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=116 / nodeTests=61：node **415 tests（414 pass / 0 fail / 1 skip）** + 前端 1 文件 7/7；post-h9 11 文件/187 项 PASS；boundary 77/41/35 0 违规；lint ledger 181/116 warnings 2371；knip 351；code-size 73/70824；tracked-consistency 5270；checkjs 131/131；asset-weight 49.99MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红。

G0 永久 maintained · G1 进行中（六序按令推进）。
