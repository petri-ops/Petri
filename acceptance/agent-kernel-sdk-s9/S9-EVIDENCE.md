# KERNEL-SDK-S9 G-17 剩余深层宿主模块迁移 — 收口证据

- 日期：2026-12-15；基线 `main@5808d0629`（S8 收口）；用户确认继续并开工 KERNEL-SDK-S9-REMAINING-HOST-MODULES。
- 范围：G-17 剩余深层宿主模块 11 个 / 3,587 行 → `core/packages/kernel-adapters` 工厂 + 宿主薄 binder：`tools-executor` 核心与子模块（active-job/job-support/job-run-finalizer/private-file-handlers/ssh-direct-cluster）、`agent-resilience`、`conversation-compaction`、`memory-vectors`、`observability/{funnel-log,job-events}`。
- 约束：对外独立仓/npm 发布不执行；0 新依赖；未跟踪 WIP 零触碰；kernel 零宿主依赖、adapter 仅注入依赖。

## 1. 迁移清单（11 模块）

- `tools-executor.js`（966）→ `kernel-adapters/tools/tools-executor.js`：`createToolsExecutorModule(host)` 工厂注入宿主依赖（logger/schema/uuid/spawn/StringDecoder/job-events/job-live-log/artifact-truth/layout/r-libs/script-host-languages/capability-bundles/resource-snapshot/resource-sampler/tool-registry/AGENT_SCRIPT_HASH/job-provenance/result-files/preflight/active-job/子模块工厂/懒取 executors·tool-dependencies·federation-peers）；`validateDomainUploads` 直连 `kernel/policy`、`tool-job-lifecycle-registry` 直连 `kernel/task`、tool-result-misc 直连 `kernel/lib`；旧路径薄 binder 保持 `createToolsExecutor` + `_test` 26 键。
- `tools-executor/active-job.js`（298）→ `kernel-adapters/tools/active-job.js`：注入 process-lifecycle + publishJobTerminalState；旧路径薄 binder。
- `tools-executor/job-support.js`（195）→ `kernel-adapters/tools/job-support.js`：`createJobSupportFactory` 注入 logger/process-lifecycle/active-job/preflight + 懒取 project-notice-store/plugin-loader/tool-registry；旧路径薄 binder。
- `tools-executor/job-run-finalizer.js`（426）→ `kernel-adapters/tools/job-run-finalizer.js`：`createJobRunFinalizerFactory` 注入 logger/error-log/archive/artifact-truth/execution-context/execution-provenance/artifact-manifest/runtime-resource-snapshot/resource-sampler/retry-policy/active-job/result-files/懒取 plugin-loader；旧路径薄 binder。
- `tools-executor/private-file-handlers.js`（336）→ `kernel-adapters/tools/private-file-handlers.js`：`createPrivateFileHandlersFactory` 注入 logger/artifact/verified-snapshot/report-theme/final-report/remote-reader/layout/result-files/懒取 workspace-gateway/env；旧路径薄 binder。
- `tools-executor/ssh-direct-cluster.js`（318）→ `kernel-adapters/tools/ssh-direct-cluster.js`：`createSshDirectClusterFactory` 注入 logger/remote-execution/active-job/preflight/懒取 workspace-gateway；旧路径薄 binder。
- `agent-resilience.js`（388）→ `kernel-adapters/agent/agent-resilience.js`：注入 feature-flags/token-estimator/ai-usage/env；全部导出函数/常量保持；旧路径薄 binder（懒取依赖）。
- `conversation-compaction.js`（299）→ `kernel-adapters/agent/conversation-compaction.js`：注入 memory-policy/feature-flags/token-estimator/agent-resilience/model-tasks/outbound/ai-settings/task-store/env；旧路径薄 binder。
- `memory/memory-vectors.js`（243）→ `kernel-adapters/memory/memory-vectors.js`：注入 dbMod/uuid/memory-policy/memory-outbound/model-gateway；embedding-dim-guard/local-retrieval 直连 `kernel/memory`；旧路径薄 binder。
- `observability/funnel-log.js`（94）→ `kernel-adapters/observability/funnel-log.js`：`createFunnelLog` 注入 isFunnelEvent + 懒取 db；旧路径薄 binder。
- `observability/job-events.js`（24）→ `kernel-adapters/observability/job-events.js`：`createJobEvents` 注入 eventBus；旧路径薄 binder。

## 2. 验证结果

- HK-01 `test/agent-kernel-sdk-s9.test.mjs` **5/5**：observability/active-job；memory/resilience/compaction；tools-executor 子模块工厂 + 私有文件报告/SSH 目标解析；tools-executor 核心导出面 26 键；边界门禁与 11 模块薄 binder。
- Golden `scripts/agent-kernel-sdk-s9.mjs` → `KERNEL-SDK-S9.json` **5/5**：observability_active_job_adapters、memory_resilience_compaction_adapters、tools_executor_child_adapters、tools_executor_core_adapter、boundary_gates。
- 边界：adapter 边界 **38 文件 0 违规**；kernel 边界 **74 文件 0 违规**。
- 回归：S0–S9 HK **50/50**；受影回归 **359 项（355 pass / 4 skip / 0 fail）**（tools-executor 行为/队列/取消/重试/远程、approval/permission、compaction/resilience/memory、funnel/terminal events、impact-map 等）。
- 静态门禁：`quality:lint:ledger` PASS；`gate:checkjs` 131/131；`quality:knip:check` PASS；`gate:arch-cycles` 0 环；`gate:helpers-placement` PASS；`gate:silent-catch` 303（路径迁移）；`gate:console` 304（路径迁移）；domain-neutrality 零漂移；code-size-ledger 刷新（旧 binder 37 行、adapter L0 入册 964 行）；`closeout` 28/28。
- 源码锚点随迁移改指 adapter 实现（block57/126/128/130/131/133/135/141、post-h9-k2、w8-14、g0-chf0、post-s7-h9-size-ledger-trace、m6 大文件视图、w8-01-04 等），行为断言未放宽。
- closeout 连带修复：surface-matrix 补齐 UPG-P2-04 新增 `updater:rollback` 通道并重刷 m6a 基线/capability-map（既有漂移）；W8-08 std 锚点改指 kernel 实现；impact-coverage 基线移除已被 S9 规则覆盖的 2 条。

## 3. 剩余项（外部/待 owner，不伪造）

1. **G-03 Java client**：本机无 Java Runtime；源码就绪；维持 external-blocked。
2. **G-04 独立仓 / npm publish / 对外分发**：两包 `private: true`；未执行发布；待 owner 单独发令。
3. **G-07 完整安装包重打（DMG/NSIS）**：G0 边界；真实出包另发令。
4. **G-09 协议正式 v1 冻结**：当前仓内预览 `1.0.0-preview.1`；对外兼容承诺随发布裁决确认。
5. **G-10 真实线上 Provider / 公网实测**：参考 adapter 仅注入 fetch 验证；线上实测待凭据/网络条件。
6. **G-17 深层宿主模块**：本批 11 模块已全部迁入 kernel-adapters；process-lifecycle/宿主路由/配置装配等为宿主薄依赖（非 G-17 点名深层模块），保留明确注入/薄 binder。

G0 永久 maintained · G1 进行中（六序按令推进）。
