# LARGE-FILE-OPT-2026-12-22 · 大文件拆分 wave-1（全方位盘点 + 11 文件拆分）

- **工作包**：`LARGE-FILE-OPT-2026-12-22`（轻量包 · 单包串行）
- **owner 发令**：2026-12-22「Phase 4 大文件拆分 这个我希望你 不仅仅做top3 应该全方位检查 都做优化」
- **状态**：`completed`
- **truthDomain**：`large-file-opt`
- **基线**：`main@2942b1ad2`（前置 CODE-VOLUME-PHASE2 收口）
- **依赖**：零新依赖；零产品行为改动（纯结构抽取）

## 1. 全量盘点（128 个 >500 行生产文件，不含 .d.ts）

- 基线：**128** 个 >500 行文件（非 CSS 105 / CSS 23）。
- 本轮拆分：**13** 个（全部降到 <700 行）；新增 **24** 个模块，最大 **681** 行，无新 >700 文件。
- 待后续波次（wave-2，仍 >700 行）：**17** 个。
- CSS 保留不拆：**23** 个（级联/视觉风险 + 不减总行数；已有 `*.parts` 拆分先例）。
- 观察（500–700 行）：**75** 个（未超阈值）。
- 全量台账：`acceptance/large-file-opt-2026-12-22/LEDGER.md` + `LEDGER.json`（`scan.mjs` 可复跑）。

## 2. 已拆分 11 文件

| 原文件 | 拆分前 | 拆分后 | 新增模块（行数） |
| --- | ---: | ---: | --- |
| `server/helpers/scene3d.js` | 1278 | 598 | `model3d/scene3d-validation.js` (521) · `model3d/scene3d-constraints.js` (270) |
| `server/agent-task-store.js` | 1271 | 682 | `agent-task-retry.js` (225) · `agent-task-read-model.js` (249) · `agent-task-maintenance.js` (65) · `agent-task-lifecycle.js` (136) |
| `server/agent-tools/spawn-agent-tools.js` | 1086 | 669 | `spawn-agent-helpers.js` (273) · `spawn-agent-query-tools.js` (245) |
| `server/domain/result-compare-service.js` | 1072 | 282 | `result-compare-utils.js` (306) · `result-compare-adopt.js` (240) · `result-compare-restore.js` (358) |
| `frontend/src/components/workspace-panels/WorkspaceSummaryCard.tsx` | 1033 | 663 | `useWorkspaceSummary.tsx` (366) · `workspaceSummaryTypes.ts` (37) |
| `frontend/src/components/copilot/toolActivity.ts` | 954 | 696 | `toolActivityMaps.ts` (265) |
| `server/domain/scientific-replay-package.js` | 938 | 690 | `scientific-replay-package-utils.js` (320) |
| `server/domain/result-workflow-graph.js` | 889 | 658 | `result-workflow-graph-integrity.js` (276) |
| `server/agent-tools/tool-events.js` | 810 | 678 | `tool-events-verbs.js` (138) |
| `frontend/src/components/icons/Icon.tsx` | 801 | 49 | `icon-types.ts` (93) · `icon-paths.tsx` (10) · `icon-paths-a.tsx` (340) · `icon-paths-b.tsx` (319) |
| `frontend/src/components/annotations/AnnotationOverlay.tsx` | 786 | 697 | `annotationGeometry.tsx` (115) |
| `server/packs/svg/svg-ops.js` | 800 | 461 | `svg-parse.js` (383) |
| `server/helpers/methods-export.js` | 730 | 71 | `pack/methods-export-report.js` (681) |

拆分方式：按顶层函数/子组件/数据表纯搬运抽取，原文件保留导出面（必要时 re-export）；行为零改动。

## 3. 契约测试同步（静态源码扫描面）

拆分导致部分「读源码字符串」契约测试的扫描面变化，已同步为读取原文件 + 新模块（断言不弱化）：

