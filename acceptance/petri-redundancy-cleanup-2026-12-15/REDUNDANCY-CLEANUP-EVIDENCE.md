# PETRI-REDUNDANCY-CLEANUP-2026-12-15 验收证据

- 工作包：`PETRI-REDUNDANCY-CLEANUP-2026-12-15`（按 `docs/petri-redundancy-inventory-2026-12-15.md`「删」档清单执行；仅删档 + 过期文档修正）
- 代码提交：`709c9435f`；收口提交：本次收口 commit
- 依据：用户确认「按盘点文档的删档清单开工清理（过期文档一并修）；只做删档，不动并档与留清单，不启动优化实施；并发 notes WIP 保持不提交」；盘点 `docs/petri-redundancy-inventory-2026-12-15.md`
- 边界：不动「并」档（审批双轨/迁移器/重复导出等）与「留」清单（在用 shim/binder 71、host 适配、内置技能、acceptance 证据等）；不改 protocol v1 schema；不发布/不操作阿里云；并发 WIP 未提交

## 1. 实际删改清单

| 项 | 内容 | 结果 |
| --- | --- | --- |
| 零引用 shim（9） | `core/shared-backend/llm-providers/{dashscope,dashscope-vision}.js`、`core/shared-backend/{loop-controller,loop-stall-resume}.js`、`core/petri-server/helpers/approval/permissions-contract.js`、`helpers/harness/{approval-tiers,artifact-verify,harness-state}.js`、`helpers/tools-executor/tool-result-misc.js` | 删除；合同测试/parity 脚本改直连 kernel 实现；ledger 更新为 25 + 22 + 24（共 71 项保留）+ §9 清理记录 |
| 未用依赖（3） | 根 `@electron/rebuild`；frontend `@codemirror/lint`、`remark-admonitions` | 从 `package.json`/`frontend/package.json` 与对应 lockfile 移除（frontend lock 同步清理传递依赖与 version 0.0.7） |
| 误生成目录 | 根目录 `undefined/`（`undefined/backups/petri.db.auto-2026-12-15.bak`） | 已删除；根因 `test/block164-federation-ux.test.mjs` 恢复 `PETRI_LOCAL_DATA_DIR` 未删除 undefined 值 → 已修（delete vs 赋值），复跑该测试确认不重建 |
| knip 配置 | top-level `entry`/`project`、无用 ignore/ignoreBinaries/ignoreDependencies、frontend 无匹配 entry | 清理；3 个动态 require 入口显式保留在 `workspaces["."].entry`；knip config hints 11 → 0 |
| 未用导出/类型 | 11 个零引用导出裁剪（`install-deep-link-core` 8 项 + frontend `viewerProfileCanCompare`/`usePackResultData`/`PACK_WRITE_BRIDGE_VERSION`）+ 80 个零引用导出类型（无内部引用者删除，其余去 export）+ 130 处未用 `React` 默认导入 | 完成；knip 基线 442 → 351 键（-91），无新增 |
| 未强删 | `src/plugin-manager.js` 3 个公共导出表项（`normalizeRemotePluginEntry`、`installContentPlugin`、`installFigcodePack`）；knip 其余 69 exports / 47 types 保留面；`Duplicate exports (3)` 属并档 | 保留并登记 |
| 过期文档 | `shim-retirement-ledger.md`（§2 标题 28→22、摘要/§1、§9）；API 草案（历史状态横幅、旧 `client.js` 引用改指 host-protocol、兼容矩阵 ^1.0.0 current、0.x→1.0 标历史达成）；`agent-kernel-sdk-plan` 标题/准入说明；`docs/ui-productization-audit.md` 零行为清理说明 | 完成并登记 registry/README/readings |
| 被暴露的既有测试契约 | `block95-b3` 源码断言改指 `provider-usage.js`；`post-s7-h9-knip-dynamic-entry` 适配 workspaces[.].entry；`McpAppCard`/`KnowledgeSpacePanel`/`AppRailContext.item89` 前端等待/超时稳定化；`block164` 环境恢复根因修复 | 仅测试/断言/等待，无产品行为变更 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **5/5 PASS** | `node --test test/petri-redundancy-cleanup.test.mjs` |
| 定向回归（loop/harness/sdk/l5 等） | **279 pass / 1 skip / 0 fail（280 tests，17 文件）** | 含 agent-kernel-sdk s1/s4/s7、upg-p1-01-harness-v2、loop-*、block109、closeout-cleanup、host-sdk-h5、g0-rs-p6、petri-redundancy-cleanup |
| 前端全量测试 | **453 files / 2967 tests PASS** | 修复 3 个高并发 flaky 等待/超时后全量通过（`frontend run test:all`） |
| 类型/lint/knip | **PASS** | `quality:types` PASS；`quality:lint:ledger`（实际违规 181 / 台账 98 文件 116 条逐条相等，warnings 2371 未上涨）；`quality:knip:check` 351 键 PASS |
| 边界/静态门 | **PASS** | kernel-boundary-gates：kernel 75 / adapters 41 / host 34，0 违规；code-size PASS（73 文件 / 70766 行）；tracked-consistency 5147 引用 PASS；docs:check 工作树 707 registered（clean 提交树 706/688）PASS；ui:audit:check PASS |
| closeout | **PASS（exit 0，29/29）** | 最终 `npm run closeout` 全绿；`test:changed` changed=321 nodeTests=456（tests 3550，pass 3533 / fail 0 / skip 17）+ 前端 related 199 文件 1311 测试 + test:files 271 文件 1774 测试 + frontend-all 453 文件 2967 测试；post-h9 contracts 11 文件 187 项 PASS；`gate:arch-cycles` 本轮 PASS；report-only `quality:perf`/`quality:ear` 既有红 |
| 纪律 | **PASS** | protocol v1 schema 未改；0 新依赖；仅删档；并发 notes WIP（docs trio + untracked notes/用户资产）未提交、原 WIP 保留 |

