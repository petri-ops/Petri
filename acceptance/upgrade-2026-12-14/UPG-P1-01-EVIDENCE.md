# UPG-P1-01 Harness v2（L）— 收口证据

- 日期：2026-12-15；基线：`main@0cfdec7cf`（UPG-P0-05 收口提交）；用户发令：「UPG-P1-01 Harness v2  开整，整完」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；观感零代签（本包无 UI 视觉变更，不占 UI 台账段）；G1+ 不碰；0 新依赖；不新增并列入口（新增 `GET /api/ai/agent/task/:taskId/harness` 为既有任务域只读观测端点）。
- 证据：本文件 + `UPG-P1-01-HARNESS-V2.json`（Golden Task 集 v2 vs P0-05 基线全量实测，8/8 门禁）+ `test/upg-p1-01-harness-v2.test.mjs`（HK-01 **16/16**）。

## 1. 主链 Plan → Execute → Verify（真运行时接线）

- **统一三档审批分级**（`helpers/harness/approval-tiers.js` + `agent-tool-policy.js#enrichDecisionWithTier` + 拦截器 `approvalFields`）：
  - `read` 只读自动放行 / `write` 写入按访问档位与策略 / `destructive` 破坏级确认（动态防护、R3、MCP destructiveHint 一律确认）＋用户规则 first-match 归因（require-ack / deny / allow / observe）。
  - 拦截/放行结果附带 `approvalTier / tierRequirement / tierReasonCode / tierExplanation`（审批卡仍走既有 guard-ack / requestId 可中断通道，解释文案结构化）。
  - 不改变既有 allow/deny 语义（`decideAgentToolCall` 纯函数基线测试逐字节不变，分级在 `enrichDecisionWithTier` 附加）。
- **每产物验证 + 失败重试/回滚 + 可解释失败**（`helpers/harness/artifact-verify.js` + `harness-state.js` + `helpers/loop-orchestrator/harness-integration.js`）：
  - 变更前 pre-image 快照；`workspace_write` / `workspace_replace` 落盘后校验（exists / result_sha256 / content_sha256 / content_bytes / new_text_present / content_changed）。
  - 验证红：自动回滚 pre-image → 同参重试 1 次 → 仍失败回滚并返回 `artifact_verification_failed`（结构化 code/title/summary/nextAction），事件 `harness_artifact_verified` / `harness_verification_failed` / `harness_approval_tier` / `harness_failure`。
  - 任务级验收契约 `context.verification[]`（`file_exists / file_contains / file_sha256 / file_min_bytes`）作为决策投票门：模型收尾前 `checkHarnessVerifyGate` 校验，红则注入原因并**自动重试**（上限 `MAX_VERIFY_RETRIES=2`），耗尽后 post-turn 判 `block`（禁假绿；`VERIFY_RED_BLOCK`）。
  - Plan 缺口进 loop 迭代 `goalGapIds`（`collectPlanGoalGaps`，活动计划未完成步骤），活动计划/步骤状态经可观测端点投影。
- **审批分级 + 用户规则**：`golden-approval-tiers` 实测 read 自动、write 自动（full 档）、`protected/**` 用户规则 require-ack → 放行一次后同参重试成功、`format C: /q` 破坏确认 → 拒绝未执行（裁定 approve + deny 均留痕）。

## 2. 长任务 checkpoint / resume、崩溃恢复、幂等、可观测

