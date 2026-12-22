# REAL-TASK-BASELINE Phase 0（验证准备包 · 零 SQLite 迁移）

- **状态**：`spec_ready / awaiting_owner_real_run`（诚实声明：**本目录不含任何真实 Provider 执行结果**，禁止把合成夹具冒充真实验证证据）。
- **前置基线**：`main@f2847ecc6`；校验器真源：`server/domain/evidence-graph-schema.js`（HK-01：`test/evidence-graph-schema.test.mjs`）。
- **目标**：用 3 个贴近日常痛点的真实任务记录 **5 项结果指标基线**，并验证 `Question / Claim / Limitation / EvidenceLink` 最小模型是否解决真实「跨任务反查/矛盾追踪」痛点（止损判据：痛点 `< 2` 次则不建 SQLite 表、不建 Graph UI）。

## 3 个真实任务规格（替换玩具用例）

| # | 任务类型 | 任务内容（待 owner 指定或按缺省执行） | 必核 EvidenceLink |
| --- | --- | --- | --- |
| 1 | 工程修复 | 一次带回归测试的真实 Bug 修复（含多文件定位 + 实测回归） | `Claim("根因在 X 且已验证")` → `loop_evidence` / 测试日志 + 未验平台 `env_drift` `Limitation` |
| 2 | 领域分析 | 一次 `bio`（如 DESeq2）或 `cad3d` 真实分析 | `statisticalFacts`、`figure`、DOI `citation-verify`、`Limitation("样本量/缺对照")` 同链挂载 |
| 3 | 文档/论文改写 | 一次 `paper-writing` 真实稿件改写 | 每条事实性 `Claim` 锚定原文/来源；无来源断言强制披露 `unverified_source` |

## 5 项结果指标（写入 `baseline-template.json` 副本）

1. `firstPassSuccess`：一次通过率（含假成功拦截）
2. `recoveredSuccess`：失败重试/恢复后的最终完成率
3. `humanInterventions`：单任务人工介入次数（审批 / 追问）
4. `invalidLoops`：无效动作数（重复读 / 触发 `loop_guard`）
5. `costLatency`：总 token、端到端耗时 ms、首条有效证据时间 ms

## 目录说明

- `baseline-template.json`：空模板（所有实测字段为 `null`，等待真实运行填充）
- `evidence-graph-example.json`：**仅 schema 校验夹具**（明确标记 `syntheticFixture: true`，不构成真实任务证据）
