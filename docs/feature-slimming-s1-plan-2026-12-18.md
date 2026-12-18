# 功能面瘦身 S1 — 删除 interpret 410 退役桩（2026-12-18）

- **工作包**：`FEATURE-SLIMMING-S1-2026-12-18`（BLOCK 形态 · 单包串行 · 产品代码最小删除）
- **用户发令**：2026-12-18「开始 S1 删除 interpret 410 退役桩」
- **状态**：`completed`（证据 `acceptance/feature-slimming-s1-2026-12-18/`：REPORT.md、hk01-red.txt、hk01-green.txt、targeted-tests.txt、closeout-summary.txt）
- **truthDomain**：`feature-slimming-s1`
- **前置**：`44e91c6df`（`FEATURE-SLIMMING-S0-2026-12-18` 收口）；S0 REPORT 将 S1 收敛到 `/api/ai/interpret` 410 退役桩一项
- **依赖**：零新依赖

## 1. 范围（唯一删除项）

- 仅移除 `host/server/routes/ai-legacy.js` 中 `/api/ai/interpret` 的 410 退役桩及其路由注册点（BLOCK-339 P1 注释块 + `app.post('/api/ai/interpret', …)` 处理器）。
- 删除后该路径不再有 Express 注册；未注册路径的既有 404 行为由框架承担，不新增替代路由、不改写前端、不改构建。

## 2. 非范围（红线 · 零触碰）

- 三件历史证据保留原样：helper `host/server/helpers/agent/interpret.js`、`scripts/block111-p0-calibrate.mjs`、`test/block111-marker-classification.test.mjs`（S0 已判定为历史决策原语证据）。
- 不扩大到 REST 292 个无静态引用端点；S0 inventory 的 374/250/17/124 等盘点数字不改写。
- 不重开已裁决冻结项：工具 2 条删除候选（`generate_methods` / `verify_state`）、按需加载、主路径 4 入口、RS 遗留工具、G1 外部项、G2 阶段项等维持现状。
- `ai-legacy` 模块级挂载（`routes/index.js` 的 `require('./ai-legacy')(app)`）不动；`act-ack` / `run-tool-ack` 两个治理端点不动。
- BIO-D4 历史裁决不改写：本次删的是 BLOCK-339 P1 增设的 410 桩，不是历史解读模板实现；helper 保留，边界说明落本包 REPORT，不改历史文档正文。
- 观感零代签：本包无 UI 观感项，不翻台账 verified。
- 无新依赖、无外部动作、不动签名/公证/发布。

## 3. 验收门禁

- HK-01：`test/feature-slimming-s1.test.mjs` 对契约（登记/删除/保留/不变/红线/证据）先红后绿；红绿日志落 `acceptance/feature-slimming-s1-2026-12-18/`；impact-map 规则 `feature-slimming-s1` 登记。
- 定向测试：`npm run test:changed`（impact-map 命中本包规则 + 邻域）；`docs:check` / `ui:audit:check` / `docs:reconcile`；`closeout` 全门禁。
- 证据：REPORT.md + hk01-red.txt + hk01-green.txt + targeted-tests.txt + closeout-summary.txt 落盘。
- 收口后 plan/registry/README/AUDIT-LOG 回写 completed；按 SHA 核对 origin/main 后 commit/push。

## 4. 完成语义

410 桩与注册点移除且零活消费者回归；三件历史证据在场；两个治理端点与模块挂载不变；冻结项未重开、REST 292 未触碰、观感零代签；S2/S3/S4 仍按各自门禁另包推进，本包不代替其结论。


## 5. 收口结果（completed）

- 唯一删除项落地：`host/server/routes/ai-legacy.js` 的 `/api/ai/interpret` 410 桩与注册点已移除；模块挂载与 act-ack / run-tool-ack 逐字节不变。
- 三件历史证据（helper / 校准脚本 / 分类测试）保留；REST 292 未触碰、冻结项未重开、观感零代签。
- HK-01 6/6（红 4/2 → 绿 6/6）；`test:changed` 全绿（node + 前端 33/33）、docs:check 270、docs:reconcile 0 候选、ui:audit:check PASS、closeout 35/35 全绿（报告级既有红 quality:perf/ear 如实登记）。
- 零新依赖、零外部动作；按 SHA 核对 origin/main 后 commit/push。

G0 永久 maintained · G1 进行中（六序按令推进）。
