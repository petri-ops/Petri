# 旧 Shim / 宿主旧路径 处置台账（收尾整理 2026-12-15）

- 范围：`core/shared-backend` 的 29 个 shim（含 `atomic-file.js` 兼容薄壳）；`core/petri-server/helpers` 的 27 个薄 shim 与 24 个 kernel-adapters 宿主 binder（共 80 项）。
- 方法：只读扫描生产代码（core/src/frontend/src/scripts/build）与测试中的相对 require 解析；`生产/测试` 为引用文件计数。
- 原则：**不擅删在用兼容层**；全部先登记保留，按期限复核（零引用观察项 2027-03-31 复核；在用/测试项 2027-06-30 或下一主版本 v2.0 先到者复核）；新代码应直接引用 `core/packages/kernel` / `core/packages/kernel-adapters` / `core/packages/std`。
- 摘要：shared-backend 29（在用 25 / 零引用 4)；helpers shim 27（在用 22 / 零引用 5）；helpers binder 24（在用 24 / 零引用 0）。

## 1. shared-backend shim（29）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | ---: | --- | --- |
| `core/shared-backend/ai-usage-helper.js` | `core/packages/kernel-adapters/lib/ai-usage-helper.js` | 1/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/atomic-file.js` | `core/packages/std/atomic-file.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/budget-constants.js` | `core/packages/kernel/lib/budget-constants.js` | 7/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/canonical-json.js` | `core/packages/kernel/lib/canonical-json.js` | 27/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/anthropic.js` | `core/packages/kernel-adapters/providers/anthropic.js` | 0/3 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/dashscope-vision.js` | `core/packages/kernel-adapters/providers/dashscope-vision.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/shared-backend/llm-providers/dashscope.js` | `core/packages/kernel-adapters/providers/dashscope.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/shared-backend/llm-providers/deepseek.js` | `core/packages/kernel-adapters/providers/deepseek.js` | 0/7 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/dsml-guard.js` | `core/packages/kernel/model/dsml-guard.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/index.js` | `core/packages/kernel-adapters/providers/index.js` | 6/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/io-transcript.js` | `core/packages/kernel-adapters/providers/io-transcript.js` | 2/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/model-gateway.js` | `core/packages/kernel-adapters/providers/model-gateway.js` | 3/6 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/model-profile.js` | `core/packages/kernel/model/model-profile.js` | 6/5 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/protocol-conversion.js` | `core/packages/kernel/model/protocol-conversion.js` | 0/2 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/protocol-usage.js` | `core/packages/kernel/model/protocol-usage.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/provider-reliability.js` | `core/packages/kernel-adapters/providers/provider-reliability.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/responses.js` | `core/packages/kernel-adapters/providers/responses.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/stream-aggregate.js` | `core/packages/kernel/model/stream-aggregate.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/llm-providers/thinking-level.js` | `core/packages/kernel-adapters/providers/thinking-level.js` | 3/4 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/logger.js` | `core/packages/kernel-adapters/lib/logger.js` | 25/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/loop-checkpoint.js` | `core/packages/kernel/loop/loop-checkpoint.js` | 1/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/loop-contract.js` | `core/packages/kernel/loop/loop-contract.js` | 1/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/loop-controller.js` | `core/packages/kernel/loop/loop-controller.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/shared-backend/loop-failure-diagnoser.js` | `core/packages/kernel/loop/loop-failure-diagnoser.js` | 0/2 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/loop-repair-strategy.js` | `core/packages/kernel/loop/loop-repair-strategy.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/loop-stall-resume.js` | `core/packages/kernel/loop/loop-stall-resume.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/shared-backend/loop-validator-registry.js` | `core/packages/kernel/loop/loop-validator-registry.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/loop-validators.js` | `core/packages/kernel/loop/loop-validators.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/shared-backend/redaction.js` | `core/packages/kernel/lib/redaction.js` | 11/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |

## 2. petri-server/helpers 薄 shim（28）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | ---: | --- | --- |
| `core/petri-server/helpers/agent/agent-execution-policy.js` | `core/packages/kernel/agent/agent-execution-policy.js` | 2/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/agent-pause.js` | `core/packages/kernel/agent/agent-pause.js` | 4/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/agent-reconciliation.js` | `core/packages/kernel/agent/agent-reconciliation.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/agent-task-lifecycle.js` | `core/packages/kernel/agent/agent-task-lifecycle.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/context-freshness.js` | `core/packages/kernel/agent/context-freshness.js` | 1/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/generation-intent.js` | `core/packages/kernel/agent/generation-intent.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/json-schema-subset.js` | `core/packages/kernel/agent/json-schema-subset.js` | 2/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/no-stream-subscriber.js` | `core/packages/kernel/agent/no-stream-subscriber.js` | 3/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/prompt-enhance-retry.js` | `core/packages/kernel/agent/prompt-enhance-retry.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/agent/provider-tool-names.js` | `core/packages/kernel/agent/provider-tool-names.js` | 4/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/command-risk-rules.js` | `core/packages/kernel/policy/command-risk-rules.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/command-risk-spans.js` | `core/packages/kernel/policy/command-risk-spans.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/permissions-contract.js` | `core/packages/kernel/policy/permissions-contract.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/petri-server/helpers/approval/upload-domain-validation.js` | `core/packages/kernel/policy/upload-domain-validation.js` | 1/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/harness/approval-tiers.js` | `core/packages/kernel/harness/approval-tiers.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/petri-server/helpers/harness/artifact-verify.js` | `core/packages/kernel/harness/artifact-verify.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/petri-server/helpers/harness/harness-state.js` | `core/packages/kernel/harness/harness-state.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |
| `core/petri-server/helpers/loop-orchestrator/result-cards.js` | `core/packages/kernel/loop/result-cards.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/memory/embedding-dim-guard.js` | `core/packages/kernel/memory/embedding-dim-guard.js` | 0/1 | 保留（测试契约引用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/memory/local-retrieval.js` | `core/packages/kernel/memory/local-retrieval.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/memory/memory-guard.js` | `core/packages/kernel/memory/memory-guard.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/model/model-fallback-policy.js` | `core/packages/kernel/model/model-fallback-policy.js` | 1/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/model/model-timeout.js` | `core/packages/kernel/model/model-timeout.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/model/model-token-ratios.js` | `core/packages/kernel/model/model-token-ratios.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/model/run-usage.js` | `core/packages/kernel/model/run-usage.js` | 1/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/task/tool-job-lifecycle-registry.js` | `core/packages/kernel/task/tool-job-lifecycle-registry.js` | 2/4 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/tool-result-misc.js` | `core/packages/kernel/lib/tool-result-misc.js` | 0/0 | 保留（零引用观察，暂不删） | 2027-03-31 复核 |

## 3. petri-server/helpers kernel-adapters binder（24）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | ---: | --- | --- |
| `core/petri-server/helpers/agent-resilience.js` | `core/packages/kernel-adapters/agent/agent-resilience.js` | 5/3 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/guest-permissions.js` | `core/packages/kernel-adapters/approval/guest-permissions.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/permissions.js` | `core/packages/kernel-adapters/approval/permissions.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/policy-observation-store.js` | `core/packages/kernel-adapters/stores/policy-observation-store.js` | 3/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/tool-approval-policy.js` | `core/packages/kernel-adapters/approval/tool-approval-policy.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/approval/trust-policy.js` | `core/packages/kernel-adapters/approval/trust-policy.js` | 4/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/conversation-compaction.js` | `core/packages/kernel-adapters/agent/conversation-compaction.js` | 2/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/loop-orchestrator/harness-integration.js` | `core/packages/kernel-adapters/loop/harness-integration.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/loop-orchestrator/post-turn.js` | `core/packages/kernel-adapters/loop/post-turn.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/loop-orchestrator/run-persistence.js` | `core/packages/kernel-adapters/loop/run-persistence.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/memory/memory-vectors.js` | `core/packages/kernel-adapters/memory/memory-vectors.js` | 6/2 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/observability/funnel-log.js` | `core/packages/kernel-adapters/observability/funnel-log.js` | 4/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/observability/incident-log.js` | `core/packages/kernel-adapters/observability/incident-log.js` | 5/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/observability/job-events.js` | `core/packages/kernel-adapters/observability/job-events.js` | 4/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor.js` | `core/packages/kernel-adapters/tools/tools-executor.js` | 1/8 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/active-job.js` | `core/packages/kernel-adapters/tools/active-job.js` | 5/3 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/job-provenance.js` | `core/packages/kernel-adapters/tools/job-provenance.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/job-run-finalizer.js` | `core/packages/kernel-adapters/tools/job-run-finalizer.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/job-support.js` | `core/packages/kernel-adapters/tools/job-support.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/preflight.js` | `core/packages/kernel-adapters/tools/preflight.js` | 3/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/private-file-handlers.js` | `core/packages/kernel-adapters/tools/private-file-handlers.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/result-files.js` | `core/packages/kernel-adapters/tools/result-files.js` | 5/1 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools-executor/ssh-direct-cluster.js` | `core/packages/kernel-adapters/tools/ssh-direct-cluster.js` | 1/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/helpers/tools/tool-router.js` | `core/packages/kernel-adapters/routing/tool-router.js` | 2/0 | 保留（在用） | 2027-06-30 / v2.0 先到者 |

