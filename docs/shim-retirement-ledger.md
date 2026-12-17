# 旧 Shim / 宿主旧路径 处置台账（2026-12-15 收尾整理 · 2026-12-17 HOST-REFACTOR-BF 更新）

- 范围（2026-12-17）：纯 re-export 薄 shim **46 项已全部退场删除**（引用迁移至 `host/packages/*` 真源，见 §1）；保留 **24 项 host binder**（重新归类为宿主 adapter，非 shim，见 §2）；`host/server/helpers/approval/upload-domain-validation.js` 于 TRI-REPO-RESIDUAL D-K1 迁为 Petri 宿主实现（非 shim）；HOST-SDK-H2 协议宿主适配 3 项保留（§5）；HOST-SDK-H5 已退役 client 1 项（§4/§8）；历史冗余清理已删 9 项（§9）。
- 方法：原台账只读扫描（2026-12-15）+ 2026-12-17 引用迁移（require 157 处跨 113 文件迁至 `host/packages/*`，删除 45 个薄 shim；测试/影响图/脚本同步）。
- 原则：新代码直接引用 `host/packages/kernel` / `host/packages/kernel-adapters` / `host/packages/std`；不再新增薄 shim；host binder 属注入式宿主 adapter，保留并在消费处显式引用。
- 摘要：已退场薄 shim 46（0 残留）；保留 host binder 24；H2 宿主适配 3；H5 已退役 client 1；历史清理 9。

## 1. 已退场薄 shim（46 · 2026-12-17 删除）

| 旧路径（已删除） | 现行真源 | 处置 |
| --- | --- | --- |
| `host/shared-backend/atomic-file.js` | `host/packages/std/atomic-file.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/ai-usage-helper.js` | `host/packages/kernel-adapters/lib/ai-usage-helper.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/budget-constants.js` | `host/packages/kernel/lib/budget-constants.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/canonical-json.js` | `host/packages/kernel/lib/canonical-json.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/anthropic.js` | `host/packages/kernel-adapters/providers/anthropic.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/deepseek.js` | `host/packages/kernel-adapters/providers/deepseek.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/dsml-guard.js` | `host/packages/kernel/model/dsml-guard.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/index.js` | `host/packages/kernel-adapters/providers/index.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/io-transcript.js` | `host/packages/kernel-adapters/providers/io-transcript.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/model-gateway.js` | `host/packages/kernel-adapters/providers/model-gateway.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/model-profile.js` | `host/packages/kernel/model/model-profile.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/protocol-conversion.js` | `host/packages/kernel/model/protocol-conversion.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/protocol-usage.js` | `host/packages/kernel/model/protocol-usage.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/provider-reliability.js` | `host/packages/kernel-adapters/providers/provider-reliability.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/responses.js` | `host/packages/kernel-adapters/providers/responses.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/stream-aggregate.js` | `host/packages/kernel/model/stream-aggregate.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/llm-providers/thinking-level.js` | `host/packages/kernel-adapters/providers/thinking-level.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/logger.js` | `host/packages/kernel-adapters/lib/logger.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/loop-checkpoint.js` | `host/packages/kernel/loop/loop-checkpoint.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/loop-contract.js` | `host/packages/kernel/loop/loop-contract.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/loop-failure-diagnoser.js` | `host/packages/kernel/loop/loop-failure-diagnoser.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/loop-repair-strategy.js` | `host/packages/kernel/loop/loop-repair-strategy.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/loop-validator-registry.js` | `host/packages/kernel/loop/loop-validator-registry.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/loop-validators.js` | `host/packages/kernel/loop/loop-validators.js` | 已退场（2026-12-17 删除） |
| `host/shared-backend/redaction.js` | `host/packages/kernel/lib/redaction.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/agent-execution-policy.js` | `host/packages/kernel/agent/agent-execution-policy.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/agent-pause.js` | `host/packages/kernel/agent/agent-pause.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/agent-reconciliation.js` | `host/packages/kernel/agent/agent-reconciliation.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/agent-task-lifecycle.js` | `host/packages/kernel/agent/agent-task-lifecycle.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/context-freshness.js` | `host/packages/kernel/agent/context-freshness.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/generation-intent.js` | `host/packages/kernel/agent/generation-intent.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/json-schema-subset.js` | `host/packages/kernel/agent/json-schema-subset.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/no-stream-subscriber.js` | `host/packages/kernel/agent/no-stream-subscriber.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/prompt-enhance-retry.js` | `host/packages/kernel/agent/prompt-enhance-retry.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/agent/provider-tool-names.js` | `host/packages/kernel/agent/provider-tool-names.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/approval/command-risk-rules.js` | `host/packages/kernel/policy/command-risk-rules.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/approval/command-risk-spans.js` | `host/packages/kernel/policy/command-risk-spans.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/loop-orchestrator/result-cards.js` | `host/packages/kernel/loop/result-cards.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/memory/embedding-dim-guard.js` | `host/packages/kernel/memory/embedding-dim-guard.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/memory/local-retrieval.js` | `host/packages/kernel/memory/local-retrieval.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/memory/memory-guard.js` | `host/packages/kernel/memory/memory-guard.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/model/model-fallback-policy.js` | `host/packages/kernel/model/model-fallback-policy.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/model/model-timeout.js` | `host/packages/kernel/model/model-timeout.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/model/model-token-ratios.js` | `host/packages/kernel/model/model-token-ratios.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/model/run-usage.js` | `host/packages/kernel/model/run-usage.js` | 已退场（2026-12-17 删除） |
| `host/server/helpers/task/tool-job-lifecycle-registry.js` | `host/packages/kernel/task/tool-job-lifecycle-registry.js` | 已退场（2026-12-17 删除） |

