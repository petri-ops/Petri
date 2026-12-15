# EVAL-1 验收证据（2026-12-15）

- 工作包：`EVAL-1-HOST-SDK-EVAL-GATE-2026-12-15`
- 依据：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；OBS-1 已收口，现在继续 EVAL-1」；定义与验收见规划 §P0 EVAL-1（依赖 OBS-1 指标/成本口径）。
- 代码提交：`638902c8f`；收口提交：本次收口 commit
- 性质：仅 EVAL-1；未启动 REL-1 等后续包；0 新依赖；不改 protocol v1 冻结 schema；不发布/不建独立仓/不操作阿里云；未运行真实模型（默认关闭，待 owner Q2 拍板）；并发 notes WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 评估/门禁脚本 | `scripts/host-sdk-eval.mjs` | 7 场景本地确定性 suite（protocol_handshake/task_flow/tool_callback/approval_flow/cancel_flow/reconnect_flow/resume_flow）+ 可选真实模型小样本（`--include-real`，须 `HOST_SDK_EVAL_REAL_OPT_IN=1` + 凭据 env + 成本/令牌上限）；基线生成（`--write-baseline`，3 采样中位）；`evaluateEvalGate` 纯函数；CLI exit 0/1/2 |
| 基线 | `test/host-sdk-eval-baseline.json` | schema v1；binding（sourceCommit 溯源 / node / protocolVersion 1 / protocol v1 schema SHA `ffcb842c…e483`）；7 场景 median/samples/tolerance 200%/absoluteSlack 750ms；budgets（minSuccessRatePct=100、maxTotalTokens=69、maxCostCNY=0） |
| HK-01 测试 | `test/host-sdk-eval.test.mjs` | 3 tests：基线绑定可复现；红/绿样本（成功/延迟/token/成本/成功率/缺场景/schema/Node/commit 漂移）；CLI 门禁绿 + OBS-1 口径对账 + 超预算红样本 + 真实模型 opt-in 拒绝 |
| 脚本/治理 | `package.json`、`test/impact-map.json` | `eval:host-sdk` / `eval:host-sdk:gate` / `eval:host-sdk:baseline`；`eval-1-host-sdk` impact rule（classifiesScripts）；计划文档 `docs/eval-1-host-sdk-gate-2026-12-15.md` |
| 评估/门禁证据 | `acceptance/eval-1-host-sdk-2026-12-15/EVAL-REPORT.json`、`EVAL-GATE-RESULT.json` | 7/7 PASS、success=100%、tokens=69、costCNY=0、p95≈60ms；gate ok=true（sourceCommit drift warning 仅溯源，不阻断）；无凭据字段 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **3/3 PASS** | `node --test test/host-sdk-eval.test.mjs` |
| 评估套件/门禁 | **PASS** | `node scripts/host-sdk-eval.mjs --gate`：7 scenarios / success=100% / tokens=69 / costCNY=0 / p95≈60ms；报告 `summary` 的 successRate/usage/latency 与 OBS-1 snapshot 一致；红样本（超延迟/场景失败/超 token/超成本/成功率不足/缺场景/schema 不符/Node 不符）均判红；超预算基线 CLI exit 1 |
| 真实模型门控 | **PASS（默认拒绝）** | `--include-real` 无 `HOST_SDK_EVAL_REAL_OPT_IN=1` 时 exit 2 并提示；凭据仅 env、不入报告/日志/仓库；真实调用本轮未执行（Q2 待 owner 拍板） |
| 定向回归 | **PASS** | closeout `test:changed` nodeTests=69（461 tests：460 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；含 eval-1、obs-1、kernel-protocol-loopback/host-tools/cutover、host-sdk-h1..h5 等 |
| 边界/静态门 | **PASS** | boundary kernel 75 / adapters 41 / host 35 0 违规；`quality:types`；`quality:lint:ledger`（181 实际 / 116 条台账，warnings 2371 未涨）；`quality:knip:check`（351 键）；`gate:code-size`（73 文件/70766 行）；`gate:tracked-consistency`（5174 引用）；`gate:checkjs`/`gate:console`/`gate:silent-catch` PASS |
| 文档治理 | **PASS** | `docs:check` 工作树 709 registered（含并发 notes WIP）；clean 提交树 708/690 PASS；registry/README/readings/impact-map 同步 |
| closeout | **PASS（exit 0，29/29）** | 代码+文档 staging 跑：`test:changed` changed=116 / nodeTests=69（461 tests：460 pass / 0 fail / 1 skip）+ 前端 7/7；post-h9 contracts 11 文件 187 项 PASS；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED（如实标注，不算 PASS；OBS-1 完整跑时两门 PASS）；report-only `quality:perf`/`quality:ear` 既有红；日志 `CLOSEOUT-CODE-STAGE.log.gz`；收口文档定稿后最终跑 `npm run closeout -- --gate eval:host-sdk:gate` **30/30 PASS（exit 0）**：changed=119 / nodeTests=61（415 tests：414 pass / 0 fail / 1 skip）+ 前端 7/7；post-h9 187；`eval:host-sdk:gate` PASS（7 场景/100%/69 tokens/0 cost/p95≈63ms）；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED 如实标注；日志 `CLOSEOUT-FINAL.log.gz` |

## 3. 待 owner 拍板 / 遗留限制

- **Q2 真实模型评测**：当前默认不运行，仅提供 opt-in 门控（`HOST_SDK_EVAL_REAL_OPT_IN=1` + DeepSeek 凭据 + `HOST_SDK_EVAL_REAL_MAX_COST_CNY`/`MAX_TOTAL_TOKENS` 上限）；是否把真实模型小样本纳入正式发布基线及成本上限待 owner 裁决。
- 延迟基线来自本地确定性 mock/真实回环路径（本机 Node `v24.16.0`），跨机器/高负载数值不可直接比较；阈值用 200% 相对容差 + 750ms 绝对地板；成本预算为本地 mock（costCNY=0），无真实模型成本基线。
- 评估集不覆盖真实云部署/多副本/公网环境；未接入 REL-1 版本 pin/灰度/回滚（后续包未启动）。
- 未发布/未建独立仓/未操作阿里云；protocol v1 schema 与 OBS-1 既有语义未改；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
