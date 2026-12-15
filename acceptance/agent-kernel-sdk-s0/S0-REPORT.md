# KERNEL-SDK-S0 边界测绘报告（2026-12-15）

- 包：`KERNEL-SDK-S0`（S / 只读）；基线 `main@23f5fcdd3`；用户预授权「开始干活吧 一次推完也可以的 确保没有错误哦」。
- 约束：只读盘点，不改运行时代码；不写库、不联网、0 新依赖；18 项既有未跟踪 WIP 零触碰（并发会话新增 notes 文件亦未触碰）。
- 复核命令：`node scripts/agent-kernel-sdk-s0.mjs`（输出 `KERNEL-INVENTORY.json`）；测试 `node --test test/agent-kernel-sdk-s0.test.mjs`。

## 1. 基线实测与口径对账

- 候选范围：`core/shared-backend/llm-providers`、`loop-*.js`、`redaction/canonical-json/budget-constants`、`core/petri-server/helpers/{model,harness,loop-orchestrator,memory,observability,task,agent,approval,tools,tools-executor}`、`tools-executor.js`、`agent-resilience.js`、`agent-loop-helpers.js`、`conversation-compaction.js`、`message-trimmer.js`、`token-estimator.js`、`tool-contract-v2.js`。
- 候选实测：**121 文件 / 24,208 行**；其中 `kernel-ready` 66 文件 / 11,765 行、`needs-adapter` 51 文件 / 11,197 行、`host-only` 4 文件 / 1,246 行。
- 产品生产树实测（`src + core + frontend/src`，排除测试与依赖）：**1,509 文件 / 324,824 行**。计划口径 325,915 行、讨论纪要口径 322,798 行 / 1,702 文件 / 1,411 tests——三者统计范围/时点不同（是否含样式、注释、生成文件、测试口径），差异登记为**口径待统一**；S1 起以本 S0 实测脚本口径为准。
- 分类（文件/行）：tools-policy 31/6,168（ready 13·adapter 17·host 1）；loop-harness 20/7,823（14/6/0）；model-interaction 28/5,675（14/13/1）；agent-orchestration 19/1,873（12/5/2）；context-memory 10/1,512（6/4/0）；observability-task 10/1,024（4/6/0）；shared-primitives 3/133（3/0/0）。

## 2. 宿主耦合审计

| 耦合 | 命中文件 | 行数 | 代表文件（Top） | 处置 |
| --- | --- | --- | --- | --- |
| db（`db.js`/getDatabase/agent-task-store） | 20 | 3,445 | `loop-orchestrator/{post-turn,run-persistence,harness-integration}.js`、`conversation-compaction.js` | 留宿主 adapter 注入；不进内核 |
| express-routes | 3 | 1,463 | `tools-executor.js`、`tools-executor/private-file-handlers.js` | 留宿主 |
| electron | 0 | 0 | — | 内核天然零 Electron |
| host-config（ai-settings/data-paths/凭据/feature-flags） | 9 | 1,884 | `agent-resilience.js`、`task/task-spec.js`、`trust-policy.js` | 参数化/宿主注入 |
| filesystem | 18 | 4,438 | `tools-executor*.js`、`llm-providers/io-transcript.js` | 仅 `artifact-verify` 以 workspaceRoot 注入保留内核验证原语；其余留 adapter |
| env（`process.env`） | 16 | 4,180 | `tools-executor.js`、`model-gateway.js` | 宿主注入配置；内核禁止读 env |
| network（fetch/https） | 7 | 2,840 | `llm-providers/{deepseek,responses,anthropic,dashscope*}.js` | provider 实现留 adapter；内核只认 ModelProvider port |
| private-prompts（格物/Petri/desktop prompt） | 4 | 1,246 | `chitchat-fast-path.js`、`session-workspace.js`、`model-context-windows.js`、`tools-executor.js` | 留宿主；提示词/人设参数化，不进 SDK |

## 3. 边界冻结（分层 + 边界三筛 + 术语）

- 分层：Host（UI/权限/账号/环境）→ Adapter（Model/Tool/Policy/Storage/Event/宿主回调）→ Kernel（Loop/规划执行验证/上下文记忆/工具契约权限/编排调度/观测成本治理）。
- 边界三筛：所有宿主都要 + 与单 Agent 怎么干活直接相关 + 不做会影响正确性或安全 → 进内核；否则编排层/可选扩展/留给宿主。
- 术语复用既有真源：Task（任务）、Turn（轮）、Tool（工具调用，契约 2.0 侧车）、Artifact（产物，artifact truth）、Checkpoint（loop checkpoint）、Session（会话）、Memory（事实/摘要/向量，scope 隔离）、Trace（事件/成本树）。不造第二套 executor/Job/Artifact/Workflow/Loop/项目状态真值。

## 4. ports 草案（v1 预览；详见 KERNEL-INVENTORY.json#portsDraft）