- **主链 LoopRun**：primary + 项目会话 + taskId 在 loop 起点即建 LoopRun（不再等 `run_tool`）；迭代 checkpoint 扩展 `harnessState` 字段（已验证产物 / 已完成动作动作键 / 契约 / 分级计数 / 失败记录），旧调用方不传即不出现（checkpoint 形状零变化）。
- **恢复幂等**：`completedActions` 记录 `workspace_write / workspace_replace / workspace_exec` 动作键；重启 resume 后从最新 checkpoint 回填（`context.harnessResume=true` 允许跨重启新 LoopRun 回填），重复副作用调用按动作键**幂等重放**并发 `harness_idempotent_replay`，不重复执行。
- **崩溃恢复（实机故障注入）**：golden-interrupt-resume 在第二条 provider 请求到达时 SIGKILL 后端 → 重启同库后端（启动清扫标 interrupted）→ `POST /api/ai/agent/task/:id/resume`（补充修复：重启后 resume 可能为首请求，冷加载 agent-runner 组合根；resume 指令/预览附 Harness 检查点摘要）→ 重放 `STEP-A` 命中幂等未重复追加 → 完成 `STEP-A` + `STEP-B` 各一次。
- **断网恢复**：`network-retry.js` 新增 `isTransientNetworkError`（合并 Node undici `fetch failed` 与 `error.cause.code/message`：`UND_ERR_SOCKET / other side closed / UND_ERR_CONNECT_TIMEOUT` 等）走既有瞬断重试通道。
- **后台任务可观测**：`GET /api/ai/agent/task/:taskId/harness`（`helpers/harness/run-summary.js`，仅归属用户可读）聚合 task_events + loop 账本 + harness checkpoint + 计划：`loop`（状态/迭代/幂等重放数/验证重试数/latestIteration）、`plan`、`artifacts`、`verification`、`approvals`（tiers/tierEvents/pending/resolved）、`failures`（结构化解释）、`resumable`。

## 3. Golden Task 集实测（v2 vs P0-05 基线）

运行：`node scripts/upg-p1-01-harness-v2.mjs`（隔离临时数据/DB + 隔离后端 + 本地脚本化 OpenAI-compatible mock provider；无真实模型、无 Electron 窗口）。基线：`git archive 0cfdec7cf` 解到临时目录（非 worktree）+ 同任务/同判据/同脚本 provider 复跑。约 214s（6 任务 × 2 模式）。

| 任务 | 维度 | v2 | 基线 (0cfdec7cf) | 关键实测 |
| --- | --- | --- | --- | --- |
| golden-plan-verify | plan-execute-verify | PASS 4/4 | PASS 4/4 | plan 已建且 2 步 done；report.md 校验通过 `harness_artifact_verified` |
| golden-verify-retry | verify-retry | PASS 2/2 | FAIL 1/2 | 验收红→自动重试（verificationRetries=1）→写 FINAL-GOOD 通过；基线停在 DRAFT-BAD |
| golden-verify-fail | explainable-failure | PASS 3/3 | FAIL 1/3 | 重试 2 次耗尽 → `block/VERIFY_RED_BLOCK` + `verification_contract_failed` 解释；基线无摘要/无会话锁定 |
| golden-approval-tiers | approval-tiers | PASS 5/5 | PASS 5/5 | 裁定 approve+deny；tiers read1/write3/destructive1；破坏级 `confirm` 事件；受保护写入放行一次 |
| golden-interrupt-resume | interrupt-resume | PASS 3/3 | FAIL 0/3 | 中断→resume→幂等重放（idempotentReplays=1）→journal 精确 `STEP-A,STEP-B`；基线 resume 冷启动失败（status=0 超时）且无 checkpoint |
| golden-network-recovery | network-recovery | PASS 3/3 | PASS 3/3 | 脚本首请求断连后恢复写入；基线既有重试亦覆盖此路径（如实并报；v2 补 undici cause 识别单测） |

**指标对比**（`UPG-P1-01-HARNESS-V2.json`）：
- 任务成功率：v2 **6/6 = 100%**；基线 3/6 = 50%（**+50pp**）。
- 中断恢复成功率（recovery 任务）：v2 **2/2 = 100%**；基线 1/2 = 50%。
- 每任务人工干预次数（= 审批裁定次数 + 失败后需人工重跑/修正记 1）：v2 **0.333**（2/6）；基线 0.833（5/6）（**−60%**）。
- 失败可解释率（失败场景任务有结构化解释）：v2 **1/1 = 100%**；基线 0/1 = 0%。
- 判据门禁 **8/8 全绿**：v2 全任务通过 / 恢复 100% / 失败可解释 / plan 产物已验证 / 成功率提升 / 人工干预下降 / 恢复率提升 / 可解释性提升。

