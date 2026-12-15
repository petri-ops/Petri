# HA-1 验收证据（2026-12-15）

- 工作包：`HA-1-ACTIVE-PASSIVE-HA-2026-12-15`
- 依据：用户发令继续 P3 HA-1 + Q8 拍板（主备 + 独占状态卷，不引入 Postgres/Redis；云上资源 quote_first，本轮不新增/变更阿里云资源、不动现有生产部署）；SEC-1 hold；PROTO-2 wait_feedback。
- 代码提交：`1374af4dd`；收口提交：本次收口 commit
- 性质：仅 HA-1；本地/仓库实现 + 故障注入 + 云上方案/成本估算（未操作云上）；不改 protocol v1 冻结 schema / host-sdk 1.x freeze exports；0 新依赖；不启动 SEC-1/PROTO-2；并发 notes WIP 未提交。

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| HA 状态卷协调 | `scripts/kernel-protocol-ha.mjs` | 单写者租约/续租/release、epoch/fencing、`state.json` 状态抽象（可选 ha 元数据 + toolCalls 台账）、`approvals.json` 一次性审批台账（同 lease/fencing）、文件锁/陈旧锁清理 |
| protocol server HA 接线 | `scripts/kernel-protocol-loopback-server.mjs` | `--ha-volume-dir/--ha-role primary\u007cstandby/--ha-lease-ttl-ms/--ha-promote-poll-ms/--ha-instance-id`；未传保持单实例原路径；standby 503 `not_leader`、fenced 503 `fenced_out`；`/healthz` ha 字段；promotion 重载 + `failover_interrupted` 终态 + interrupted toolCall；tool-result 幂等跨实例；feature `ha_active_passive` |
| REL-1 staging | `scripts/host-sdk-release-drill.mjs` | 复制 `kernel-protocol-ha.mjs` 保持 drill 回归 |
| HK-01 测试 | `test/ha-1-active-passive.test.mjs` | 4/4：状态卷租约/fencing/状态抽象/审批跨实例一次消费；SIGKILL 主备切换 + SSE 游标重放 + standby 拒写；在途工具回调/幂等跨实例不重复执行；回滚单实例 |
| 方案/成本/授权清单 | `docs/ha-1-active-passive-ha-2026-12-15.md` | 架构语义、容量与成本估算、云上资源待授权清单、部署切换/恢复/回滚 runbook（quote_first，未执行） |
| 治理回写 | plan/registry/README/readings/impact-map/roadmap/handoff/audit | `ha-1-active-passive` impact 规则（550 规则）、计划文档、证据 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **4/4 PASS** | `node --test test/ha-1-active-passive.test.mjs` |
| 状态卷/租约/fencing/审批 | **PASS** | 单写者 lease owner/epoch/fencingToken；旧主写入/续租/审批消费 `fenced_out` 且不覆盖新主状态；审批跨实例首次消费成功、重复 `approval_already_used`、fingerprint 不匹配拒绝；protocol v1 schema SHA `ffcb842c…e483` 不变 |
| 主备故障注入/事件游标 | **PASS** | active/standby 双进程；standby 503 `not_leader`；主实例 SIGKILL → 备实例租约过期接管（epoch/fencing=2）；SSE `after=0/2` 重放与切换前完全一致、seq 连续、任务查询保留、新任务可用 |
| 在途工具回调/幂等 | **PASS** | 已完成 toolCall 回调切换后重复提交 → 200 duplicate 且事件/工具调用数不变；在途 pending toolCall 切换后任务终态 `task_failed/failover_interrupted`、toolCall 记录 interrupted、迟到回调 200 duplicate+interrupted 不新增事件；错 idempotencyKey 409 |
| 单实例回滚 | **PASS** | 停 HA 后不带 `--ha-volume-dir` 启动同 `state.json`：任务/事件保留、无 HA feature、新任务完成 |
| 定向回归 | **PASS** | HA + kernel-protocol-loopback/cutover/host-tools + orch-1/orch-2 + host-sdk-release-drill + host-sdk-eval 共 34/34 PASS |
| closeout（代码阶段） | **PASS（31/31，exit 0）** | `test:changed` changed=109 / nodeTests=61：node 415 tests（414 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；boundary kernel 77 / adapters 41 / host 35 0 违规；lint ledger 181 实际 / 98 文件 116 条、warnings 2371 未涨；knip 351；code-size 73 文件 / 70824 行；tracked-consistency 5270；checkjs 131/131；asset-weight 49.98MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红 |
| closeout（最终） | **PASS（31/31，exit 0）** | `test:changed` changed=116 / nodeTests=61：node 415 tests（414 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；boundary 77/41/35 0 违规；lint ledger 181/116 warnings 2371；knip 351；code-size 73/70824；tracked-consistency 5270；checkjs 131/131；asset-weight 49.99MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红 |
| 云上/边界 | **PASS** | 未操作阿里云/未创建资源/未变更生产；未启动 SEC-1/PROTO-2；并发 notes WIP 未提交 |

## 3. 云上资源待授权与成本估算（quote_first）

- 已写入 `docs/ha-1-active-passive-ha-2026-12-15.md` §4–§6：备 ECS、独占 ESSD 状态盘（20–40GiB PL1）、快照/备份、公网入口切换（核实原 IP 是否 EIP；必要时 EIP/ALB/SLB）、备机 nginx/内部 CA/SNI/白名单同步、Node24/发布同步（含 `kernel-protocol-ha.mjs`）、监控/备份、云 API/运维窗口逐项授权。
- 成本量级估算（非报价，需 owner 阿里云控制台询价）：约 ¥75–300/月（≈¥900–3,600/年），不含流量/一次性费用；不引入 Postgres/Redis/托管数据库；本轮 0 支出。

## 4. 限制与未完成项

- 仅完成仓库/本地主备实现与方案；未进行任何云上资源创建/变更/部署（Q8 quote_first），未做跨主机实网 failover。
- 本地用共享目录模拟独占状态卷（双进程同卷自动接管 + fencing）；云上独占块盘不能同时挂两台主机，跨主机切换需按方案执行状态盘 detach/attach + 入口切换编排（已列待授权清单）。
- 非活动-活动/多副本；不支持共享 NFS stateFile；无 Postgres/Redis。
- 在途任务不热迁移：切换时 running 任务收敛为 `failover_interrupted` 终态；已完成/中断工具回调按幂等台账收敛不重放；新主不恢复旧任务的执行循环。
- 审批跨实例一致性通过状态卷 `approvals.json` 台账原语实现与验证；Petri 宿主既有 SQLite `approval_persistence` 未改（宿主侧接入共享卷需后续部署配套）。
- 未做容量压测/长稳；成本为估算（待询价）；SEC-1 仍 hold（内部 CA）；PROTO-2 wait_feedback（未启动）。

G0 永久 maintained · G1 进行中（六序按令推进）。
