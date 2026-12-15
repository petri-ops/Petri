# UPG-P2-03 Learning loop（M）— 收口证据

- 日期：2026-12-15；基线：`main@829199568`（UPG-P2-02 收口提交）；用户连续推进发令：「可以的 直接整完UPG-P2」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；0 新依赖；本地 opt-in、默认不出本机；不碰 G1+。
- 证据：本文件 + `UPG-P2-03-LEARNING-LOOP.json`（Golden **10/10** 门禁）+ `test/upg-p2-03-learning-loop.test.mjs`（HK-01 **6/6**）。

## 1. 本地轨迹采集（opt-in、默认不出本机、可验证隐私承诺）

- `helpers/learning/learning-loop.js`：
  - `readPrivacyState / setCaptureOptIn`：`<dataDir>/learning-loop/state.json`，默认 `captureOptIn:false`、`localOnly:true`、`redactSecrets:true`。
  - `captureSample(dataDir, {...})`：未显式 opt-in → `{ok:false, skipped:'opt_in_required'}` 且零文件写入；opt-in 后只写 `<dataDir>/learning-loop/samples/<date>.jsonl`（结构化摘要 + `redactSensitiveValue` 脱敏备注，不含原始消息正文）；`listSamples` 只读本地。
  - `verifyPrivacyPromise({dataDir})`：扫描模块源码无网络 import/fetch/http(s).request；默认 opt-in 关闭；写入根限定 `dataDir/learning-loop`；样本脱敏；未 opt-in 拒写探针通过 → 返回 checks/ok。
- API：`GET /api/harness/learning-loop`（隐私状态/承诺校验/候选/评测版本/incidents/lessons 计数）；`POST /api/harness/learning-loop/opt-in`（显式开关）。

## 2. 失败库（incident/lessons）→ 改进候选 → 人工批准 → 发布

- 复用既有 `incident-log`（真实失败落 `incidents`）、`lesson-distiller`（确定性聚类/提炼）、`lesson-store`（`lessons` 落库）。
- `distillIncidentsToLessons({sqlite})`：incidents → lessons → lesson-store upsert（返回 incidents/lessons/stored）。
- `createImprovementCandidates({dataDir, lessons})`：按 faultFamily 生成 `prompt/skill/tool` 候选（`cand_<hash>`），**始终 `pending_approval` / `requiresHumanApproval:true` / `autoPublish:false`**；候选账本 `<dataDir>/learning-loop/candidates.json`。
- `approveCandidate(dataDir, id, {approvedBy})`：仅 `pending_approval` 可批准，记录批准人与时间；未批准 `publishCandidate` 返回 `human_approval_required`；发布目标必须落在 `dataDir/learning-loop` 内（越界拒绝 `publish_target_outside_learning_loop`）；发布写 `publishedPath` + sha256。
- API：`POST /api/harness/learning-loop/candidates/:id/approve`、`.../publish`（仅已批准；发布固定写受控本地目录，不接受任意路径）。

## 3. 版本化评测报告（逐版本分数可对比）

- `recordEvalReport(dataDir, {version, suite, provider, tasks})`：写 `<dataDir>/learning-loop/evals/<version>.json`（passed/total/score/tasks/criteria）；`listEvalReports`；`compareEvalReports(dataDir, vA, vB)` 输出 scoreBefore/After/scoreDelta + 逐任务 improved/regressed/unchanged/new。
- Golden 闭环实测（隔离临时 DB/数据目录、零网络）：
  - closure 任务 v1（prompt 缺修复规则）：按既有 `evaluateCriterion`（`file_contains FINAL-GOOD`）判 **fail**（输出 DRAFT）→ `recordIncident` ×2 落库；
  - `distillIncidentsToLessons` → 1 条 lesson（invalid_arguments）落库 → 候选 `pending_approval`（禁止自动发布）；
  - 未批准 publish 拒绝 `human_approval_required` → `approveCandidate(owner-p203)` → `publishCandidate` 写修复后 prompt（sha256 留证）；
  - 重跑 closure 任务 → v2 **pass**；`compareEvalReports(v1,v2)`：score 0 → 1（delta **+1.0**）、`improved=['closure-prompt-fix']`、regressed=[]；
  - 修复后 incidents 数量 2→2（无复发）；隐私：未 opt-in 拒写零文件、opt-in 后样本脱敏（无原文秘密）、`verifyPrivacyPromise` 5 项 checks 全过。
  - 门禁 **10/10 allPass**。

## 4. 验证

- HK-01：`node --test test/upg-p2-03-learning-loop.test.mjs` **6/6 PASS**（opt-in 拒写+隐私承诺；脱敏；incidents→lessons→候选 pending；未批准/越界发布拒绝+批准后发布；版本化评测对比；证据门禁）。
- 相关回归：既有 incident-log / lesson-distiller / lesson-store / skill-suggestions 不改语义（新增路由独立挂载 `/api/harness/learning-loop`）；`closeout` 全绿；0 新依赖；18 项 WIP 零触碰。
- 如实缺口：① closure 任务用本地确定性 eval 判据+脚本化产出演示失败→修复→回归，不代表真实模型质量；② Learning loop 为本地 opt-in 与人工批准流，不接远程遥测/自动发布；③ 评测报告为本机版本化 JSON，跨设备分发不在本包范围。

## 5. 文件变更（显式清单）

- 新增：`core/petri-server/helpers/learning/learning-loop.js`、`core/petri-server/routes/learning-loop.js`、`scripts/upg-p2-03-learning-loop.mjs`、`test/upg-p2-03-learning-loop.test.mjs`、`acceptance/upgrade-2026-12-14/UPG-P2-03-EVIDENCE.md`、`UPG-P2-03-LEARNING-LOOP.json`。
- 修改：`core/petri-server/routes/index.js`（注册 Learning loop 路由）、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG）。

G0 永久 maintained · G1 进行中（六序按令推进）。