### closeout 迭代记录（如实）

1. 首次 `closeout`：`ui:audit:check` 因前端清理改动未同步 `docs/ui-productization-audit.md` → 增补零行为清理说明（不占 UI 编号）后过。
2. 第二次 `closeout`：`test:changed` 失败——readings 单源未重算（540→541）、`block95-b3` 旧源码断言、`block164` 生成 `undefined/`、`knip` 动态入口测试不识别 workspaces 配置、HK 测试 `undefined/` 断言 → 逐项根因修复（见 §1）。
3. 第三~五次 `closeout`：前端全量/定向并发下 3 个既有 flaky 测试（McpAppCard RPC、KnowledgeSpacePanel 空态、AppRailContext item89 集成）时序失败 → 仅测试等待/超时稳定化（无产品逻辑改动）。
4. 最终 `closeout`：**PASS（exit 0，29/29）**，代码+收口文档 staging 完整跑日志 `CLOSEOUT-CODE-STAGE.log.gz`；收口文档定稿后最终跑日志 `CLOSEOUT-FINAL.log.gz`（29/29 PASS；node 512 tests 510 pass/0 fail/2 skip + frontend 1 文件 7/7；`gate:arch-cycles`/`quality:arch` 因域不相交 SKIPPED，如实标注；更早代码+文档完整跑中 arch-cycles PASS）。

## 3. 遗留未删项与限制

- `src/plugin-manager.js` 3 个公共导出表项（文件声明 Public API / test-hooks，无法确认外部调用）保留；knip 69 exports / 47 types 为测试契约/动态/公共面保留面；3 个重复导出属「并」档不动。
- Knip `Unused files (235)`（dev-verify 动态 flows、acceptance 证据、内置资源等）、`infima`/`occt-import-js`/`dependency-cruiser` 假阳性依赖均属「留」清单，未删。
- `scripts/agent-kernel-sdk-s0.mjs` 历史只读测绘清单保留旧路径字符串（对缺失项容错；不参与运行/构建引用）。
- 未执行全量 Node `npm test` / workspace 全量；按治理执行定向 + closeout 的 test:changed（含前端全量 453 文件）；`quality:perf`/`quality:ear` 既有 report-only 红；未发布/未操作阿里云。
- 并发 notes WIP（`docs/DOC-REGISTRY.json`、`docs/README.md`、`docs/post-k7-readings-single-source.json` 的 notes 增项与未跟踪 notes 文件/用户资产）保持原样、未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
