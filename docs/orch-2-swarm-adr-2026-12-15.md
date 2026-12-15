# ADR：ORCH-2 蜂群（swarm）定位与实现路线（2026-12-15）

- **状态**：Accepted（Q5 用户拍板：路线 A）
- **工作包**：`ORCH-2-SWARM-EXTENSION-2026-12-15`
- **相关**：`docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` §ORCH-2 / Q5；`docs/general-agent-sdk-notes-2026-12-15.md` §3；`docs/orch-1-protocol-task-orchestration-2026-12-15.md`。

## 1. 背景与现状

只读核对结论：**当前未实现 swarm**。现有能力为 Task API 的 5 种预声明 subtasks 编排模式（`chain` / `route` / `parallel` / `orchestrator-workers` / `evaluator-optimizer`），ORCH-1 已把 `payload.orchestration` 接入 Task API（Q4：feature `task_orchestration`、硬上限 8/2、权限交集、maxSteps 继承受父约束、事件映射复用 v1 类型）。蜂群（swarm）需要额外覆盖：

- **动态子 Agent 生成**：Agent 在运行期产生新的子任务/子 Agent（区别于请求中预声明的 `subtasks`）；
- **角色/任务分配**：角色定义（职责说明、默认工具/权限/步数/重试）与任务领取；
- **汇总与冲突策略**：多 Agent 输出汇总、`outputKey` 冲突裁决（`first` / `last` / `fail`）；
- **预算/终止条件**：子 Agent 总数与并发硬上限、深度/预算耗尽终止、失败重试上限；
- **可审计血缘**：父子关系、角色、深度、来源（seed/dynamic）、重试次数、trace 树、证据摘要、成本归集；
- **取消**：父任务取消级联到在途/排队子 Agent。

## 2. 选项

### 路线 A（选中）：Task API / 既有 `payload.orchestration` 组合扩展
- 在 kernel orchestration 增加 swarm 扩展模块（`mode='swarm'`），仍通过单一 Task API 入口；protocol 侧仍走 ORCH-1 的 `payload.orchestration` 开放对象与既有 v1 事件类型，不改 protocol v1 schema、不新增协议事件/控制语义。
- 动态生成由 Agent 结果中的结构化 spawn 指令触发（运行期解析 → 校验 → 入队执行）；角色/预算/重试/终止/血缘在 orchestration 扩展内实现；旧 5 模式与无编排路径保持不变。

### 路线 B：纳入 PROTO-2 协议 v2
- 若需要 v1 无法承载的新协议事件/控制语义（例如协议级动态 spawn/终止指令、审批回调扩展、运行时任务流控制），则仅登记缺口并排入 PROTO-2。

### 路线 C：仅 ADR、不实现
- 不满足用户「路线 A：先出 ADR，并在现有组合内实现 swarm 语义 + HK 测试」的拍板。

## 3. 决策（Q5 / 路线 A）

选择 **路线 A**：先落本 ADR，再在 kernel Task API / orchestration 组合内实现 swarm 扩展，并通过 ORCH-1 的 `payload.orchestration` 暴露；**不修改 protocol v1 冻结 schema**，**不新增协议事件类型**。需要新增协议事件/控制语义的能力（见 §7）明确归入 **PROTO-2**，不在 v1 硬塞。

### 3.1 请求形状（在既有 `payload.orchestration` 内，无 schema 变更）
```jsonc
{
  "orchestration": {
    "mode": "swarm",
    "subtasks": [ /* 初始 seed agents，作为运行期起点（至少 1 个） */ ],
    "swarm": {
      "roles": [
        { "id": "worker", "instructions": "...", "tools": ["..."], "permissions": ["read"], "maxSteps": 4, "maxRetries": 1 }
      ],
      "dynamicSpawn": true,
      "maxRetries": 1,
      "maxDepth": 2
    },
    "maxSubagents": 12,
    "maxConcurrency": 3,
    "conflictPolicy": "first"
  }
}
```
- **Q5 拍板硬上限**：swarm 单列 `maxSubagents=12`、`maxConcurrency=3`（默认值与硬上限一致；请求只能收紧不能放宽 → 服务端取 `min(requested, hardLimit)`）。非 swarm 模式仍沿用 ORCH-1 的 8/2。
- `mode`：显式 `"swarm"` 或存在 `swarm` 对象时按 swarm 处理（`mode` 缺省推导为 `swarm`；`swarm` 与其他 mode 混用 fail-closed `invalid_orchestration_spec`）；`subtasks` 为运行期起点 seed agents（至少 1 个）。
- 角色（`swarm.roles`）：`id` 唯一；可选 `instructions`（注入子任务 system message）、`tools`、`permissions`（与父任务及 Agent 声明权限逐层交集）、`maxSteps`（受父 `maxSteps` 约束）、`maxRetries`。
- 权限：父权限 → 角色权限 → Agent 声明权限逐层**交集**，子 Agent 不得扩大父权限；子任务执行使用子 Agent 的有效权限（loopback per-child policy/registry）。

