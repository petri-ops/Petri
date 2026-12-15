# EVAL-1 Host SDK 评估门禁与性能/成本基线（2026-12-15）

- **工作包**：`EVAL-1-HOST-SDK-EVAL-GATE-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；OBS-1 已收口，现在继续 EVAL-1」；定义与验收见规划 §P0 EVAL-1（依赖 OBS-1 指标/成本口径）。
- **状态**：`completed`（代码 `638902c8f` + 本收口提交；`DONE-VERIFIED`）
- **范围**：可重复的发布前评估集（7 个本地确定性场景：协议握手 / 任务流 / 工具回调 / 审批 / 取消 / 重连 / 恢复）+ 可选真实模型小样本（默认关闭、须显式 opt-in）；记录成功率/延迟/输入输出 token/成本（复用 OBS-1 `normalizeUsage`/`latencyStats`/schema v1 snapshot）；基线 JSON + 阈值门（成功/延迟/token/成本/绑定校验）；接入发布前检查脚本与 closeout 可选项（`npm run closeout -- --gate eval:host-sdk:gate`，不替代既有必跑门）。
- **非目标**：不启动 REL-1 及后续包；不改 protocol v1 冻结 schema；不新增依赖（Q11 默认不加）；不改 OBS-1 已冻结行为/审计真相；不发布/不建独立仓/不操作阿里云；不默认调用真实模型；并发 notes WIP 不提交。

## 1. 设计口径（默认处理 Q1–Q11 相关未决点）

- **评估集（本地确定性，mock provider + 真实 protocol loopback + 第二宿主 Web Host）**：
  1. `protocol_handshake`：client → loopback `connect()` 握手/能力/feature 断言；
  2. `task_flow`：无工具简单任务完成 + usage；
  3. `tool_callback`：`echo` 宿主回调 + 工具耗时 + usage；
  4. `approval_flow`：Web Host 任务 → 待审批 → 批准 → 完成 + usage；
  5. `cancel_flow`：Web Host 待审批任务 → 取消 → `cancelled`；
  6. `reconnect_flow`：drop proxy 断开首个 SSE → client 重连 → 完成 + `reconnectAttempts`；
  7. `resume_flow`：`resumeTaskId` 恢复前序任务 → 完成并带 resume 标记。
- **可选真实模型小样本（`--include-real`）**：默认拒绝；须同时满足 `HOST_SDK_EVAL_REAL_OPT_IN=1`（owner 授权）+ `KERNEL_PROTOCOL_MODEL_API_KEY`/`DEEPSEEK_API_KEY` + 成本/令牌上限（`HOST_SDK_EVAL_REAL_MAX_COST_CNY` 默认 0.05、`HOST_SDK_EVAL_REAL_MAX_TOTAL_TOKENS` 默认 2000；模型默认 `deepseek-flash`，仅 `api.deepseek.com`）；超预算判红；凭据只从 env 读取、不进报告/日志/仓库；本轮未运行真实模型（**待 owner 拍板真实模型评测是否纳入发布基线及成本上限**）。
- **基线与绑定**：`test/host-sdk-eval-baseline.json`（kind `host-sdk-eval-baseline`，schema v1）；`binding` 记录 `sourceCommit`（溯源）、`node`、`protocolVersion:1`、`protocolSchemaSha256`（当前 `ffcb842c…e483`）；gate 硬校验 protocol v1 schema SHA + Node 版本 + protocolVersion（schema/Node 漂移 fail-closed），`sourceCommit` 漂移仅 warning。基线由 3 次采样中位生成。
- **阈值/预算默认**：每场景延迟阈值 = `max(medianMs × (1 + tolerancePct 200%), medianMs + absoluteSlackMs 750ms)`；预算 `minSuccessRatePct:100`、`maxTotalTokens` = 基线采样最大总 token（本地 mock 69）、`maxCostCNY` = 基线采样最大成本（本地 0）；任一场景失败/缺失/超延迟、成功率不足、token/成本超预算 → 门禁失败（exit 1）；基线缺失/无效/绑定不符 → fail-closed（exit 2 或 gate failures）。
- **OBS-1 口径一致**：评估内部用 `createObservability({service:'host-sdk-eval'})` 记录每个场景 task 起止/usage/duration；报告 `summary` 的 successRate/usage/latency 直接取自 OBS-1 snapshot 的 counts/usage/latencyMs.task；`observability` 字段保存完整 snapshot 供对账；场景 `usage` 用 `normalizeUsage` 归一。
- **接入方式**：新增 npm 脚本 `eval:host-sdk`（运行报告）、`eval:host-sdk:gate`（基线门禁）、`eval:host-sdk:baseline`（显式重打基线，默认 3 采样）；closeout 可选 `npm run closeout -- --gate eval:host-sdk:gate`；报告可落 `acceptance/eval-1-host-sdk-2026-12-15/`。不改 closeout 默认门链。

## 2. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 评估/门禁脚本 | `scripts/host-sdk-eval.mjs` | 7 场景 suite + 可选真实模型 opt-in + 基线生成 + `evaluateEvalGate` 纯函数 + CLI |
| 基线 | `test/host-sdk-eval-baseline.json` | schema v1；binding（commit/node/protocol/schema sha）、7 场景中位/容差、token/cost 预算 |
| HK-01 测试 | `test/host-sdk-eval.test.mjs` | 基线绑定可复现、红/绿阈值样本、CLI 本地门禁绿/超预算红、真实模型默认拒绝；核对 summary 与 OBS-1 snapshot 一致 |
| npm 脚本/impact-map | `package.json`、`test/impact-map.json` | `eval:host-sdk` / `:gate` / `:baseline`；`eval-1-host-sdk` 规则（含脚本分类） |
| 证据 | `acceptance/eval-1-host-sdk-2026-12-15/` | 评估报告、门禁结果、红样本、closeout 记录 |

## 3. 验收

- HK-01 `node --test test/host-sdk-eval.test.mjs` 3/3；`npm run eval:host-sdk:gate` 绿且报告与 OBS-1 snapshot 口径一致；红样本（延迟/失败/超预算/绑定不符/缺场景）拒绝。
- 基线可复现：3 采样生成；`binding` Node/协议 schema SHA 与当前一致；报告 `binding` + Node 版本记录；同一 commit 可重跑对比。
- 定向回归：`obs-1-observability`、`kernel-protocol-loopback/host-tools/cutover`、`host-sdk-h1..h5` 等全绿。
- 边界/静态门：`gate:kernel-boundaries` 0 违规；`quality:lint:ledger`（无新增 warnings）、`quality:knip:check`、`gate:code-size`、`gate:tracked-consistency`、`gate:checkjs`、`docs:check` PASS；`closeout` 全绿。
- 治理回写：plan/roadmap/handoff/audit、registry/readings、impact-map、证据；代码与收口 commit 分离；并发 notes WIP 不提交。

**验收结果（2026-12-15）**：HK-01 `test/host-sdk-eval.test.mjs` **3/3**；本地 suite/gate `node scripts/host-sdk-eval.mjs --gate` PASS（7 scenarios / success=100% / tokens=69 / costCNY=0 / p95≈60ms；summary 与 OBS-1 snapshot 一致；红样本全拒）；真实模型 `--include-real` 无 opt-in exit 2（未运行）。定向回归：closeout `test:changed` nodeTests=69（461 tests：460 pass / 0 fail / 1 skip）+ 前端 7/7，含 obs-1、kernel-protocol-loopback/host-tools/cutover、host-sdk-h1..h5；post-h9 11 文件 187 项 PASS。边界 75/41/35 0 违规；lint ledger 181/116 warnings 2371 未涨；knip 351；code-size 73/70766；tracked-consistency 5174；`docs:check` 工作树 709 registered（clean 提交树 708/690）PASS；`closeout` 29/29 PASS（`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED 如实标注；report-only perf/ear 既有红）。收口文档定稿后最终 `npm run closeout -- --gate eval:host-sdk:gate` **30/30 PASS（exit 0）**：changed=119 / nodeTests=61（415 tests：414 pass / 0 fail / 1 skip）+ 前端 7/7；`eval:host-sdk:gate` PASS（7 场景/100%/69 tokens/0 cost/p95≈63ms）；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED 如实标注。证据 `acceptance/eval-1-host-sdk-2026-12-15/`（EVAL-REPORT/EVAL-GATE-RESULT/EVIDENCE/CLOSEOUT-*.log.gz）。

## 4. 待 owner 拍板的点（不阻塞本轮本地 EVAL-1）

- **Q2 真实模型评测**：是否允许把真实模型小样本（DeepSeek `deepseek-flash`）纳入正式发布基线、以及成本上限/调用上限；当前默认不运行、仅保留 opt-in 门控与测试。评估集范围本轮固定为 7 个本地确定性场景（可后续扩展）。

## 5. 遗留/限制（预期）

- 延迟基线来自本地 mock/进程内真实路径，数值随机器负载波动；延迟阈值用 200% 相对容差 + 750ms 绝对地板，成本预算为本地 mock（costCNY=0）；真实模型成本基线待 Q2 裁决后按 owner 预算重建。
- 评估集不覆盖真实云部署/多副本/外部网络；未接入 REL-1 版本 pin/灰度/回滚（后续包）。

G0 永久 maintained · G1 进行中（六序按令推进）。
