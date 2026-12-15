# ORCH-1 协议化编排接线（protocol server → Task API）（2026-12-15）

- **工作包**：`ORCH-1-PROTOCOL-TASK-ORCHESTRATION-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；OBS-1、EVAL-1、REL-1、TOOL-1、TOOL-2 已收口，现在继续 ORCH-1」+ Q4 拍板。定义与验收见规划 §P1 ORCH-1（依赖 OBS-1、EVAL-1）。
- **Q4 拍板（用户）**：
  - 编排字段：`run_task` 开放 `payload` 中可选嵌套对象 `payload.orchestration`（`mode`/`subtasks`/`maxSubagents`/`maxConcurrency`/`conflictPolicy`/`route` 等，字段直接对应 Task API 形状）；不改 protocol v1 schema。
  - feature 能力名：`task_orchestration`（由 `/capabilities.features` 声明）；未声明却收到编排字段 fail-closed。
  - 默认值与硬上限：沿用 Task API 默认 `maxSubagents=8`、`maxConcurrency=2` 作服务端硬上限（请求只能收紧不能放宽）；`conflictPolicy` 默认 `first`；`maxSteps` 继承且受父约束；子任务权限与父任务取交集。
  - `mode` 缺省：按 `orchestrator-workers`；未提供编排字段保持现有单任务路径完全不变。
- **状态**：`completed`（代码 `e193aeebf` + 本收口提交；`DONE-VERIFIED`）
- **范围**：
  - `core/packages/kernel/sdk/protocol.js`：`run_task` 识别 `payload.orchestration`（feature 未声明 → RPC `capability_missing` fail-closed；非对象 → `invalid_orchestration_spec`），透传 `orchestration` 给服务端 `runTask`；capabilities features 由服务端声明；kernel client `runTask(task, context, { orchestration })` 透传。
  - `core/packages/host-protocol/lib/client.js`：`runTaskStream(task, { orchestration, ... })` 与 `runTask(task, context, { orchestration })` 提交时把编排放 `payload.orchestration`；握手未声明 `task_orchestration` 时在提交前 fail-closed `capability_missing`；无编排字段时请求载荷与行为保持不变；d.ts 增补可选类型。
  - `scripts/kernel-protocol-orchestration.mjs`：Q4 规范化纯模块（默认/mode/conflictPolicy、硬上限夹紧 min(request, 8/2)、`maxSteps` 受父约束、子任务权限交集、非法输入 `invalid_orchestration_spec`）。
  - `scripts/kernel-protocol-loopback-server.mjs`：声明 `task_orchestration` feature；provided orchestration 时走 `kernel.orchestration.createTaskApi().runTask`（5 模式 `chain`/`route`/`parallel`/`orchestrator-workers`/`evaluator-optimizer`）；未提供时保持原 `runAgentTask` 单任务路径零变化；子任务执行使用 per-child 权限策略/工具回调（权限交集生效）与父 taskId 事件流；事件映射复用既有 v1 事件类型（子任务事件带 `subtaskId`/`subtaskTraceId`；不新增协议事件类型；父 `task_started`/终态各一次；失败/取消/超时终态正确；usage 聚合、traceTree/subtasks/conflicts/evidence/orchestration 写入结果与终态事件）；任务记录附 orchestration 摘要。
  - `core/packages/kernel/ports/policy.js`：`assertChildPermission` 支持父 `*` 通配（子任务交集后合法收紧不误报；显式越权仍拒绝）。
  - `scripts/host-sdk-release-drill.mjs`：本地演练 staging 同步复制 `kernel-protocol-orchestration.mjs`（保持 REL-1 演练回归）。
  - `test/orch-1-protocol-orchestration.test.mjs`：HK-01 4 tests（Q4 规范化/能力 fail-closed、5 模式回环 + 旧路径兼容、硬上限/权限交集/工具回调/超时/失败传播/心跳/取消、host-sdk 事件桥消费）。
- **非目标**：不启动 ORCH-2 / PKG-1 / SEC-1 等后续包；不改 protocol v1 冻结 schema（SHA 不变）；不改 host-sdk/host-protocol 公共 exports/freeze；不新增协议事件类型/审批回调扩展（留 PROTO-2）；0 新依赖；不发布/不建独立仓/不操作阿里云；不改 Task API 既有单宿主语义（仅 wildcard parent 断言兼容）；并发 notes WIP 不提交。
- **验收门禁**：
  - HK-01 `test/orch-1-protocol-orchestration.test.mjs` 全绿；覆盖 5 模式契约/回环/心跳/取消/失败传播/超时/能力协商/旧路径兼容/host-sdk 事件桥。
  - 定向回归：`kernel-protocol-loopback/cutover/host-tools`、`host-sdk-h1..h5`、`host-sdk-release-drill`、`host-sdk-eval`、`agent-kernel-sdk-s2/s5`、`obs-1`、`tool-1/tool-2` 等。
  - 边界/静态门：`gate:kernel-boundaries` 0 违规；lint ledger/knip/code-size/tracked-consistency/docs:check/asset-weight PASS；`closeout` 全绿（如实标注 report-only）。
  - protocol v1 schema SHA 与 host-sdk freeze SHA 不变；`eval:host-sdk:gate`、`release:host-sdk:pin` 复跑 PASS。
  - 证据 `acceptance/orch-1-protocol-orchestration-2026-12-15/`；代码与收口 commit 分离；并发 notes WIP 不提交。

## 验收结果（2026-12-15）

- **HK-01**：`test/orch-1-protocol-orchestration.test.mjs` **4/4 PASS**（Q4 规范化/能力 fail-closed；回环 5 模式 + 旧路径兼容；硬上限/权限交集/工具回调/超时/失败传播/心跳/Task API 取消；host-sdk 事件桥消费）。
- **定向回归**：`kernel-protocol-loopback/cutover/host-tools`、`host-sdk-h1..h5`、`host-sdk-release-drill`、`host-sdk-eval`、`agent-kernel-sdk-s2/s5`、`obs-1`、`tool-1/tool-2`、`block511` 等全绿；`eval:host-sdk:gate`、`release:host-sdk:pin` 复跑 PASS；protocol v1 schema SHA `ffcb842c…e483` 与 host-sdk freeze SHA 不变。
- **代码阶段 closeout**：`closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=118 / nodeTests=86：node **695 tests（694 pass / 0 fail / 1 skip）** + 前端 1 文件 7/7；post-h9 contracts 11 文件/187 项 PASS；`gate:arch-cycles`/`quality:arch` PASS；report-only `quality:perf`/`quality:ear` 既有红。
- **边界/静态门**：`gate:kernel-boundaries` kernel 75 / adapters 41 / host 35 0 违规；`quality:lint:ledger`（181 实际 / 116 条台账，warnings 2371 未涨）；`quality:knip:check`（351 键）；`gate:code-size`（73 文件 / 70824 行）；`gate:tracked-consistency`（5234 引用）；`gate:asset-weight` PASS；`docs:check` 工作树 713 registered（clean 提交树 712/694）PASS。
- **证据**：`acceptance/orch-1-protocol-orchestration-2026-12-15/`（证据 md/json；因 asset-weight 50MiB 余量收敛不保留大体积 closeout 日志 gzip，关键统计如实记录于本表与证据 JSON）。

- **最终 closeout**：收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=116 / nodeTests=62：node 419 tests（418 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.94MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红。


## 遗留/限制

- 仅完成 ORCH-1；ORCH-2（swarm）/PKG/SEC/HA/PROTO-2 未启动。
- 编排事件不新增协议事件类型；子任务事件以既有 v1 类型 + `subtaskId`/`subtaskTraceId` 映射，Task API 内部 `subtask_started/subtask_completed/orchestration_completed` 不直接上协议流（完整 `subtasks/traceTree/conflicts/evidence/orchestration` 在结果与终态事件 data 中）。
- 硬上限采用服务端夹紧（`min(requested, 8/2)`），请求可收紧不可超过硬上限；超出的请求值不会放宽限额。
- protocol v1 无任务取消 kind（冻结）；取消语义在 Task API 契约层验证（AbortSignal → subtask cancelled），协议侧超时通过工具回调超时/SSE 心跳路径验证。
- Windows 未额外声明平台能力；沿用既有 loopback/server 平台行为（macOS 验证）。
- 不发布/不操作阿里云；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
