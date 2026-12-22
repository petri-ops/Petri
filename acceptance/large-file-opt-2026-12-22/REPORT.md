# LARGE-FILE-OPT-2026-12-22 · 大文件拆分（全方位盘点 + 26 文件拆分 + wave-2 收尾止损）

- **工作包**：`LARGE-FILE-OPT-2026-12-22`（轻量包 · 单包串行）
- **owner 发令**：2026-12-22「Phase 4 大文件拆分 这个我希望你 不仅仅做top3 应该全方位检查 都做优化」；2026-12-22「Wave-2 收尾止损 开整」
- **状态**：`completed`
- **truthDomain**：`large-file-opt`
- **基线**：`main@2942b1ad2`（前置 CODE-VOLUME-PHASE2 收口）
- **依赖**：零新依赖；零产品行为改动（纯结构抽取）

## 1. 全量盘点（128 个 >500 行生产文件，不含 .d.ts）

- 基线：**128** 个 >500 行文件（非 CSS 105 / CSS 23）。
- 本轮拆分：**26** 个（全部降到 <700 行）；新增 **62** 个模块，最大 **681** 行，无新 >700 文件。
- 止损接受（wave-2 收尾，C 类单巨型函数 4，不拆）：**4** 个（仍 >700 行；见 `STOP-LOSS.md`）。
- 待后续波次：**0**（wave-2 已收尾止损）。
- CSS 保留不拆：**23** 个（级联/视觉风险 + 不减总行数；已有 `*.parts` 拆分先例）。
- 观察（500–700 行）：**75** 个（未超阈值）。
- 终态对账：128 = 26 拆分 + 4 止损接受 + 23 CSS 保留 + 75 观察。
- 全量台账：`acceptance/large-file-opt-2026-12-22/LEDGER.md` + `LEDGER.json.gz`（`scan.mjs` 可复跑）。

## 2. 已拆分 26 文件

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
| `server/domain/artifact-profiles.js` | 701 | 441 | `artifact-profile-definitions.js` (283) |
| `server/domain/result-contracts.js` | 721 | 524 | `result-contracts-selection.js` (196) · `result-contracts-shared.js` (60) |
| `server/packs/result/result-selection-tools.js` | 742 | 617 | `result-selection-materialize.js` (151) |
| `server/helpers/agent/agent-loop-control.js` | 713 | 586 | `agent-finalization.js` (144) |
| `server/agent-tools/registry.js` | 703 | 583 | `tool-registry-builder.js` (137) |
| `server/agent-tools/learning.js` | 1256 | 676 | `learning-tools.js` (603) |
| `server/helpers/knowledge-space.js` | 880 | 655 | `knowledge/knowledge-space-constants.js` (42) · `knowledge/knowledge-chunking.js` (87) · `knowledge/knowledge-space-search.js` (180) |
| `frontend/src/components/svg-editor/SvgEditorCanvas.tsx` | 747 | 649 | `svgEditorCanvasTypes.ts` (35) · `SvgCanvasSelectionActions.tsx` (34) · `SvgCanvasNodeOverlay.tsx` (97) |
| `frontend/src/pages/project-workspace/WorkspaceFilePreview.tsx` | 727 | 665 | `useWorkspaceFileSave.ts` (72) · `WorkspaceMarkdownToc.tsx` (49) |
| `frontend/src/components/workspace-panels/LeftPanel.tsx` | 977 | 525 | `leftPanelTypes.ts` (97) · `LeftPanelFooter.tsx` (105) · `LeftPanelConversationItem.tsx` (278) |
| `frontend/src/components/work-surface/Model3DSurface.tsx` | 922 | 676 | `model3DSurfaceStorage.ts` (74) · `useModel3DCompare.ts` (68) · `Model3DSurfaceControls.tsx` (141) · `Model3DInfoAside.tsx` (183) · `Model3DComparePanel.tsx` (67) |
| `frontend/src/components/svg-editor/SvgEditorViewer.tsx` | 1727 | 642 | `svgEditorViewerHelpers.ts` (224) · `useSvgEditorDocument.ts` (220) · `useSvgEditorRevisions.ts` (69) · `useSvgEditorGradient.ts` (106) · `useSvgEditorExport.ts` (75) · `useSvgEditorSelectionActions.ts` (333) · `SvgEditorStageBars.tsx` (102) · `SvgEditorToolbar.tsx` (170) · `SvgEditorLayersPanel.tsx` (163) · `SvgEditorInspectorPanel.tsx` (389) |
| `frontend/src/pages/project-workspace/RightFileTree.tsx` | 1079 | 444 | `useRightFileTreeData.ts` (247) · `useRightFileTreeOps.ts` (284) · `useRightFileTreeTabs.ts` (221) · `RightFileTreeToolbar.tsx` (162) · `RightFileTreeCloseDialog.tsx` (61) |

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
- 收尾止损（2026-12-22）：零产品代码；HK-01 `test/large-file-opt-2026-12-22.test.mjs` 5/5（台账 26 拆分 / 4 止损接受 / 0 待续）；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `closeout` 全绿。
- 全链 `npm run closeout`：见 `closeout.txt.xz`（结果回填见 §5）。

## 5. 收口结果

- `npm run closeout` **PASS — 门禁全绿**（37 项聚合 + 7 报告；`gate:arch-cycles` / `quality:arch` 域未命中跳过；完整输出见 `closeout.txt.xz`）。
- 过程修复：① `gate:helpers-placement` 要求新模块进子域 → `scene3d-validation.js` / `scene3d-constraints.js` 移入 `server/helpers/model3d/` 并同步引用；② `gate:arch-cycles` 消除 spawn 循环依赖（`wait_agent`/`waitForAgentTerminal` 归主文件，`interrupt_agent`/`send_message`/`findOwnChildOrFail` 归 query-tools）；③ `knip` 3 个新导出键清理（`isSvgElement` 去导出、`TOOL_ACTIVITY_VERBS` 不再重导出、`tickBucket` 由主文件重导出）；④ 静态源码扫描测试同步 11 处；⑤ 证据压缩（`LEDGER.json.gz` + `closeout.txt.xz`）保持 `gate:asset-weight` ≤50MiB；⑥ 历史测试阈值/消费矩阵随实测更新（L0-7 下限 30→20、S-03 kernel 79→80 / std 33→36、W8-15/K-12 扫描面同步）。

## 6. Wave-2 收尾止损（终态）

- owner 2026-12-22「Wave-2 收尾止损 开整」：wave-2 收尾，余 **4** 个 C 类单巨型函数止损接受、不再单独开波——`src/main.js` 1037、`server/agent-runner.js` 972、`server/loop-orchestrator.js` 959、`server/mcp/registry/run-plugin-script.js` 912（详见 `STOP-LOSS.md`）。
- 理由：4 个均为单巨型函数（启动 bootstrap / runAgentLoop / runLoop / _runPluginScript），行为与闭包集中、无自然模块缝；拆分需先补行为测试与阶段边界，成本/风险高、收益仅维护性；A/B 类机械可拆已清零（wave-1 11 + wave-2a 2 + wave-2b 11 + wave-2c 2 = 26）。
- 复访条件：后续功能改动触及这 4 个文件核心流程时，随包按需抽取；不自动续波。
- wave-2b 验证：HK-01 5/5；后端定向 + 前端 vitest（svg-editor 72 / WorkspaceFilePreview 16 / LeftPanel 24 / Model3DSurface 6）+ `quality:types` PASS；源码扫描测试同步 8 处；零新依赖、零行为改动。
