// WorkspaceSummaryCard props type — extracted from WorkspaceSummaryCard.tsx (2026-12-22 LARGE-FILE-OPT)
import type { ToolJob, Project, Dataset } from '@/lib/project-types';
import type { HarnessWorkflowJobState } from '@/lib/harness-client';
import type { BackendStatus } from '@/lib/electron';
import type { AgentTaskTodoItem, KnowledgeCitation } from '@/components/copilot/copilotClient';
import type { ConversationLoopState } from '@/components/copilot/conversationRunStore';
import type { LoopSessionSummary } from '@/lib/loop-client';
import type { ConversationSummary } from '@/components/copilot/copilotConversationsClient';

export interface WorkspaceSummaryCardProps {
  open: boolean;
  /** UI-351 — 'float'：中栏过窄时卡片转悬浮层（compact 样式 + 绝对定位），不再整体消失 */
  visibility: 'hidden' | 'compact' | 'float' | 'expanded';
  width?: number;
  projectName: string;
  /** BLOCK-78 P1：项目本体——workspaceKind/sshHost/g0Baseline/modality/updatedAt 派生运行时投影 */
  project: Project;
  activeJob: ToolJob | null;
  workflow: HarnessWorkflowJobState | null;
  recentJobs: ToolJob[];
  liveJobsPreview: ToolJob[];
  jobStats: { running: number; failed: number; done: number; pending: number };
  backendStatus: BackendStatus;
  /** HLE-C4R: live durable-loop projection for the active conversation (or null). */
  loop?: ConversationLoopState | null;
  loopSummary?: LoopSessionSummary | null;
  /** BLOCK-97 — 当前会话 run 的任务清单快照（task_todo 投影；无清单不渲染该节） */
  todoList?: AgentTaskTodoItem[] | null;
  /** BLOCK-94 / UI-402 — 知识溯源节（本轮注入的知识块清单） */
  citations?: KnowledgeCitation[] | null;
  /** BLOCK-78 P1：会话与数据资产概览（ctx 已有，零新取数） */
  conversations: ConversationSummary[];
  activeConversation: ConversationSummary | null;
  datasets: Dataset[];
  onOpenScheduled: () => void;
  onSelectJob: (id: string) => void;
}
