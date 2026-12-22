#!/usr/bin/env node
// 大文件拆分盘点（2026-12-22 · LARGE-FILE-OPT-2026-12-22）
// 只读扫描：输出当前 >500 行生产文件 + 本轮拆分前后对账 → LEDGER.json
// wave-2 已收尾止损（2026-12-22）：余 4 个 C 类单巨型函数不拆（status=stop-loss），见 STOP-LOSS.md
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SKIP = new Set(['node_modules', 'dist', '.git', 'coverage']);
const EXTS = ['.js', '.ts', '.tsx', '.css'];
const DONE = {
  'server/helpers/scene3d.js': ['server/helpers/model3d/scene3d-validation.js', 'server/helpers/model3d/scene3d-constraints.js'],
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
  'server/helpers/methods-export.js': ['server/helpers/pack/methods-export-report.js'],
  // wave-2b（2026-12-22）：A 类 11 个 >700 行文件拆到 <700
  'server/domain/artifact-profiles.js': ['server/domain/artifact-profile-definitions.js'],
  'server/domain/result-contracts.js': ['server/domain/result-contracts-selection.js', 'server/domain/result-contracts-shared.js'],
  'server/packs/result/result-selection-tools.js': ['server/packs/result/result-selection-materialize.js'],
  'server/helpers/agent/agent-loop-control.js': ['server/helpers/agent/agent-finalization.js'],
  'server/agent-tools/registry.js': ['server/agent-tools/tool-registry-builder.js'],
  'server/agent-tools/learning.js': ['server/agent-tools/learning-tools.js'],
  'server/helpers/knowledge-space.js': ['server/helpers/knowledge/knowledge-space-constants.js', 'server/helpers/knowledge/knowledge-chunking.js', 'server/helpers/knowledge/knowledge-space-search.js'],
  'frontend/src/components/svg-editor/SvgEditorCanvas.tsx': ['frontend/src/components/svg-editor/svgEditorCanvasTypes.ts', 'frontend/src/components/svg-editor/SvgCanvasSelectionActions.tsx', 'frontend/src/components/svg-editor/SvgCanvasNodeOverlay.tsx'],
  'frontend/src/pages/project-workspace/WorkspaceFilePreview.tsx': ['frontend/src/pages/project-workspace/useWorkspaceFileSave.ts', 'frontend/src/pages/project-workspace/WorkspaceMarkdownToc.tsx'],
  'frontend/src/components/workspace-panels/LeftPanel.tsx': ['frontend/src/components/workspace-panels/leftPanelTypes.ts', 'frontend/src/components/workspace-panels/LeftPanelFooter.tsx', 'frontend/src/components/workspace-panels/LeftPanelConversationItem.tsx'],
  'frontend/src/components/work-surface/Model3DSurface.tsx': ['frontend/src/components/work-surface/model3DSurfaceStorage.ts', 'frontend/src/components/work-surface/useModel3DCompare.ts', 'frontend/src/components/work-surface/Model3DSurfaceControls.tsx', 'frontend/src/components/work-surface/Model3DInfoAside.tsx', 'frontend/src/components/work-surface/Model3DComparePanel.tsx'],
  'frontend/src/components/svg-editor/SvgEditorViewer.tsx': ['frontend/src/components/svg-editor/svgEditorViewerHelpers.ts', 'frontend/src/components/svg-editor/useSvgEditorDocument.ts', 'frontend/src/components/svg-editor/useSvgEditorRevisions.ts', 'frontend/src/components/svg-editor/useSvgEditorGradient.ts', 'frontend/src/components/svg-editor/useSvgEditorExport.ts', 'frontend/src/components/svg-editor/useSvgEditorSelectionActions.ts', 'frontend/src/components/svg-editor/SvgEditorStageBars.tsx', 'frontend/src/components/svg-editor/SvgEditorToolbar.tsx', 'frontend/src/components/svg-editor/SvgEditorLayersPanel.tsx', 'frontend/src/components/svg-editor/SvgEditorInspectorPanel.tsx'],
  'frontend/src/pages/project-workspace/RightFileTree.tsx': ['frontend/src/pages/project-workspace/useRightFileTreeData.ts', 'frontend/src/pages/project-workspace/useRightFileTreeOps.ts', 'frontend/src/pages/project-workspace/useRightFileTreeTabs.ts', 'frontend/src/pages/project-workspace/RightFileTreeToolbar.tsx', 'frontend/src/pages/project-workspace/RightFileTreeCloseDialog.tsx'],
};
// wave-2 收尾止损（2026-12-22）：C 类单巨型函数 4 个不拆，接受为存量例外
const STOP_LOSS = new Set([
  'src/main.js',
  'server/agent-runner.js',
  'server/loop-orchestrator.js',
  'server/mcp/registry/run-plugin-script.js',
]);
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXTS.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const linesOfText = (s) => { if (!s) return 0; const a = s.split('\n'); if (a[a.length - 1] === '') a.pop(); return a.length; };
const linesOfFile = (p) => { try { return linesOfText(fs.readFileSync(p, 'utf8')); } catch { return 0; } };
const BASE_COMMIT = '12cf2ab39e19014dbb8a0796f1219da6747b2cb7';
const headLines = (p) => { try { return linesOfText(execFileSync('git', ['show', `${BASE_COMMIT}:${p}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })); } catch { return 0; } };
const prod = [...walk(path.join(ROOT, 'frontend/src')), ...walk(path.join(ROOT, 'server')), ...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'libs'))]
  .map(rel).filter((p) => !/\.test\.(ts|tsx)$/.test(p) && !p.endsWith('.d.ts'));
const headAll = execFileSync('git', ['ls-tree', '-r', '--name-only', BASE_COMMIT], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const headProd = headAll.filter((p) => /^(frontend\/src|server|src|libs)\//.test(p) && EXTS.some((x) => p.endsWith(x)) && !/\.test\.(ts|tsx)$/.test(p) && !p.endsWith('.d.ts'));
const headSizes = headProd.map((p) => ({ path: p, before: headLines(p) })).filter((f) => f.before > 500).sort((a, b) => b.before - a.before);
const currentMap = new Map(prod.map((p) => [p, linesOfFile(path.join(ROOT, p))]));
const rows = headSizes.map((f) => {
  const after = currentMap.has(f.path) ? currentMap.get(f.path) : 0;
  const isCss = f.path.endsWith('.css');
  let status = 'wave-2';
  if (DONE[f.path]) status = 'split-done';
  else if (STOP_LOSS.has(f.path)) status = 'stop-loss';
  else if (isCss) status = 'keep-css';
  else if (after <= 700) status = 'observed';
  return { path: f.path, before: f.before, after, status, newModules: DONE[f.path] || [] };
});
const newModules = Object.entries(DONE).flatMap(([orig, mods]) => mods.map((m) => ({ module: m, lines: currentMap.get(m) || 0, from: orig })));
const currentBig = [...currentMap.entries()].filter(([, l]) => l > 700 && !DONE[Object.keys(DONE).find((k) => k) || '']).map(([p, l]) => ({ path: p, lines: l })).sort((a, b) => b.lines - a.lines);
const out = {
  generatedAt: new Date().toISOString(),
  head: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  baselineBigFiles: rows.length,
  splitDone: rows.filter((r) => r.status === 'split-done').length,
  stopLoss: rows.filter((r) => r.status === 'stop-loss').length,
  remaining: rows.filter((r) => r.status === 'wave-2').length,
  cssKept: rows.filter((r) => r.status === 'keep-css').length,
  observed: rows.filter((r) => r.status === 'observed').length,
  rows,
  newModules,
  currentOver700: [...currentMap.entries()].filter(([p, l]) => l > 700).map(([p, l]) => ({ path: p, lines: l })).sort((a, b) => b.lines - a.lines),
};
fs.writeFileSync(path.join(HERE, 'LEDGER.json'), JSON.stringify(out, null, 2) + '\n'); // 入库证据以 LEDGER.json.gz 归档
console.log(JSON.stringify({ baselineBigFiles: out.baselineBigFiles, splitDone: out.splitDone, stopLoss: out.stopLoss, remaining: out.remaining, cssKept: out.cssKept, observed: out.observed, currentOver700: out.currentOver700.length, topOver700: out.currentOver700.slice(0, 15), newModulesMax: Math.max(...newModules.map((m) => m.lines)) }, null, 2));
