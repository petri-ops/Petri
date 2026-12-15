# ORCH-2 验收证据（2026-12-15）

- 工作包：`ORCH-2-SWARM-EXTENSION-2026-12-15`
- 依据：用户发令继续 ORCH-2 + Q5 拍板（路线 A；先 ADR；在现有 `payload.orchestration` / Task API 组合内实现 swarm 语义；必须覆盖运行期动态生成子 Agent；硬上限 `maxSubagents=12`、`maxConcurrency=3` 只能收紧不能放宽；不改 protocol v1 schema；确需新协议事件/控制语义归 PROTO-2）。
- 代码提交：`e7eeb55d8`；收口提交：本次收口 commit
- 性质：仅 ORCH-2；不启动 PKG/SEC/HA/PROTO-2 等后续包；protocol v1 schema SHA 与 host-sdk exports/freeze 不变；0 新依赖；不发布/不建独立仓/未操作阿里云；并发 notes WIP 未提交。

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| ADR | `docs/orch-2-swarm-adr-2026-12-15.md` | Q5 路线 A 决策、现状/选项、动态 spawn 指令、角色、权限交集、预算/并发 12·3、重试、深度/预算终止、取消、血缘、事件策略（不新增协议事件）、PROTO-2 候选清单与诚实边界 |
| swarm 规格/解析 | `core/packages/kernel/orchestration/swarm-spec.js` | Q5 硬上限 12/3、默认 maxRetries=1/maxDepth=2/dynamicSpawn=true、角色校验、seed 校验、spawn 指令解析（JSON/fenced/嵌入 JSON）、权限交集 |
| swarm 执行引擎 | `core/packages/kernel/orchestration/swarm.js` | 初始 seed agents + 动态 spawn 入队；worker pool 并发<=硬上限；角色 instructions/tools/permissions/maxSteps/maxRetries；权限父→角色→Agent 交集；失败/`max_steps`/抛错重试；预算/深度超限拒绝 spawn 并终止；AbortSignal 取消级联；汇总/`conflictPolicy`；`subtasks/traceTree/lineage/evidence/conflicts/usage/orchestration/swarm` 输出 |
| Task API 路由 | `core/packages/kernel/orchestration/task-api.js`、`index.js` | 单一 Task API 入口路由 `mode='swarm'`；旧 5 模式/无编排路径不变；`ORCHESTRATION_MODES` 保留 5 值；导出 `SWARM_MODE`/`SWARM_HARD_LIMITS` |
| 协议规范化 | `scripts/kernel-protocol-orchestration.mjs` | swarm 请求 mode 推导/校验、12/3 夹紧、角色权限交集/maxSteps 钳制、非法 fail-closed；非 swarm 仍 8/2 |
| loopback server | `scripts/kernel-protocol-loopback-server.mjs` | `mode='swarm'` 走 Task API；子 Agent/动态 Agent 事件复用既有 v1 事件（`subtaskId`/`subtaskTraceId`，不新增协议事件）；终态/结果/任务记录带 lineage/swarm/subtasks/traceTree/evidence/usage |
| HK-01 测试 | `test/orch-2-swarm.test.mjs` | 4/4：ADR/Q5 规范化与硬上限；核心动态 spawn/角色/权限/并发/汇总冲突/血缘；重试/预算耗尽/深度终止/取消；协议回环 E2E（mock 输出 spawn 指令触发动 spawn、预算、12 上限） |
| 既有契约更新 | `test/orch-1-protocol-orchestration.test.mjs` | 旧无效 mode 样本由 `swarm` 改为 `swarm-bad`（swarm 现为合法扩展模式） |
| 治理回写 | plan/registry/README/readings/impact-map/roadmap/handoff/audit | `orch-2-swarm` impact 规则；plan + ADR 文档登记 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| ADR | **PASS** | 路线 A 决策；PROTO-2 候选/诚实边界（不把未实现写成已支持）明确；含 12/3 硬上限与动态子 Agent 说明 |
| HK-01 | **4/4 PASS** | `node --test test/orch-2-swarm.test.mjs` |
| Q5 规范化/硬上限 | **PASS** | swarm 默认 mode=swarm、12/3；请求 99 夹紧 12/3；收紧 4/1 保留；非 swarm 仍 8/2；角色权限交集/maxSteps 受父约束；非法 role/重复 id/seed 超预算/非法 swarm 结构拒绝；schema SHA 不变 |
| 动态生成/派发/角色/血缘 | **PASS** | seed 输出 spawn 指令在运行期生成 dyn1/dyn2，dyn1 再生成 dyn3；仅初始 subtasks 含 seed；角色 planner/worker 生效（instructions system message、worker permissions 交集、tools 继承、maxSteps 父约束）；lineage 3 边、traceTree.subtasks 4、evidence digest 4、usage 累计；并发 maxActive<=3 且>=2 |
| 汇总/冲突 | **PASS** | outputKey 冲突 `first` 裁决 resolved A/output A；`fail` 抛 `orchestration_conflict` |
| 失败重试 | **PASS** | 两次暂态失败后成功：attempts=3/retries=2、usage 累计 3 次尝试（11 tokens）；永久失败重试耗尽：attempts=2、父 failed error 透传 |
| 预算耗尽/深度/取消 | **PASS** | 动态 spawn 超 maxSubagents=3：seed+2 动态，3 rejectedSpawns(max_subagents)，budgetExhausted=true，failed `orchestration_budget_exceeded`；seed 超限 reject；maxConcurrency=99 夹紧 3；maxDepth=1 孙级被拒 failed `swarm_depth_exceeded`；pre-abort 全 cancelled；运行中 abort 在途/排队 cancelled 且血缘保留 |
| 协议回环 E2E | **PASS** | `payload.orchestration mode=swarm` 经真实 loopback：mock 输出 spawn 指令触发动 dyn1；事件 seq 连续且仅既有 v1 类型、子事件带 subtaskId；终态/同步结果带 lineage/swarm/traceTree/evidence；请求 99 夹紧 12/3；`1 seed + 11 dynamic` 成功 totalAgents=12；`maxSubagents=1` 动态 spawn 超限 failed budget_exhausted |
| 定向回归 | **PASS** | orch-1（bad mode 适配为 swarm-bad）、kernel-protocol-loopback/cutover/host-tools、host-sdk-h1..h5、release-drill、eval、agent-kernel-sdk-s2/s5、obs-1、tool-1/2 等全绿；`eval:host-sdk:gate`/`release:host-sdk:pin` PASS |
| 边界/静态门 | **PASS** | boundary kernel 77 / adapters 41 / host 35 0 违规；lint ledger 181/116 warnings 2371 未涨；knip 351；code-size 73/70824；tracked-consistency 5249；checkjs PASS |
| 文档治理 | **PASS** | `docs:check` 工作树 715 registered（含并发 notes WIP）；clean 提交树 714/696 PASS；registry/README/readings/impact-map 同步 |
| closeout（代码阶段） | **PASS（31/31，exit 0）** | `test:changed` changed=119 / nodeTests=88：node 706 tests（705 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.94MiB/50MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；因 asset-weight 余量收敛未保留大体积日志 gzip |
| closeout（最终） | **PASS（31/31，exit 0）** | 收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin`：`test:changed` changed=116 / nodeTests=63：node 425 tests（424 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.95MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红 |

## 3. 遗留/限制

- 仅完成 ORCH-2；PKG-1/SEC-1/HA-1/PROTO-2 等后续包未启动。
- 动态生成由 Agent 输出结构化 spawn 指令触发（非协议级动态 spawn/终止控制消息）；不新增协议事件类型（复用 v1 类型 + subtaskId）；协议级动态 spawn/暂停恢复、审批回调扩展、蜂群专用事件、跨宿主分布式调度、持久化断点恢复明确归 PROTO-2（见 ADR §5），不宣称已支持。
- 硬上限 12/3 以 min 夹紧；初始 seed 超限直接拒绝，动态超限/深度超限记 rejectedSpawns 并 failed。
- 角色/任务分配基于 `swarm.roles` + Agent `role` 引用与 seed/dynamic 指令；不提供外部宿主任意指派 API/独立任务队列。
- 失败重试按 Agent 顺序尝试并累计 usage/steps；cancelled 不重试。
- protocol v1 无任务取消 kind；取消在 Task API 契约层验证；Windows 未额外声明；未发布/未操作阿里云；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
