/**
 * HOST-REFACTOR-F3 — pure helpers lifted verbatim out of conversationRunStore.ts.
 * No state ownership here: every shared Map/Set and every exported function stays
 * in the parent module; these helpers only transform inputs and return values.
 */
import type { CopilotContext } from '@/lib/copilotContext';
import type { ThinkingLevel } from '../thinkingLevel';
import type {
  ChatMessage,
  KnowledgeCitation,
  ResultEditProgressEvent,
  ToolResultEvent,
} from '../copilotClient';
import type { ConversationPendingApproval, ConversationRunSnapshot } from './types';
import { formatErrorForUser } from '../errorMessages';

export interface StartConversationRunOptions {
  conversationId: string;
  projectId: string;
  userContent: string;
  historyLastUserTs?: string;
  messages: ChatMessage[];
  context: CopilotContext;
  modelPresetId?: string;
  modelName?: string;
  /**
   * AGENT-CONCURRENCY A-5: 恢复模式。提供则跳过重新提交，直接订阅该已存在
   * 的 task 事件流（崩溃/刷新前仍在跑的主 agent），用于 app 启动/会话重开时
   * 避免主 run 孤儿化。userContent 退化为占位提示。
   */
  resumeTaskId?: string;
  /**
   * BLOCK-38 P2 — 被续跑的原 taskId（审计链）。续跑 run 的快照携带此字段，
   * 供 UI 展示「续跑自 xxx」；不影响事件流订阅逻辑。
   */
  resumeOfTaskId?: string;
  /** BLOCK-81 P1 — 思考档位（缺省不发参；P2 起由 composer 档位控件提供） */
  thinkingLevel?: ThinkingLevel;
}

export interface RunErrorInfo {
  traceId?: string;
  resumable?: boolean;
  interruptedAt?: string | null;
  fallbackTaskId?: string | null;
  fallbackLabel?: string | null;
}

export function resultEditProgressForContext(
  snapshot: ConversationRunSnapshot | null | undefined,
  contextToken: string | null | undefined,
): ResultEditProgressEvent[] {
  if (!snapshot || !contextToken || snapshot.resultContextToken !== contextToken) return [];
  return snapshot.resultEditProgress;
}

export function shouldClearReconciledConversationRun(
  snapshot: Pick<ConversationRunSnapshot, 'status' | 'pendingApproval'>
): boolean {
  return (snapshot.status === 'done' || snapshot.status === 'stopped') && !snapshot.pendingApproval;
}

export function getResultEditProgressStageLabel(stage: string): string {
  const labels: Record<string, string> = {
    change_set: '正在创建隔离修改',
    materialize: '正在生成独立脚本与参数',
    commit: '已保存候选版本',
    job: '正在运行结果重绘/重算',
    revision: '正在验证并登记结果版本',
    preview: '候选结果已就绪',
    cancelled: '结果修改已取消',
    failed: '结果修改未完成',
  };
  return labels[stage] || '正在处理结果修改';
}

export function mergeResultEditProgress(
  current: ResultEditProgressEvent[],
  progress: ResultEditProgressEvent,
): ResultEditProgressEvent[] {
  const withoutSameSequence = current.filter(
    (item) => item.changeSetId !== progress.changeSetId || item.sequence !== progress.sequence
  );
  return [...withoutSameSequence, progress]
    .sort((a, b) => a.sequence - b.sequence)
    .slice(-30);
}

export function mergeProgressUpdates(
  current: ConversationRunSnapshot['progressUpdates'],
  progress: ConversationRunSnapshot['progressUpdates'][number],
): ConversationRunSnapshot['progressUpdates'] {
  const duplicate = current.some(
    (item) => item.iteration === progress.iteration && item.content === progress.content
  );
  return duplicate
    ? current
    : [...current, progress].slice(-50);
}

/** UI-272 — 思考段增量按迭代累积（单迭代 24K 封顶，防 meta 膨胀）。 */
export function mergeReasoningByIteration(
  current: ConversationRunSnapshot,
  currentIter: number,
  delta: string,
): ConversationRunSnapshot {
  const prev = current.reasoningByIteration?.[currentIter] || '';
  if (prev.length >= 24576) return current;
  const merged = (prev + delta).slice(0, 24576);
  return {
    ...current,
    reasoningByIteration: {
      ...(current.reasoningByIteration || {}),
      [currentIter]: merged,
    },
  };
}

/** BLOCK-345 P1 — 审批事件工具无关（控制类 computer_* 在完全访问档同样两段式 ack）。 */
export function buildPendingApproval(
  event: ToolResultEvent,
  current: ConversationPendingApproval | null,
): ConversationPendingApproval | null {
  return event.needApproval && event.ackToken
    ? {
        ackToken: event.ackToken,
        toolJobId: event.toolJobId,
        toolId: event.toolId,
        message: event.message,
        params: event.params,
      }
    : current;
}