## 2. 保留 host binder（24 · 宿主 adapter，非 shim）

> 这些文件是 kernel-adapters 工厂的宿主注入 binder（自包含依赖注入组装），不属可删兼容 shim；现行归类为宿主 adapter。

| 旧路径（保留） | 目标实现 | 处置 |
| --- | --- | --- |
| `host/server/helpers/agent-resilience.js` | `host/packages/kernel-adapters/agent/agent-resilience.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/approval/guest-permissions.js` | `host/packages/kernel-adapters/approval/guest-permissions.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/approval/permissions.js` | `host/packages/kernel-adapters/approval/permissions.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/approval/policy-observation-store.js` | `host/packages/kernel-adapters/stores/policy-observation-store.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/approval/tool-approval-policy.js` | `host/packages/kernel-adapters/approval/tool-approval-policy.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/approval/trust-policy.js` | `host/packages/kernel-adapters/approval/trust-policy.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/conversation-compaction.js` | `host/packages/kernel-adapters/agent/conversation-compaction.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/loop-orchestrator/harness-integration.js` | `host/packages/kernel-adapters/loop/harness-integration.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/loop-orchestrator/post-turn.js` | `host/packages/kernel-adapters/loop/post-turn.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/loop-orchestrator/run-persistence.js` | `host/packages/kernel-adapters/loop/run-persistence.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/memory/memory-vectors.js` | `host/packages/kernel-adapters/memory/memory-vectors.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/observability/funnel-log.js` | `host/packages/kernel-adapters/observability/funnel-log.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/observability/incident-log.js` | `host/packages/kernel-adapters/observability/incident-log.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/observability/job-events.js` | `host/packages/kernel-adapters/observability/job-events.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor.js` | `host/packages/kernel-adapters/tools/tools-executor.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/active-job.js` | `host/packages/kernel-adapters/tools/active-job.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/job-provenance.js` | `host/packages/kernel-adapters/tools/job-provenance.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/job-run-finalizer.js` | `host/packages/kernel-adapters/tools/job-run-finalizer.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/job-support.js` | `host/packages/kernel-adapters/tools/job-support.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/preflight.js` | `host/packages/kernel-adapters/tools/preflight.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/private-file-handlers.js` | `host/packages/kernel-adapters/tools/private-file-handlers.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/result-files.js` | `host/packages/kernel-adapters/tools/result-files.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools-executor/ssh-direct-cluster.js` | `host/packages/kernel-adapters/tools/ssh-direct-cluster.js` | 保留（宿主 adapter，非 shim） |
| `host/server/helpers/tools/tool-router.js` | `host/packages/kernel-adapters/routing/tool-router.js` | 保留（宿主 adapter，非 shim） |

- 宿主实现（非 shim）：`host/server/helpers/approval/upload-domain-validation.js`（TRI-REPO-RESIDUAL D-K1 从 kernel 迁出的领域专属校验，由 `tools-executor` 经 `host.validateDomainUploads` 注入）。

---

## 4. HOST-SDK-H1 新增宿主旧路径薄 shim（1）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | --- | --- | --- |
| `host/server/kernel-protocol/client.js` | `host/packages/host-protocol/index.js` | 0/0 | **已退役（H5 删除）**：Petri `kernel-protocol/service.js` 直连 `@petri/host-protocol` 公共入口 `createHostProtocolClient`；旧 env/客户端薄 shim 清理 | 已移除（2026-12-15 H5） |

## 5. HOST-SDK-H2 新增宿主旧路径薄适配（3）

