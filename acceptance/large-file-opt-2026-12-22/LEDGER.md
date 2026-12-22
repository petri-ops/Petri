# 大文件拆分台账（2026-12-22 · LARGE-FILE-OPT-2026-12-22）

> 只读扫描 + 本轮拆分对账；全量数据见 `LEDGER.json.gz`（gzip 归档；`scan.mjs` 重跑生成未压缩 `LEDGER.json`）（`node acceptance/large-file-opt-2026-12-22/scan.mjs` 可复跑）。
> 口径：生产代码（frontend/src 非测试 ts/tsx/css · server · src · libs），排除 `.d.ts`；基线 = `HEAD@12cf2ab39` 中 >500 行文件。

## 总览

- 基线 >500 行文件：**128**（非 CSS 105 / CSS 23）
- 本轮已拆分：**26** 个（全部降到 <700 行；新增 62 个模块，最大 681 行，无新 >700 文件）
- 止损接受（wave-2 收尾，C 类单巨型函数 4，不拆）：**4** 个（仍 >700 行；见 `STOP-LOSS.md`）
- 待后续波次：**0**（wave-2 已收尾止损）
- 保留不拆（CSS，级联/视觉风险 + 不减行）：**23** 个
- 观察（500–700 行，未超阈值）：**75** 个
- 终态对账：128 = 26 拆分 + 4 止损接受 + 23 CSS 保留 + 75 观察

## 已拆分（26）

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

## 止损接受（4 个仍 >700 行：C 类单巨型函数 4，wave-2 收尾不拆）

> owner 2026-12-22「Wave-2 收尾止损 开整」：A/B 类机械可拆已清零，余 4 个单巨型函数止损接受、不再单独开波；理由与复访条件见 `STOP-LOSS.md`。

| 行数 | 文件 | 止损理由 |
| ---: | --- | --- |
| 1037 | `src/main.js` | Electron 启动 bootstrap，`main()` 单巨型函数；启动时序/生命周期耦合，拆分需先建行为测试与阶段边界 |
| 972 | `server/agent-runner.js` | `runAgentLoop` 单巨型函数；循环状态/闭包集中，无自然模块缝，机械抽取风险高 |
| 959 | `server/loop-orchestrator.js` | `runLoop` 单巨型函数；同上 |
| 912 | `server/mcp/registry/run-plugin-script.js` | `_runPluginScript` 单巨型函数；步骤强耦合，抽取需先定阶段边界 |

## CSS 保留（23 个 >500 行，不拆）

理由：CSS 拆分不减总行数，且存在级联顺序/主题契约/观感回归风险；项目已有 `*.parts/part-XX.css` 机械拆分先例用于历史超长样式，剩余为域主题表，维持现状。

- 2215 行 · `frontend/src/components/desktop/desktop.css`
- 1996 行 · `frontend/src/components/svg-editor/SvgEditorViewer.module.css`
- 1406 行 · `frontend/src/styles/custom.css`
- 1301 行 · `frontend/src/components/desktop/WorkingTreeReview/ReviewMode.css`
- 994 行 · `frontend/src/components/desktop/TitleBar.module.css`
- 917 行 · `frontend/src/pages/extensions/styles.module.css`
- 685 行 · `frontend/src/pages/project-workspace.parts/part-07.module.css`
- 672 行 · `frontend/src/components/desktop/settings-redesign.css`
- 668 行 · `frontend/src/components/copilot/simple-chat.parts/part-07.css`
- 667 行 · `frontend/src/components/copilot/simple-chat.parts/part-04.css`
- 667 行 · `frontend/src/components/workspace-panels/KnowledgeSpacePanel.module.css`
- 652 行 · `frontend/src/components/copilot/simple-chat.parts/part-10.css`
- 642 行 · `frontend/src/pages/project-workspace.parts/part-04.module.css`
- 636 行 · `frontend/src/pages/project-workspace.parts/part-09.module.css`
- 616 行 · `frontend/src/pages/project-workspace.parts/part-10.module.css`
- 610 行 · `frontend/src/components/copilot/simple-chat.parts/part-11.css`
- 606 行 · `frontend/src/pages/home.module.css`
- 602 行 · `frontend/src/pages/project-workspace.parts/part-02.module.css`
- 586 行 · `frontend/src/pages/project-workspace.parts/part-05.module.css`
- 582 行 · `frontend/src/pages/project-workspace.parts/part-01.module.css`
- 567 行 · `frontend/src/pages/project-workspace.parts/part-08.module.css`
- 519 行 · `frontend/src/components/copilot/simple-chat.parts/part-05.css`
- 510 行 · `frontend/src/pages/project-workspace.parts/part-06.module.css`

## 观察名单（500–700 行，75 个）

未超 700 行阈值，本轮不改；完整清单见 `LEDGER.json.gz` 的 `rows`（status=observed）。
