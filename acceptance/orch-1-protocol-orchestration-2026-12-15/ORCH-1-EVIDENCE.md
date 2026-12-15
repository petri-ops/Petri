# ORCH-1 验收证据（2026-12-15）

- 工作包：`ORCH-1-PROTOCOL-TASK-ORCHESTRATION-2026-12-15`
- 依据：用户发令继续 P1 ORCH-1 + Q4 拍板（`payload.orchestration` 嵌套对象 / feature `task_orchestration` / 硬上限 8·2 / `conflictPolicy=first` / `mode` 缺省 `orchestrator-workers` / `maxSteps` 继承受父约束 / 子任务权限交集）。
- 代码提交：`e193aeebf`；收口提交：本次收口 commit
- 性质：仅 ORCH-1；不启动 ORCH-2/PKG/SEC 等后续包；protocol v1 schema SHA 与 host-sdk 公共 exports/freeze 不变；0 新依赖；不发布/不建独立仓/未操作阿里云；并发 notes WIP 未提交。

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| Q4 规范化纯模块 | `scripts/kernel-protocol-orchestration.mjs` | 默认 `mode=orchestrator-workers`/`conflictPolicy=first`；硬上限 `maxSubagents=8`/`maxConcurrency=2` 以 min 夹紧（请求只能收紧）；子任务 `maxSteps` 继承并受父 `maxSteps` 约束；子任务权限与父交集；非法输入 `invalid_orchestration_spec` |
| Kernel SDK protocol | `core/packages/kernel/sdk/protocol.js` | `run_task` 读取开放 `payload.orchestration`；feature 未声明先 fail-closed `capability_missing`（不调 runTask）；非对象 `invalid_orchestration_spec`；透传 orchestration；kernel client `runTask(task, context, { orchestration })` |
| Host protocol client | `core/packages/host-protocol/lib/client.js`、`index.d.ts` | `runTaskStream(task, { orchestration })` / `runTask(task, context, { orchestration })` 提交 `payload.orchestration`；握手未声明 `task_orchestration` 时提交前 fail-closed；无编排字段行为/载荷不变 |
| Kernel policy port | `core/packages/kernel/ports/policy.js` | `assertChildPermission` 支持父 `*` 通配（交集收紧后合法；显式越权仍拒） |
| Loopback protocol server | `scripts/kernel-protocol-loopback-server.mjs` | capabilities 声明 `task_orchestration`；编排请求走 `createTaskApi().runTask` 5 模式；per-child 权限策略/工具回调（权限交集生效）；事件映射复用既有 v1 事件类型（父 `task_started` 一次、子事件带 `subtaskId/subtaskTraceId`、终态一次；失败/取消/超时终态；usage/traceTree/subtasks/conflicts/evidence/orchestration 汇总）；未提供编排字段原单任务路径零变化 |
| REL-1 演练 staging | `scripts/host-sdk-release-drill.mjs` | 复制 `kernel-protocol-orchestration.mjs`，保持 release drill 回归 |
| HK-01 测试 | `test/orch-1-protocol-orchestration.test.mjs` | 4/4：Q4 规范化/能力 fail-closed；回环 5 模式 + 旧路径兼容；硬上限/权限交集/工具回调/超时/失败传播/心跳/取消；host-sdk 事件桥消费 |
| 治理回写 | plan/registry/README/readings/impact-map/roadmap/handoff/audit | `orch-1-protocol-orchestration` impact 规则；计划文档 `docs/orch-1-protocol-task-orchestration-2026-12-15.md` |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **4/4 PASS** | `node --test test/orch-1-protocol-orchestration.test.mjs` |
| Q4 规范化/能力协商 | **PASS** | 默认/硬上限夹紧（99→8/2）/收紧（3/1）/maxSteps 钳制/权限交集/非法拒绝；feature 缺失服务端 `capability_missing`（不执行）、客户端提交前 fail-closed；kernel/host-protocol payload 透传；schema SHA 不变 |
| 回环 5 模式 | **PASS** | chain/route/parallel/orchestrator-workers（缺省 mode）/evaluator-optimizer：状态 completed、输出与子任务事件映射（subtaskId/subtaskTraceId）、seq 连续、仅既有 v1 事件类型、父 task_started/task_completed 各一次、终态 orchestration/subtasks/traceTree/usage；同步 runTask 返回完整编排结果（evidence 摘要/usage/traceTypes）；无编排字段旧路径结果/事件不变 |
| 约束/安全/失败传播 | **PASS** | 9 子任务（请求 maxSubagents=99）→ `orchestration_budget_exceeded`；收紧 maxSubagents=1 → 拒绝；非法 mode → `invalid_orchestration_mode`；未知工具 → `tool_not_found` 父 task_failed；权限交集生效（a=read、b=read+write，exec 被裁剪；tool_call 带 subtaskId）；工具超时 `tool_timeout` 事件映射；SSE 心跳 + 延迟 tool 回调 + route 编排终态；Task API AbortSignal 取消 → 子任务全 cancelled |
| host-sdk 事件桥 | **PASS** | 真实 loopback + createHostSdk 握手含 `task_orchestration`；编排任务事件经 eventBridge 写入 run-state store：completed/output/usage.totalTokens/lastKernelSeq 连续/error null |
| 定向回归 | **PASS** | kernel-protocol-loopback/cutover/host-tools、host-sdk-h1..h5、release-drill、eval、agent-kernel-sdk-s2/s5、obs-1、tool-1/2、block511 等全绿；`eval:host-sdk:gate`/`release:host-sdk:pin` PASS |
| 边界/静态门 | **PASS** | boundary kernel 75 / adapters 41 / host 35 0 违规；lint ledger 181/116 warnings 2371 未涨；knip 351；code-size 73/70824；tracked-consistency 5234；checkjs PASS |
| 文档治理 | **PASS** | `docs:check` 工作树 713 registered（含并发 notes WIP）；clean 提交树 712/694 PASS；registry/README/readings/impact-map 同步 |
| closeout（代码阶段） | **PASS（31/31，exit 0）** | `test:changed` changed=118 / nodeTests=86：node 695 tests（694 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.93MiB/50MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；因 asset-weight 余量收敛未保留大体积日志 gzip（关键统计记录于本表与 JSON） |
| closeout（最终） | **PASS（31/31，exit 0）** | 收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin`：`test:changed` changed=116 / nodeTests=62：node 419 tests（418 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.94MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红 |

## 3. 遗留/限制

- 仅完成 ORCH-1；ORCH-2（swarm）/PKG/SEC/HA/PROTO-2 未启动。
- 不新增协议事件类型：Task API 内部 `subtask_started/subtask_completed/orchestration_completed` 不直接上协议流，改为既有 v1 事件 + `subtaskId`/`subtaskTraceId` 映射；完整 `subtasks/traceTree/conflicts/evidence/orchestration` 在结果与终态事件 data 中。
- 硬上限以 `min(requested, 8/2)` 夹紧实现「只能收紧不能放宽」；超限请求值不会放宽限额。
- protocol v1 无任务取消 kind（冻结）；取消在 Task API 契约层验证；协议侧超时通过工具回调超时/SSE 心跳路径验证。
- Windows 未额外声明平台能力；未发布/未操作阿里云；不改 host-sdk 公共 exports/freeze；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