| 旧路径 | 目标实现 | 生产/测试引用 | 处置 | 期限 |
| --- | --- | ---: | --- | --- |
| `host/server/kernel-protocol/host-policy.js` | `host/packages/host-policy/index.js` | 2/1 | 保留（Petri 宿主策略适配；仅经 `@petri/host-policy` 公共入口；H5 更新） | 2027-06-30 / v2.0 先到者 |
| `host/server/kernel-protocol/approval.js` | Petri 宿主同步审批/SQLite 适配（无 host 包内部实现依赖） | 2/1 | 保留（旧同步 API + `approval_persistence` 形状；H5 去除对 `host-policy/lib` 内部依赖；待 UI/API 迁移后退役） | 2027-06-30 / v2.0 先到者 |
| `host/server/kernel-protocol/host-tools.js` | `host/packages/host-tools/index.js` | 2/1 | 保留（Petri 项目桥接适配：旧回调 Map/扁平结果/`executeToolCall`；manifest/policy/approval/dispatcher 经 `@petri/host-tools`/`@petri/host-policy` 公共入口；H5 更新） | 2027-06-30 / v2.0 先到者 |

## 6. HOST-SDK-H3 host-runtime（无新增旧路径 shim）

- `@petri/host-runtime` 为新增宿主无关包（`host_*` 独立命名空间、driver 注入）；Petri 既有 `src/migration-runner.js`、`host/server/helpers/approval/approval-persistence.js` 等迁移/持久化路径保持原行为不变（草案非目标：不改 Petri 产品表/29 SQL migrations/协议 stateFile），不新增 shim 行。

## 7. HOST-SDK-H4 host-sdk 组合（无新增旧路径 shim）

- `@petri/host-sdk` 为组合装配包（host-protocol/host-tools/host-policy/host-runtime/host-run-state + 第二宿主 Web 示例）；Petri 既有宿主/服务端行为不变，无新增旧路径 shim 行。

## 8. HOST-SDK-H5 Petri 纯净版迁移 / shim 退役

- 已退役删除：`host/server/kernel-protocol/client.js`（原 H1 薄 shim）；`service.js` 改用 `@petri/host-protocol/index.js` 公共入口 `createHostProtocolClient` + `runTaskStream`。
- 保留的 Petri 宿主适配（仅公共入口/自有同步持久化，无 host 包 `lib/` 内部依赖）：`host-policy.js`（`@petri/host-policy`）、`host-tools.js`（`@petri/host-tools` + `@petri/host-policy`）、`approval.js`（Petri 旧同步审批 + `approval_persistence`，待 UI/API 后续迁移退役）。
- 退役计划：H5 后 Petri 云协议服务走 host 公共 API；剩余适配属 Petri 宿主 UI/项目桥接，期限保持 2027-06-30 / v2.0 先到者；独立 repo/npm 发布未执行。

## 9. PETRI-REDUNDANCY-CLEANUP-2026-12-15 删档清理

- 用户确认按 `docs/petri-redundancy-inventory-2026-12-15.md` 删档清理；已删除 9 个零引用薄 shim（合同测试/脚本已改直连真实实现，不再断言旧 shim 存在）：
  - `host/shared-backend/llm-providers/dashscope-vision.js`、`host/shared-backend/llm-providers/dashscope.js` → `host/packages/kernel-adapters/providers/{dashscope-vision,dashscope}.js`
  - `host/shared-backend/loop-controller.js`、`host/shared-backend/loop-stall-resume.js` → `host/packages/kernel/loop/{loop-controller,loop-stall-resume}.js`
  - `host/server/helpers/approval/permissions-contract.js` → `host/packages/kernel/policy/permissions-contract.js`
  - `host/server/helpers/harness/approval-tiers.js`、`artifact-verify.js`、`harness-state.js` → `host/packages/kernel/harness/*`
  - `host/server/helpers/tools-executor/tool-result-misc.js` → `host/packages/kernel/lib/tool-result-misc.js`
- 保留项（host binder 24 项、H2 协议宿主适配 3 项、host 实现 upload-domain-validation）按台账继续观察；薄 shim 已于 HOST-REFACTOR-BF 退场。

## 10. MAIN-REPO-EXTRACT-2026-12-17 E1–E5 注记（薄 adapter，不计入 §1 已退场 46 / §2 binder 24）

- E1/E2/E3：pack-sdk / electron-backend+electron-security / skill-sdk 相关旧文件改薄 adapter（显式命名导出）→ 真源在 `../petri-pack-kit` / `../petri-shell-kit` / `../petri-skill-kit`；宿主注入集中在 `host/shared-backend/pack-sdk.js`、`skill-kit-config.js` 与 `src/main/*` 等 adapter。
- E4：`host/shared-backend/executors/{index,py-executor,r-executor,py-pool}.js` 改薄 adapter → 真源 `../petri-host-sdk/packages/host-executors/lib/*`；宿主注入集中在 `host/shared-backend/executors/executors-config.js`（config/env/logger/sensitiveEnvKeys）。`host/shared-backend/child-env-sanitizer.js` / `runtime-paths.js` 仍留主仓供 PTY 等其它消费方使用。
- E5：`host/shared-packages/shared-copilot/` 目录删除（7 个 TS/TSX 迁至 `../petri-copilot-ui/packages/copilot-ui/src/*`）；前端 3 消费点直引 `host/packages/copilot-ui/src/*`，无新增 shim 文件。
