# OBS-1 可观测与审计基座（2026-12-15）

- **工作包**：`OBS-1-OBSERVABILITY-AUDIT-FOUNDATION-2026-12-15`
- **输入**：用户发令「开工 P0 首包 OBS-1（可观测与审计基座）」；定义与验收见 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` §P0 OBS-1（按文档默认执行，Q1–Q11 相关未决点取默认；无阻塞拍板项）。
- **状态**：`completed`（代码 `9973fa964` + 本收口提交；`DONE-VERIFIED`）
- **范围**：统一 `traceId/taskId/toolCallId/approvalId` 的结构化日志与可机读指标（schema v1）——共享纯模块 `core/packages/std/observability.js`；接入 protocol server（loopback server）、第二宿主 Web Host、Petri 宿主（kernel-protocol service / host-tools / approval 适配）；记录任务耗时/状态/步数/usage（token/费用估算）、工具耗时/失败码、审批结果、SSE 连接/断线/重连；告警阈值与健康摘要；脱敏（token/key 不落盘/不输出）。
- **非目标**：不启动 EVAL-1 / REL-1 等后续工作包；不改 protocol v1 冻结 schema；不新增依赖（默认答案=不加）；不做发布/独立仓/阿里云变更；不改 `host-runtime.audit` / `localEvents` / `approval_persistence` 的审计真相语义；不改前端 UI；并发 notes WIP 不提交。

## 1. 设计口径（默认值，零拍板阻塞）

- **统一标识**：`traceId = trace_<taskId>`（`traceIdForTask`）；日志/指标顶层字段 `traceId/taskId/toolCallId/approvalId`；任务/工具/审批/SSE 事件均带所属 `taskId` 与 `traceId`；审批适配透传 `context.callId` 作为 `toolCallId`。
- **事件（JSONL）**：`task_started` / `task_finished` / `tool_started` / `tool_finished` / `approval_requested` / `approval_resolved` / `sse_connected` / `sse_disconnected` / `sse_reconnected`；每条含 `schemaVersion:1, ts, level, event, service`；`task_finished` 带 `status/durationMs/steps/usage`；`tool_finished` 带 `ok/errorCode/durationMs`；`approval_resolved` 带 `status/reason/durationMs`。
- **指标快照（JSON，原子写）**：`schemaVersion/service/generatedAt/uptimeMs/thresholds/counts/latencyMs/usage/tasks.recent/writeErrors/healthy/alerts`；`counts` 分 tasks/tools（含 `byErrorCode`）/approvals/sse；`latencyMs` 分 task/tool/approval（count/avgMs/p95Ms/maxMs，样本上限 2000）；`usage` 汇总 input/output/totalTokens/costCNY/callsWithUsage；`tasks.recent` 每任务保留 `traceId/status/startedAt/finishedAt/durationMs/steps/usage/sse/toolCalls/approvals`（每任务 spans 上限 50，任务保留上限 200），保证按 `taskId` 关联。
- **成本口径**：`normalizeUsage` 兼容 `inputTokens/outputTokens/totalTokens/costCNY` 及 `input/output/total/cost` 形状，缺失/负值归零，`totalTokens` 缺省按 input+output 计算；仅 `usage` 出现时计入 `callsWithUsage`。
- **告警默认阈值**（`DEFAULT_OBSERVABILITY_THRESHOLDS`，均可通过 options 覆盖）：`minSamples:5`、`taskFailureRatePct:10`、`toolFailureRatePct:25`、`sseReconnectRatePct:25`、`taskP95Ms:30000`、`maxInflightTasks:50`；`healthy = alerts.length === 0`；健康摘要不改变原有 HTTP 健康判定（loopback `/healthz` 200/503 仍由 stateFile 可用性决定，附带 `observability` 摘要；Web Host `/api/health` 附带 `observability` 摘要）。
- **脱敏**：`sanitizeText` 替换已配置 secrets（最长优先）、`Bearer ...`、`sk-...`、`token=.../api_key=...`；`redactValue` 递归（深度 6、循环保护、敏感键 `authorization/secret/password/passwd/credential/cookie/session/apiKey/token` 整体替换 `[REDACTED]`，不误伤 `inputTokens/outputTokens/totalTokens`）；日志/指标/健康摘要均经过脱敏；不记录任务 goal/参数原文。
- **配置（不引入新依赖）**：loopback server：`KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE`、`KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE`（可选，0600）；Petri 宿主：`PETRI_KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE`、`PETRI_KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE`（可选，0600；或注入 `observability`）；第二宿主：`createWebHost({ observability: { logFile, metricsFile, thresholds, maxTrackedTasks } })` 与 CLI `--observability-log-file/--observability-metrics-file`；不读额外 `PETRI_*` env（host-sdk 边界保持）。
- **兼容性**：`@petri/host-*` 公共 exports / 冻结记录不变；protocol v1 schema 不变；仅在 kernel `task_completed` 事件 payload 追加可选 `usage`（事件 data 开放对象，宿主侧可读 token/费用）；`host-runtime.audit` / `localEvents` 语义不变（本模块只产出运行观测信号，不建第二审计真相）。

## 2. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 共享可观测模块 | `core/packages/std/observability.js` | schema v1、trace、脱敏、usage 归一、指标/延迟统计、告警、JSONL/原子 metrics 写入、`healthSummary/getTaskMetrics` |
| Protocol server 接入 | `scripts/kernel-protocol-loopback-server.mjs` | 任务/工具/SSE 生命周期日志与指标；`tool_call` 超时/结果/失败码；SSE 断线（客户端提前关闭）/重连（`after>0`）；`/healthz` 附 `observability` 摘要 |
| 第二宿主接入 | `core/packages/host-sdk/examples/web-host/{server,host-observability}.js` | 任务/工具（包装 dispatcher）/审批事件（`approval_requested/resolved`）观测；`/api/health` 附摘要；`observability` 选项与返回对象；SSE reconnectAttempts 记录 |
| Petri 宿主接入 | `core/petri-server/kernel-protocol/{service,host-tools,approval}.js` | service 任务起止/usage/reconnect；host-tools 回调耗时/失败码与审批 `context.callId` 透传；approval 请求/决定/过期/取消结果事件 |
| Kernel 事件可选字段 | `core/packages/kernel/runtime/task-runner.js` | `task_completed` payload 追加可选 `usage`（供宿主侧成本统计） |
| HK-01 测试 | `test/obs-1-observability.test.mjs` | 单元 schema/脱敏/阈值 + 回环真实路径 + 第二宿主真实路径 + Petri 宿主真实路径（4 tests） |
| H4 契约适配 | `test/host-sdk-h4.test.mjs` | 第二宿主允许新增 `../../../std/observability.js` 公共 std require（仍禁 Petri 项目代码/DB/PETRI_* env） |
| 证据 | `acceptance/obs-1-observability-audit-foundation-2026-12-15/` | 验收结果与 closeout 记录 |

## 3. 验收

- HK-01 `node --test test/obs-1-observability.test.mjs` 4/4；回环/第二宿主/Petri 真实路径均能按 `taskId` 关联日志与指标（含工具/审批/重连/usage），负测 token/model key 不泄漏。
- 定向回归：`kernel-protocol-loopback` / `kernel-protocol-host-tools` / `kernel-protocol-cutover`、`host-sdk-h1..h5`、`agent-kernel-sdk-s1/s2`、`kernel-boundary-gates` 等全绿。
- 边界/静态门：`gate:kernel-boundaries` 0 违规；`quality:types`、`quality:lint:ledger`、`quality:knip:check`（基线无新增）、`gate:code-size`、`gate:tracked-consistency`、`docs:check` PASS；`closeout` 全绿（如实标注 skipped/report-only）。
- 治理回写：plan/roadmap/handoff/audit、DOC-REGISTRY/README/readings、impact-map、证据；代码与收口 commit 分离；并发 notes WIP 不提交。

**验收结果（2026-12-15）**：HK-01 `test/obs-1-observability.test.mjs` **4/4**；定向回归 66/66（13 文件：obs-1、kernel-protocol-loopback/host-tools/cutover、host-sdk-h1..h5、agent-kernel-sdk-s1/s2、kernel-boundary-gates、closeout-cleanup）；边界 kernel 75 / adapters 41 / host 35 0 违规；`quality:types`/`quality:lint:ledger`（181 实际 / 116 条台账、warnings 2371 未涨）/`quality:knip:check`（351）/`gate:code-size`（73 文件/70766 行）/`gate:tracked-consistency`（5165 引用）PASS；`docs:check` 工作树 708 registered（clean 提交树 707/689）PASS；代码+文档 staging 完整 `npm run closeout` **PASS（exit 0，29/29）**：`test:changed` changed=120/nodeTests=81（675 tests：674 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7，post-h9 contracts 11 文件 187 项 PASS，`gate:arch-cycles`/`quality:arch` PASS，`quality:perf`/`quality:ear` 既有 report-only 红。证据 `acceptance/obs-1-observability-audit-foundation-2026-12-15/`。

## 4. 遗留/限制（预期边界）

- 仅运行观测信号；日志/指标文件无自动轮转（由部署/REL-1 后续处理）；阈值默认值为初始基线，后续由 EVAL-1 校准入；未接外部 APM/告警通道（默认仅文件/健康摘要）。
- 未启动 EVAL-1 / REL-1 / TOOL-* / ORCH-* 等后续工作包；未发布/未操作阿里云；protocol v1 冻结 schema 未改。

G0 永久 maintained · G1 进行中（六序按令推进）。