| Port | 必需方法/字段 | 能力协商与错误 |
| --- | --- | --- |
| `ModelProvider` | `id`, `getCapabilities`, `complete` 或 `stream` | capabilities：models/streaming/tools/vision/contextWindow/costProfile；错误 capability_missing / provider_error / rate_limited |
| `ToolRegistry` / `ToolExecutor` | `listTools`, `getTool`, `execute` | 复用工具契约 2.0 字段：schema / capability / idempotency(pure·keyed·idempotent·non-idempotent) / errorModel / audit / replay；错误 tool_not_found / invalid_arguments / permission_denied / execution_failed |
| `Policy` / `Approval` | `evaluate`, `requestApproval` | 三档 read:auto / write:approval / destructive:confirm；子 Agent 权限 ≤ 父级 |
| `Storage` / `State` | `get`, `set`, `delete`, `list` | state envelope `schemaVersion=1`；导出/导入/迁移器 |
| `Event` / `Trace` / `Usage` | `emit` | 事件 type/taskId/traceId/timestamp/redactedPayload；trace 树 + 成本归集 |
| `Memory` / `Retrieval` | `search`, `writeFact`, `forget` | namespace 隔离 |
| `Orchestrator` | `runTask`（单一 Task API） | 默认开，on/off/replace；模式 chain/route/parallel/orchestrator-workers/evaluator-optimizer |

## 5. 协议与状态 schema 草案

- 契约 semver：S0 草案 1.0.0；S1 以 0.x 预览实现，破坏性改动只进大版本；兼容矩阵 + 弃用策略。
- 能力协商：`getCapabilities()` 自描述；缺能力必须明确降级或抛 `capability_missing`，不静默。
- 状态导出/导入 envelope（schemaVersion=1）：
  `{ schemaVersion, kernelVersion, exportedAt, data: { sessions, tasks, checkpoints, memories, events?, metadata? } }`
  规则：只向前迁移；未知大版本拒绝导入；导入前校验结构；round-trip 保持语义字段稳定。
- 适配器契约测试：每个 port 提供正/负例模板；外部依赖全走 adapter。
- eval 门禁指标：golden_success_rate、cost_per_task、p95_latency_ms、false_positive_rate（以现有 Golden Task 6/6 为基线，S1/S2 固化阈值并只升不降）。

## 6. 机械门禁设计

1. 内核零宿主依赖 lint（`scripts/kernel-boundary-check.mjs` + 测试）：`core/packages/kernel/**` 仅允许 `node:*`、包内相对路径、纯共享包 `core/packages/std`；禁止 db/express/electron/宿主 routes/ai-settings/data-paths/凭据/私有提示词/env。
2. ports/adapter 契约测试模板（S1 落地）：每个 port 正/负例 + 能力协商缺能力报错。
3. Golden 回归门禁：既有 Golden Task 集 + 内核 runtime golden 跨宿主（Petri 第一宿主 + CLI 第二宿主）通过。
4. 打包路径回归：`core/packages/kernel` 随 extraResources/asar 注入可解析（afterPack 路径测试）。

## 7. S1 抽取清单（12 文件 / 5,580 行，全部 `kernel-ready` 或仅 fs 原语）

- loop：`loop-contract.js`(588)、`loop-controller.js`(799)、`loop-validators.js`(586)、`loop-validator-registry.js`(395)、`loop-failure-diagnoser.js`(403)、`loop-repair-strategy.js`(972)、`loop-checkpoint.js`(861)、`loop-stall-resume.js`(114)。
- 原语：`redaction.js`(92)。
- harness 纯模块：`approval-tiers.js`(78)、`artifact-verify.js`(252，仅 `fs/path/crypto` + 注入 workspaceRoot)、`harness-state.js`(440)。
- 目标布局：`core/packages/kernel/{loop,harness,lib,ports,state,runtime}`；旧路径保留**薄 re-export shim**（不保留第二份实现），Petri 生产消费者逐步直接 require 内核包；`std/is-plain-object` 作为纯共享依赖。
- 零行为变化验证：抽包前后同套 loop/harness HK-01 + Golden Task 6/6 + closeout；新增 ports/state/runtime/边界门禁测试。
- 后续批次（本包不抽，S0 登记）：anthropic/deepseek 等 provider 实现留 adapter；tools-executor/loop-orchestrator 等 db/route 耦合模块经 S1 后端口注入再迁移（S2+）。

## 8. 风险与裁决点

- R1 隐式宿主耦合：S0 清单 + 零宿主依赖 lint + 同套 Golden + 旧路径 shim。
- R2 state schema 漂移：版本化 + 迁移表 + 导出导入往返测试。
- R3 私有提示词/凭据泄漏：参数化进宿主 adapter；内核禁止引用宿主 prompts/credential/store。
- R4 打包路径断裂：core/packages 随 extraResources + asar 注入；加路径回归测试。
- R5 真实 Provider：S2 默认 mock golden；真实 Provider 条件到位再测并如实登记。
- R6 对外发布范围膨胀：独立仓/npm 发布保持待 owner 单独发令。
- 本包已按用户连续预授权确定的默认：首批抽取边界=loop+harness 纯模块+redaction；port 命名/协议按本报告 v1 预览；state schemaVersion=1；不加新依赖；S2 默认 mock provider。

G0 永久 maintained · G1 进行中（六序按令推进）。
