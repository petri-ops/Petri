# OBS-1 验收证据（2026-12-15）

- 工作包：`OBS-1-OBSERVABILITY-AUDIT-FOUNDATION-2026-12-15`
- 依据：用户发令「开工 P0 首包 OBS-1（可观测与审计基座）」；定义与验收见 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` §P0 OBS-1（Q1–Q11 相关未决点按文档默认，无阻塞拍板项）
- 代码提交：`9973fa964`；收口提交：本次收口 commit
- 性质：仅 OBS-1；未启动 EVAL-1 / REL-1 等后续包；0 新依赖；不改 protocol v1 冻结 schema；不发布/不建独立仓/不操作阿里云；并发 notes WIP 未提交

## 1. 交付范围

- `core/packages/std/observability.js`：schema v1 共享观测基座（traceId=`trace_<taskId>`、JSONL 日志、metrics 快照、latency 统计、usage/cost 归一、告警阈值、脱敏、健康摘要、任务级关联 `tasks.recent`、0600 文件写入）。
- Protocol loopback server：任务起止/状态/耗时/usage、`tool_call` 结果/超时/失败码、SSE 连接/断线（客户端提前关闭）/重连（`after>0`）、`/healthz` 附 `observability` 摘要；env 可选 `KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE` / `KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE`。
- 第二宿主 Web Host：`host-observability.js` 适配（仅 std + 宿主公共入口；不读 env）；任务/工具（包装 dispatcher）/审批事件日志指标；`/api/health` 附摘要；`observability` 选项/返回对象与 CLI `--observability-log-file/--observability-metrics-file`。
- Petri 宿主：`kernel-protocol/service.js` 任务起止/usage（终态事件 usage）/reconnect；`host-tools.js` 工具回调耗时/失败码与审批 `context.callId` 透传；`approval.js` 请求/决定/过期/取消结果事件（approvalId/toolCallId/traceId）；env 可选 `PETRI_KERNEL_PROTOCOL_OBSERVABILITY_{LOG,METRICS}_FILE` 或注入 `observability`。
- Kernel：`task-runner.js` 的 `task_completed` 事件 payload 追加可选 `usage`（protocol v1 schema 未改；事件 data 开放对象）；既有 `host-runtime.audit` / `localEvents` / `approval_persistence` 语义完全保留，观测信号不建第二审计真相。
- HK-01 测试 `test/obs-1-observability.test.mjs`（4 tests：单元/回环真实路径/第二宿主真实路径/Petri 真实路径）；H4 契约适配第二宿主新增 std helper require 白名单。

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **4/4 PASS** | 单元 schema/脱敏/usage/阈值；回环/第二宿主/Petri 真实路径按 taskId 关联日志与指标；token/model key 负测不泄漏 |
| 定向回归 | **66/66 PASS** | obs-1 + kernel-protocol-loopback/host-tools/cutover + host-sdk-h1..h5 + agent-kernel-sdk-s1/s2 + kernel-boundary-gates + closeout-cleanup |
| 边界门禁 | **PASS** | kernel 75 / adapters 41 / host 35 文件，0 违规（host 新增 `host-observability.js` 示例适配；公共 exports/冻结记录不变） |
| 静态门 | **PASS** | `quality:types`；`quality:lint:ledger`（实际 181 / 台账 98 文件 116 条逐条相等，warnings 2371 未涨）；`quality:knip:check`（351 键无新增）；`gate:code-size`（73 文件 70766 行）；`gate:tracked-consistency`（5165 引用）；`gate:console`（304 未增）；`gate:silent-catch`（303 未增） |
| closeout | **PASS（exit 0，29/29）** | 代码+文档 staging 完整跑：`test:changed` changed=120 / nodeTests=81（675 tests：674 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；收口文档定稿后最终跑：changed=117 / nodeTests=62（422 tests：421 pass / 0 fail / 1 skip）+ 前端 7/7；post-h9 contracts 11 文件 187 项 PASS；`gate:arch-cycles`/`quality:arch` PASS；report-only `quality:perf`/`quality:ear` 既有红；日志 `CLOSEOUT-CODE-STAGE.log.gz` / `CLOSEOUT-FINAL.log.gz` |
| 文档治理 | **PASS** | `docs:check` 工作树 708 registered（含并发 notes WIP）；clean 提交树 707/689 PASS；registry/README/readings/impact-map 同步 |
| 兼容/边界 | **PASS** | protocol v1 schema/freeze sha 未改；`@petri/host-*` 1.0 freeze exports 未改；0 新依赖；仅 OBS-1；并发 notes WIP 未提交 |

## 3. 遗留与限制

- 观测日志/指标文件无自动轮转/保留期（后续 REL-1/部署运维处理）；未接外部 APM/告警通道（仅文件 + `/healthz`/`/api/health` 健康摘要）；阈值默认为初始基线，后续由 EVAL-1 校准。
- `task_completed` 事件仅追加可选 `usage`；其余终态（失败/取消）的 usage 若内核未产出则宿主侧按缺失处理；协议 v1 schema 未改。
- 未启动 EVAL-1 / REL-1 / TOOL-* / ORCH-* 等后续工作包；未发布/未操作阿里云。

G0 永久 maintained · G1 进行中（六序按令推进）。
