/**
 * VoiceConversationPanel — UI-798 / UI-800 独立语音对话浮层面板。
 *
 * 锚定 .sc-input-area 顶缘（输入框正上方、同宽居中，绝不遮挡右侧工作栏）。
 * 仅展示独立语音会话的问答（不混入主聊天历史滚屏与主输入框），底层经
 * origin='voice-panel' 会话与单源 streamChat 关联当前项目。零新依赖。
 */
import type { GuardScope } from './GuardAckCard';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons/Icon';
import button from '@/components/ui/controls/button.module.css';
import { GuardAckCard } from './GuardAckCard';
import type { PendingGuardAck } from './hooks/useGuardAck';
import { resolveSpokenBubbleText } from './useVoiceReplySpeaker';
import styles from './VoiceConversationPanel.module.css';

export type VoiceAccessMode = 'read' | 'workspace-write' | 'full';

export interface VoiceTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
}

export interface VoiceConversationPanelProps {
  open: boolean;
  placement?: 'composer' | 'global';
  scopeLabel?: string;
  accessMode?: VoiceAccessMode;
  canToggleWrite?: boolean;
  onToggleAccessMode?: () => void;
  pendingGuardAck?: PendingGuardAck | null;
  guardAckBusy?: boolean;
  guardAckNotice?: string | null;
  ackedGuardKeys?: string[];
  onGuardAck?: (mode: GuardScope, updatedInput?: unknown) => void;
  onGuardDismiss?: () => void;
  ttsSpeed?: number;
  onTtsSpeedChange?: (speed: number) => void;
  endSilenceMs?: number;
  onEndSilenceMsChange?: (ms: number) => void;
  submitDebounceMs?: number;
  onSubmitDebounceMsChange?: (ms: number) => void;
  onOpenQuickSettings?: () => void;
  turns: VoiceTurn[];
  draftText: string;
  pendingSend: boolean;
  userSpeaking: boolean;
  transcribing: boolean;
  streaming: boolean;
  replySpeaking: boolean;
  error: string | null;
  onStopPlayback: () => void;
  onSendPending: () => void;
  onCancelPending: () => void;
  onClearTurns: () => void;
  onClose: () => void;
}

type VoicePhase = 'replying' | 'busy' | 'checking' | 'thinking' | 'speaking' | 'listening';

function phaseLabelOf(phase: VoicePhase): string {
  switch (phase) {
    case 'replying': return '播报中';
    case 'busy': return '识别中';
    case 'checking': return '查阅中';
    case 'thinking': return '思考中';
    case 'speaking': return '倾听中';
    case 'listening': return '待命';
  }
}

function resolvePhase({
  replySpeaking,
  transcribing,
  streaming,
  userSpeaking,
  waitingFirstWord,
}: Pick<VoiceConversationPanelProps, 'replySpeaking' | 'transcribing' | 'streaming' | 'userSpeaking'> & { waitingFirstWord: boolean }): VoicePhase {
  if (replySpeaking) return 'replying';
  if (transcribing) return 'busy';
  if (streaming && waitingFirstWord) return 'checking';
  if (streaming) return 'thinking';
  if (userSpeaking) return 'speaking';
  return 'listening';
}

export function VoiceConversationPanel(props: VoiceConversationPanelProps): ReactElement | null {
  if (!props.open) return null;
  return <VoiceConversationPanelBody {...props} />;
}

