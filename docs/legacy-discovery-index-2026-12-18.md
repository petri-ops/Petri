# 历史发现面折叠索引（2026-12-18 · S3）

> 性质：`reference`（advisory · 发现面导航索引；**不删除、不移动、不归档任何文件**；历史证据与 canonical 文档以各自原档为准）。
> 目的：把常驻检索面的历史工作包文档、历史脚本与验收证据折叠成一张入口表，减少「看起来都是现状」的误读；**本索引不是第二真源**。

## 1. 文档面

- 当月/近期入口：`docs/README.md`（含编号条目）；按月滚动索引 `docs/doc-index-2026-08.md` / `docs/doc-index-2026-09.md` / `docs/doc-index-2026-10.md` / `docs/doc-index-2026-11.md`。
- canonical 状态真源：`docs/DOC-REGISTRY.json`（`status`: active / completed / reference / archived）——completed / reference 文档属历史或参考面，不是当前待办。
- 历史蓝图归档：`docs/archive/blueprints/`；历史 checkpoint：`docs/archive/checkpoints/`。
- 归档策略 `retain_stable_path`：`docs:reconcile` 归档候选 0 时不归档（不删除）；本索引只折叠发现路径，不改变归档状态。

## 2. 脚本面

- 历史 block 验收/校准脚本：`scripts/block*.mjs` / `scripts/block*.cjs`（被 dev-verify / acceptance 引用者按动态证据保留，不按静态零引用判死，不删文件）。
- 应用/门禁脚本入口：`scripts/*.mjs`；closeout 编排在 `.agents/skills/petri-dev-infra/scripts/`。
- dev-verify flows：`.agents/skills/petri-dev-infra/dev-verify/flows/`（保留面）。

## 3. 证据面

- `acceptance/<package>-<date>/`：各工作包/验收证据目录（REPORT + 日志 + 证据文件）；历史证据不得被普通文档归档替代。
- 近期瘦身证据：`acceptance/feature-slimming-2026-12-18/`（S0）、`acceptance/feature-slimming-s1-2026-12-18/`（S1）、`acceptance/feature-slimming-s2-2026-12-18/`（S2）、`acceptance/feature-slimming-s3-2026-12-18/`（S3）。

## 4. Result Studio 内核资产

- 产品面已退役；`frontend/src/components/result-studio/` 目录保留为 artifact/产物内核资产（viewer / 血缘 / 选择总线消费）；见该目录 README 退役注记（不改目录名、不删文件）。

G0 永久 maintained · G1 进行中（六序按令推进）。
