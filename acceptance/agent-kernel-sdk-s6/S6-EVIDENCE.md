# KERNEL-SDK-S6 宿主 adapter 迁移 — 收口证据

- 日期：2026-12-15；基线 `main@d3c0c2ec4`（S5 收口）；用户裁决「先做下一批宿主 adapter 迁移」。
- 边界：对外独立仓/npm 发布不执行（待 owner）；0 新依赖；未跟踪 WIP 零触碰。
- 证据：本文件 + `KERNEL-SDK-S6.json`（Golden **5/5**）+ `test/agent-kernel-sdk-s6.test.mjs`（HK-01 **6/6**）。

## 1. env 耦合模块 → kernel 依赖注入（行为不变）

- `stream-stall-watchdog` → `core/packages/kernel/model/stream-stall-watchdog.js`：`resolveStallThresholds(env = {})` / `resolveRequestStallThresholds(requestBody, env = {})`，kernel 无 `process.env`；旧路径 `core/shared-backend/llm-providers/stream-stall-watchdog.js` 为宿主薄 wrapper（默认注入 `process.env`，显式 env 语义保留）；model-gateway（adapter）改引 kernel 并显式传 `process.env`；`kernel.model.streamStallWatchdog` 导出。
- `tool-retry-policy` → `core/packages/kernel/task/tool-retry-policy.js`：`getRetryMax(env = {})` / `isRetryEnabled(env = {})`，kernel 无 `process.env`；旧路径 `core/petri-server/helpers/task/tool-retry-policy.js` 为宿主薄 wrapper（注入 `process.env`），`job-run-finalizer` 行为/源码锚点不变；`kernel.task.toolRetryPolicy` 导出。
- 原 env 耦合测试（block338/507、block135/harness-m-series）全部保留并同步锚点路径；kernel 边界门禁 73 文件 0 违规。

## 2. 新建 adapter 层 `core/packages/kernel-adapters`（17 JS 文件）

- `providers/`（10）：`anthropic / dashscope-vision / dashscope / deepseek / index / io-transcript / model-gateway / provider-reliability / responses / thinking-level` 全部从 `core/shared-backend/llm-providers` 迁入；provider 注册表 10 个 provider（deepseek/openai/openai-compatible/ollama/lmstudio/vllm/anthropic/deepseek-responses/dashscope/dashscope-vision）加载通过；指向 kernel 的 model-profile/protocol-conversion/protocol-usage/stream-aggregate/dsml-guard/stream-stall-watchdog/redaction/budget-constants。
- `lib/`（2）：`logger.js`、`ai-usage-helper.js` 迁入 adapter/lib（旧路径薄 shim 同源）。
- `storage/file-storage.js`（1）：从 kernel-cli 抽出，实现 `@petri/kernel` Storage port 契约（assertStorage/set/get/list/delete + 重建持久化）；CLI 复用。
- `loop/run-persistence.js`（1，db adapter）：原 `helpers/loop-orchestrator/run-persistence.js` 391 行实现改造成工厂 `createRunPersistence({ persistLoopRun, updateLoopRunStatus, getLoopRun, listLoopIterations, persistLoopIteration, saveContextCheckpoint, getToolJob, getActiveLoopRunForConversation, logError, isUserInputRequiredError })`——实现零 `require('../../db')`/petri-server 依赖；旧路径为 20 行宿主薄 binder（惰性 require db 注入，兼容 standalone require）；旧行为测试（loop 持久化/harness-round2）通过。
- `stores/policy-observation-store.js`（1，db adapter）：原 `helpers/approval/policy-observation-store.js` 改为工厂 `createPolicyObservationStore({ getDatabase })`（缺 getDatabase 抛错；`_setPolicyObservationDb` 测试注入保留）；旧路径为宿主薄 binder（懒注入 `db.getAsyncDatabase`）；block323/337 回归通过。
- `routing/tool-router.js`（1，route/decision adapter）：原 `helpers/tools/tool-router.js` 改为 `createToolRouterAdapter({ askDecision, thresholdForPoint, getPointRuntime, env })`（kernel/adapter 实现零 process.env、零 decision-api 直连）；旧路径为宿主薄 binder（注入 decision-api/decision-thresholds/decision-config + process.env）；block113/116/199 行为回归通过。
- `package.json` / `index.js` 导出 providers/lib/storage/loopPersistence/policyStore/toolRouter。
- 旧路径兼容：llm-providers 10 文件 + logger + ai-usage-helper = 12 个 ≤4 行 shim（同源断言）；另 5 个宿主薄 wrapper/binder（stream-stall-watchdog、tool-retry-policy、run-persistence、policy-observation-store、tool-router）保留注入语义。

## 3. 机械门禁（新增 adapter 边界）

- `scripts/kernel-adapters-boundary-check.mjs`：扫描 `core/packages/kernel-adapters/**`（17 文件）——仅允许 node 内置（含 http/https 网络 adapter）与 `core/packages/{kernel,std,shared-config}`；禁止直连 `petri-server` / `shared-backend` / `express` / `electron` / `better-sqlite3`（宿主依赖必须由工厂注入）；当前 **0 违规**；负例注入 `../../../petri-server/db` + `express` 必红。
- 原有 kernel 零宿主依赖门禁复跑：73 文件 0 违规。
- `quality:lint` 0 error；`quality:lint:ledger` PASS（production warnings 域 1460 不涨）；`gate:silent-catch` 基线随路径迁移重打（303 处不变）；`gate:console` 304 不变；`gate:checkjs` 131/131；`quality:knip:check` PASS；`gate:arch-cycles` 0 环；`code-size-ledger` PASS；`closeout` 28/28。

## 4. 验证结果

- HK-01 `test/agent-kernel-sdk-s6.test.mjs` **6/6**（env DI+旧 wrapper、providers 迁入+shim 同源、file storage 契约、db adapter 工厂+旧 binder、route adapter 工厂+旧 binder、adapter 边界正负例）。
- Golden `scripts/agent-kernel-sdk-s6.mjs` → `KERNEL-SDK-S6.json` **5/5**：env_di_modules、provider_adapters_package（10 providers / 12 shims）、storage_adapter_contract、db_route_adapters、boundary_gates（kernel 73/adapters 17，全 0 违规）。
- 回归：S0–S6 HK 合并 **41/41**（35 + S6 6）；相关受影回归 **222/222**（provider/protocol/policy/command-risk/tool-router/loop persistence/durable/recovery/controller/agent-integration 等）+ harness-round2/block95/post-h9 等 **110/110**；`closeout` 28/28。

## 5. 剩余项（如实）

- **仍留宿主的深层组合模块**（db/routes/Electron/prompt 深度耦合，未在本轮迁移）：`helpers/tools-executor*.js`、`helpers/loop-orchestrator/{post-turn,harness-integration}.js`、`helpers/agent-resilience.js`、`helpers/conversation-compaction.js`、`helpers/memory/memory-vectors.js`、`helpers/approval/{permissions,guest-permissions,trust-policy,tool-approval-policy}.js` 等（详见 `acceptance/agent-kernel-sdk-s4/GAP-DISPOSITION.md` 更新）；后续批次继续按 ports/binder 迁移。
- **外部/待 owner**：G-03 Java Runtime 不可用（Java client 源码就绪未编译运行）；G-04 独立仓 / npm publish 未执行（两包 private）；G-07 完整安装包未重打（模拟 packaged 布局已验证加载）；G-09 协议正式 v1 冻结待对外发布裁决；G-10 真实线上 Provider/公网未实测（参考 adapter 注入 fetch 已验证）。

G0 永久 maintained · G1 进行中（六序按令推进）。
