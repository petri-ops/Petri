/**
 * useComposerVoice — UI-796/797/798 composer 语音会话编排 hook。
 *
 * 将免按键意图分派、1.5s 续说防抖、按句播报与独立语音面板会话投影收拢于单一 hook，
 * 保持 SimpleChatComposer.tsx 低于 700 行预算；底层仍走 submitComposer(..., { voiceReplyMode: true })，
 * 零第二套执行器或消息真源。
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useVoiceConversationTurns } from './useVoiceConversationTurns';
import { useVoiceReplySpeaker } from './useVoiceReplySpeaker';
import { classifyVoiceUtterance } from './voiceIntentRouter';
import { stopVoicePlayback } from './voicePlaybackController';
import type { VoiceTurn } from './VoiceConversationPanel';

interface HandsFreeUiState {
  listening: boolean;
  speaking: boolean;
  busy: boolean;
  error: string | null;
}

interface UseComposerVoiceOptions {
  input: string;
  replyRunKey: string;
  assistantContent: string;
  streaming: boolean;
  assistantError: boolean;
  handleInsertComposerText: (text: string) => void;
  submitVoiceMessage: (text: string) => void;
}

export function useComposerVoice({
  input,
  replyRunKey,
  assistantContent,
  streaming,
  assistantError,
  handleInsertComposerText,
  submitVoiceMessage,
}: UseComposerVoiceOptions): {
  enabled: boolean;
  turns: VoiceTurn[];
  draftText: string;
  pendingSend: boolean;
  handsFreeUi: HandsFreeUiState;
  replySpeaking: boolean;
  handsFreeControlRef: MutableRefObject<{ stop: () => void } | null>;
  setHandsFreeUi: (state: HandsFreeUiState) => void;
  handleHandsFreeChange: (listening: boolean) => void;
  handleHandsFreeTranscript: (text: string) => void;
  handleSendPending: () => void;
  handleCancelPending: () => void;
  handleClearTurns: () => void;
  handleClosePanel: () => void;
  clearPendingOnManualAction: () => void;
  stopPlayback: () => void;
} {
  const [enabled, setEnabled] = useState(false);
  const [handsFreeUi, setHandsFreeUi] = useState<HandsFreeUiState>({
    listening: false,
    speaking: false,
    busy: false,
    error: null,
  });
  const [draftText, setDraftText] = useState('');
  const [pendingSend, setPendingSend] = useState(false);
  const handsFreeControlRef = useRef<{ stop: () => void } | null>(null);
  const pendingTextRef = useRef('');
  const pendingTimerRef = useRef<number | null>(null);

  const cancelTimer = (): void => {
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    pendingTextRef.current = '';
  };

  const clearPendingSubmit = (): void => {
    cancelTimer();
    setPendingSend(false);
  };

  useEffect(() => () => cancelTimer(), []);

  const { speaking: replySpeaking } = useVoiceReplySpeaker({
    enabled,
    runKey: replyRunKey,
    text: assistantContent,
    streaming,
    assistantError,
  });

  const voiceSession = useVoiceConversationTurns({
    enabled,
    replyRunKey,
    assistantContent,
    streaming,
    assistantError,
  });

  const dispatchVoicePrompt = (text: string): void => {
    const trimmed = text.trim();
    clearPendingSubmit();
    setDraftText('');
    handleInsertComposerText('');
    if (!trimmed) return;
    voiceSession.recordUserTurn(trimmed);
    submitVoiceMessage(trimmed);
  };

  const handleHandsFreeChange = (listening: boolean): void => {
    setEnabled(listening);
    if (!listening) {
      clearPendingSubmit();
      setDraftText('');
      voiceSession.clearTurns();
    }
  };

  const handleClosePanel = (): void => {
    clearPendingSubmit();
    setDraftText('');
    voiceSession.clearTurns();
    stopVoicePlayback();
    handsFreeControlRef.current?.stop();
    setEnabled(false);
  };

  const handleHandsFreeTranscript = (text: string): void => {
    const action = classifyVoiceUtterance(text, input);
    if (action.kind === 'ignore') return;
    if (action.kind === 'stop_playback') {
      clearPendingSubmit();
      stopVoicePlayback();
      return;
    }
    if (action.kind === 'clear_draft') {
      clearPendingSubmit();
      setDraftText('');
      handleInsertComposerText('');
      return;
    }
    if (action.kind === 'buffer') {
      clearPendingSubmit();
      setDraftText(action.text);
      handleInsertComposerText(action.text);
      return;
    }
    if (action.kind === 'send_draft') {
      dispatchVoicePrompt(action.text);
      return;
    }
    clearPendingSubmit();
    handleInsertComposerText(action.text);
    const pendingText = action.text;
    pendingTextRef.current = pendingText;
    setDraftText(pendingText);
    setPendingSend(true);
    pendingTimerRef.current = window.setTimeout(() => {
      dispatchVoicePrompt(pendingText);
    }, 1500);
  };

  return {
    enabled,
    turns: voiceSession.turns,
    draftText,
    pendingSend,
    handsFreeUi,
    replySpeaking,
    handsFreeControlRef,
    setHandsFreeUi,
    handleHandsFreeChange,
    handleHandsFreeTranscript,
    handleSendPending: () => dispatchVoicePrompt(pendingTextRef.current || draftText),
    handleCancelPending: () => {
      clearPendingSubmit();
      setDraftText('');
      handleInsertComposerText('');
    },
    handleClearTurns: voiceSession.clearTurns,
    handleClosePanel,
    clearPendingOnManualAction: () => {
      clearPendingSubmit();
      setDraftText('');
    },
    stopPlayback: stopVoicePlayback,
  };
}
