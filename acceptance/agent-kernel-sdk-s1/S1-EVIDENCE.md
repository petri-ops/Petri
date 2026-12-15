# KERNEL-SDK-S1 仓内抽包（Petri 第一宿主）— 收口证据

- 日期：2026-12-15；基线 `main@cdb93d4fd`（S0 收口）；用户预授权连续推进。
- 约束：零行为变化、单一真源、0 新依赖、不碰 G1+、未跟踪 WIP 零触碰；不重打完整安装包。
- 证据：本文件 + `KERNEL-SDK-S1.json`（Golden **8/8**）+ `test/agent-kernel-sdk-s1.test.mjs`（HK-01 **6/6**）。

## 1. 内核包 `core/packages/kernel`（28 文件）

- 首批抽取 12 文件 / 5,580 行（S0 清单）：
  - `loop/`（8）：loop-contract / loop-controller / loop-validators / loop-validator-registry / loop-failure-diagnoser / loop-repair-strategy / loop-checkpoint / loop-stall-resume。
  - `lib/redaction.js`（1）：敏感值/内部 ID 脱敏单源。
  - `harness/`（3）：approval-tiers / artifact-verify / harness-state。
- 新增内核面：
  - `ports/`（7 ports）：ModelProvider、ToolRegistry（兼容工具契约 2.0 字段）、Policy/Approval（三档+权限收敛 child ≤ parent）、Storage、EventSink（脱敏事件总线）、Memory、Orchestrator（默认开/可关/可换）——每个含正/负例校验与 `capability_missing`/`invalid_port`/`permission_escalation` 等结构化错误。
  - `state.js`：`schemaVersion=1` envelope（sessions/tasks/checkpoints/memories/metadata）、checksum 防篡改、导出脱敏、导出/导入/序列化/反序列化、迁移器（缺迁移 `missing_state_migration`、未知版本 `unsupported_state_schema_version`）。
  - `runtime/task-runner.js`：单 Agent 任务闭环（`runAgentTask`）——ports 注入、模型→工具调用→策略/审批→事件/成本→loop-contract run/iteration 记录、trace 脱敏、能力协商（tools 缺失即 `capability_missing`）、取消信号、maxSteps。
  - `index.js`：`@petri/kernel` 0.1.0、`KERNEL_CONTRACT_VERSION=1`、`describeKernel()` 能力描述。
- 旧路径 12 个薄 shim（≤4 行、仅 `module.exports = require(kernel)`、无实现）；断言 old path `require` 与内核同一模块对象。

## 2. Petri 第一宿主消费（零行为变化）

- 生产消费者直接 require 内核：`core/petri-server/db.js`、`routes/harness/loop.js`、`loop-orchestrator/{post-turn,run-persistence,provider-turn,harness-integration}.js`、`agent-runner.js`、`helpers/agent-loop-helpers.js`、`agent-tools/agent-tool-policy.js`。
- 测试/脚本源码锚点同步到内核路径（`loop-contract`/`loop-controller` 纯性断言、harness-loop 脚本、g0 验收脚本）；测试 import 旧路径经薄 shim 保持兼容。
- 打包路径：`electron-builder.yml` extraResources + `afterPack` 已复制 `core/packages`（内核+std 随包），S1 保留配置断言；未重打安装包。

## 3. 机械门禁

- 新增 `scripts/kernel-boundary-check.mjs`：扫描 `core/packages/kernel`，仅允许安全 node 内置、包内相对 require、纯共享包 `core/packages/std`；禁止宿主模块/`process.env`/`fetch`/`getDatabase`；当前 **28 文件 0 违规**；负例注入 express/process.env/fetch 必红。
- `code-size-ledger` 重打：移动后旧大文件路径下线、`core/packages/kernel/loop/{controller,checkpoint,repair-strategy}` 入册（72 文件 / 70,761 行不变）；`checkjs` 131/131 存量、`knip` 433 键无新增、`arch-cycles` 0 环。

## 4. 验证结果

- HK-01 `test/agent-kernel-sdk-s1.test.mjs` **6/6**（shim 同源、边界门禁正负例、ports、state、runtime golden、宿主锚点）。
- Golden `scripts/agent-kernel-sdk-s1.mjs` → `KERNEL-SDK-S1.json` **8/8**（package surface / shims / boundary / ports / state / runtime / host+packaged path / kernel files concentrated）。
- 回归：loop×8 + harness v2 + redaction + S1/S0 HK **758/758**；Harness v2 Golden Task 集实测复跑 **6/6**（`--no-baseline`，allPass 4/4）——抽包后行为零变化。
- 静态门禁：`quality:lint` 0 error；`quality:lint:ledger` PASS（production warnings 1462→1460 下调，旧 loop-controller 抑制条目随实现迁移 prune）；`gate:checkjs`/`quality:knip:check`/`gate:arch-cycles` PASS；`closeout` 28/28；0 新依赖；18 项 WIP 零触碰。

## 5. 如实缺口

1. 首批只抽取 loop×8 + redaction + harness 纯模块×3；providers（llm-providers）、tools-executor、loop-orchestrator 等宿主耦合模块仍留宿主，后续批次经 ports/adapter 迁移。
2. 旧路径保留薄 re-export shim；「单一真源」由 shim 同源断言 + 无实现标记断言守护。
3. packaged 路径仅配置/源码断言，未重打完整安装包（G0 边界）。
4. 真实 Provider 与 S3 对外发布不在本包。

G0 永久 maintained · G1 进行中（六序按令推进）。
