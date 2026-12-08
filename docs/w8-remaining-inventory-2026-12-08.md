# W8 剩余项清单（2026-12-08 · report-only）

> 本文件是**现状清点**，不是完成声明。W8-16/18/20/21 的剩余部分需要用户裁决或独立大包；
> Agent 不擅自删除用户数据、不升级大版本依赖、不批量改事件投递语义。

## W8-16 保留策略缺口（需产品裁决：保留窗口与删除授权）
- 实测：36 张 migration 声明表中有 **26 张**在全仓 `core/`+`src/` 无任何 `DELETE FROM`。
- 已有基础设施：`core/petri-server/helpers/data-retention.js` / `tool-jobs-retention.js` /
  `jobs/retention-sweeper.js` / `routes/data-retention.js`；`applyRetention()` 只返回计划与动作，
  真实归档/删除按既有裁决须在「一次性窗口 + 备份 + 回滚演练」内由人执行。
- 未落地：15 张零 DELETE 日志/审计表的保留窗口；`.petri-agent-tmp/*.log` 无保留期；
  用户可配留存只产计划不执行。
- 需裁决：每张表的保留天数、是否允许自动删、备份/回滚窗口。Agent 不代答。

## W8-18 落后依赖（大版本需裁决）
- 报告口径 21 个落后一个大版本（electron 44→45、typescript 5.9→7、react 18→19 等）。
- 已有门禁 `scripts/post-s7-dependency-parity-gate.mjs` 只查跨树版本漂移；
  `scripts/gate-lock-integrity.mjs` 查来源/完整性；均不判「过时」。
- 大版本升级按 `DEPENDENCY-CHANGE-CHECKLIST` 需用户裁决；本批不做。

## W8-20 Result Studio 退役后遗留模块（测试补强可做，删除属 W10-06）
- 31 模块 / 10,466 行仍被 32 个活模块引用，故 knip 不会判死。
- 13 个缺直接测试；补测试是零行为变化可做项，但删除/改绑需方向裁决（W10-06）。
- 本批未补测试：优先级低于已落地的 15 项门禁/结构改进；如实挂账。

## W8-21 轮询式事件投递（改语义属重构）
- 实测 22 处 `setInterval(` 调用（报告口径 20 处/18 文件，口径差 2 处）。
- 所有点位已有 `clearInterval`，不是泄漏；改事件驱动投递是行为变更重构，
  无零行为切片。本批只登记，不擅自改。

## 已落地的 W8 项（供对账）
W8-01/02/03/04/05/06/07/08/09/10/11/12/13/14/15/17/19 共 17 项，
见 AUDIT-LOG 与 roadmap §W7 之后的 W8 批次记录；均经 closeout 门禁全绿。
