# ORCH-2 蜂群（swarm）扩展（2026-12-15）

- **工作包**：`ORCH-2-SWARM-EXTENSION-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；…ORCH-1 已收口，现在继续 ORCH-2」+ Q5 拍板（路线 A）。定义与验收见规划 §ORCH-2（依赖 ORCH-1、OBS-1、EVAL-1）；设计决策见 ADR [`orch-2-swarm-adr-2026-12-15.md`](./orch-2-swarm-adr-2026-12-15.md)。
- **Q5 拍板（用户）**：
  - 路线 A：先出 ADR，并在现有 `payload.orchestration` / Task API 组合内实现 swarm 语义；不改 protocol v1 schema；补 HK 测试（派发/汇总/失败重试/预算耗尽/取消/审计血缘）。
  - 必须覆盖运行期动态生成子 Agent（区别于预声明 subtasks）。
  - 预算/并发：swarm 单列硬上限 `maxSubagents=12`、`maxConcurrency=3`（请求只能收紧不能放宽）。
  - 若 ADR 判定确需新协议事件/控制语义，则明确归入 PROTO-2，不在 protocol v1 硬塞。
- **状态**：`completed`（代码 `e7eeb55d8` + 本收口提交；`DONE-VERIFIED`）
- **范围**：
  - **先 ADR**：`docs/orch-2-swarm-adr-2026-12-15.md`（路线 A 决策、能力/边界、动态 spawn 指令、角色/预算/重试/终止/取消/血缘、PROTO-2 缺口清单、诚实声明不得把未实现写成已支持）。
  - `core/packages/kernel/orchestration/swarm.js` + `swarm-spec.js`：swarm 扩展（Task API `mode='swarm'`）：初始 seed agents + 运行期从 Agent 输出解析结构化 spawn 指令动态生成子 Agent（`origin:'dynamic'`、`parentAgentId`、`depth`）；角色（instructions/tools/permissions/maxSteps/maxRetries）；权限逐层交集（父→角色→Agent）；默认 `maxRetries=1`、`maxDepth=2`、`dynamicSpawn=true`；硬上限 `maxSubagents=12`/`maxConcurrency=3`（min 夹紧）；`conflictPolicy` 汇总；失败/`max_steps`/抛错重试（cancelled 不重试）；预算/深度超限拒绝并终止（`orchestration_budget_exceeded`/`swarm_depth_exceeded`）；AbortSignal 取消级联；结果/终态带完整血缘（`lineage`、`traceTree`、`evidence`、`subtasks`、`orchestration`/`swarm` 摘要、usage 汇总）。
  - `core/packages/kernel/orchestration/task-api.js` / `index.js`：Task API 单入口路由 swarm（`ORCHESTRATION_MODES` 仍 5 值兼容；导出 `SWARM_MODE`/`SWARM_HARD_LIMITS`）；旧 5 模式与无编排路径不变。
  - `scripts/kernel-protocol-orchestration.mjs`：swarm 规范化（mode 推导/校验、硬上限 12/3 夹紧、角色权限交集与 maxSteps 钳制、非法 fail-closed）；不改 v1 schema。
  - `scripts/kernel-protocol-loopback-server.mjs`：swarm 复用 ORCH-1 既有 v1 事件类型（子事件带 subtaskId/subtaskTraceId，不新增协议事件）；终态/结果/任务记录携带 lineage、swarm 摘要、subtasks/traceTree/evidence/usage；动态 spawn 经 mock provider 输出指令完成真实协议 E2E。
  - `test/orch-2-swarm.test.mjs`：HK-01 4 tests（ADR/硬上限/规范化；swarm 核心动态 spawn/角色/权限/并发/汇总/冲突/血缘；重试/预算耗尽/深度终止/取消；协议回环 E2E）。
  - 治理回写 plan/registry/README/readings/impact-map/roadmap/handoff/audit、证据 `acceptance/orch-2-swarm-2026-12-15/`。
- **非目标**：不启动 PKG-1/SEC-1/HA-1/PROTO-2 等后续包；不改 protocol v1 冻结 schema（SHA 不变）；不新增协议事件类型/审批回调扩展（归 PROTO-2）；不改 host-sdk 公共 exports/freeze；0 新依赖；不发布/不建独立仓/不操作阿里云；不宣称已完成 PROTO-2/分布式/持久化断点恢复等未实现能力；并发 notes WIP 不提交。
- **验收门禁**：
  - HK-01 `test/orch-2-swarm.test.mjs` 全绿（动态派发/汇总/失败重试/预算耗尽/取消/审计血缘 + 协议回环）。
  - 定向回归：`orch-1`、`kernel-protocol-loopback/cutover/host-tools`、`host-sdk-h1..h5`、`host-sdk-release-drill`、`host-sdk-eval`、`agent-kernel-sdk-s2/s5`、`obs-1`、`tool-1/2` 等；边界门禁 0 违规；`eval:host-sdk:gate`、`release:host-sdk:pin` 复跑 PASS。
  - 静态门：lint ledger/knip/code-size/tracked-consistency/docs:check/asset-weight PASS；`closeout` 全绿（如实标注 report-only）。
  - 证据 `acceptance/orch-2-swarm-2026-12-15/`；代码与收口 commit 分离；并发 notes WIP 不提交。

## 验收结果（2026-12-15）

- **ADR**：`docs/orch-2-swarm-adr-2026-12-15.md`（Q5 路线 A 决策；能力/边界/动态 spawn 指令/角色/预算 12·3/重试/终止/取消/血缘 + PROTO-2 候选清单 + 诚实边界）。
- **HK-01**：`test/orch-2-swarm.test.mjs` **4/4 PASS**（ADR/Q5 规范化与硬上限；swarm 核心动态 spawn/角色/权限交集/并发/汇总冲突/审计血缘；重试/预算耗尽/深度终止/取消；协议回环 E2E）。
- **定向回归**：`orch-1`、`kernel-protocol-loopback/cutover/host-tools`、`host-sdk-h1..h5`、`host-sdk-release-drill`、`host-sdk-eval`、`agent-kernel-sdk-s2/s5`、`obs-1`、`tool-1/2`、`block511` 等全绿；`eval:host-sdk:gate`、`release:host-sdk:pin` 复跑 PASS；protocol v1 schema SHA `ffcb842c…e483` 与 host-sdk freeze SHA 不变。
- **代码阶段 closeout**：`closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=119 / nodeTests=88：node **706 tests（705 pass / 0 fail / 1 skip）** + 前端 1 文件 7/7；post-h9 contracts 11 文件/187 项 PASS；`gate:arch-cycles`/`quality:arch` PASS；report-only `quality:perf`/`quality:ear` 既有红。
- **边界/静态门**：`gate:kernel-boundaries` kernel 77 / adapters 41 / host 35 0 违规；`quality:lint:ledger`（181 实际 / 116 条台账，warnings 2371 未涨）；`quality:knip:check`（351 键）；`gate:code-size`（73 文件 / 70824 行）；`gate:tracked-consistency`（5249 引用）；`gate:asset-weight` PASS；`docs:check` 工作树 715 registered（clean 提交树 714/696）PASS。
- **证据**：`acceptance/orch-2-swarm-2026-12-15/`（证据 md/json；因 asset-weight 50MiB 余量收敛不保留大体积 closeout 日志 gzip，关键统计如实记录于本表与证据 JSON）。

