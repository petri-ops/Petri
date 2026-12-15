# Petri 冗余清理 — 删档执行（2026-12-15）

- **工作包**：`PETRI-REDUNDANCY-CLEANUP-2026-12-15`
- **输入**：用户确认按 [`petri-redundancy-inventory-2026-12-15.md`](./petri-redundancy-inventory-2026-12-15.md) 的「删」档清单开工清理（过期文档一并修）；仅做删档，不动「并」档与「留」清单，不启动优化实施。
- **状态**：`completed`（代码 `709c9435f` + 本收口提交；`DONE-VERIFIED`）
- **范围**：9 个零引用 shim（4 shared-backend + 5 helpers，先解除合同测试/脚本引用）；3 个未用依赖（`@codemirror/lint`、`remark-admonitions`、`@electron/rebuild`）；根目录误生成 `undefined/`；`knip.json` 冗余配置；零引用未用导出/类型裁剪；过期文档修正（`shim-retirement-ledger.md`、API 草案、`agent-kernel-sdk-plan`）。
- **非目标**：不动「并」档（审批双轨、迁移器、重复导出组件等）与「留」清单（在用 shim/binder 71 项、host 适配、假阳性依赖、内置技能、acceptance 证据）；不启动 Host SDK 1.0 优化实施；不发布/不改协议 v1 schema；不提交并发 notes WIP。

## 1. 执行结果

1. **删除 9 个零引用 shim**：合同测试/脚本改直连 `core/packages/kernel*` 真实实现（`loop-*`、`harness/*`、`policy/permissions-contract`、`lib/tool-result-misc`、`providers/dashscope*`）；`docs/shim-retirement-ledger.md` 同步：shared-backend 25、helpers shim 22、binder 24（共 71 项保留）；新增 §9 清理记录。
2. **移除 3 个未使用依赖**：根 `@electron/rebuild`（`package.json`/`package-lock.json`）；frontend `@codemirror/lint`、`remark-admonitions`（`frontend/package.json`/`frontend/package-lock.json`；lock 清理传递依赖并同步 version 0.0.7）。
3. **清理根目录 `undefined/`**：本地误生成的 `undefined/backups/petri.db.auto-2026-12-15.bak`（未跟踪，不入 Git）。
4. **`knip.json` 收敛**：移除被 workspaces 忽略的 top-level `entry`/`project`、无用 ignore/ignoreBinaries/ignoreDependencies（`typescript`、`@types/react`、`electron`、`react`）、frontend 不存在路径 entry；knip configuration hints 11 → 0。
5. **零引用导出/类型裁剪**：删 11 个已确认零引用导出（`install-deep-link-core` 8 项 + frontend `PACK_WRITE_BRIDGE_VERSION`/`viewerProfileCanCompare`/`usePackResultData`，其中后两者无内部引用连带删除）与 80 个零引用导出类型（无内部引用的删除声明，其余 `export` 收敛为模块内类型；运行时不改）；knip 基线由 442 键下调至 351 键（-91），无新增。另移除 130 处 ESLint 证实未使用的 `React` 默认导入（零引用，纯导入清理，不改行为；`quality:lint:ledger` 保持 PASS）。
   - **未强删**：`src/plugin-manager.js` 的 3 个零引用导出（`normalizeRemotePluginEntry`、`installContentPlugin`、`installFigcodePack`）——文件声明 Public API / test-hooks，无法确认外部动态调用；knip 其余 69 exports / 47 types 为测试动态 require、公共面或盲区（保留面）；`Duplicate exports (3)` 属「并」档不动。
6. **过期文档修正**：`shim-retirement-ledger.md` 计数对齐（§2 标题 28→22，删除行同步）；API 草案加历史状态横幅、删除旧 `client.js` 引用、兼容矩阵更新为 `^1.0.0` current、0.x→1.0 标为历史已达成；`agent-kernel-sdk-plan` 标题由 `planned / queued` 改为 H1–H5 已收口 / 仓内 1.0 冻结并补准入说明；registry/README/readings 同步；`docs/ui-productization-audit.md` 记零行为 UI 清理说明（不占 UI 编号）。
7. **被清理触发暴露的既有测试/契约对齐（零产品行为改动）**：`test/block164-federation-ux.test.mjs` 恢复 `PETRI_LOCAL_DATA_DIR` 时未删除 undefined 环境值，导致测试进程生成根目录 `undefined/backups`（已修根因并验证不再生成）；`test/block95-b3-cache-fields.test.mjs` 源码断言改指 `provider-usage.js`（usageArgsFactory 单源）；`test/post-s7-h9-knip-dynamic-entry.test.mjs` 适配 knip workspaces 配置（动态入口显式留在 `workspaces["."].entry`）；`McpAppCard`/`KnowledgeSpacePanel`/`AppRailContext.item89` 三个前端测试在高并发全量套件下加稳定等待/超时，无行为变更。

