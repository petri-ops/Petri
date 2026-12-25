// ============================================================
// SimpleChatComposer — 输入区完整渲染面（浮层/附件/队列/审批/工具栏/计量条）。
//
// UPG-P0-04 SimpleChat 拆分（S1 纯搬运）：自 SimpleChat.tsx 原样平移
// `.sc-input-area` 整块 JSX（SlashCommandPanel / ContextMentionMenu /
// ApprovalSurfaces / GuardAckCard / QueuedMessagesPanel / attachments /
// ComposerContextChips / PromptEnhanceControls / access 菜单 / knowledge /
// model+thinking 菜单 / ToolActivityDock / ScratchpadDock / ComposerMicButton /
// stop+send / RunStatsBar）。状态/回调仍由宿主 hooks 持有；本组件仅消费与渲染。
// ============================================================
import { useEffect, useRef, useState, type ChangeEvent, type Dispatch, type KeyboardEvent, type ReactElement, type RefObject, type SetStateAction } from 'react';
import type { ChatModelPreset } from '@/hooks/useAiSettings';
import type { useConversationRun } from '../conversationRunStore';
import type { SimpleChatProps } from './types';
import { THINKING_LEVEL_LABELS, THINKING_LEVELS, type ThinkingLevel } from '../thinkingLevel';
import type { ComposerDraftApi } from './hooks/useComposerDraft';
import type { SlashComposerApi } from './hooks/useSlashComposer';
import type { ComposerAttachmentsApi } from './hooks/useComposerAttachments';
import type { ComposerSendApi } from './hooks/useComposerSend';
import type { ComposerContextApi } from './hooks/useComposerContext';
import type { ApprovalSurfacesState } from './hooks/useApprovalSurfaces';
import type { ModelAccessMenusController } from './hooks/useModelAccessMenus';
import type { KnowledgeSpaceToggle } from './hooks/useKnowledgeSpace';
import type { useThinkingLevel } from './hooks/useThinkingLevel';
import type { useGuardAck } from './hooks/useGuardAck';
import type { useContextMention } from './hooks/useContextMention';
import type { ModelConfigPatch, QuickSaveNotice } from './hooks/useModelQuickConfig';
import { useRunUsage } from './hooks/useRunUsage';
import { useConversationUsage } from './hooks/useConversationUsage';
import { useTokenBudgetState } from './hooks/useTokenBudgetState';
import { Icon } from '@/components/icons/Icon';
import { ContextBudgetButton } from '../ContextBudgetBar';
import { RunStatsBar } from '../RunStatsBar';
import { ToolActivityDock } from '../ToolActivityDock';
import { ApprovalSurfaces } from './ApprovalSurfaces';
import { ComposerContextChips } from './ComposerContextChips';
import { ComposerMicButton } from './ComposerMicButton';
import { useVoiceReplySpeaker } from './useVoiceReplySpeaker';
import { classifyVoiceUtterance } from './voiceIntentRouter';
import { stopVoicePlayback } from './voicePlaybackController';
import { ContextMentionMenu } from './ContextMentionMenu';
import { GuardAckCard } from './GuardAckCard';
import { ModelChip } from './ModelChip';
import { ModelMenu } from './ModelMenu';
import { PromptEnhanceControls } from './PromptEnhanceControls';
import { QueuedMessagesPanel } from './QueuedMessagesPanel';
import { ScratchpadDock } from './ScratchpadDock';
import { SlashCommandPanel } from './SlashCommandPanel';
import { composerPlaceholder } from './ComposerYield';
import { QUEUE_CAP } from './hooks/useChatStream';

