# UPG-P1-04 模型路由与成本账本（M）— 收口证据

- 日期：2026-12-15；基线：`main@121f9c7f6`（UPG-P1-03 收口提交）；用户连续推进终局发令：「行，按 P1-02 开始连续推进」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；观感零代签（UI-759 `in_progress`）；0 新依赖；不绑定单一供应商（路由/回退沿用既有 provider 无关 ModelGateway）。
- 证据：本文件 + `UPG-P1-04-MODEL-ROUTING-COST.json`（Golden 7/7 门禁）+ `test/upg-p1-04-model-routing-cost.test.mjs`（HK-01 **7/7**）。

## 1. 任务级成本归因与估算（单账本 ai_usage）

- **taskId 全链归因**：`loop-orchestrator` → `provider-turn` telemetry 携带 `taskId`；DeepSeek/OpenAI-compatible/Anthropic/Responses/DashScope vision/DashScope embedding 及 LLM retry 遥测均落 `ai_usage.task_id`（此前 provider 使用记录漏 task_id，`/api/ai/usage-task` 恒为空）。`summarizeTaskUsage` 增补 cache/成本/失败/模型分解字段；新增 `listRecentTaskUsage` 最近任务账本聚合（user 隔离 + tasks 状态 LEFT JOIN，缺表降级不伪造）。
- **成本估算写时落库**：`ai-usage-helper` 新增 `estimateCostCNY` 注入（server-main 注入 `helpers/ai-usage.estimateCostCNY`）；各 provider 在 `recordAiUsage` 时按模型定价表写入 `cost_cny` 与 `cost_status=estimated`（未知模型走兜底价并如实标 estimated；直接调用 `recordAiUsage` 不传 cost 仍维持 unknown → 既有测试/诚实口径不变）；`estimateCostCNY` 支持 cacheReadTokens 按 `cacheHit` 价折算。

## 2. 任务级成本账本 UI

- 后端 `GET /api/ai/usage-mine` 新增 `tasks`（最近 10 个有 `task_id` 的任务：calls/tokens/estimatedCostCny/costStatus/status/lastAt 等）；`GET /api/ai/usage-task` 现返回真实归因数据（输入输出/cache/总 token/成本/成本口径/模型分解/rounds）。
- 前端 `UsageCostPanel` 在既有「用量与成本」面板新增「任务级成本账本（最近 N 个任务）」：短 taskId、调用次数、状态、¥ 成本、tokens、partial 标注；无任务时不占位；沿用既有样式，无新布局/路由/控件体系。UI-759 记 `in_progress`（观感待 owner 过目，零代签）。
- 新前端测试 `UsageCostPanel.test.tsx` 2/2。

## 3. 按任务路由 / 回退（强模型规划、便宜模型执行/摘要）

- 新增 `helpers/model/task-routing.js`（只读解析面）：`taskKind → 网关角色`（`plan→planner`、`execute→agent`、`summary→summary`、`report/explanation/chat/vision/embedding` 同既有角色），`resolveTaskRoute(taskKind)` 复用既有 `model_role_bindings` / `model_fallback_bindings` 与 `fallbackEnabled`，输出主模型 + 回退候选（沿用既有 provider 无关 ModelGateway，不绑定单一供应商）。
- `callModelTask` 支持 `taskKind`（未传 role 时按映射取角色）；既有 `callModelTask({role})` 调用方语义不变。
- Golden 实测（确定性假 provider）：
  - 角色绑定 `planner=strong-p(strong-model)`、`agent/summary=cheap-p(cheap-model)` → `resolveTaskRoute('plan')` 命中 `strong-model`，`resolveTaskRoute('execute'/'summary')` 命中 `cheap-model`；实际 `callModelTask(taskKind:'plan')` 调 strong、`taskKind:'summary'` 调 cheap。
  - 回退：summary 主 profile 返回 503 → 自动切换备用 profile 成功（`failing→ok`，`modelRouting.fallbackFrom=fail-p`、`profileId=ok-p`、`role=summary`）。

## 4. 任务响应缓存（降本）