## 4. HOST-SDK-H1 新增宿主旧路径薄 shim（1）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | --- | --- | --- |
| `core/petri-server/kernel-protocol/client.js` | `core/packages/host-protocol/index.js` | 0/0 | **已退役（H5 删除）**：Petri `kernel-protocol/service.js` 直连 `@petri/host-protocol` 公共入口 `createHostProtocolClient`；旧 env/客户端薄 shim 清理 | 已移除（2026-12-15 H5） |

## 5. HOST-SDK-H2 新增宿主旧路径薄适配（3）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | ---: | --- | --- |
| `core/petri-server/kernel-protocol/host-policy.js` | `core/packages/host-policy/index.js` | 2/1 | 保留（Petri 宿主策略适配；仅经 `@petri/host-policy` 公共入口；H5 更新） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/kernel-protocol/approval.js` | Petri 宿主同步审批/SQLite 适配（无 host 包内部实现依赖） | 2/1 | 保留（旧同步 API + `approval_persistence` 形状；H5 去除对 `host-policy/lib` 内部依赖；待 UI/API 迁移后退役） | 2027-06-30 / v2.0 先到者 |
| `core/petri-server/kernel-protocol/host-tools.js` | `core/packages/host-tools/index.js` | 2/1 | 保留（Petri 项目桥接适配：旧回调 Map/扁平结果/`executeToolCall`；manifest/policy/approval/dispatcher 经 `@petri/host-tools`/`@petri/host-policy` 公共入口；H5 更新） | 2027-06-30 / v2.0 先到者 |

## 6. HOST-SDK-H3 host-runtime（无新增旧路径 shim）

- `@petri/host-runtime` 为新增宿主无关包（`host_*` 独立命名空间、driver 注入）；Petri 既有 `src/migration-runner.js`、`core/petri-server/helpers/approval/approval-persistence.js` 等迁移/持久化路径保持原行为不变（草案非目标：不改 Petri 产品表/29 SQL migrations/协议 stateFile），不新增 shim 行。

## 7. HOST-SDK-H4 host-sdk 组合（无新增旧路径 shim）

- `@petri/host-sdk` 为组合装配包（host-protocol/host-tools/host-policy/host-runtime/host-run-state + 第二宿主 Web 示例）；Petri 既有宿主/服务端行为不变，无新增旧路径 shim 行。

## 8. HOST-SDK-H5 Petri 纯净版迁移 / shim 退役

- 已退役删除：`core/petri-server/kernel-protocol/client.js`（原 H1 薄 shim）；`service.js` 改用 `@petri/host-protocol/index.js` 公共入口 `createHostProtocolClient` + `runTaskStream`。
- 保留的 Petri 宿主适配（仅公共入口/自有同步持久化，无 host 包 `lib/` 内部依赖）：`host-policy.js`（`@petri/host-policy`）、`host-tools.js`（`@petri/host-tools` + `@petri/host-policy`）、`approval.js`（Petri 旧同步审批 + `approval_persistence`，待 UI/API 后续迁移退役）。
- 退役计划：H5 后 Petri 云协议服务走 host 公共 API；剩余适配属 Petri 宿主 UI/项目桥接，期限保持 2027-06-30 / v2.0 先到者；独立 repo/npm 发布未执行。
