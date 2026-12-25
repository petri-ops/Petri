// ============================================================
// SimpleChatTimeline — 消息列表/空态/压缩提示/运行状态/审批卡渲染面。
//
// UPG-P0-04 SimpleChat 拆分（S1 纯搬运）：自 SimpleChat.tsx 原样平移
// `.sc-messages` 内部渲染（不含外层滚动容器与 B-14 重连 banner——两者
// 留在宿主以保持滚动/重连契约锚点），零行为变化。
// ============================================================
import type { ReactElement } from 'react';
import type { useDurableConversationLoop } from '@/hooks/useDurableConversationLoop';
import type { FileReferenceClickDetail } from '@/lib/chat-file-references';
import type { useConversationResume } from './hooks/useConversationResume';
import type { useConversationRun } from '../conversationRunStore';
import type { useErrorFormatter } from '../useErrorFormatter';
import type { useApprovalFlow } from './hooks/useApprovalFlow';
import type { SummaryRetryController } from './hooks/useSummaryRetry';
import type { ApprovalSurfacesState } from './hooks/useApprovalSurfaces';
import type { ComposerMessageActions } from './hooks/useMessageActions';
import type { GenUiFollowUpRequest, GenUiFollowUpResult } from '../gen-ui/followUp';
import type { ConversationSegment } from '../conversationSegments';
import type { ExamplePrompt, PendingApproval, SimpleMessage } from './types';
import { useDomainExamplePrompts, ExamplePrompts } from './helpers';
import { CompactionNotice } from './CompactionNotice';
import { ApprovalCard } from './ApprovalCard';
import { ChatWorkingStatus } from './ChatWorkingStatus';
import { LoopStatusPanel } from './LoopStatusPanel';
import { deriveLoopDisplay } from '@/lib/loop-client';
import { findTurnCheckpoint } from '@/lib/turn-checkpoints';
import { SimpleChatMessageRow } from './SimpleChatMessageRow';
import { TurnBoundary } from '../TimelineBoundaries';
import { Icon } from '@/components/icons/Icon';
import petriLogo from '@/assets/petri-logo.png';

// BLOCK-154 波次 3 — 无 timeline 分段消息的共享空数组（行 memo 的 segments prop
// 需要稳定引用；`?? []` 每次新建会击穿 memo）。
const EMPTY_ROW_SEGMENTS: ConversationSegment[] = [];

export interface SimpleChatTimelineProps {
  olderLoadingMore: boolean;
  compaction: ReturnType<typeof useConversationResume>['compaction'];
  composerOnly: boolean;
  loading: boolean;
  displayMessages: SimpleMessage[];
  messageActions: ComposerMessageActions;
  messages: SimpleMessage[];
  topicShiftIndex: number;
  topicShiftReason: string;
  activeRunStartIndex: number;
  timelineSegmentsByMessage: Map<string, ConversationSegment[]>;
  streaming: boolean;
  handleCancelTools: (callIds: string[]) => void;
  settledContext: import('@/lib/chat-file-references').ExtractContext | null;
  resolveNonce: number;
  extraRenderersFlag: boolean;
  conversationId: string | null;
  projectId: string;
  copiedMessageKey: string | null;
  forkingAtIndex: number | null;
  forkOffset: number;
  summaryRetry: SummaryRetryController;
  cooldownNow: number;
  formatError: ReturnType<typeof useErrorFormatter>['formatError'];
  getTechnicalDetails: ReturnType<typeof useErrorFormatter>['getTechnicalDetails'];
  handleFileReferenceClick: (detail: FileReferenceClickDetail) => void;
  copyMessage: (messageKey: string, content: string) => void | Promise<void>;
  regenerate: () => void | Promise<void>;
  approvalSurfaces: ApprovalSurfacesState;
  handleForkAt: (absoluteIndex: number) => void | Promise<void>;
  handleGenUiFollowUp: (request: GenUiFollowUpRequest) => Promise<GenUiFollowUpResult>;
  activeRun: ReturnType<typeof useConversationRun>;
  standaloneDurableLoop: ReturnType<typeof useDurableConversationLoop>['loop'] | null;
  pendingApproval: PendingApproval | null;
  approvalRepair: ReturnType<typeof useApprovalFlow>['approvalRepair'];
  approvePending: () => void | Promise<void>;
  rejectPending: () => void | Promise<void>;
  handleInsertComposerText: (prompt: string) => void;
}

