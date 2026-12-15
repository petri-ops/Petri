# KERNEL-SDK-S7 深层宿主组合模块迁移 — 收口证据

- 日期：2026-12-15；基线 `main@6fc7b13ef`（S6 收口）；用户发令「开始 KERNEL-SDK-S7-DEEP-HOST-MODULES」。
- 约束：对外独立仓/npm 发布不执行；0 新依赖；未跟踪 WIP 零触碰；kernel 零宿主依赖、adapter 仅依赖注入/内核/纯共享包。
- 证据：本文件 + `KERNEL-SDK-S7.json`（Golden **5/5**）+ `test/agent-kernel-sdk-s7.test.mjs`（HK-01 **5/5**）。

## 1. 本批迁移的深层组合模块（5 模块，1,338 行实现迁入 adapter/kernel 层 + 宿主薄 binder/shim）

- `loop-orchestrator/harness-integration.js`（304 行）→ `core/packages/kernel-adapters/loop/harness-integration.js`：工厂 `createHarnessIntegration({ TOOL_CONTRACT_VERSION, MAX_VERIFY_RETRIES, getToolContract, policy, getProject, getLatestContextCheckpoint, getActivePlanForUser })`；实现仅依赖 kernel harness 模块（零 db/agent-tools/plans/shared-backend 直连）；旧路径为 21 行宿主薄 binder（懒注入 registry/agent-tool-policy/db/plans）。
- `loop-orchestrator/post-turn.js`（444 行）→ `core/packages/kernel-adapters/loop/post-turn.js`：工厂 `createPostTurn({ isUserInputRequiredError, getToolJob, persistLoopIteration, decideIterationOutcome, saveLoopCheckpoint, emitIterationEvent, collectPlanGoalGaps, buildPostTurnFailure, explainHarnessFailure })`；kernel loop 模块 + result-cards 直连 kernel；旧路径为 22 行宿主薄 binder（db 懒注入）。
- `tools-executor/result-files.js`（427 行）→ `core/packages/kernel-adapters/tools/result-files.js`：工厂 `createResultFiles({ isInternalArtifactName, isSafeFlatFilename, createVerifiedFileSnapshot, getToolSizeLimitMB, listCsvValidationToolIds, toolAcceptsSingleColumnGeneList })`；`parseStoredToolResult` 直连 kernel；旧路径为宿主薄 binder（artifact-truth/verified-file-snapshot/tool-registry 注入）。
- `tools-executor/job-provenance.js`（59 行）→ `core/packages/kernel-adapters/tools/job-provenance.js`：工厂 `createJobProvenance({ scriptExtensionFor, createExecutionProvenance, collectExecutionInputs, getScientificTaskByToolJob, getToolDefinition, getPluginManifest })`；实现仅 fs/path；旧路径宿主薄 binder（懒注入 db/plugin-loader + shared-backend 纯构建器）。
- `tools-executor/tool-result-misc.js`（104 行，纯模块）→ `core/packages/kernel/lib/tool-result-misc.js`；旧路径薄 shim 同源断言；kernel.lib.toolResultMisc 导出。

## 2. 边界与门禁

- adapter 边界门禁：`scripts/kernel-adapters-boundary-check.mjs` → **21 文件 0 违规**（新 adapter 实现零 `petri-server`/`shared-backend`/`db`/decision 直连；依赖全部经工厂注入或 kernel/纯共享包）。
- kernel 零宿主依赖门禁：**74 文件 0 违规**（新增 `lib/tool-result-misc.js`）。
- 锚点/源码门同步：loop-orchestrator-subdomains 行锚（post-turn 22、harness-integration 21）、block520-p2-control 读取 adapter 实现、S1 宿主消费锚点更新到 adapter 路径、silent-catch 基线随路径迁移重打（303 处不变）。
- `quality:lint` 0 error；`quality:lint:ledger` PASS（warnings 域未涨）；`gate:checkjs` 131/131；`quality:knip:check` PASS；`gate:arch-cycles` 0 环；`closeout` 28/28。

## 3. 验证结果

- HK-01 `test/agent-kernel-sdk-s7.test.mjs` **5/5**：harness-integration 工厂行为+旧 binder；post-turn 工厂 async noop+旧 binder；result-files 工厂/tool-result-misc kernel 同源；job-provenance 工厂写 provenance 文件+旧 binder；边界 74/21 文件 0 违规。
- Golden `scripts/agent-kernel-sdk-s7.mjs` → `KERNEL-SDK-S7.json` **5/5**：harness_integration_adapter、post_turn_adapter、result_files_and_tool_result_misc、job_provenance_adapter、boundary_gates。
- 回归：S0–S7 HK 合并 **40/40**；受影回归 **75/75**（block520-p2-control / loop-orchestrator-subdomains / block144 / block233 / w8-01-04 / block135-export-layout / upg-p1-01-harness-v2 等）；`closeout` 28/28。

## 4. 剩余项（G-16 深层宿主模块，下一批）

- `helpers/tools-executor.js`（966 行宿主工具执行编排）及 `tools-executor/{active-job,job-run-finalizer,job-support,preflight,private-file-handlers,ssh-direct-cluster}.js`（db/routes/fs/network/prompt 深度组合）。
- `helpers/agent-resilience.js`、`helpers/conversation-compaction.js`、`helpers/memory/memory-vectors.js`（host-config/db/model 组合）。
- `helpers/approval/{permissions,guest-permissions,trust-policy,tool-approval-policy}.js`、`helpers/observability/incident-log.js` 等宿主 store/config 模块。
- 外部/待 owner：G-03 Java Runtime（Java client 未编译运行）；G-04 独立仓/npm 发布（未执行）；G-07 完整安装包重打；G-09 协议正式 v1 冻结；G-10 真实线上 Provider 实测。

G0 永久 maintained · G1 进行中（六序按令推进）。