/** 防御：条目必须能标识文档（docName/docId 之一为字符串），否则过滤掉不炸流。 */
export function filterValidCitations(citations: unknown): KnowledgeCitation[] {
  return (Array.isArray(citations) ? citations : []).filter(
    (c) =>
      c &&
      typeof c === 'object' &&
      (typeof (c as { docName?: unknown }).docName === 'string' ||
        typeof (c as { docId?: unknown }).docId === 'string')
  ) as KnowledgeCitation[];
}

export function createInitialRunSnapshot(
  options: StartConversationRunOptions,
  startedAt: number,
): ConversationRunSnapshot {
  return {
    conversationId: options.conversationId,
    projectId: options.projectId,
    status: 'running',
    userContent: options.userContent,
    userTs: new Date(startedAt).toISOString(),
    historyLastUserTs: options.historyLastUserTs,
    assistantContent: '',
    assistantTs: new Date(startedAt + 1).toISOString(),
    assistantPending: true,
    assistantError: false,
    progressUpdates: [],
    resultEditProgress: [],
    resultContextToken: typeof options.context.activeArtifact?.contextToken === 'string'
      ? options.context.activeArtifact.contextToken
      : undefined,
    toolActivities: [],
    reasoningByIteration: {},
    pendingApproval: null,
    iteration: 1,
    startedAt,
    taskId: options.resumeTaskId ?? undefined,
    resumeOfTaskId: options.resumeOfTaskId,
  };
}

/** BLOCK-56 P1 — 任务级降级：后端已自动切备用 profile 新建续跑 task（原 task
 * 保持 failed 不可变）。前端不进入 error 终态，原地切换订阅新 task 继续渲染，
 * 用户只看到一条「已降级」提示，任务无缝续跑。 */
export function buildTaskFallbackSnapshot(
  current: ConversationRunSnapshot,
  fallbackTaskId: string,
  previousTaskId: string | undefined,
  noticeText: string,
  fallbackLabel?: string | null,
): ConversationRunSnapshot {
  return {
    ...current,
    taskId: fallbackTaskId || current.taskId,
    resumeOfTaskId: previousTaskId || current.resumeOfTaskId,
    modelFallbackNotice: current.modelFallbackNotice || noticeText,
    statusMessage: fallbackLabel
      ? `已降级到「${fallbackLabel}」继续执行`
      : '已降级到备用模型继续执行',
    assistantPending: true,
  };
}

export function buildFinishedSnapshot(
  current: ConversationRunSnapshot,
  status: 'done' | 'error',
  error: Error | undefined,
  errorInfo: RunErrorInfo | undefined,
  completedAt: number,
): ConversationRunSnapshot {
  const formattedError = error ? formatErrorForUser(error) : null;
  // UI-AGENTWB-### / chat-error-rendering: persist the raw stack + error
  // code alongside the humanised userMessage. Without this, the user only
  // ever sees "发生未知错误" with no way to reach the underlying
  // ModuleNotFoundError / worker exit code / harness validation failure
  // that triggered it. ErrorBanner reads these via SimpleMessage.
  const rawStack = error?.stack || (error ? String(error) : undefined);
  const errorCode = formattedError?.code;
  return {
    ...current,
    status,
    assistantContent: error && formattedError
      ? formattedError.userMessage
      : current.assistantContent,
    assistantPending: false,
    assistantError: status === 'error',
    statusMessage: undefined,
    technicalDetails: status === 'error' ? rawStack : undefined,
    traceId: status === 'error' ? errorInfo?.traceId || current.toolActivities?.find(item => item.traceId)?.traceId : undefined,
    errorCode: status === 'error' ? errorCode : undefined,
    // BLOCK-38 P2 — 仅服务中断（resumable 标记 + 已知 taskId）允许续跑
    resumable: status === 'error' && errorInfo?.resumable === true && Boolean(current.taskId),
    interruptedAt: status === 'error' && errorInfo?.interruptedAt ? errorInfo.interruptedAt : undefined,
    processingDurationMs: Math.max(0, completedAt - current.startedAt),
    completedAt,
  };
}

export function buildStoppedSnapshot(
  current: ConversationRunSnapshot,
  completedAt: number,
): ConversationRunSnapshot {
  return {
    ...current,
    status: 'stopped',
    assistantContent: current.assistantContent.trim()
      ? current.assistantContent
      : '任务已停止，已完成的阶段结论和工具记录已保留。',
    assistantPending: false,
    assistantError: false,
    statusMessage: undefined,
    processingDurationMs: Math.max(0, completedAt - current.startedAt),
    completedAt,
  };
}