export function SimpleChatTimeline({
  olderLoadingMore,
  compaction,
  composerOnly,
  loading,
  displayMessages,
  messageActions,
  messages,
  topicShiftIndex,
  topicShiftReason,
  activeRunStartIndex,
  timelineSegmentsByMessage,
  streaming,
  handleCancelTools,
  settledContext,
  resolveNonce,
  extraRenderersFlag,
  conversationId,
  projectId,
  copiedMessageKey,
  forkingAtIndex,
  forkOffset,
  summaryRetry,
  cooldownNow,
  formatError,
  getTechnicalDetails,
  handleFileReferenceClick,
  copyMessage,
  regenerate,
  approvalSurfaces,
  handleForkAt,
  handleGenUiFollowUp,
  activeRun,
  standaloneDurableLoop,
  pendingApproval,
  approvalRepair,
  approvePending,
  rejectPending,
  handleInsertComposerText,
}: SimpleChatTimelineProps): ReactElement {
  // 2026-09-18 历史残留清理 — 领域感知示例卡（通用卡兜底 + 已装领域包动态追加）
  const examplePrompts = useDomainExamplePrompts();
  const examplePromptsToShow: ExamplePrompt[] = displayMessages.length === 0 ? examplePrompts : [];

  return (
    <>
      {olderLoadingMore && <div className="sc-loading-older">加载更早消息…</div>}
      {/* BLOCK-95 B2/A5 — 压缩诚实可见（抽件：CompactionNotice） */}
      {compaction && !composerOnly && displayMessages.length > 0 && (
        <CompactionNotice coversCount={compaction.coversCount} sourceTokens={compaction.sourceTokens} summary={compaction.summary} />
      )}
      {loading && <div className="sc-loading">加载会话…</div>}
      {!loading && displayMessages.length === 0 && (
        <div className="sc-empty">
          <div className="sc-empty-icon">
            <Icon name="message-circle" size={32} />
          </div>
          <p>开始新的对话</p>
          <span>在下方输入框中提问</span>
          {examplePromptsToShow.length > 0 && (
            <ExamplePrompts prompts={examplePromptsToShow} onSelect={handleInsertComposerText} />
          )}
        </div>
      )}
      {/* BLOCK-154 波次 3 — 行渲染走 memo 化 SimpleChatMessageRow：历史消息对象
          引用恒定（派生链 slice+尾替换）+ 回调/记录身份稳定 → 流式 tick 只重渲染
          实际变化的行；topicShift 分隔与行 DOM 结构逐行保留在行组件内。 */}
      {displayMessages.map((m, i) => {
        const key = m.ts ? `${m.role}-${m.ts}-${i}` : `${m.role}-${i}`;
        const canEditUser = m.role === 'user' && !m.pending && i < messages.length && !streaming;
        const hasCheckpoint = canEditUser && Boolean(conversationId && findTurnCheckpoint(conversationId, m.content ?? ''));
        return (
          <TurnBoundary key={key} resetKey={key}>
            <SimpleChatMessageRow
              {...messageActions.rowProps(key)}
              m={m}
              messageKey={key}
              isTopicShiftStart={i === topicShiftIndex}
              topicShiftReason={topicShiftReason}
              activeRun={activeRunStartIndex >= 0 && i > activeRunStartIndex}
              segments={timelineSegmentsByMessage.get(m.id ?? `idx:${i}`) ?? EMPTY_ROW_SEGMENTS}
              streaming={streaming}
              onCancelTools={handleCancelTools}
              settledContext={settledContext}
              resolveNonce={resolveNonce}
              extraRenderersFlag={extraRenderersFlag}
              conversationId={conversationId}
              projectId={projectId}
              copiedMessageKey={copiedMessageKey}
              forkingAtIndex={forkingAtIndex}
              forkAbsoluteIndex={forkOffset + i}
              summaryRetryState={summaryRetry.summaryRetryState}
              summaryRetryErrors={summaryRetry.summaryRetryErrors}
              summaryRetryAttempts={summaryRetry.summaryRetryAttempts}
              summaryRetryCooldownUntil={summaryRetry.summaryRetryCooldownUntil}
              cooldownNow={cooldownNow}
              maxSummaryRetries={summaryRetry.MAX_SUMMARY_RETRIES}
              formatError={formatError}
              getTechnicalDetails={getTechnicalDetails}
              onFileReferenceClick={handleFileReferenceClick}
              onCopyMessage={copyMessage}
              onRegenerate={regenerate}
              onEditUserMessage={canEditUser ? approvalSurfaces.handleEditUserMessage : undefined}
              hasCheckpoint={hasCheckpoint}
              onRollbackEditUserMessage={hasCheckpoint ? approvalSurfaces.handleRollbackEditUserMessage : undefined}
              onForkAt={handleForkAt}
              onRetrySummary={summaryRetry.retrySummary}
              onGenUiFollowUp={handleGenUiFollowUp}
              />
          </TurnBoundary>
        );
      })}
      {/* UI-712 — 已有运行中 LoopStatusPanel spinner 时隐藏底部「工作中 · 已运行 N 秒」，避免双重状态与读秒噪声。 */}
      {!streaming || !displayMessages.some((msg, idx) => (
        activeRunStartIndex >= 0
        && idx > activeRunStartIndex
        && msg.role === 'assistant'
        && Boolean(msg.loop?.loopRunId)
        && ['running', 'retrying'].includes(deriveLoopDisplay(msg.loop, Boolean(msg.pending)).status)
      )) ? (
        <ChatWorkingStatus running={streaming} startedAt={activeRun?.startedAt} />
      ) : null}
      {standaloneDurableLoop && (
        <div className="sc-msg sc-msg-assistant" aria-label="历史任务循环">
          <div className="sc-msg-avatar">
            <img className="sc-msg-avatar-logo" src={petriLogo} alt="Petri" width={20} height={20} />
          </div>
          <div className="sc-msg-body">
            <LoopStatusPanel loop={standaloneDurableLoop} pending={false} />
          </div>
        </div>
      )}
      {/* BLOCK-345 P1 — 审批卡不再与 full 档互斥：控制类只在 full 档放行，full 档反而必须能看见确认卡 */}
      {pendingApproval && (
        <ApprovalCard
          approval={pendingApproval}
          repairState={approvalRepair}
          onApprove={() => void approvePending()}
          onReject={() => void rejectPending()}
          busy={streaming}
        />
      )}
    </>
  );
}