### 3.2 运行期动态生成（区别于预声明 subtasks）
- Agent 完成时，若其输出文本包含结构化 spawn 指令（直接 JSON / ```json 代码块 / 文本内含 JSON 对象）：
  ```json
  { "spawn": [ { "id": "dyn1", "role": "worker", "goal": "...", "permissions": ["read"], "tools": ["..."], "maxSteps": 2, "outputKey": "k" } ] }
  ```
  swarm 引擎在**运行期**解析该指令并校验（id 唯一、goal 必填、role 存在、权限交集、depth 限制、预算）后动态入队子 Agent；预声明的 `subtasks` 不包含这些动态 Agent。动态 Agent 结果中仍可继续 spawn（受 maxDepth / maxSubagents / 取消约束）。
- 无 spawn 指令时行为等价于受控并发执行 seed agents。
- 无效/超限 spawn 记为 `rejectedSpawns`（原因：`max_subagents` / `max_depth` / `duplicate_id` / `invalid_swarm_role` / `missing_goal` 等），不越权执行。

### 3.3 预算、重试、终止、取消
- 总数预算 `maxSubagents`（seed + dynamic 总计，硬上限 12）：初始 seed 超限直接拒绝（`orchestration_budget_exceeded`）；运行期 spawn 超出剩余预算不执行，记 `rejectedSpawns`、`budgetExhausted=true`、任务终态 `failed` + error `orchestration_budget_exceeded`。
- 并发硬上限 `maxConcurrency=3`（worker pool 上限）。
- 深度终止 `maxDepth`（默认 2）：超深 spawn 拒绝，终态 `failed` + error `swarm_depth_exceeded`。
- 失败重试：`maxRetries`（swarm 默认 1，可按角色/Agent 覆盖）；仅对 `failed`/`max_steps`/抛错重试，`cancelled` 不重试；结果记录 `attempts`/`retries`；重试耗尽仍失败则父任务 failed（错误沿用子 Agent 错误或 `orchestration_failed`）；成本/usage 累计所有尝试。
- 取消：父任务 `AbortSignal` 级联到运行中子 Agent；排队/未启动 Agent 记为 cancelled；取消后不再接受 spawn；父任务终态 `cancelled`（与 ORCH-1/Task API 语义一致）。
- 汇总/冲突：对完成 Agent 输出汇总（按创建序 `\n\n` 连接）；`outputKey` 相同按 `conflictPolicy`（默认 `first`）裁决，`fail` 抛 `orchestration_conflict`。

### 3.4 事件与审计血缘（不新增协议事件）
- 协议流继续复用 ORCH-1 既有 v1 事件类型（`task_started`/`model_requested`/`tool_called`/`tool_call`/`tool_result`/`tool_denied`/`task_completed`/`task_failed`/`task_cancelled`）；子 Agent 事件带 `subtaskId`（动态 Agent 即其动态 id）与 `subtaskTraceId`；父 `task_started` 与终态各一次。
- 结果与终态事件 data 携带：`subtasks`（含 `origin: seed|dynamic`、`parentAgentId`、`role`、`depth`、`attempts`、`usage`、`error`、`traceEvents`/`traceTypes`）、`traceTree`（`mode:'swarm'` + subtasks + `lineage`）、`lineage`（父子边）、`evidence`（输出摘要 digest）、`conflicts`、`artifacts`、`usage`、`orchestration`（含 `mode:'swarm'`、`seedAgents`、`dynamicAgents`、`totalAgents`、`maxDepthReached`、`budgetExhausted`、`rejectedSpawns`、`maxSubagents`、`maxConcurrency`）。

### 3.5 不做/兼容
- 不改 protocol v1 冻结 schema（SHA 不变）；不新增协议事件类型/审批回调扩展；不改 host-sdk 公共 exports/freeze；0 新依赖。
- 旧 5 模式（chain/route/parallel/orchestrator-workers/evaluator-optimizer）与无编排字段单任务路径保持 ORCH-1 行为不变。
- `ORCHESTRATION_MODES` 保持 5 值（既有契约测试），swarm 通过扩展模块/`mode='swarm'` 入口（新增 `SWARM_MODE` 导出）。

## 4. 诚实边界（不得把未实现写成已支持）
- 本轮提供的是 **kernel Task API / protocol `payload.orchestration` 内的 swarm 扩展语义**：动态 spawn 由 Agent 输出中的结构化指令触发，不提供协议 v1 级动态 spawn 控制消息/审批回调扩展，也不提供外部宿主任意指派 API。
- 未实现/未验证：swarm 专用 SSE 事件类型、协议级任务取消/暂停/恢复控制、跨宿主分布式 Agent 调度、持久化断点恢复（沿用 Task API 现有运行态）、Windows 平台专项验证。
- 这些缺口登记为 PROTO-2 / 后续能力候选，不宣称已支持。

## 5. PROTO-2 候选清单（明确不在 v1 硬塞）
1. 协议级动态 spawn / 终止 / 暂停-恢复控制事件与确认语义。
2. 审批回调与 HITL 提问在编排子 Agent 中的协议扩展。
3. 蜂群专用事件类型（如 agent_spawned/agent_completed 等）与流式血缘增量。
4. 跨宿主/远程 Agent 调度与断点恢复语义。
5. 更细粒度的角色/预算协商能力声明。

## 6. 验收（HK 方向）
- 单元/契约：Q5 硬上限 12/3 与夹紧、swarm 规范化/非法角色/预算、动态 spawn、角色权限交集、汇总/冲突、重试、预算耗尽、maxDepth 终止、取消、血缘/审计/traceTree/usage。
- 协议回环：`payload.orchestration` `mode:'swarm'` 经 loopback 真实链路（含 mock 输出 spawn 指令触发动态子 Agent、预算耗尽、事件映射、终态数据、旧路径兼容、protocol schema SHA 不变）。
- 静态/治理：边界门禁 0 违规、lint/knip/code-size/tracked-consistency/docs:check/asset-weight PASS、closeout 全绿、证据落 `acceptance/orch-2-swarm-2026-12-15/`。

G0 永久 maintained · G1 进行中（六序按令推进）。
