// HOST-REFACTOR-F3 — ResultArtifactShell 共享类型（原文件内联 props / 预览可用性类型原样外迁，零行为变化）。
import type { Project, ToolJob } from '@/lib/project-types';
import type { HarnessWorkflowJobState } from '@/lib/harness-client';
import type { ResultSurfaceMode } from '@/components/artifact-core/resultSurface';
import type { ActiveArtifact } from '../ResultView/types';

/** ResultArtifactShell 宿主入参（原文件内联签名原样外迁）。 */
export interface ResultArtifactShellProps {
  project: Project;
  conversationId?: string | null;
  job: ToolJob | null;
  workflow: HarnessWorkflowJobState | null;
  activeArtifact: ActiveArtifact | null;
  onActiveArtifactChange: (artifact: ActiveArtifact | null) => void;
  onAskAgent: (prompt: string, options?: { compose?: boolean }) => void;
  onWorkflowChanged?: () => void;
  onAgentCodeRequest?: (request: 'explain' | 'modify' | 'replay') => void;
  replayContext?: { conversationId?: string | null; contextToken: string } | null;
  onOpenRevisionWorkspaceFile?: (relativePath: string) => void;
  /**
   * Optional artifact name the host wants pre-selected once the manifest
   * (or fallback artifacts) becomes available. Populated by the chat
   * `projectOpenArtifact` event after a cross-project jump.
   */
  pendingArtifactName?: string | null;
  /** Fires after the pending artifact has been applied (or dismissed). */
  onPendingArtifactConsumed?: () => void;
  /** Opens a generated delivery report in the right-side Electron webview. */
  onOpenBrowser?: (url: string) => void;
  onBack?: () => void;
  onAskCurrentResult?: () => void;
  mode?: ResultSurfaceMode;
  onModeChange?: (mode: ResultSurfaceMode, jobId?: string | null) => void;
  active?: boolean; // BLOCK-334 — 宿主 tab 非激活时 3D 预览不持有 WebGL 上下文
}

// 预览可用性状态：字面量联合在条件表达式的对象字面量分支里会被拓宽成 string，
// 故与载荷一起显式声明类型（同一联合此前在 useState 内联拼写）。
type PreviewAvailabilityStatus = 'checking' | 'available' | 'unavailable';
export type PreviewAvailability = {
  key: string;
  status: PreviewAvailabilityStatus;
  reason: string | null;
};

/** 查看版本（历史版本查看态）与产物视图共享的最小形状。 */