## 2. 验收结果

- HK-01 `test/petri-redundancy-cleanup.test.mjs` **5/5**；定向回归 17 文件 280 tests（279 pass / 1 skip / 0 fail）；前端全量 453 文件 / 2967 tests PASS；`quality:types` / `quality:lint:ledger`（181 实际 / 116 条台账、warnings 2371 未涨）/ `quality:knip:check`（351 键）/ `gate:code-size` / `gate:tracked-consistency` / `kernel-boundary-gates`（75/41/34，0 违规）PASS；`docs:check` 工作树 707 registered（clean 提交树 706/688）PASS。
- 最终 `npm run closeout` **PASS（exit 0，29/29）**：代码+收口文档 staging 完整跑 changed=321 / nodeTests=456（3550 tests：3533 pass / 0 fail / 17 skip）+ 前端 related 199 文件 1311 + test:files 271 文件 1774 + frontend-all 453 文件 2967；收口文档定稿后再跑 29/29（test:changed changed=117 / nodeTests=67，512 tests：510 pass / 0 fail / 2 skip；前端 1 文件 7/7；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED，如实标注）；post-h9 contracts 11 文件 187 项 PASS。历次失败（UI 台账同步、readings/block95/block164/knip 契约、3 个前端 flaky 测试）逐项修复；`quality:perf`/`quality:ear` 既有 report-only 红。
- 证据：`acceptance/petri-redundancy-cleanup-2026-12-15/`（`REDUNDANCY-CLEANUP-EVIDENCE.{md,json}` + `CLOSEOUT-FINAL.log.gz`）。

## 3. 未删/遗留项与限制

- `src/plugin-manager.js` 3 个公共导出表项（见 §1-5）保留并登记；其余 knip 未用导出/类型属保留面（测试契约/动态/公共面），仅下调已确认清理的基线。
- Knip `Unused files (235)`：dev-verify 动态 flows、acceptance 证据、内置资源等属「留」清单，未删；`infima`、`occt-import-js`、`dependency-cruiser` 为假阳性依赖，保留。
- `scripts/agent-kernel-sdk-s0.mjs` 保留历史 S0 候选清单中的旧路径字符串（只读测绘脚本，对缺失项容错；不参与当前构建/运行时引用）；合同测试与 parity 脚本已解除旧路径引用。
- 并发 notes WIP（`docs/DOC-REGISTRY.json`、`docs/README.md`、`docs/post-k7-readings-single-source.json` 的 notes 增项与未跟踪 notes 文件/用户资产）未提交；本包文档登记以干净基线并入。
- 打包/构建验证范围按治理定向验证；未执行全量 `npm test`/`test:all:workspace`（留发布前/CI）；不涉及外部发布/阿里云操作。

## 4. 验收门禁

- HK-01：`node --test test/petri-redundancy-cleanup.test.mjs`（删档 1–6）全绿。
- 定向回归：受影响 loop/harness/agent-kernel-sdk/closeout-cleanup/H5/场景测试；前端 TypeScript 类型检查、相关测试与构建门禁。
- 边界/静态门：`gate:kernel-boundaries` 0 违规（kernel 75 / adapters 41 / host 34）；`gate:code-size`、`quality:knip:check`（351 键）、`quality:lint:ledger`、`gate:checkjs`、`gate:tracked-consistency`、`docs:check` PASS；`closeout` exit 0（如报告项失败如实记录）。
- 治理回写：plan/roadmap/handoff/audit、DOC-REGISTRY/README/readings、impact-map、证据 `acceptance/petri-redundancy-cleanup-2026-12-15/`；代码与收口 commit 分离，并发 WIP 不提交。

## 5. 证据

- 目录：`acceptance/petri-redundancy-cleanup-2026-12-15/`（`REDUNDANCY-CLEANUP-EVIDENCE.md` / `REDUNDANCY-CLEANUP-EVIDENCE.json`）。

G0 永久 maintained · G1 进行中（六序按令推进）。
