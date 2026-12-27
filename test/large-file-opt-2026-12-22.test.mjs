import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { hasEvidence, readEvidenceBuffer, readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const lines = (rel) => {
  const s = read(rel);
  if (!s) return 0;
  const a = s.split('\n');
  if (a[a.length - 1] === '') a.pop();
  return a.length;
};
const PKG = 'acceptance/large-file-opt-2026-12-22';
const STOP_LOSS_FILES = ['src/main.js', 'server/agent-runner.js', 'server/loop-orchestrator.js', 'server/mcp/registry/run-plugin-script.js'];
const SPLIT = {
  'server/helpers/model3d/scene3d.js': ['server/helpers/model3d/scene3d-validation.js', 'server/helpers/model3d/scene3d-constraints.js'],
  'server/agent-task-store.js': ['server/agent-task-retry.js', 'server/agent-task-read-model.js', 'server/agent-task-maintenance.js', 'server/agent-task-lifecycle.js'],
  'server/agent-tools/spawn-agent-tools.js': ['server/agent-tools/spawn-agent-helpers.js', 'server/agent-tools/spawn-agent-query-tools.js'],
  'server/domain/result-compare-service.js': ['server/domain/result-compare-utils.js', 'server/domain/result-compare-adopt.js', 'server/domain/result-compare-restore.js'],
  'server/domain/result-workflow-graph.js': ['server/domain/result-workflow-graph-integrity.js'],
  'server/domain/scientific-replay-package.js': ['server/domain/scientific-replay-package-utils.js'],
  'server/agent-tools/tool-events.js': ['server/agent-tools/tool-events-verbs.js'],
  'frontend/src/components/workspace-panels/WorkspaceSummaryCard.tsx': ['frontend/src/components/workspace-panels/useWorkspaceSummary.tsx', 'frontend/src/components/workspace-panels/workspaceSummaryTypes.ts'],
  'frontend/src/components/copilot/toolActivity.ts': ['frontend/src/components/copilot/toolActivityMaps.ts'],
  'frontend/src/components/icons/Icon.tsx': ['frontend/src/components/icons/icon-types.ts', 'frontend/src/components/icons/icon-paths.tsx', 'frontend/src/components/icons/icon-paths-a.tsx', 'frontend/src/components/icons/icon-paths-b.tsx'],
  'frontend/src/components/annotations/AnnotationOverlay.tsx': ['frontend/src/components/annotations/annotationGeometry.tsx'],
  'server/packs/svg/svg-ops.js': ['server/packs/svg/svg-parse.js'],
  'server/helpers/pack/methods-export.js': ['server/helpers/pack/methods-export-report.js'],
  // wave-2b（2026-12-22）：A 类 11 个 >700 行文件拆到 <700
  'server/domain/artifact-profiles.js': ['server/domain/artifact-profile-definitions.js'],
  'server/domain/result-contracts.js': ['server/domain/result-contracts-selection.js', 'server/domain/result-contracts-shared.js'],
  'server/packs/result/result-selection-tools.js': ['server/packs/result/result-selection-materialize.js'],
  'server/helpers/agent/agent-loop-control.js': ['server/helpers/agent/agent-finalization.js'],
  'server/agent-tools/registry.js': ['server/agent-tools/tool-registry-builder.js'],
  'server/agent-tools/learning.js': ['server/agent-tools/learning-tools.js'],
  'server/helpers/knowledge/knowledge-space.js': ['server/helpers/knowledge/knowledge-space-constants.js', 'server/helpers/knowledge/knowledge-chunking.js', 'server/helpers/knowledge/knowledge-space-search.js'],
  'frontend/src/components/svg-editor/SvgEditorCanvas.tsx': ['frontend/src/components/svg-editor/svgEditorCanvasTypes.ts', 'frontend/src/components/svg-editor/SvgCanvasSelectionActions.tsx', 'frontend/src/components/svg-editor/SvgCanvasNodeOverlay.tsx'],
  'frontend/src/pages/project-workspace/WorkspaceFilePreview.tsx': ['frontend/src/pages/project-workspace/useWorkspaceFileSave.ts', 'frontend/src/pages/project-workspace/WorkspaceMarkdownToc.tsx'],
  'frontend/src/components/workspace-panels/LeftPanel.tsx': ['frontend/src/components/workspace-panels/leftPanelTypes.ts', 'frontend/src/components/workspace-panels/LeftPanelFooter.tsx', 'frontend/src/components/workspace-panels/LeftPanelConversationItem.tsx'],
  'frontend/src/components/work-surface/Model3DSurface.tsx': ['frontend/src/components/work-surface/model3DSurfaceStorage.ts', 'frontend/src/components/work-surface/useModel3DCompare.ts', 'frontend/src/components/work-surface/Model3DSurfaceControls.tsx', 'frontend/src/components/work-surface/Model3DInfoAside.tsx', 'frontend/src/components/work-surface/Model3DComparePanel.tsx'],
  'frontend/src/components/svg-editor/SvgEditorViewer.tsx': ['frontend/src/components/svg-editor/svgEditorViewerHelpers.ts', 'frontend/src/components/svg-editor/useSvgEditorDocument.ts', 'frontend/src/components/svg-editor/useSvgEditorRevisions.ts', 'frontend/src/components/svg-editor/useSvgEditorGradient.ts', 'frontend/src/components/svg-editor/useSvgEditorExport.ts', 'frontend/src/components/svg-editor/useSvgEditorSelectionActions.ts', 'frontend/src/components/svg-editor/SvgEditorStageBars.tsx', 'frontend/src/components/svg-editor/SvgEditorToolbar.tsx', 'frontend/src/components/svg-editor/SvgEditorLayersPanel.tsx', 'frontend/src/components/svg-editor/SvgEditorInspectorPanel.tsx'],
  'frontend/src/pages/project-workspace/RightFileTree.tsx': ['frontend/src/pages/project-workspace/useRightFileTreeData.ts', 'frontend/src/pages/project-workspace/useRightFileTreeOps.ts', 'frontend/src/pages/project-workspace/useRightFileTreeTabs.ts', 'frontend/src/pages/project-workspace/RightFileTreeToolbar.tsx', 'frontend/src/pages/project-workspace/RightFileTreeCloseDialog.tsx'],
};

test('26 个拆分原文件全部降到 700 行以内，新增模块均 <700 行', () => {
  for (const [orig, mods] of Object.entries(SPLIT)) {
    assert.ok(lines(orig) > 0, `${orig} 应在场`);
    assert.ok(lines(orig) < 700, `${orig} 当前 ${lines(orig)} 行，应 <700`);
    for (const m of mods) {
      assert.ok(lines(m) > 0, `新模块 ${m} 应在场`);
      assert.ok(lines(m) < 700, `新模块 ${m} 当前 ${lines(m)} 行，应 <700`);
    }
  }
});

test('台账 LEDGER.json 计数一致（26 拆分 / 4 止损）且无新 >700 文件', () => {
  const ledger = JSON.parse(zlib.gunzipSync(readEvidenceBuffer(`${PKG}/LEDGER.json.gz`)).toString('utf8'));
  assert.equal(ledger.baselineBigFiles, 128);
  assert.equal(ledger.splitDone, 26);
  assert.equal(ledger.stopLoss, 4);
  assert.equal(ledger.remaining, 0);
  assert.equal(ledger.cssKept, 23);
  assert.equal(ledger.observed, 75);
  assert.equal(ledger.splitDone + ledger.stopLoss + ledger.cssKept + ledger.observed, ledger.baselineBigFiles, '四类之和应等于基线 128');
  assert.equal(ledger.rows.filter((r) => r.status === 'split-done').length, 26);
  for (const r of ledger.rows.filter((x) => x.status === 'split-done')) {
    assert.ok(r.after < 700, `${r.path} 台账 after=${r.after}`);
  }
  const stopLoss = ledger.rows.filter((r) => r.status === 'stop-loss');
  assert.deepEqual(stopLoss.map((r) => r.path).sort(), STOP_LOSS_FILES.slice().sort(), '止损接受清单应为 C 类 4 文件');
  for (const r of stopLoss) assert.ok(r.after > 700, `${r.path} 应保持 >700（止损接受）`);
  assert.ok(ledger.newModules.every((m) => m.lines < 700), '新模块应全部 <700');
  assert.ok(ledger.newModules.length === 62, `新模块数应为 62，实际 ${ledger.newModules.length}`);
});

test('后端拆分模块保持原导出面（源码契约）', () => {
  const scene = read('server/helpers/model3d/scene3d.js') + read('server/helpers/model3d/scene3d-validation.js') + read('server/helpers/model3d/scene3d-constraints.js');
  for (const k of ['validateSceneSpec', 'resolveSceneSpec', 'applySceneOperations', 'validateJoints', 'hashSceneSpec']) assert.ok(scene.includes(k), `scene3d 缺 ${k}`);
  const store = read('server/agent-task-store.js') + read('server/agent-task-retry.js') + read('server/agent-task-read-model.js') + read('server/agent-task-maintenance.js') + read('server/agent-task-lifecycle.js');
  for (const k of ['getAgentTask', 'cancelAgentTaskCascade', 'sweepInterruptedRunningTasks', 'getRetryStats', 'getAgentTaskTrajectoryStats', 'listConversationChanges']) assert.ok(store.includes(k), `agent-task-store 缺 ${k}`);
  const spawn = read('server/agent-tools/spawn-agent-tools.js') + read('server/agent-tools/spawn-agent-helpers.js') + read('server/agent-tools/spawn-agent-query-tools.js');
  for (const k of ['spawn_agent', 'launchSubAgent', 'list_agents', 'wait_agent', 'resolveSpawnConcurrencyLimit', 'clampWaitTimeoutMs']) assert.ok(spawn.includes(k), `spawn-agent-tools 缺 ${k}`);
  const cmp = read('server/domain/result-compare-service.js') + read('server/domain/result-compare-utils.js') + read('server/domain/result-compare-adopt.js') + read('server/domain/result-compare-restore.js');
  for (const k of ['restoreArtifactRevision', 'adoptResultChangeSet', 'compareResultChangeSet', 'countPatch']) assert.ok(cmp.includes(k), `result-compare 缺 ${k}`);
  const graph = read('server/domain/result-workflow-graph.js') + read('server/domain/result-workflow-graph-integrity.js');
  for (const k of ['verifyWorkflowGraphIntegrity', 'buildAuthoritativeWorkflowGraph', 'workflowGraphDigest']) assert.ok(graph.includes(k), `result-workflow-graph 缺 ${k}`);
  const replay = read('server/domain/scientific-replay-package.js') + read('server/domain/scientific-replay-package-utils.js');
  for (const k of ['buildResultRevisionReplayPackage', 'validateScientificReplayPackage', 'sanitizeParams']) assert.ok(replay.includes(k), `scientific-replay-package 缺 ${k}`);
  const events = read('server/agent-tools/tool-events.js') + read('server/agent-tools/tool-events-verbs.js');
  for (const k of ['buildToolCallEvent', 'buildToolResultEvent', 'TOOL_ACTIVITY_VERBS', 'createToolActivityRecorder']) assert.ok(events.includes(k), `tool-events 缺 ${k}`);
  const ap = read('server/domain/artifact-profiles.js') + read('server/domain/artifact-profile-definitions.js');
  for (const k of ['validateProfileDefinition', 'applyDataModelExtensions', 'petri.counts-matrix.v1']) assert.ok(ap.includes(k), `artifact-profiles 缺 ${k}`);
  const rc = read('server/domain/result-contracts.js') + read('server/domain/result-contracts-selection.js') + read('server/domain/result-contracts-shared.js');
  for (const k of ['validateSelectionContext', 'computeCheckpointHash', 'isSafeRelativePath']) assert.ok(rc.includes(k), `result-contracts 缺 ${k}`);
  const rst = read('server/packs/result/result-selection-tools.js') + read('server/packs/result/result-selection-materialize.js');
  for (const k of ['tool_result_selection_run', 'atomicWriteSelectionFile', 'ensureSelectionMaterializationDirectory']) assert.ok(rst.includes(k), `result-selection-tools 缺 ${k}`);
  const alc = read('server/helpers/agent/agent-loop-control.js') + read('server/helpers/agent/agent-finalization.js');
  for (const k of ['assessFinalizationResult', 'buildFinalizationFallbackMessage', 'runAgentToolCallBatch']) assert.ok(alc.includes(k), `agent-loop-control 缺 ${k}`);
  const reg = read('server/agent-tools/registry.js') + read('server/agent-tools/tool-registry-builder.js');
  for (const k of ['buildToolRegistry', 'CATEGORIES', 'TOOL_REGISTRY']) assert.ok(reg.includes(k), `registry 缺 ${k}`);
  const lrn = read('server/agent-tools/learning.js') + read('server/agent-tools/learning-tools.js');
  for (const k of ['tool_run_tool', 'tool_suggest_next_steps', 'tool_record_learning_signal']) assert.ok(lrn.includes(k), `learning 缺 ${k}`);
  const ks = read('server/helpers/knowledge/knowledge-space.js') + read('server/helpers/knowledge/knowledge-space-constants.js') + read('server/helpers/knowledge/knowledge-chunking.js') + read('server/helpers/knowledge/knowledge-space-search.js');
  for (const k of ['searchKnowledge', 'chunkText', 'fuseRank', 'SPACE_ID']) assert.ok(ks.includes(k), `knowledge-space 缺 ${k}`);
});

test('前端拆分保留原导出面与图标/工具映射单源', () => {
  const icon = read('frontend/src/components/icons/Icon.tsx');
  assert.ok(icon.includes("from './icon-paths'") && icon.includes('ICON_PATHS[name]'));
  assert.ok(icon.includes("export type { IconName } from './icon-types'"));
  const paths = read('frontend/src/components/icons/icon-paths.tsx') + read('frontend/src/components/icons/icon-paths-a.tsx') + read('frontend/src/components/icons/icon-paths-b.tsx');
  for (const atom of ["'open-ring'", "'offset-grid'", 'hairline']) assert.ok(paths.includes(atom), `icon-paths 缺 ${atom}`);
  const ta = read('frontend/src/components/copilot/toolActivity.ts');
  assert.ok(ta.includes("export { TOOL_ACTIVITY_ICONS } from './toolActivityMaps'"));
  const maps = read('frontend/src/components/copilot/toolActivityMaps.ts');
  assert.ok(maps.includes('export const TOOL_ACTIVITY_VERBS') && maps.includes('export const TOOL_ACTIVITY_ICONS'));
  const wsc = read('frontend/src/components/workspace-panels/WorkspaceSummaryCard.tsx');
  assert.ok(wsc.includes("from './useWorkspaceSummary'") && wsc.includes("export type { WorkspaceSummaryCardProps } from './workspaceSummaryTypes'"));
  const hook = read('frontend/src/components/workspace-panels/useWorkspaceSummary.tsx');
  for (const k of ['tickBucket', 'useTerminalSessions', 'markNoticesSeen']) assert.ok(hook.includes(k), `useWorkspaceSummary 缺 ${k}`);
  const ao = read('frontend/src/components/annotations/AnnotationOverlay.tsx');
  assert.ok(ao.includes("from './annotationGeometry'") && ao.includes('ArrowGlyph'));
  const svgCanvas = read('frontend/src/components/svg-editor/SvgEditorCanvas.tsx');
  assert.ok(svgCanvas.includes("from './SvgCanvasNodeOverlay'") && svgCanvas.includes("from './SvgCanvasSelectionActions'"));
  const svgOverlay = read('frontend/src/components/svg-editor/SvgCanvasNodeOverlay.tsx');
  assert.ok(svgOverlay.includes('svg-editor-node-overlay') && svgOverlay.includes('svg-editor-node-anchor'));
  const wfp = read('frontend/src/pages/project-workspace/WorkspaceFilePreview.tsx');
  assert.ok(wfp.includes("from './useWorkspaceFileSave'") && wfp.includes("from './WorkspaceMarkdownToc'"));
  const wfpSave = read('frontend/src/pages/project-workspace/useWorkspaceFileSave.ts');
  assert.ok(wfpSave.includes('handleSaveCurrent') && wfpSave.includes('expectedMtimeMs'));
  const lp = read('frontend/src/components/workspace-panels/LeftPanel.tsx');
  assert.ok(lp.includes("from './LeftPanelConversationItem'") && lp.includes("from './LeftPanelFooter'") && lp.includes("from './leftPanelTypes'"));
  const lpConv = read('frontend/src/components/workspace-panels/LeftPanelConversationItem.tsx');
  assert.ok(lpConv.includes('role="menu"') && lpConv.includes('exportConversation'));
  const m3d = read('frontend/src/components/work-surface/Model3DSurface.tsx');
  assert.ok(m3d.includes("from './Model3DSurfaceControls'") && m3d.includes("from './Model3DInfoAside'") && m3d.includes("from './useModel3DCompare'"));
  const m3dAside = read('frontend/src/components/work-surface/Model3DInfoAside.tsx');
  assert.ok(m3dAside.includes('model3d-scene-source') && m3dAside.includes('SceneConstraintEditor'));
  const m3dStorage = read('frontend/src/components/work-surface/model3DSurfaceStorage.ts');
  assert.ok(m3dStorage.includes('discoverLatestScene') && m3dStorage.includes('ASSET_NOTICE_PREFIXES'));
  const svgViewer = read('frontend/src/components/svg-editor/SvgEditorViewer.tsx');
  assert.ok(svgViewer.includes("from './useSvgEditorDocument'") && svgViewer.includes("from './SvgEditorInspectorPanel'") && svgViewer.includes("from './useSvgEditorSelectionActions'"));
  const svgDoc = read('frontend/src/components/svg-editor/useSvgEditorDocument.ts');
  assert.ok(svgDoc.includes('useSvgEditorDocument') && svgDoc.includes('svg_hash_mismatch'));
  const svgInspector = read('frontend/src/components/svg-editor/SvgEditorInspectorPanel.tsx');
  assert.ok(svgInspector.includes('svg-editor-doc-palette') && svgInspector.includes('SelectedSummary'));
  const svgHelpers = read('frontend/src/components/svg-editor/svgEditorViewerHelpers.ts');
  assert.ok(svgHelpers.includes('fetchSvgDocument') && svgHelpers.includes('applyOpsToDom'));
  const rft = read('frontend/src/pages/project-workspace/RightFileTree.tsx');
  assert.ok(rft.includes("from './useRightFileTreeData'") && rft.includes("from './RightFileTreeToolbar'") && rft.includes("from './RightFileTreeCloseDialog'"));
  const rftData = read('frontend/src/pages/project-workspace/useRightFileTreeData.ts');
  assert.ok(rftData.includes('useRightFileTreeData') && rftData.includes('refreshFiles'));
  const rftOps = read('frontend/src/pages/project-workspace/useRightFileTreeOps.ts');
  assert.ok(rftOps.includes('handleMenuAction') && rftOps.includes('importFromOsDrop'));
  const rftTabs = read('frontend/src/pages/project-workspace/useRightFileTreeTabs.ts');
  assert.ok(rftTabs.includes('requestCloseFiles') && rftTabs.includes('downloadActiveFile'));
});

test('影响图登记本包规则，台账与报告落盘', () => {
  const map = JSON.parse(read('test/impact-map.json'));
  const rule = map.rules.find((r) => r.id === 'large-file-opt-2026-12-22');
  assert.ok(rule, '缺 large-file-opt-2026-12-22 规则');
  assert.ok(rule.tests.includes('test/large-file-opt-2026-12-22.test.mjs'));
  assert.ok(hasEvidence(`${PKG}/LEDGER.md`));
  assert.ok(hasEvidence(`${PKG}/LEDGER.json.gz`));
  const stopLossDoc = read(`${PKG}/STOP-LOSS.md`);
  for (const f of STOP_LOSS_FILES) assert.ok(stopLossDoc.includes(f), `STOP-LOSS.md 缺 ${f}`);
  assert.ok(stopLossDoc.includes('不再单独开波') && stopLossDoc.includes('复访条件'));
  // 历史止损清单记录当时状态（见 LEDGER.json.gz）；后续合法拆分降到 ≤700 行属净改进，不再反阻断收缩。
  for (const f of STOP_LOSS_FILES) assert.ok(lines(f) > 0, `${f} 应在场`);
});