export interface SimpleChatComposerProps {
  composerOnly: boolean;
  slimComposer: boolean;
  compact: boolean;
  composerWidth: number;
  showJumpToBottom: boolean;
  scrollToBottom: (smooth?: boolean) => void;
  composerBarRef: RefObject<HTMLDivElement>;
  composerNarrow: boolean;
  lockedAccessMode?: SimpleChatProps['lockedAccessMode'];
  projectId: string;
  conversationId: string | null;
  draft: ComposerDraftApi;
  onInputChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  slash: SlashComposerApi;
  mention: ReturnType<typeof useContextMention>;
  attachments: ComposerAttachmentsApi;
  composerContext: ComposerContextApi;
  approvalSurfaces: ApprovalSurfacesState;
  guardAck: ReturnType<typeof useGuardAck>;
  steerNotice: string | null;
  autoDrain: boolean;
  setAutoDrain: Dispatch<SetStateAction<boolean>>;
  sendApi: ComposerSendApi;
  removeQueuedById: (id: string) => void;
  modelAccess: ModelAccessMenusController;
  knowledgeSpace: KnowledgeSpaceToggle;
  thinking: ReturnType<typeof useThinkingLevel>;
  reasoningSupported: boolean;
  effectiveThinkingLevel: ThinkingLevel;
  autoModel: boolean;
  autoModelError: string | null;
  autoPreview: string;
  activeModel?: ChatModelPreset | null;
  activeModelId: string;
  setAutoModel: (value: boolean) => Promise<void> | void;
  updateModelConfig: (presetId: string, patch: ModelConfigPatch) => void;
  quickSaveNotice: QuickSaveNotice;
  streaming: boolean;
  stop: () => void;
  activeRun: ReturnType<typeof useConversationRun>;
}

