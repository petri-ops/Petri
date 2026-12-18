# FEATURE-SLIMMING-S1-2026-12-18 收口报告 — 删除 interpret 410 退役桩

- 基线：`44e91c6df`（FEATURE-SLIMMING-S0 收口）；用户发令「开始 S1 删除 interpret 410 退役桩」
- 形态：BLOCK 单包串行 · 产品代码最小删除；证据 `acceptance/feature-slimming-s1-2026-12-18/`

## 1. 唯一删除项

- `host/server/routes/ai-legacy.js`：删除 BLOCK-339 P1 增设的 `/api/ai/interpret` 410 退役桩——含 BLOCK-339 注释块与 `app.post('/api/ai/interpret', …)` 处理器（响应 `interpret_retired` / 410）。
- 删除后该路径无 Express 注册；未注册路径由框架既有 404 行为承担，不新增替代路由、不改前端与构建。

## 2. 历史证据保留（零触碰）

- helper `host/server/helpers/agent/interpret.js`、`scripts/block111-p0-calibrate.mjs`、`test/block111-marker-classification.test.mjs` 原样保留——S0 已判定为历史决策原语证据，不按静态引用判冗余。
- `ai-legacy` 模块级挂载（`routes/index.js` 的 `require('./ai-legacy')(app)`）不动；`act-ack` / `run-tool-ack` 两个治理端点逐字节不变。

## 3. 边界声明

- BIO-D4 历史裁决不改写：本次删的是 BLOCK-339 P1 增设的 410 桩，不是历史解读模板实现；helper 保留，解读单一真相仍是 result_summary / 领域包结果面。
- **不扩大**到 REST 292 个无静态引用端点；S0 inventory 的 374 / 250 / 17 / 124 等盘点数字不改写。
- **不重开**已裁决冻结项：工具 2 条删除候选（generate_methods / verify_state）、按需加载、主路径 4 入口、RS 遗留工具、G1 外部项、G2 阶段项维持现状。
- **观感零代签**：本包无 UI 观感项，不翻任何台账 verified。
- 零新依赖、无外部动作、不碰签名 / 公证 / 发布。

## 4. 门禁

- HK-01 `test/feature-slimming-s1.test.mjs` 6/6：删除前红 4 pass/2 fail（410 桩在场 + 证据未落），删除并落证后绿 6/6；红绿日志 hk01-red.txt / hk01-green.txt 在册。
- impact-map 规则 `feature-slimming-s1` 登记；`test:changed` / `docs:check` / `ui:audit:check` / `closeout` 结果见 targeted-tests.txt / closeout-summary.txt。
- 收口回写 plan / registry / README / AUDIT-LOG → completed；按 SHA 核对 origin/main 后 commit/push。

## 5. 收口对账补正（2026-12-18）

- 隐藏红灯修复：S1 新增 impact-map 规则与文档后未重生成 `docs/post-k7-readings-single-source.json`，`test/block404-l0-criteria-gates.test.mjs` L0-8 红（`test:changed` 未路由）→ 重生成后 488 规则 / 270 文档 / 496 node 测试，契约测试 15/15 绿。
- canonical handoff / roadmap 已补回写 S1 收口/启动行。
- 审计 §3 S1 行「加命名注记」未纳入本包（owner 发令仅 410 桩与注册点）→ 记遗留候选，留待 S3 注记波或另裁。
- impact-map `block404-l0-criteria-gates` 规则补 `docs/DOC-REGISTRY.json` + `test/impact-map.json` patterns 防再漏路由。

G0 永久 maintained · G1 进行中（六序按令推进）。