function VoiceConversationPanelBody({
  placement = 'composer',
  scopeLabel = '关联当前项目',
  accessMode = 'full',
  canToggleWrite = false,
  onToggleAccessMode,
  pendingGuardAck = null,
  guardAckBusy = false,
  guardAckNotice = null,
  ackedGuardKeys = [],
  onGuardAck,
  onGuardDismiss,
  ttsSpeed,
  onTtsSpeedChange,
  endSilenceMs = 1000,
  onEndSilenceMsChange,
  submitDebounceMs = 400,
  onSubmitDebounceMsChange,
  onOpenQuickSettings,
  turns,
  draftText,
  pendingSend,
  userSpeaking,
  transcribing,
  streaming,
  replySpeaking,
  error,
  onStopPlayback,
  onSendPending,
  onCancelPending,
  onClearTurns,
  onClose,
}: VoiceConversationPanelProps): ReactElement {
  const [collapsed, setCollapsed] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prevGuardKey, setPrevGuardKey] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const hasQuickSettings = Boolean(onTtsSpeedChange || onEndSilenceMsChange || onSubmitDebounceMsChange);

  const guardKeyNow = pendingGuardAck ? `${pendingGuardAck.requestId || ''}:${pendingGuardAck.guardKey}` : '';
  if (guardKeyNow !== prevGuardKey) {
    setPrevGuardKey(guardKeyNow);
    if (guardKeyNow && collapsed) {
      setCollapsed(false);
    }
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (el && !collapsed) {
      el.scrollTop = el.scrollHeight;
    }
  }, [collapsed, draftText, turns]);

  const displayTurns = turns.flatMap((turn, index) => {
    if (turn.role !== 'assistant' || turn.error) return [turn];
    const spoken = resolveSpokenBubbleText(turn.text, streaming && index === turns.length - 1);
    return spoken ? [{ ...turn, text: spoken }] : [];
  });
  const lastDisplay = displayTurns.at(-1);
  const waitingFirstWord = streaming && (!lastDisplay || lastDisplay.role !== 'assistant');
  const phase = resolvePhase({ replySpeaking, transcribing, streaming, userSpeaking, waitingFirstWord });
  const phaseLabel = phaseLabelOf(phase);
  const waveActive = phase !== 'listening';

  const node = (
    <aside
      className={`${styles.panel}${placement === 'global' ? ` ${styles.panelGlobal}` : ''}${waveActive ? ` ${styles.panelActive}` : ''}${collapsed ? ` ${styles.panelCollapsed}` : ''}`}
      data-testid="voice-conversation-panel"
      data-placement={placement}
      data-phase={phase}
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label="语音对话"
    >
      <div className={styles.header}>
        <span
          className={`${styles.wave}${waveActive ? ` ${styles.waveActive}` : ''}`}
          aria-hidden="true"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
            <rect className={`${styles.bar} ${styles.bar1}`} x="1.5" y="4.5" width="1.8" height="5" rx="0.9" />
            <rect className={`${styles.bar} ${styles.bar2}`} x="4.6" y="2.5" width="1.8" height="9" rx="0.9" />
            <rect className={`${styles.bar} ${styles.bar3}`} x="7.7" y="4" width="1.8" height="6" rx="0.9" />
            <rect className={`${styles.bar} ${styles.bar4}`} x="10.8" y="5" width="1.8" height="4" rx="0.9" />
          </svg>
        </span>
        <div className={styles.titleGroup}>
          <span className={styles.title}>语音对话</span>
          <span
            className={`${styles.status}${waveActive ? ` ${styles.statusActive}` : ''}`}
            aria-live="polite"
            data-testid="voice-panel-phase"
          >
            {phaseLabel}
          </span>
        </div>
        <div className={styles.headerActions}>
          {hasQuickSettings && (
            <button
              type="button"
              className={`${button.iconBase} ${styles.headerControl}`}
              onClick={() => {
                const next = !settingsOpen;
                if (next && collapsed) setCollapsed(false);
                if (next) onOpenQuickSettings?.();
                setSettingsOpen(next);
              }}
              title="语音快捷设置"
              aria-label="语音快捷设置"
              aria-expanded={settingsOpen}
              data-testid="voice-panel-settings-toggle"
            >
              <Icon name="settings" size={14} />
            </button>
          )}
          {!collapsed && turns.length > 0 && (
            <button
              type="button"
              className={`${button.iconBase} ${styles.headerControl}`}
              onClick={onClearTurns}
              title="清空记录"
              aria-label="清空记录"
              data-testid="voice-panel-clear"
            >
              <Icon name="trash" size={14} />
            </button>
          )}
          <button
            type="button"
            className={`${button.iconBase} ${styles.headerControl}`}
            onClick={() => setCollapsed((prev) => !prev)}
            title={collapsed ? '展开面板' : '收起面板'}
            aria-label={collapsed ? '展开面板' : '收起面板'}
            data-testid="voice-panel-collapse"
          >
            <Icon name={collapsed ? 'chevron-up' : 'chevron-down'} size={14} />
          </button>
          <button
            type="button"
            className={`${button.iconBase} ${styles.headerControl}`}
            onClick={onClose}
            title="结束语音对话"
            aria-label="结束语音对话"
            data-testid="voice-panel-close"
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {settingsOpen && hasQuickSettings && (
            <div className={styles.quickSettings} data-testid="voice-panel-quick-settings">
              {onTtsSpeedChange && typeof ttsSpeed === 'number' && (
                <div className={styles.quickRow}>
                  <span className={styles.quickLabel}>语速 {ttsSpeed.toFixed(2)}×</span>
                  <input
                    type="range"
                    className={styles.quickSlider}
                    min={0.7}
                    max={1.5}
                    step={0.05}
                    value={ttsSpeed}
                    aria-label="朗读语速"
                    data-testid="voice-quick-speed"
                    onChange={(e) => onTtsSpeedChange(Number(e.target.value))}
                  />
                </div>
              )}
              {onEndSilenceMsChange && (
                <div className={styles.quickRow}>
                  <span className={styles.quickLabel}>收句停顿</span>
                  <div className={styles.quickControls}>
                    {[750, 1000, 1400].map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        className={`${button.ghostCard} ${styles.draftAction}${endSilenceMs === ms ? ` ${styles.quickChipActive}` : ''}`}
                        aria-pressed={endSilenceMs === ms}
                        data-testid={`voice-quick-silence-${ms}`}
                        onClick={() => onEndSilenceMsChange(ms)}
                      >
                        {(ms / 1000).toFixed(ms === 750 ? 2 : 1)}s
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {onSubmitDebounceMsChange && (
                <div className={styles.quickRow}>
                  <span className={styles.quickLabel}>提交缓冲</span>
                  <div className={styles.quickControls}>
                    {[400, 800].map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        className={`${button.ghostCard} ${styles.draftAction}${submitDebounceMs === ms ? ` ${styles.quickChipActive}` : ''}`}
                        aria-pressed={submitDebounceMs === ms}
                        data-testid={`voice-quick-debounce-${ms}`}
                        onClick={() => onSubmitDebounceMsChange(ms)}
                      >
                        {(ms / 1000).toFixed(1)}s
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {error && (
            <div className={styles.errorBar} role="status" data-testid="voice-panel-error">
              <Icon name="info" size={14} className={styles.errorIcon} />
              <span className={styles.errorText}>{error}</span>
            </div>
          )}
          {guardAckNotice && (
            <div className={styles.errorBar} role="status" data-testid="voice-guard-ack-notice">
              <Icon name="info" size={14} className={styles.errorIcon} />
              <span className={styles.errorText}>{guardAckNotice}</span>
            </div>
          )}
          {pendingGuardAck && onGuardAck && onGuardDismiss && (
            <div className={styles.guardWrap} data-testid="voice-panel-guard-ack">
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
                onAck={onGuardAck}
                onDismiss={onGuardDismiss}
              />
            </div>
          )}

          <div className={styles.messages} ref={scrollRef} data-testid="voice-panel-messages">
            {turns.length === 0 && !draftText ? (
              <div className={styles.empty}>直接说话即可开始</div>
            ) : (
              <>
                {displayTurns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`${styles.turnRow} ${turn.role === 'user' ? styles.turnUser : styles.turnAssistant}`}
                    data-testid={`voice-turn-${turn.role}`}
                  >
                    {turn.role === 'user' ? (
                      <div className={styles.userBubble}>{turn.text}</div>
                    ) : (
                      <div className={`${styles.assistantText}${turn.error ? ` ${styles.assistantError}` : ''}`}>
                        {turn.text}
                      </div>
                    )}
                  </div>
                ))}
                {draftText && (
                  <div className={styles.draftWrap} data-testid="voice-panel-draft">
                    <div className={styles.draftBubble}>{draftText}</div>
                    <div className={styles.draftMeta}>
                      <span>{pendingSend ? '即将发送' : '暂存'}</span>
                      <button
                        type="button"
                        className={`${button.ghost} ${styles.draftAction}`}
                        onClick={onCancelPending}
                        data-testid="voice-draft-cancel"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className={`${button.ghost} ${styles.draftAction}`}
                        onClick={onSendPending}
                        data-testid="voice-draft-send"
                      >
                        发送
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className={styles.footer}>
            <span className={styles.footerHint} data-testid="voice-panel-scope">{scopeLabel}</span>
            <div className={styles.footerActions}>
              {canToggleWrite && onToggleAccessMode && (
                <button
                  type="button"
                  className={`${button.ghostCard} ${styles.footerAction}`}
                  onClick={onToggleAccessMode}
                  aria-pressed={accessMode !== 'read'}
                  title={accessMode === 'full'
                    ? '当前完全访问（可执行子 Agent 与系统写操作，高危动作仍走确认卡）；点击切换档位'
                    : accessMode === 'workspace-write'
                      ? '当前可在项目内改文件与运行前台命令；点击切回只读'
                      : '当前仅只读查阅；点击切换档位'}
                  data-testid="voice-access-toggle"
                >
                  <span>{accessMode === 'full' ? '完全访问' : accessMode === 'workspace-write' ? '项目可写' : '只读'}</span>
                </button>
              )}
              {replySpeaking && (
                <button
                  type="button"
                  className={`${button.ghostCard} ${styles.footerAction}`}
                  onClick={onStopPlayback}
                  data-testid="voice-panel-stop-playback"
                >
                  <Icon name="square" size={12} />
                  <span>停播</span>
                </button>
              )}
              <button
                type="button"
                className={`${button.ghostCard} ${styles.footerAction}`}
                onClick={onClose}
                data-testid="voice-panel-end"
              >
                <span>结束</span>
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
  return placement === 'global' ? createPortal(node, document.body) : node;
}
