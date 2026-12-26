/**
 * useComposerVoice — UI-799 独立语音会话编排 hook。
 *
 * 彻底解耦主聊天输入框与主会话上下文：
 * - 语音草稿仅保存在本 hook（绝不写入主 composer input）；
 * - 语音对话懒创建同 projectId 下 origin='voice-panel' 的独立会话，直接经单源
 *   streamChat（POST /api/ai/agent）收发（绝不向主 conversationId 或主消息流写记录）；
 * - 仍关联当前项目上下文、沿用同一后端执行器与审批边界，零第二套运行时、零新依赖。
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { cancelAgentTask, streamChat, type ChatMessage } from '../copilotClient';
import { createConversation } from '../copilotConversationsClient';
import type { ThinkingLevel } from '../thinkingLevel';
import { resolveSpokenBubbleText, useVoiceReplySpeaker } from './useVoiceReplySpeaker';
import { classifyVoiceUtterance } from './voiceIntentRouter';
import { registerPlaybackStopper, stopVoicePlayback } from './voicePlaybackController';
import type { VoiceTurn } from './VoiceConversationPanel';

const WAIT_FILLER_DELAY_MS = 3000;
const WAIT_FILLER_TEXT = '稍等，我查一下。';

interface HandsFreeUiState {
  listening: boolean;
  speaking: boolean;
  busy: boolean;
  error: string | null;
}

interface UseComposerVoiceOptions {
  projectId: string;
  modelPresetId?: string;
  modelName?: string;
  thinkingLevel?: ThinkingLevel;
  submitDebounceMs?: number;
}

export function useComposerVoice({
  projectId,
  modelPresetId,
  modelName,
  thinkingLevel,
  submitDebounceMs = 400,
}: UseComposerVoiceOptions): {
  enabled: boolean;
  turns: VoiceTurn[];
  draftText: string;
  pendingSend: boolean;
  streaming: boolean;
  error: string | null;
  accessMode: 'read' | 'workspace-write';
  canToggleWrite: boolean;
  handsFreeUi: HandsFreeUiState;
  replySpeaking: boolean;
  handsFreeControlRef: MutableRefObject<{ stop: () => void } | null>;
  setHandsFreeUi: (state: HandsFreeUiState) => void;
  toggleAccessMode: () => void;
  handleHandsFreeChange: (listening: boolean) => void;
  handleHandsFreeTranscript: (text: string) => void;
  handleSendPending: () => void;
  handleCancelPending: () => void;
  handleClearTurns: () => void;
  handleClosePanel: () => void;
  stopPlayback: () => void;
} {
  const [enabled, setEnabled] = useState(false);
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [draftText, setDraftText] = useState('');
  const [pendingSend, setPendingSend] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyRunKey, setReplyRunKey] = useState('');
  const [assistantContent, setAssistantContent] = useState('');
  const [assistantError, setAssistantError] = useState(false);
  const [accessMode, setAccessMode] = useState<'read' | 'workspace-write'>('read');
  const [prevProjectId, setPrevProjectId] = useState(projectId);
  const [handsFreeUi, setHandsFreeUi] = useState<HandsFreeUiState>({
    listening: false,
    speaking: false,
    busy: false,
    error: null,
  });

  // UI-811：切到新项目时回归只读默认（最小权限，不把 A 项目写权限带入 B 项目）。
  if (projectId !== prevProjectId) {
    setPrevProjectId(projectId);
    if (accessMode !== 'read') setAccessMode('read');
  }

  const effectiveAccessMode: 'read' | 'workspace-write' = projectId ? accessMode : 'read';
  const handsFreeControlRef = useRef<{ stop: () => void } | null>(null);
  const draftRef = useRef('');
  const pendingTextRef = useRef('');
  const pendingTimerRef = useRef<number | null>(null);
  const voiceConvIdRef = useRef<string | null>(null);
  const voiceConvProjectRef = useRef(projectId);
  const turnsRef = useRef<VoiceTurn[]>([]);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const activeTaskIdRef = useRef<string | null>(null);
  const inFlightUserRef = useRef<{ text: string; turnId: string; gotFirstDelta: boolean } | null>(null);
  const waitFillerTimerRef = useRef<number | null>(null);
  const fillerStopRef = useRef<(() => void) | null>(null);
  const seqRef = useRef(0);
  const activeProjectRef = useRef(projectId);
  const accessModeRef = useRef<'read' | 'workspace-write'>(effectiveAccessMode);
  const submitDebounceMsRef = useRef(submitDebounceMs);

  useEffect(() => {
    draftRef.current = draftText;
  }, [draftText]);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  useEffect(() => {
    accessModeRef.current = effectiveAccessMode;
  }, [effectiveAccessMode]);

  useEffect(() => {
    submitDebounceMsRef.current = submitDebounceMs;
  }, [submitDebounceMs]);

  useEffect(() => {
    activeProjectRef.current = projectId;
    if (voiceConvProjectRef.current !== projectId) {
      voiceConvProjectRef.current = projectId;
      voiceConvIdRef.current = null;
    }
  }, [projectId]);

  const cancelTimer = useCallback((): void => {
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    pendingTextRef.current = '';
  }, []);

  const clearPendingSubmit = useCallback((): void => {
    cancelTimer();
    setPendingSend(false);
  }, [cancelTimer]);

  const stopWaitFiller = useCallback((): void => {
    if (waitFillerTimerRef.current !== null) {
      window.clearTimeout(waitFillerTimerRef.current);
      waitFillerTimerRef.current = null;
    }
    if (fillerStopRef.current) {
      const fn = fillerStopRef.current;
      fillerStopRef.current = null;
      fn();
    }
  }, []);

  const abortActiveStream = useCallback((): void => {
    stopWaitFiller();
    const taskId = activeTaskIdRef.current;
    activeTaskIdRef.current = null;
    if (taskId) {
      // UI-809：追问/打断时同步取消后端未完成任务，避免旧回复继续落库导致重复答复。
      void cancelAgentTask(taskId).catch(() => {});
    }
    if (abortCtrlRef.current) {
      try { abortCtrlRef.current.abort(); } catch { /* ignore */ }
      abortCtrlRef.current = null;
    }
  }, [stopWaitFiller]);

  const resetVoiceSession = useCallback((): void => {
    clearPendingSubmit();
    abortActiveStream();
    stopVoicePlayback();
    draftRef.current = '';
    setDraftText('');
    setError(null);
    setStreaming(false);
    setReplyRunKey('');
    setAssistantContent('');
    setAssistantError(false);
    turnsRef.current = [];
    setTurns([]);
    inFlightUserRef.current = null;
    voiceConvIdRef.current = null;
  }, [abortActiveStream, clearPendingSubmit]);

  useEffect(() => () => {
    cancelTimer();
    abortActiveStream();
  }, [abortActiveStream, cancelTimer]);

  const { speaking: replySpeaking } = useVoiceReplySpeaker({
    enabled,
    runKey: replyRunKey,
    text: assistantContent,
    streaming,
    assistantError,
  });

  const dispatchVoicePrompt = useCallback(async (rawText: string): Promise<void> => {
    const trimmed = rawText.trim();
    clearPendingSubmit();
    draftRef.current = '';
    setDraftText('');
    if (!trimmed) return;

    // UI-812：上一句刚提交且尚未开始吐出回复时，把用户紧接着补说的下半句自动合并，避免打断后忘事。
    const prevPending = inFlightUserRef.current;
    const shouldMerge = Boolean(prevPending && !prevPending.gotFirstDelta);
    const mergedText = shouldMerge && prevPending ? `${prevPending.text}${trimmed}` : trimmed;
    const replacedTurnId = shouldMerge && prevPending ? prevPending.turnId : null;
    inFlightUserRef.current = null;

    abortActiveStream();
    stopVoicePlayback();
    setError(null);

    seqRef.current += 1;
    const turnSeq = seqRef.current;
    const userTurnId = `voice-u-${turnSeq}`;
    const userTurn: VoiceTurn = { id: userTurnId, role: 'user', text: mergedText };
    const assistantId = `voice-a-${turnSeq}`;
    const baseTurns = replacedTurnId
      ? turnsRef.current.filter((item) => item.id !== replacedTurnId)
      : turnsRef.current;
    const history: ChatMessage[] = [
      ...baseTurns
        .filter((item) => !item.error && item.text.trim().length > 0)
        .map((item) => {
          const content = item.role === 'assistant'
            ? (resolveSpokenBubbleText(item.text, false) || item.text)
            : item.text;
          return { role: item.role, content };
        }),
      { role: 'user', content: mergedText },
    ];

    turnsRef.current = [...baseTurns, userTurn];
    setTurns(turnsRef.current);
    setStreaming(true);
    setAssistantError(false);
    setAssistantContent('');
    const currentRunKey = `voice:${turnSeq}`;
    setReplyRunKey(currentRunKey);

    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;
    const currentInFlight = { text: mergedText, turnId: userTurnId, gotFirstDelta: false };
    inFlightUserRef.current = currentInFlight;
    const targetProjectId = activeProjectRef.current;
    const page = targetProjectId ? 'desktop-project' : 'desktop-home';

    try {
      let voiceConvId = voiceConvProjectRef.current === targetProjectId ? voiceConvIdRef.current : null;
      if (!voiceConvId) {
        const created = await createConversation('语音对话', page, targetProjectId || null, 'voice-panel');
        if (ctrl.signal.aborted) return;
        if (!created?.id) {
          throw new Error('创建独立语音会话失败，未写入主对话框');
        }
        voiceConvId = created.id;
        voiceConvIdRef.current = voiceConvId;
        voiceConvProjectRef.current = targetProjectId;
      }

      let accumulated = '';
      let gotFirstDelta = false;
      waitFillerTimerRef.current = window.setTimeout(() => {
        waitFillerTimerRef.current = null;
        if (gotFirstDelta || ctrl.signal.aborted) return;
        const fillerCtrl = new AbortController();
        let audio: HTMLAudioElement | null = null;
        let url: string | null = null;
        let unregister: (() => void) | null = null;
        const cleanup = (): void => {
          try { fillerCtrl.abort(); } catch { /* ignore */ }
          if (audio) {
            try { audio.pause(); audio.currentTime = 0; } catch { /* ignore */ }
            audio = null;
          }
          if (url) {
            try { URL.revokeObjectURL(url); } catch { /* ignore */ }
            url = null;
          }
          if (unregister) {
            unregister();
            unregister = null;
          }
          if (fillerStopRef.current === cleanup) fillerStopRef.current = null;
        };
        fillerStopRef.current = cleanup;
        unregister = registerPlaybackStopper(cleanup);
        const token = getToken();
        void fetch(`${getPlatformApiPrefix()}/speech/speak-local`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ text: WAIT_FILLER_TEXT }),
          signal: fillerCtrl.signal,
        })
          .then(async (res) => {
            if (fillerCtrl.signal.aborted || gotFirstDelta || !res.ok) return;
            const blob = await res.blob();
            if (fillerCtrl.signal.aborted || gotFirstDelta || blob.size <= 44) return;
            url = URL.createObjectURL(blob);
            audio = new Audio(url);
            if (res.headers?.get?.('X-Petri-Tts-Provider') === 'deepseek') {
              const rawSpeed = Number(res.headers?.get?.('X-Petri-Tts-Speed'));
              if (Number.isFinite(rawSpeed)) {
                audio.preservesPitch = true;
                audio.playbackRate = Math.min(1.5, Math.max(0.7, rawSpeed));
              }
            }
            audio.onended = cleanup;
            audio.onerror = cleanup;
            await audio.play().catch(cleanup);
          })
          .catch(cleanup);
      }, WAIT_FILLER_DELAY_MS);
      const upsertAssistant = (text: string, isError = false): void => {
        if (ctrl.signal.aborted) return;
        const nextTurns = turnsRef.current.some((item) => item.id === assistantId)
          ? turnsRef.current.map((item) => (
            item.id === assistantId ? { id: assistantId, role: 'assistant' as const, text, error: isError } : item
          ))
          : [...turnsRef.current, { id: assistantId, role: 'assistant' as const, text, error: isError }];
        turnsRef.current = nextTurns;
        setTurns(nextTurns);
      };

      await streamChat({
        messages: history,
        conversationId: voiceConvId,
        context: {
          page,
          projectId: targetProjectId || undefined,
          accessMode: targetProjectId ? accessModeRef.current : 'read',
          voiceReplyMode: true,
        },
        modelPresetId,
        modelName,
        thinkingLevel: thinkingLevel && thinkingLevel !== 'standard' ? thinkingLevel : undefined,
        signal: ctrl.signal,
        onTaskStarted: (taskId) => {
          if (abortCtrlRef.current === ctrl) {
            activeTaskIdRef.current = taskId;
          } else if (taskId) {
            void cancelAgentTask(taskId).catch(() => {});
          }
        },
        onDelta: (delta) => {
          if (ctrl.signal.aborted || !delta) return;
          if (!gotFirstDelta) {
            gotFirstDelta = true;
            currentInFlight.gotFirstDelta = true;
            stopWaitFiller();
          }
          accumulated += delta;
          setAssistantContent(accumulated);
          upsertAssistant(accumulated, false);
        },
        onDone: () => {
          if (ctrl.signal.aborted) return;
          stopWaitFiller();
          setStreaming(false);
          if (abortCtrlRef.current === ctrl) {
            abortCtrlRef.current = null;
            activeTaskIdRef.current = null;
          }
          if (inFlightUserRef.current === currentInFlight) inFlightUserRef.current = null;
        },
        onError: (err) => {
          if (ctrl.signal.aborted) return;
          stopWaitFiller();
          const message = err?.message || '语音回复失败';
          setAssistantError(true);
          setError(message);
          setStreaming(false);
          upsertAssistant(accumulated || message, true);
          if (abortCtrlRef.current === ctrl) {
            abortCtrlRef.current = null;
            activeTaskIdRef.current = null;
          }
          if (inFlightUserRef.current === currentInFlight) inFlightUserRef.current = null;
        },
      });
    } catch (err) {
      if (ctrl.signal.aborted) return;
      stopWaitFiller();
      const message = err instanceof Error ? err.message : String(err);
      setAssistantError(true);
      setError(message);
      setStreaming(false);
      const nextTurns = [...turnsRef.current, { id: assistantId, role: 'assistant' as const, text: message, error: true }];
      turnsRef.current = nextTurns;
      setTurns(nextTurns);
      if (abortCtrlRef.current === ctrl) {
        abortCtrlRef.current = null;
        activeTaskIdRef.current = null;
      }
      if (inFlightUserRef.current === currentInFlight) inFlightUserRef.current = null;
    }
  }, [abortActiveStream, clearPendingSubmit, modelName, modelPresetId, stopWaitFiller, thinkingLevel]);

  const handleHandsFreeChange = useCallback((listening: boolean): void => {
    setEnabled(listening);
    if (!listening) {
      setAccessMode('read');
      accessModeRef.current = 'read';
      resetVoiceSession();
    }
  }, [resetVoiceSession]);

  const toggleAccessMode = useCallback((): void => {
    if (!activeProjectRef.current) return;
    setAccessMode((prev) => {
      const next = prev === 'workspace-write' ? 'read' : 'workspace-write';
      accessModeRef.current = next;
      return next;
    });
  }, []);

  const handleClosePanel = useCallback((): void => {
    resetVoiceSession();
    handsFreeControlRef.current?.stop();
    setEnabled(false);
  }, [resetVoiceSession]);

  const handleHandsFreeTranscript = useCallback((text: string): void => {
    const action = classifyVoiceUtterance(text, draftRef.current);
    if (action.kind === 'ignore') return;
    if (action.kind === 'stop_playback') {
      clearPendingSubmit();
      stopVoicePlayback();
      return;
    }
    if (action.kind === 'clear_draft') {
      clearPendingSubmit();
      draftRef.current = '';
      setDraftText('');
      return;
    }
    if (action.kind === 'buffer') {
      clearPendingSubmit();
      draftRef.current = action.text;
      setDraftText(action.text);
      return;
    }
    if (action.kind === 'send_draft') {
      void dispatchVoicePrompt(action.text);
      return;
    }
    clearPendingSubmit();
    const pendingText = action.text;
    draftRef.current = pendingText;
    pendingTextRef.current = pendingText;
    setDraftText(pendingText);
    setPendingSend(true);
    // UI-812：按浮窗快捷设置提交缓冲延迟发出（默认 400ms，与 1.0s VAD 停顿合计 1.4s）。
    pendingTimerRef.current = window.setTimeout(() => {
      void dispatchVoicePrompt(pendingText);
    }, submitDebounceMsRef.current);
  }, [clearPendingSubmit, dispatchVoicePrompt]);

  return {
    enabled,
    turns,
    draftText,
    pendingSend,
    streaming,
    error,
    accessMode: effectiveAccessMode,
    canToggleWrite: Boolean(projectId),
    handsFreeUi,
    replySpeaking,
    handsFreeControlRef,
    setHandsFreeUi,
    toggleAccessMode,
    handleHandsFreeChange,
    handleHandsFreeTranscript,
    handleSendPending: () => {
      void dispatchVoicePrompt(pendingTextRef.current || draftRef.current);
    },
    handleCancelPending: () => {
      clearPendingSubmit();
      draftRef.current = '';
      setDraftText('');
    },
    handleClearTurns: resetVoiceSession,
    handleClosePanel,
    stopPlayback: stopVoicePlayback,
  };
}