- **最终 closeout**：收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=116 / nodeTests=63：node 425 tests（424 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.95MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红。


## 遗留/限制

- 仅完成 ORCH-2（路线 A：Task API/protocol orchestration 组合内 swarm 扩展）；PKG/SEC/HA/PROTO-2 未启动。
- 运行期动态生成由 Agent 输出结构化 spawn 指令触发，不是协议级动态 spawn 控制消息；不新增协议事件类型（子事件复用 v1 类型 + subtaskId）；协议级动态 spawn/终止/暂停恢复、审批回调扩展、蜂群专用事件、跨宿主分布式调度、持久化断点恢复等明确归 PROTO-2（见 ADR §5）。
- 硬上限 `maxSubagents=12`/`maxConcurrency=3` 以 `min(requested, hardLimit)` 夹紧；初始 seed 超限直接 `orchestration_budget_exceeded`，动态超限记 rejectedSpawns/budgetExhausted 并 failed；`maxDepth` 超限 `swarm_depth_exceeded`。
- 角色/任务分配通过 `swarm.roles` + agent `role` 引用实现（角色指令注入 system message，默认 tools/permissions/maxSteps/maxRetries 继承并收紧）；不提供独立任务队列/外部宿主任意指派 API。
- 失败重试按 Agent 顺序尝试（maxRetries），usage/steps 累计所有尝试；cancelled 不重试。
- 协议 v1 无任务取消 kind；取消在 Task API 契约层验证（AbortSignal 级联）；协议侧超时沿用工具超时/SSE 心跳路径。
- Windows 未额外声明平台能力；未发布/未操作阿里云；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
