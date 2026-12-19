// ============================================================
// ResultView — center column result display
// UI-146: T85 路由化拆上帝组件·增量4
//   抽取 ResultArtifactShell + ResultView（及其本地类型/helper）到独立文件，
//   切断 CenterPanel -> project-workspace 关于结果视图的循环依赖。
//   本文件仅依赖外部模块与随本文件迁移的本地类型/helper，不 import project-workspace。
// ============================================================
import React from 'react';
import type { Project, ToolJob } from '@/lib/project-types';
import { type HarnessWorkflowJobState } from '@/lib/harness-client';
import { type ResultSurfaceMode } from '@/components/artifact-core/resultSurface';


// ── BLOCK-9.2 PHASE 2: types + helpers extracted to ./ResultView/{types,helpers} ──
import type { ActiveArtifact } from './ResultView/types';

// Re-export compatibility: CenterPanel.tsx + useWorkspaceJobSelection.ts continue to
// import { JobStats } from "@/components/workspace-panels/ResultView".
// S-05（2026-12-19）：ActiveArtifact 的 barrel re-export 已移除（页面不再当 barrel；
// 消费者直引 ./ResultView/types），此处不再重导出避免死导出保留面。
export type { JobStats } from './ResultView/types';
export function ResultView({
  project,
  conversationId,
  job,
  workflow = null,
  activeArtifact,
  onActiveArtifactChange,
  onAskAgent,
  onWorkflowChanged,
  onAgentCodeRequest,
  replayContext,
  onOpenRevisionWorkspaceFile,
  pendingArtifactName = null,
  onPendingArtifactConsumed,
  onOpenBrowser,
  onBack,
  onAskCurrentResult,
  mode = 'result',
  onModeChange,
  active = true,
}: {
  project: Project;
  conversationId?: string | null;
  job: ToolJob;
  workflow?: HarnessWorkflowJobState | null;
  activeArtifact: ActiveArtifact | null;
  onActiveArtifactChange: (artifact: ActiveArtifact | null) => void;
  onAskAgent: (prompt: string) => void;
  onWorkflowChanged?: () => void;
  onAgentCodeRequest?: (request: 'explain' | 'modify' | 'replay') => void;
  replayContext?: { conversationId?: string | null; contextToken: string } | null;
  onOpenRevisionWorkspaceFile?: (relativePath: string) => void;
  pendingArtifactName?: string | null;
  onPendingArtifactConsumed?: () => void;
  onOpenBrowser?: (url: string) => void;
  onBack?: () => void;
  onAskCurrentResult?: () => void;
  mode?: ResultSurfaceMode;
  onModeChange?: (mode: ResultSurfaceMode, jobId?: string | null) => void;
  /** BLOCK-334 — 宿主 tab 是否激活：非激活时 3D 预览不持有 WebGL 上下文。 */
  active?: boolean;
}): React.ReactElement {
  return (
    <ResultArtifactShell
      project={project}
      conversationId={conversationId}
      job={job}
      workflow={workflow}
      activeArtifact={activeArtifact}
      onActiveArtifactChange={onActiveArtifactChange}
      onAskAgent={onAskAgent}
      onWorkflowChanged={onWorkflowChanged}
      onAgentCodeRequest={onAgentCodeRequest}
      replayContext={replayContext}
      onOpenRevisionWorkspaceFile={onOpenRevisionWorkspaceFile}
      pendingArtifactName={pendingArtifactName}
      onPendingArtifactConsumed={onPendingArtifactConsumed}
      onOpenBrowser={onOpenBrowser}
      onBack={onBack}
      onAskCurrentResult={onAskCurrentResult}
      mode={mode}
      onModeChange={onModeChange}
      active={active}
    />
  );
}


// UI-305 P2 - extracted inline components now live in sibling files:
import { ResultArtifactShell } from './ResultArtifactShell';
