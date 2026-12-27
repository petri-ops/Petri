import type { AgentTaskTodoItem } from '@/components/copilot/copilotClient';
import type { BackgroundProcessView } from '@/components/copilot/backgroundProcesses';
import type { ConversationRunSnapshot } from '@/components/copilot/conversationRunStore/types';
import type { ToolJob } from '@/lib/project-types';

export type AsyncTaskKind = 'primary' | 'subagent' | 'job' | 'process';
export type AsyncTaskStatus = 'running' | 'awaiting_approval' | 'done' | 'error' | 'stopped';

export interface AsyncTaskStep {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface AsyncTaskBoardItem {
  id: string;
  kind: AsyncTaskKind;
  status: AsyncTaskStatus;
  title: string;
  stepLabel: string;
  currentStepText: string;
  steps: AsyncTaskStep[];
  completedSteps: number;
  totalSteps: number;
  toolSummary: string;
  startedAt: number;
  completedAt?: number;
  projectId: string | null;
  conversationId: string | null;
  taskId?: string;
  ackToken?: string;
}

export interface AsyncTaskBoardInput {
  primaryRuns: readonly ConversationRunSnapshot[];
  subAgentRuns: readonly ConversationRunSnapshot[];
  todosByConv: ReadonlyMap<string, readonly AgentTaskTodoItem[]>;
  jobs: readonly ToolJob[];
  processes: readonly BackgroundProcessView[];
  conversationTitles: ReadonlyMap<string, string>;
  activeConvId: string | null;
  activeProjectId: string | null;
  now: number;
}

export interface AsyncTaskPillSummary {
  mode: 'idle' | 'running' | 'approval';
  activeCount: number;
  approvalCount: number;
  pillText: string;
  tooltip: string;
}

const RECENT_TERMINAL_MS = 30 * 60 * 1000;
const MAX_TERMINAL_ITEMS = 6;

function clipText(raw: string | undefined, max = 42): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function summarizeTools(run: ConversationRunSnapshot): string {
  const total = run.toolActivities.length;
  if (total === 0) return '';
  const running = run.toolActivities.filter((item) => item.status === 'running' || item.status === 'awaiting_confirmation').length;
  return running > 0 ? `共 ${total} 个工具 · ${running} 运行中` : `已调用 ${total} 个工具`;
}

function resolveStepInfo(
  run: ConversationRunSnapshot,
  todos: readonly AgentTaskTodoItem[] | undefined,
): {
  stepLabel: string;
  currentStepText: string;
  steps: AsyncTaskStep[];
  completedSteps: number;
  totalSteps: number;
} {
  if (!run.pendingApproval && run.status !== 'running') {
    const text = { done: '已完成', stopped: '已停止', error: '执行失败' }[run.status];
    return { stepLabel: '', currentStepText: clipText(run.statusMessage, 72) || text, steps: [], completedSteps: 0, totalSteps: 0 };
  }
  if (todos && todos.length > 0) {
    const completedSteps = todos.filter((item) => item.status === 'completed').length;
    const inProgressIdx = todos.findIndex((item) => item.status === 'in_progress');
    const pendingIdx = todos.findIndex((item) => item.status === 'pending');
    const totalSteps = todos.length;
    const activeIdx = inProgressIdx >= 0 ? inProgressIdx : pendingIdx;
    const activeText = run.pendingApproval?.message || (activeIdx >= 0 && todos.at(activeIdx)?.content) || '步骤已全部完成';
    return {
      stepLabel: `${activeIdx >= 0 ? activeIdx + 1 : totalSteps}/${totalSteps}`,
      currentStepText: clipText(activeText, 72),
      steps: todos.map((item) => ({ id: item.id, content: item.content, status: item.status })),
      completedSteps,
      totalSteps,
    };
  }

  const stepLabel = run.iteration && run.iteration > 0
    ? `第 ${run.iteration} 轮`
    : '';

  const activeTool = [...run.toolActivities]
    .reverse()
    .find((item) => item.status === 'running' || item.status === 'awaiting_confirmation');
  const lastProgress = run.progressUpdates.length > 0
    ? run.progressUpdates[run.progressUpdates.length - 1]
    : null;

  let currentStepText = '';
  if (run.pendingApproval?.message) {
    currentStepText = clipText(run.pendingApproval.message, 72);
  } else if (run.pendingApproval?.toolId) {
    currentStepText = `等待确认 ${run.pendingApproval.toolId}`;
  } else if (activeTool) {
    currentStepText = `${activeTool.status === 'awaiting_confirmation' ? '等待确认' : '正在执行'} ${activeTool.name}`;
  } else if (lastProgress?.content) {
    currentStepText = clipText(lastProgress.content, 72);
  } else if (run.statusMessage) {
    currentStepText = clipText(run.statusMessage, 72);
  } else {
    currentStepText = run.pendingApproval ? '等待确认' : '正在规划下一步…';
  }

  return { stepLabel, currentStepText, steps: [], completedSteps: 0, totalSteps: 0 };
}

function mapRunStatus(run: ConversationRunSnapshot): AsyncTaskStatus {
  if (run.pendingApproval) return 'awaiting_approval';
  return run.status;
}

function mapJobStatus(status: ToolJob['status']): AsyncTaskStatus {
  if (status === 'running' || status === 'pending') return 'running';
  if (status === 'done') return 'done';
  if (status === 'cancelled') return 'stopped';
  return 'error';
}

function mapProcessStatus({ status, exitCode, signal }: BackgroundProcessView): AsyncTaskStatus {
  if (status === 'running') return 'running';
  if (status === 'exited') return signal || (exitCode != null && exitCode !== 0) ? 'error' : 'done';
  if (status === 'stopped') return 'stopped';
  return 'error';
}

function statusRank(status: AsyncTaskStatus): number {
  if (status === 'awaiting_approval') return 0;
  if (status === 'running') return 1;
  return 2;
}

function isRecentTerminal(status: AsyncTaskStatus, completedAt: number | undefined, startedAt: number, now: number): boolean {
  if (status === 'awaiting_approval' || status === 'running') return true;
  const stamp = completedAt ?? startedAt;
  return Number.isFinite(stamp) && (now - stamp) <= RECENT_TERMINAL_MS;
}

export function buildAsyncTaskBoardItems(input: AsyncTaskBoardInput): AsyncTaskBoardItem[] {
  const { primaryRuns, subAgentRuns, todosByConv, jobs, processes, conversationTitles, activeConvId, activeProjectId, now } = input;
  const items: AsyncTaskBoardItem[] = [];
  const activeRunJobIds = new Set<string>();

  function addRun(run: ConversationRunSnapshot, kind: 'primary' | 'subagent'): void {
    const status = mapRunStatus(run);
    if (!isRecentTerminal(status, run.completedAt, run.startedAt, now)) return;
    const primary = kind === 'primary';
    const title = primary
      ? conversationTitles.get(run.conversationId) || run.userContent
      : [run.agentRole, run.userContent].filter(Boolean).join(' · ');
    if (statusRank(status) < 2) {
      for (const act of run.toolActivities) {
        if (act.toolJobId && (act.status === 'running' || act.status === 'awaiting_confirmation')) {
          activeRunJobIds.add(act.toolJobId);
        }
      }
    }
    items.push({
      id: primary ? `primary:${run.conversationId}` : `subagent:${run.taskId || run.conversationId + '-' + run.startedAt}`,
      kind,
      status,
      title: clipText(title) || (primary ? '当前对话任务' : '并行子任务'),
      ...resolveStepInfo(run, primary ? todosByConv.get(run.conversationId) : undefined),
      toolSummary: summarizeTools(run),
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      projectId: run.projectId || null,
      conversationId: run.conversationId,
      taskId: run.taskId,
      ackToken: run.pendingApproval?.ackToken,
    });
  }
  for (const run of primaryRuns) addRun(run, 'primary');
  for (const sub of subAgentRuns) addRun(sub, 'subagent');

  for (const job of jobs) {
    if (activeRunJobIds.has(job.id) && (job.status === 'running' || job.status === 'pending')) continue;
    const status = mapJobStatus(job.status);
    const startedAt = typeof job.created_at === 'number' && Number.isFinite(job.created_at) ? job.created_at : now;
    const completedAt = typeof job.completed_at === 'number' && Number.isFinite(job.completed_at) ? job.completed_at : undefined;
    if (!isRecentTerminal(status, completedAt, startedAt, now)) continue;
    items.push({
      id: `job:${job.id}`,
      kind: 'job',
      status,
      title: clipText(job.name || job.tool_id, 42) || '后台工具作业',
      stepLabel: job.status === 'pending' ? '排队中' : (job.status === 'running' ? '运行中' : ''),
      currentStepText: job.error
        ? clipText(job.error, 72)
        : job.status === 'pending'
          ? '等待执行槽位'
          : job.status === 'running'
            ? `执行工具 ${job.tool_id}`
            : job.status === 'done'
              ? '已完成'
              : job.status === 'cancelled' ? '已取消' : '执行失败',
      steps: [],
      completedSteps: 0,
      totalSteps: 0,
      toolSummary: job.tool_id,
      startedAt,
      completedAt,
      projectId: job.project_id ?? null,
      conversationId: job.conversationId ?? null,
    });
  }

  for (const proc of processes) {
    const status = mapProcessStatus(proc);
    const parsedStart = Date.parse(proc.startedAtIso);
    const startedAt = Number.isFinite(parsedStart) ? parsedStart : now - Math.max(0, proc.durationMs || 0);
    const completedAt = status === 'running' ? undefined : startedAt + Math.max(0, proc.durationMs || 0);
    if (!isRecentTerminal(status, completedAt, startedAt, now)) continue;
    const tailLine = proc.logTail
      ? clipText(proc.logTail.trim().split('\n').filter(Boolean).pop(), 72)
      : '';
    items.push({
      id: `process:${proc.processId}`,
      kind: 'process',
      status,
      title: clipText(proc.command, 42) || `进程 #${proc.pid}`,
      stepLabel: status === 'running' ? `PID ${proc.pid}` : (proc.exitCode != null ? `退出 ${proc.exitCode}` : ''),
      currentStepText: proc.spawnError
        ? clipText(proc.spawnError, 72)
        : tailLine || (status === 'running' ? '命令运行中…' : '已结束'),
      steps: [],
      completedSteps: 0,
      totalSteps: 0,
      toolSummary: proc.cwd ? clipText(proc.cwd, 32) : '',
      startedAt,
      completedAt,
      projectId: activeProjectId,
      conversationId: activeConvId,
    });
  }

  items.sort((a, b) => {
    const rDiff = statusRank(a.status) - statusRank(b.status);
    if (rDiff !== 0) return rDiff;
    const aCurrent = a.conversationId && activeConvId && a.conversationId === activeConvId ? 0 : 1;
    const bCurrent = b.conversationId && activeConvId && b.conversationId === activeConvId ? 0 : 1;
    if (aCurrent !== bCurrent && statusRank(a.status) <= 1) return aCurrent - bCurrent;
    if (statusRank(a.status) === 2) return (b.completedAt ?? b.startedAt) - (a.completedAt ?? a.startedAt);
    return b.startedAt - a.startedAt;
  });

  const activeItems = items.filter((item) => item.status === 'awaiting_approval' || item.status === 'running');
  const terminalItems = items.filter((item) => item.status !== 'awaiting_approval' && item.status !== 'running').slice(0, MAX_TERMINAL_ITEMS);
  return [...activeItems, ...terminalItems];
}

export function summarizeAsyncTaskPill(items: readonly AsyncTaskBoardItem[]): AsyncTaskPillSummary {
  const approvals = items.filter((item) => item.status === 'awaiting_approval');
  const running = items.filter((item) => item.status === 'running');
  const activeCount = approvals.length + running.length;

  if (approvals.length > 0) {
    const first = approvals[0];
    return {
      mode: 'approval',
      activeCount,
      approvalCount: approvals.length,
      pillText: `待确认 · ${approvals.length}`,
      tooltip: `${first.title}：${first.currentStepText}`,
    };
  }
  if (activeCount === 1) {
    const only = running[0];
    const stepSuffix = only.kind === 'job' || only.kind === 'process' ? '' : only.stepLabel;
    return {
      mode: 'running',
      activeCount: 1,
      approvalCount: 0,
      pillText: stepSuffix ? `进行中 · ${stepSuffix}` : '运行中 · 1',
      tooltip: `${only.title}：${only.currentStepText}`,
    };
  }
  if (activeCount > 1) {
    return {
      mode: 'running',
      activeCount,
      approvalCount: 0,
      pillText: `运行中 · ${activeCount}`,
      tooltip: `${activeCount} 项后台任务运行中（点击查看步骤）`,
    };
  }
  return {
    mode: 'idle',
    activeCount: 0,
    approvalCount: 0,
    pillText: '',
    tooltip: '查看异步任务',
  };
}

export function formatTaskElapsed(startedAt: number, completedAt: number | undefined, now: number): string {
  const end = completedAt ?? now;
  const sec = Math.max(0, Math.floor((end - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${sec % 60}s`;
  return `${Math.floor(min / 60)}h ${min % 60}m`;
}