- `helpers/model/model-tasks.js` 进程内确定性响应缓存（TTL 10 分钟、最多 200 条、LRU 触碰）：key = role + profileId + userId + 完整 body（messages/temperature/maxTokens/response_format/parameters）的 SHA-256；只缓存成功响应（错误不入缓存）；`telemetry.cache:false` / `noCache` 可绕过；暴露 `getModelTaskCacheStats/clearModelTaskCache`。
- **Golden 成本对照**（`scripts/lib/upg-p1-04-cache-probe.mjs`：4 个不同摘要输入 × 3 轮 = 12 次 `callModelTask`，同一假 provider；v2 vs 基线 `git archive 121f9c7f6` 临时副本）：
  - v2 外呼 **4 次 / 624 tokens**（缓存命中 8 次）；基线 **12 次 / 1,872 tokens**；token 降幅 **66.7%**；同价估算成本 ¥0.000911 vs ¥0.002733。
- **任务账本端到端**（隔离后端 + mock provider 返回 `usage{prompt_tokens:120, completion_tokens:30}`）：任务完成 `done`；`/api/ai/usage-task` 返回 calls=1 / tokens=150 / `estimatedCostCny=¥0.0003` / `costStatus=estimated` / 模型分解非空；`/api/ai/usage-mine.tasks` 列出该 taskId。

## 5. 验证

- HK-01：`node --test test/upg-p1-04-model-routing-cost.test.mjs` **7/7 PASS**（缓存命中/错误不缓存/禁用透传；taskKind 路由 + 实际模型选择；503→备用回退溯源；成本估算含缓存读价；任务账本聚合/用户隔离/partial 口径；证据门禁）。
- Golden：`node scripts/upg-p1-04-model-routing-cost.mjs` 门禁 **7/7 allPass**。
- 相关回归：ai-usage-project / ai-usage-provider / model-gateway / model-profile / block455-gateway-model-binding / block455-model-capabilities / block56-model-fallback / block95-b2-compaction / item88-workbench-wave1 / block37-llm-io-transcript 共 **86/86**。
- 收口触发面：`block38-agent-task-resume` 既有夹具按 W5-04 归属语义修正（`insertAgentTask` 可选 `ownerInstance` 注入上一实例遗留行，测试 **9/9**；默认仍写本实例戳，产品行为零变更）。
- 门禁：`closeout` 全绿；`quality:types` PASS；0 新依赖；18 项 WIP 零触碰。
- 如实缺口：① mock/确定性假 provider 只验证缓存、路由、回退与账本机制，不代表真实模型质量或外部真实账单；② 成本为估算（AI_PRICING，未知模型兜底价并标 estimated）；③ 未接真实外部供应商/本地模型推理实测（provider 无关路由/回退由既有 ModelGateway + 假 provider 覆盖）；④ `UsageCostPanel` 任务账本观感待 owner 实机过目（UI-759 in_progress）。

## 6. 文件变更（显式清单）

- 新增：`core/petri-server/helpers/model/task-routing.js`、`scripts/lib/upg-p1-04-cache-probe.mjs`、`scripts/upg-p1-04-model-routing-cost.mjs`、`test/upg-p1-04-model-routing-cost.test.mjs`、`frontend/src/components/desktop/DesktopSettingsPanel/sections/UsageCostPanel.test.tsx`、`acceptance/upgrade-2026-12-14/UPG-P1-04-EVIDENCE.md`、`acceptance/upgrade-2026-12-14/UPG-P1-04-MODEL-ROUTING-COST.json`。
- 修改：`core/petri-server/helpers/model/model-tasks.js`、`core/petri-server/helpers/ai-usage.js`、`core/shared-backend/ai-usage-helper.js`、`core/shared-backend/index.js`、`core/shared-backend/llm-providers/{deepseek,anthropic,responses,dashscope,dashscope-vision}.js`、`core/petri-server/server-main.js`、`core/petri-server/loop-orchestrator.js`、`core/petri-server/helpers/loop-orchestrator/provider-turn.js`、`core/petri-server/helpers/agent-resilience.js`、`core/petri-server/agent-runner.js`、`core/petri-server/routes/ai-misc.js`、`frontend/src/components/desktop/DesktopSettingsPanel/sections/UsageCostPanel.tsx`、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG / UI 台账 UI-759）。

G0 永久 maintained · G1 进行中（六序按令推进）。