export function SimpleChatComposer({
  composerOnly,
  slimComposer,
  compact,
  composerWidth,
  showJumpToBottom,
  scrollToBottom,
  composerBarRef,
  composerNarrow,
  lockedAccessMode,
  projectId,
  conversationId,
  draft,
  onInputChange,
  onKeyDown,
  slash,
  mention,
  attachments,
  composerContext,
  approvalSurfaces,
  guardAck,
  steerNotice,
  autoDrain,
  setAutoDrain,
  sendApi,
  removeQueuedById,
  modelAccess,
  knowledgeSpace,
  thinking,
  reasoningSupported,
  effectiveThinkingLevel,
  autoModel,
  autoModelError,
  autoPreview,
  activeModel,
  activeModelId,
  setAutoModel,
  updateModelConfig,
  quickSaveNotice,
  streaming,
  stop,
  activeRun,
}: SimpleChatComposerProps): ReactElement {
  const { input, taRef, handleInsertComposerText } = draft;
  const {
    modelMenuOpen,
    setModelMenuOpen,
    setModelSupplierKey,
    accessMenuOpen,
    setAccessMenuOpen,
    accessMode,
    setAccessMode,
    accessModeLocked,
    prePlanAccessModeRef,
    accessModeLabel,
    modelGroups,
    activeSupplierGroup,
    selectedSupplierGroup,
    catalogSummary,
    preferredPresetForSupplier,
    selectModel,
  } = modelAccess;
  const { thinkingMenuOpen, setThinkingMenuOpen, applyThinkingLevel } = thinking;
  const {
    pendingGuardAck,
    guardAckBusy,
    guardAckNotice,
    ackedGuardKeys,
    guardExplainBusy,
    modelExplanation,
    explainNotice,
    handleGuardAck,
    handleGuardDismiss,
    handleGuardExplain,
  } = guardAck;
  const {
    attachments: attachmentList,
    attachmentNotice,
    isDraggingOver,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handlePaste,
    openPreview,
    removeAttachment,
  } = attachments;
  const {
    visibleQueuedPrompts,
    queueOverflow,
    steeringQueuedId,
    handleWithdrawQueued,
    handleSendNowQueued,
    handleMoveQueued,
    handleSteerQueued,
    submitComposer,
  } = sendApi;

  const [micError, setMicError] = useState<string | null>(null);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);
  const pendingVoiceSubmitRef = useRef<number | null>(null);
  const clearPendingVoiceSubmit = (): void => {
    if (pendingVoiceSubmitRef.current !== null) {
      window.clearTimeout(pendingVoiceSubmitRef.current);
      pendingVoiceSubmitRef.current = null;
    }
  };
  useEffect(() => () => clearPendingVoiceSubmit(), []);
  useEffect(() => {
    if (!voiceReplyEnabled) clearPendingVoiceSubmit();
  }, [voiceReplyEnabled]);
  const runUsage = useRunUsage(conversationId);
  const replyRunKey = activeRun ? `${activeRun.conversationId}:${activeRun.userTs || activeRun.assistantTs}` : '';
  useVoiceReplySpeaker({
    enabled: voiceReplyEnabled,
    runKey: replyRunKey,
    text: activeRun?.assistantContent || '',
    streaming,
    assistantError: Boolean(activeRun?.assistantError),
  });
  const conversationUsage = useConversationUsage(conversationId, activeRun?.status ?? null);
  const tokenBudgetState = useTokenBudgetState();
  const tokenBudget = tokenBudgetState.budget;
  const runSteps = activeRun ? activeRun.toolActivities.length : null;
  const runRounds = activeRun ? (activeRun.iteration ?? activeRun.loop?.iterations.length ?? null) : null;

  const handleHandsFreeTranscript = (text: string): void => {
    const action = classifyVoiceUtterance(text, input);
    if (action.kind === 'ignore') return;
    if (action.kind === 'stop_playback') {
      clearPendingVoiceSubmit();
      stopVoicePlayback();
      return;
    }
    if (action.kind === 'clear_draft') {
      clearPendingVoiceSubmit();
      handleInsertComposerText('');
      return;
    }
    if (action.kind === 'buffer') {
      clearPendingVoiceSubmit();
      handleInsertComposerText(action.text);
      return;
    }
    if (action.kind === 'send_draft') {
      clearPendingVoiceSubmit();
      handleInsertComposerText('');
      void submitComposer(action.text, { voiceReplyMode: true });
      return;
    }
    // UI-796 — 完整句不再同一毫秒抢发：先放进输入框留 1.5s 续说/修改窗口，
    // 期间若继续说话、清空或关闭监听则自动取消并继续累计；保留全部审批安全门。
    clearPendingVoiceSubmit();
    handleInsertComposerText(action.text);
    const pendingText = action.text;
    pendingVoiceSubmitRef.current = window.setTimeout(() => {
      pendingVoiceSubmitRef.current = null;
      handleInsertComposerText('');
      void submitComposer(pendingText, { voiceReplyMode: true });
    }, 1500);
  };

  return (
    <div
      className="sc-input-area"
      style={{ ['--sc-composer-width' as string]: `${composerWidth}px` }}
    >
      {/* BLOCK-95 A3 — 回到底部浮标：锚定输入区顶缘（bottom:100%），用户上翻且
          距底 >600px 时出现，点击回底并恢复自动跟随 */}
      {showJumpToBottom && !composerOnly && (
        <button
          type="button"
          className="sc-jump-bottom"
          onClick={() => scrollToBottom(true)}
          aria-label="回到底部"
        >
          <Icon name="chevron-down" size={14} />
          回到底部
        </button>
      )}
      {/* Slash command panel（BLOCK-245 P4 平移为子模块，零行为变化） */}
      <SlashCommandPanel
        open={slash.open}
        query={slash.query}
        entries={slash.entries}
        focusedIndex={slash.focusedIndex}
        panelRef={slash.panelRef}
        listRef={slash.listRef}
        onFocusIndex={slash.setFocusedIndex}
        onPick={slash.execute}
      />
      {/* BLOCK-245 P4 — 统一 `@` 上下文菜单（按源分组 / 来源标签 / 上限 / 不可用原因） */}
      {mention.open && (
        <ContextMentionMenu sources={mention.sources} activeId={mention.activeId}
          loading={mention.loading} onPick={mention.pick} onHover={mention.hover} />
      )}
      <div
        ref={composerBarRef}
        className={`sc-composer${isDraggingOver ? ' sc-composer-dragging' : ''}${slimComposer ? ' sc-composer-slim' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPaste={handlePaste}
      >
        {/* BLOCK-91 — 附件守卫/失败提示 */}
        {attachmentNotice && (
          <div className="sc-attachment-notice" role="alert">{attachmentNotice}</div>
        )}
        {steerNotice && (
          <div className="sc-attachment-notice" role="status">{steerNotice}</div>
        )}
        {/* UI-789 — 语音提示独立置于输入区顶部，避免在工具栏内挤占/遮挡模型与图标 */}
        {micError && (
          <div className="sc-mic-notice" role="status" data-testid="composer-mic-error">
            <Icon name="info" size={14} className="sc-mic-notice__icon" />
            <span className="sc-mic-notice__text">{micError}</span>
            <button
              type="button"
              className="sc-mic-notice__close"
              onClick={() => setMicError(null)}
              title="关闭提示"
              aria-label="关闭语音提示"
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        )}
        {/* BLOCK-244 — 完全访问确认 / checkpoint 回退 / 结构化提问卡 */}
        <ApprovalSurfaces state={approvalSurfaces} />

        {/* BLOCK-171 CP-2 — 动态防护确认卡（require-ack 用户可见面）；
            BLOCK-180 — 审批资源面：requestId 级决策/command span 高亮/两步武装；
            BLOCK-243 — 三变体/确定性解释/参数编辑/范围/计数 */}
        {guardAckNotice && (
          <div className="sc-attachment-notice" role="status" data-testid="guard-ack-notice">{guardAckNotice}</div>
        )}
        {pendingGuardAck && (
          <GuardAckCard
            key={pendingGuardAck.requestId || pendingGuardAck.guardKey}
            toolName={pendingGuardAck.toolName}
            guardKey={pendingGuardAck.guardKey}
            message={pendingGuardAck.message}
            busy={guardAckBusy}
            requestId={pendingGuardAck.requestId}
            command={pendingGuardAck.command}
            spans={pendingGuardAck.spans}
            armedGuardKeys={ackedGuardKeys}
            variant={pendingGuardAck.variant}
            explanation={pendingGuardAck.explanation}
            intent={pendingGuardAck.intent}
            source={pendingGuardAck.source}
            argsPreview={pendingGuardAck.argsPreview}
            inputEditable={pendingGuardAck.inputEditable}
            pendingRequestCount={pendingGuardAck.pendingRequestCount}
            duplicatePending={pendingGuardAck.duplicatePending}
            mcpServerId={pendingGuardAck.mcpServerId}
            canAlways={pendingGuardAck.canAlways}
            guardExplainBusy={guardExplainBusy}
            modelExplanation={modelExplanation}
            explainNotice={explainNotice}
            onExplain={pendingGuardAck.requestId ? handleGuardExplain : undefined}
            onAck={handleGuardAck}
            onDismiss={handleGuardDismiss}
          />
        )}
        {/* UI-620 — 消息排队面板（Qoder chatQueue 形态）：每条排队消息自带
            插话/编辑/移除；立即执行与排序收进行内「更多」。 */}
        <QueuedMessagesPanel
          projectId={projectId}
          prompts={visibleQueuedPrompts}
          autoDrain={autoDrain}
          overflow={queueOverflow}
          streaming={streaming}
          steeringId={steeringQueuedId}
          queueCap={QUEUE_CAP}
          onPause={() => setAutoDrain(false)}
          onResume={() => setAutoDrain(true)}
          onSteer={(id) => void handleSteerQueued(id)}
          onEdit={handleWithdrawQueued}
          onRemove={removeQueuedById}
          onSendNow={handleSendNowQueued}
          onMove={handleMoveQueued}
        />
        {/* Attachments preview */}
        {attachmentList.length > 0 && (
          <div className="sc-attachments">
            {attachmentList.map((att) => (
              <div key={att.id} className="sc-attachment">
                {att.previewUrl ? (
                  <button
                    type="button"
                    className="sc-attachment-preview-btn"
                    onClick={() => openPreview(att)}
                    title={`预览 ${att.name}`}
                    aria-label={`预览 ${att.name}`}
                  >
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="sc-attachment-thumb"
                      data-testid="composer-attachment-thumb"
                    />
                    <span className="sc-attachment-overlay">
                      <Icon name="eye" size={16} />
                    </span>
                  </button>
                ) : (
                  <div className="sc-attachment-file">
                    <Icon name="file" size={20} />
                  </div>
                )}
                {/* UI-477 加映（用户裁决「直接是个缩小的图就行」）：图片附件
                    不再显示文件名（缩略图即语义）；非图片文件保留文件名。 */}
                {!att.previewUrl && (
                  <span className="sc-attachment-name" title={att.name}>
                    {att.name}
                  </span>
                )}
                <button
                  type="button"
                  className="sc-attachment-remove"
                  onClick={() => removeAttachment(att.id)}
                  title="移除"
                  aria-label="移除"
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        {/* BLOCK-52 P1/P2 → BLOCK-245 P2 — composer 上下文引用条
            （选中文段 chips + 图片引用卡，随下一条消息发送） */}
        <ComposerContextChips
          selections={composerContext.selections}
          images={composerContext.images}
          others={composerContext.others}
          onRemove={composerContext.removeItem}
          notice={composerContext.notice}
        />
        <div className="sc-composer-body">
          <textarea
            ref={taRef}
            className="sc-input"
            data-testid="composer-input"
            rows={1}
            value={input}
            placeholder={composerPlaceholder(compact)}
            onChange={(event) => {
              clearPendingVoiceSubmit();
              onInputChange(event);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) clearPendingVoiceSubmit();
              onKeyDown(event);
            }}
          />
          {!slimComposer && <PromptEnhanceControls prompt={input} hasProject={Boolean(projectId)} contextItems={composerContext.items} onApplyText={handleInsertComposerText} />}
        </div>
        <div className="sc-composer-bar">
          <div className="sc-composer-left">
            {/* BLOCK-60：死控件 + 已移除；刷新/I-O 收进 ⋯ 溢出菜单 */}
            <div className="sc-access-picker">
              <button
                type="button"
                className="sc-access-btn"
                data-testid="access-mode-trigger"
                onClick={() => setAccessMenuOpen((value) => !value)}
                disabled={Boolean(lockedAccessMode)}
                title={lockedAccessMode
                  ? '此面板仅聊天（只读档）：如需修改文件请回中栏输入'
                  : '选择访问模式'}
              >
                <Icon name="shield" size={14} />
                <span>{accessModeLabel}</span>
                {!lockedAccessMode && <Icon name="chevron-down" size={12} />}
              </button>
              {accessMenuOpen && (
                <>
                  <div className="sc-access-overlay" onClick={() => setAccessMenuOpen(false)} />
                  <div className="sc-access-menu">
                    {/* BLOCK-346 T3 — 锁定档须显式说明，不得点了没反应 */}
                    {accessModeLocked && <div className="sc-access-locked-note" role="status" data-testid="access-locked-note">本窗口锁定为只读档（悬挂聊天面），档位切换不可用</div>}
                    <button type="button" disabled={accessModeLocked}
                      data-testid="access-option-full"
                      className={`sc-access-option ${accessMode === 'full' ? 'sc-access-option-active' : ''}`}
                      onClick={() => {
                        approvalSurfaces.requestFullAccess();
                        setAccessMenuOpen(false);
                      }}
                    >
                      <span className="sc-access-option-title">完全访问</span>
                      <span className="sc-access-option-sub">允许命令行、文件修改与工具调用</span>
                    </button>
                    <button type="button" disabled={accessModeLocked}
                      data-testid="access-option-plan"
                      className={`sc-access-option ${accessMode === 'plan' ? 'sc-access-option-active' : ''}`}
                      onClick={() => {
                        if (accessMode !== 'plan') prePlanAccessModeRef.current = accessMode;
                        setAccessMode('plan');
                        setAccessMenuOpen(false);
                      }}
                    >
                      <span className="sc-access-option-title">计划模式</span>
                      <span className="sc-access-option-sub">只读探索并起草计划，获批后再执行</span>
                    </button>
                  </div>
                </>
              )}
            </div>
            {/* BLOCK-69 / UI-318 — 知识空间大脑开关（独立 icon 开关，不挂已移除的 ⋯ 菜单） */}
            <button
              type="button"
              className={`sc-knowledge-toggle${knowledgeSpace.enabled ? ' sc-knowledge-toggle-on' : ''}`}
              onClick={() => void knowledgeSpace.toggle()}
              disabled={knowledgeSpace.busy || !knowledgeSpace.embeddingAvailable}
              title={
                !knowledgeSpace.embeddingAvailable
                  ? '知识空间不可用：请先在知识空间页绑定向量模型'
                  : knowledgeSpace.enabled
                    ? '知识空间已启用：对话自动检索知识库（点击关闭）'
                    : '启用知识空间：对话自动检索知识库'
              }
              data-testid="knowledge-composer-toggle"
            >
              <Icon name="brain" size={14} />
            </button>
          </div>
          <div className="sc-composer-right">
            {/* BLOCK-68 / UI-317 —— ⋯ 工具菜单整体移除：刷新文件链接改自动化
                （订阅 projectWorkspaceChanged），模型 I/O 迁右栏 tab；不预留空壳 */}
            {/* UI-268 改造：后台进程指示器从独立浮条收入 composer 工具栏（图标+状态点，点击展开浮层） */}
            <ToolActivityDock conversationId={conversationId} projectId={projectId} />
            <div className="sc-model-picker-pair">
            {/* BLOCK-266 并钮——供应商+模型合一：单钮开组合菜单（分组标题+全部模型平铺） */}
            <ModelChip
              supplier={activeSupplierGroup?.supplier || activeModel?.label || ''}
              modelName={activeModel?.model || ''}
              autoModel={autoModel}
              autoPreview={autoPreview}
              onOpenModel={() => {
                setModelSupplierKey(selectedSupplierGroup?.key || null);
                setModelMenuOpen((current) => current === 'all' ? null : 'all');
              }}
            />
              {/* UI-620 — 全局投递开关已移除：运行中发送默认进消息排队，
                  每条排队消息在自己的行内选择「插话」或「立即执行」。 */}
              {autoDrain ? null : (
                <div className="sc-model-picker sc-model-picker-footer">
                  <button
                    type="button"
                    className="sc-model-btn sc-thinking-btn"
                    onClick={() => setAutoDrain(true)}
                    title="自动排水已暂停——点击恢复（跑完自动发送排队项）"
                    aria-label="恢复自动排水"
                    data-testid="autodrain-toggle"
                  >
                    <Icon name="clock" size={14} />
                    {!composerNarrow && <span>已暂停</span>}
                  </button>
                </div>
              )}
              {reasoningSupported && (
                <div className="sc-model-picker sc-model-picker-footer">
                  <button
                    type="button"
                    className="sc-model-btn sc-thinking-btn"
                    onClick={() => setThinkingMenuOpen((current) => !current)}
                    title={`思考档位：${THINKING_LEVEL_LABELS[effectiveThinkingLevel]}（Ctrl+T 循环切换）`}
                    aria-label={`思考档位：${THINKING_LEVEL_LABELS[effectiveThinkingLevel]}`}
                    aria-expanded={thinkingMenuOpen}
                    data-testid="thinking-level-trigger"
                    data-level={effectiveThinkingLevel}
                  >
                    <Icon name="brain" size={14} />
                    {!composerNarrow && <span>{THINKING_LEVEL_LABELS[effectiveThinkingLevel]}</span>}
                    <Icon name="chevron-down" size={12} />
                  </button>
                </div>
              )}
              {thinkingMenuOpen && (
                <>
                  <div className="sc-model-overlay" onClick={() => setThinkingMenuOpen(false)} />
                  <div className="sc-model-menu" role="menu" aria-label="思考档位">
                    {THINKING_LEVELS.map((level) => (
                      <button
                        type="button"
                        key={level}
                        className="sc-model-option"
                        role="menuitemradio"
                        aria-checked={level === effectiveThinkingLevel}
                        data-testid={`thinking-level-option-${level}`}
                        onClick={() => applyThinkingLevel(level)}
                        title={level === 'standard' ? '不发任何思考参数（默认）' : undefined}
                      >
                        <span className="sc-model-option-title">{THINKING_LEVEL_LABELS[level]}</span>
                        <span className="sc-model-option-meta">
                          {level === effectiveThinkingLevel ? '当前使用' : level === 'standard' ? '默认·不发参数' : '点击切换'}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {modelMenuOpen && (
                <ModelMenu
                  mode={modelMenuOpen === 'supplier' ? 'supplier' : modelMenuOpen === 'model' ? 'model' : 'all'}
                  groups={modelGroups}
                  selectedGroup={selectedSupplierGroup}
                  activeModelId={activeModelId}
                  summary={catalogSummary}
                  autoModel={autoModel}
                  autoPreview={autoPreview}
                  autoError={autoModelError}
                  onToggleAuto={() => void setAutoModel(!autoModel)}
                  onClose={() => setModelMenuOpen(null)}
                  onPickSupplier={(group) => {
                    setModelSupplierKey(group.key);
                    const preferred = preferredPresetForSupplier(group);
                    if (preferred) void selectModel(preferred);
                  }}
                  onPickModel={(preset) => void selectModel(preset)}
                  onModelConfigChange={updateModelConfig}
                  quickNotice={quickSaveNotice}
                />
              )}
            </div>
            {/* BLOCK-246 C13 — 速记板入口（引用结果入同一条 ContextItem 通道） */}
            <ScratchpadDock onQuote={composerContext.addItem} projectId={projectId} />
            {/* BLOCK-519 阶段二 + 试用反馈⑨（msg_91d38f2e2664）— mic 与速记板位置对换；转写追加输入框不自动发送 */}
            <ComposerMicButton
              onTranscript={(text) => handleInsertComposerText(input ? `${input}${text}` : text)}
              onHandsFreeTranscript={handleHandsFreeTranscript}
              onHandsFreeChange={setVoiceReplyEnabled}
              onErrorChange={setMicError}
            />
            {/* BLOCK-171 CP-1 Stop 复出（级联取消）；BLOCK-178 运行中发送可点
                （转向/排队路由）；UI-628 单钮态机：流式无新输入=停止，有新输入=发送。 */}
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              {streaming && !input.trim() ? (
                <button
                  type="button"
                  className="sc-send-cta sc-send-cta-stop"
                  onClick={stop}
                  title="停止生成"
                  aria-label="停止生成"
                  data-testid="chat-stop"
                >
                  <Icon name="square" size={12} />
                </button>
              ) : (
                <button
                  className="sc-send-cta sc-send-cta-send"
                  onClick={(e) => {
                    clearPendingVoiceSubmit();
                    void submitComposer(input, { steer: e.ctrlKey || e.altKey });
                  }}
                  disabled={!input.trim()}
                  title={streaming
                    ? '发送 · 加入消息排队（Ctrl+Enter 或 Ctrl+点击 直接插话）'
                    : '发送消息'}
                  aria-label={streaming ? '发送（运行中加入消息排队）' : '发送消息'}
                  data-testid="chat-send"
                >
                  <Icon name="arrow-up" size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* UI-523 — 输入卡片下方运行计量条（本次/会话/上下文三段）。
          slimComposer 悬挂面整条不渲染（UI-448 加映 v3 既有纪律）。 */}
      {!slimComposer && (
        <RunStatsBar
          rounds={runRounds}
          steps={runSteps}
          runUsage={runUsage}
          conversationUsage={conversationUsage}
          contextPct={tokenBudget ? tokenBudget.pct : null}
          contextSlot={<ContextBudgetButton budget={tokenBudget} activeContextWindow={tokenBudgetState.activeContextWindow} />}
          narrow={composerNarrow}
          running={Boolean(streaming)}
          conversationId={conversationId}
        />
      )}
    </div>
  );
}