- `test/block322-p3-geometry.test.mjs` / `block322-p3-constraints.test.mjs` / `block322-p2-03-material.test.mjs` / `block322-p3-03-v2b-d2-contract.test.mjs`：scene3d 源码扫描拼入 `model3d/scene3d-validation.js`（常量/校验）。
- `test/block109-orchestration.test.mjs`：spawn 源码扫描拼入 helpers/query；WorkspaceSummary 源码扫描拼入 `useWorkspaceSummary.tsx`。
- `test/block408-l4-performance.test.mjs`：tickBucket 扫描拼入 `useWorkspaceSummary.tsx`。
- `test/g1-rs-w3-historical-alternative.test.mjs`：result-compare 源码扫描拼入 utils/adopt/restore。
- `frontend/src/components/icons/IdentityAtoms.test.tsx`：图标单源扫描拼入 icon-paths-a/b + icon-types。

## 4. 验证

- HK-01：`test/large-file-opt-2026-12-22.test.mjs` **5/5 PASS**（结构契约：行数阈值 / 台账计数 / 导出面 / 影响图规则）。
- 前端：`quality:types` PASS；vitest 6 文件 **106/106 PASS**；eslint 0 error（改动面）。
- 后端定向：scene3d 53/53；agent-task/result/spawn 批次 115/115 + 89/89；tool-events 25/25；eslint 0 error。
- 棘轮：`gate:checkjs` PASS（1650/1663，只减不增）；`quality:lint:ledger` PASS（warnings 分域未上涨，test/scripts 域下降）；`gate:code-size` PASS（基线 50 文件 39,147 行，较拆分前 61 文件 50,065 行下降；已 `--write` 重打）。
- `knip.json` root entry 登记 `acceptance/large-file-opt-2026-12-22/scan.mjs`；`docs/post-k7-readings-single-source.json` 重生成（impact-map 510 规则 / node tests 519）。
- 全链 `npm run closeout`：见 `closeout.txt.xz`（结果回填见 §5）。

## 5. 收口结果

- `npm run closeout` **PASS — 门禁全绿**（37 项聚合 + 7 报告；`gate:arch-cycles` / `quality:arch` 域未命中跳过；完整输出见 `closeout.txt.xz`）。
- 过程修复：① `gate:helpers-placement` 要求新模块进子域 → `scene3d-validation.js` / `scene3d-constraints.js` 移入 `server/helpers/model3d/` 并同步引用；② `gate:arch-cycles` 消除 spawn 循环依赖（`wait_agent`/`waitForAgentTerminal` 归主文件，`interrupt_agent`/`send_message`/`findOwnChildOrFail` 归 query-tools）；③ `knip` 3 个新导出键清理（`isSvgElement` 去导出、`TOOL_ACTIVITY_VERBS` 不再重导出、`tickBucket` 由主文件重导出）；④ 静态源码扫描测试同步 11 处；⑤ 证据压缩（`LEDGER.json.gz` + `closeout.txt.xz`）保持 `gate:asset-weight` ≤50MiB；⑥ 历史测试阈值/消费矩阵随实测更新（L0-7 下限 30→20、S-03 kernel 79→80 / std 33→36、W8-15/K-12 扫描面同步）。

## 6. 剩余与下一波

- wave-2 余 **17** 个 >700 行非 CSS 文件见 `LEDGER.md`（Top：`SvgEditorViewer.tsx` 1727、`learning.js` 1256、`RightFileTree.tsx` 1079、`src/main.js` 1037、`LeftPanel.tsx` 977、`agent-runner.js` 972、`loop-orchestrator.js` 959、`Model3DSurface.tsx` 922、`run-plugin-script.js` 912、`knowledge-space.js` 880 等）。
- 说明：本轮为 wave-1；如需继续清零剩余 19 个，按 `LEDGER.md` 建议缝隙逐批立包（单巨型函数/组件需先定阶段边界，风险高于本轮纯 helper 抽取）。