## 4. 验证

- HK-01：`node --test test/upg-p1-01-harness-v2.test.mjs` **16/16 PASS**（审批分级 / 产物验证/回滚 / 运行态重试回滚+checkpoint+幂等恢复+失败解释 / 网络瞬断识别 / runLoop 验收红自动重试集成 / resume+观测端点契约 / 证据门禁）。
- 定向回归：loop/evals 族 **124/124**、审批族 **71/71**、loop-orchestrator 契约与 ratchet **38/38**（锚点留因：loop-orchestrator 963→962（收紧：`_loopPersistPhase` 迁 run-persistence 抵消增量并摘除未用 import）；run-persistence 352→391；post-turn 401→444；新增 harness-integration 304）。
- 门禁：`gate:code-size` PASS（台账 72 文件，总行 70,759；较 P0-05 70,762 再降 3）；`quality:lint` 0 errors + `quality:lint:ledger` PASS（warnings 2403→2386，P1462/T396/S528 未上涨）；`quality:types` PASS；`quality:arch` PASS（R1–R5 无违规）；`gate:arch-cycles` PASS（0 新环）；`quality:knip:check` PASS。
- 收口：`npm run closeout` **28/28 阻塞门全绿**；`test:changed` node **1,939 tests（1,936 pass / 0 fail / 3 skip）** + 前端 **38 文件 / 286 tests**；`docs:check` PASS（688）；`ui:audit:check` PASS；`docs:reconcile` unregistered 0 / validation issues 0（136 项 archive candidates 为既有存量，存在未知 WIP 不批量搬，本轮零新增处理）；18 项既有未跟踪 WIP 零触碰；0 新依赖；无 UI 视觉变更（无截图/观感项）。
- 如实缺口：① mock 脚本化 provider 只证机制，不代表真实模型质量/资格；② 基线网络恢复任务也通过（既有重试已覆盖该路径，v2 新增 cause 识别为加固）；③ 基线中断恢复失败含 P0-05 冷启动 kernel-registry 既有缺陷（resume 作为重启后首请求未加载组合根）——v2 已在 server-main（ai-bridge 计划表就绪后）启动预加载修复并验证；④ 未跑全量 `test:all` / `closeout:full` / packaged / 真实 Provider。

## 5. 文件变更（显式清单）

- 新增：`core/petri-server/helpers/harness/{approval-tiers,artifact-verify,harness-state,run-summary}.js`、`core/petri-server/helpers/loop-orchestrator/harness-integration.js`、`core/petri-server/routes/ai-agent/harness.js`、`scripts/upg-p1-01-harness-v2.mjs`、`scripts/lib/upg-p1-01-golden-tasks.mjs`、`test/upg-p1-01-harness-v2.test.mjs`、`acceptance/upgrade-2026-12-14/UPG-P1-01-EVIDENCE.md`、`acceptance/upgrade-2026-12-14/UPG-P1-01-HARNESS-V2.json`。
- 修改：`core/petri-server/loop-orchestrator.js`、`core/petri-server/helpers/loop-orchestrator/{post-turn,run-persistence}.js`、`core/shared-backend/loop-checkpoint.js`、`core/petri-server/agent-tools/{agent-tool-policy,agent-tool-interceptor}.js`、`core/petri-server/helpers/decision/reason-codes.js`（审批分级原因码注册）、`core/petri-server/helpers/web/network-retry.js`、`core/petri-server/routes/ai-agent/{resume,index}.js`、`core/petri-server/server-main.js`（启动预加载 agent-runner 组合根，修复重启后冷 resume）、`test/loop-orchestrator-subdomains.test.mjs`（锚点重锚留因）、`test/impact-map.json`（规则 upg-p1-01-harness-v2）、`acceptance/block-92/size-baseline.json`（尺寸账本重打）、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG）。

G0 永久 maintained · G1 进行中（六序按令推进）。
