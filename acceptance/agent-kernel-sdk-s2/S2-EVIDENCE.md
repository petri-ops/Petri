# KERNEL-SDK-S2 第二宿主 + 编排（Petri 第一宿主之外）— 收口证据

- 日期：2026-12-15；基线 `main@75005bc87`（S1 收口）；用户预授权连续推进。
- 约束：第二宿主仅依赖内核包 + Node 内置；0 新依赖、不碰 G1+、未跟踪 WIP 零触碰。
- 证据：本文件 + `KERNEL-SDK-S2.json`（Golden **8/8**）+ `test/agent-kernel-sdk-s2.test.mjs`（HK-01 **4/4**）。

## 1. 编排 Task API（内核内置，默认开/可关/可换）

- `core/packages/kernel/orchestration/task-api.js`（`createTaskApi`，单一 `runTask` API）：
  - 模式覆盖 `chain` / `route` / `parallel` / `orchestrator-workers` / `evaluator-optimizer`；简单任务自动单 Agent。
  - 默认开：`orchestratorConfig` 缺省 `{enabled:true, driver:'builtin'}`；`false` 可关（忽略 orchestration 派发、按单任务运行）；`{driver:'custom'}` + `orchestratorImpl.runTask` 可换（无实现即 `invalid_port`）。
  - 管控：`maxSubagents` 预算（超限 `orchestration_budget_exceeded`）、`maxConcurrency` 并发上限、子任务权限收敛（child ≤ parent，越权 `permission_escalation`）、重复 subtask id 拒绝、上下文隔离（父 messages 不下发子任务、独立 conversationId）、取消信号级联（parent abort → child abort → status cancelled）、`outputKey` 冲突裁决（first/last/fail，`orchestration_conflict`）。
  - 结果：结构化 `subtasks`（状态/输出/usage/artifacts/traceTypes）、`traceTree`（子 traceId 树 + 事件计数）、成本归集（input/output tokens + costCNY 求和）、`evidence`（逐子任务 outputDigest sha256）、`conflicts`、`orchestration` 元信息。
- `core/packages/kernel/index.js` / `package.json` 导出 `orchestration` 与 `./orchestration`；ports `Orchestrator` 校验（`assertOrchestrator`/`normalizeOrchestratorConfig`）沿用 S1。

## 2. 第二宿主最小 CLI（证明只写界面 + 内容即可）

- `core/packages/kernel-cli/`（`cli.js` + `package.json`）：唯一 `require('../kernel/index.js')` + Node 内置（fs/path），零 Petri server/Express/Electron/DB 依赖（源码断言 + 测试）。
- 宿主适配：mock ModelProvider（确定性脚本化）、echo 工具（read/pure 契约）、文件存储 adapter（`--store` 持久化 + `--state-out` 导出 Kernel state envelope）、CLI 审批（默认拒绝，`--auto-approve` 放行）、事件/trace 收集。
- 能力：单任务 `--goal ... --tools echo --auto-approve --json`；编排 `--orchestration '<json>'`（parallel/chain/…）/ `--no-orchestrator`；状态导出 `--state-out`，可被 `kernel.state.importKernelState` 校验导入；`--max-steps`、`--id/--project/--conversation/--permissions`。
- **跨宿主同 Golden**：CLI 与内核直接 runtime 跑同一 `echo hello` 场景 — status/output/steps/toolCalls/costCNY 逐项一致（`completed` / `echo:echo hello` / 2 steps / 1 tool / ¥0.001）；CLI parallel 编排 2 子任务 2 工具调用、traceTree 2 子项；默认审批拒绝时 0 工具调用且 trace 含 `tool_denied`。

## 3. 验证结果

- HK-01 `test/agent-kernel-sdk-s2.test.mjs` **4/4**：模式/编排/约束（权限/预算/重复 id/非法模式/冲突/取消/可关/可换）；CLI 单任务/编排/状态导出/默认审批拒绝；第二宿主独立性。
- Golden `scripts/agent-kernel-sdk-s2.mjs` → `KERNEL-SDK-S2.json` **8/8**：orchestration_modes、orchestration_constraints、conflict_cancel_disable_replace_isolation、cli_golden_cross_host、cli_orchestration、state_portability、cli_host_independent、shared_contract_and_boundary（边界 30 文件 0 违规）。
- S1 Golden 复跑 **8/8**；loop/harness/redaction 既有回归 758/758（S1 抽包后）；`quality:lint` 新文件 0 error/0 warning；`closeout` 28/28；0 新依赖。

## 4. 如实缺口

1. 第二宿主使用 mock ModelProvider（确定性脚本化）；真实 Provider 依赖外部凭据/网络，条件到位再测并如实登记（不伪造）。
2. 模型自动拆分 subtasks（LLM 规划器）未启用：编排 spec 由任务/宿主提供；后续可接模型规划层。
3. CLI 为最小 demo（echo 工具 + 文件存储），不追求完整产品功能；对外 SDK 面在 S3。

G0 永久 maintained · G1 进行中（六序按令推进）。
