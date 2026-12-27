/**
 * useComposerVoice — UI-799 独立语音会话编排 hook。
 *
 * 彻底解耦主聊天输入框与主会话上下文：
 * - 语音草稿仅保存在本 hook（绝不写入主 composer input）；
 * - 语音对话懒创建同 projectId 下 origin='voice-panel' 的独立会话，直接经单源
 *   streamChat（POST /api/ai/agent）收发（绝不向主 conversationId 或主消息流写记录）；
 * - 仍关联当前项目上下文、沿用同一后端执行器与审批边界，零第二套运行时、零新依赖。
 */
import type { GuardScope } from './GuardAckCard';
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { cancelAgentTask, streamChat, type ChatMessage } from '../copilotClient';
import { createConversation, getConversationMessages, listConversations } from '../copilotConversationsClient';
import type { ThinkingLevel } from '../thinkingLevel';
import { findPendingGuardAck, type GuardAckActivity, type PendingGuardAck } from './hooks/useGuardAck';
import { resolveSpokenBubbleText, useVoiceReplySpeaker } from './useVoiceReplySpeaker';
import { classifyVoiceUtterance } from './voiceIntentRouter';
import { registerPlaybackStopper, stopVoicePlayback } from './voicePlaybackController';
import type { VoiceAccessMode, VoiceTurn } from './VoiceConversationPanel';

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
  accessMode: VoiceAccessMode;
  canToggleWrite: boolean;
  pendingGuardAck: PendingGuardAck | null;
  guardAckBusy: boolean;
  guardAckNotice: string | null;
  ackedGuardKeys: string[];
  handsFreeUi: HandsFreeUiState;
  replySpeaking: boolean;
  handsFreeControlRef: MutableRefObject<{ stop: () => void } | null>;
  setHandsFreeUi: (state: HandsFreeUiState) => void;
  toggleAccessMode: () => void;
  handleGuardAck: (mode: GuardScope, updatedInput?: unknown) => void;
  handleGuardDismiss: () => void;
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
  // UI-813：按 owner 裁决默认完全访问（与 Petri 主聊天 runtime-policy approvalDefaultMode='full' 同源）；
  // 后端 R3 / 用户规则 / 动态防护 / 信任天花板仍原样生效，require-ack 经 GuardAckCard 在浮窗内显式确认。
  const [accessMode, setAccessMode] = useState<VoiceAccessMode>('full');
  const [guardActivities, setGuardActivities] = useState<GuardAckActivity[]>([]);
  const [ackedGuardKeys, setAckedGuardKeys] = useState<string[]>([]);
  const [guardAckBusy, setGuardAckBusy] = useState(false);
  const [guardAckNotice, setGuardAckNotice] = useState<string | null>(null);
  const [handsFreeUi, setHandsFreeUi] = useState<HandsFreeUiState>({
    listening: false,
    speaking: false,
    busy: false,
    error: null,
  });

  const effectiveAccessMode: VoiceAccessMode = !projectId && accessMode === 'workspace-write' ? 'full' : accessMode;
  const handsFreeControlRef = useRef<{ stop: () => void } | null>(null);
  const draftRef = useRef('');
  const pendingTextRef = useRef('');
  const pendingTimerRef = useRef<number | null>(null);
  const voiceConvIdRef = useRef<string | null>(null);
  const voiceConvProjectRef = useRef(projectId);
  const turnsRef = useRef<VoiceTurn[]>([]);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const activeTaskIdRef = useRef<string | null>(null);
  const lastTaskIdRef = useRef<string | null>(null);
  const inFlightUserRef = useRef<{ text: string; turnId: string; gotFirstDelta: boolean } | null>(null);
  const waitFillerTimerRef = useRef<number | null>(null);
  const fillerStopRef = useRef<(() => void) | null>(null);
  const seqRef = useRef(0);
  const activeProjectRef = useRef(projectId);
  const enabledRef = useRef(false);
  const streamingRef = useRef(false);
  const historyLoadSeqRef = useRef(0);
  const loadedScopeRef = useRef<string | null>(null);
  const accessModeRef = useRef<VoiceAccessMode>(effectiveAccessMode);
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
    enabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  useEffect(() => {
    if (!guardAckNotice) return undefined;
    const timer = window.setTimeout(() => setGuardAckNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [guardAckNotice]);

  useEffect(() => {
    activeProjectRef.current = projectId;
    if (voiceConvProjectRef.current !== projectId) {
      voiceConvProjectRef.current = projectId;
      voiceConvIdRef.current = null;
      loadedScopeRef.current = null;
    }
  }, [projectId]);

  const pendingGuardAck = useMemo(
    () => findPendingGuardAck(guardActivities, ackedGuardKeys),
    [guardActivities, ackedGuardKeys],
  );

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
    lastTaskIdRef.current = null;
    historyLoadSeqRef.current += 1;
    setGuardActivities([]);
    setAckedGuardKeys([]);
    setGuardAckNotice(null);
  }, [abortActiveStream, clearPendingSubmit]);

  const loadLatestVoiceHistory = useCallback(async (targetProjectId: string): Promise<void> => {
    const reqSeq = historyLoadSeqRef.current + 1;
    historyLoadSeqRef.current = reqSeq;
    loadedScopeRef.current = targetProjectId;
    try {
      const convs = await listConversations('active', targetProjectId || undefined, { origin: 'voice-panel' });
      if (historyLoadSeqRef.current !== reqSeq || !enabledRef.current || streamingRef.current || turnsRef.current.length > 0) return;
      const latest = convs[0];
      if (!latest?.id) return;
      const msgs = await getConversationMessages(latest.id, 40);
      if (historyLoadSeqRef.current !== reqSeq || !enabledRef.current || streamingRef.current || turnsRef.current.length > 0) return;
      const restored: VoiceTurn[] = msgs
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0)
        .map((m) => ({
          id: m.id,
          role: m.role === 'user' ? 'user' as const : 'assistant' as const,
          text: m.content,
        }));
      voiceConvIdRef.current = latest.id;
      voiceConvProjectRef.current = targetProjectId;
      if (restored.length > 0) {
        turnsRef.current = restored;
        setTurns(restored);
      }
    } catch {
      /* 历史加载失败保持空白可新聊，不阻断语音主链 */
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (loadedScopeRef.current === projectId) return;
    if (streamingRef.current) return;
    void loadLatestVoiceHistory(projectId);
  }, [enabled, loadLatestVoiceHistory, projectId]);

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
    setGuardActivities([]);
    setAckedGuardKeys([]);
    setGuardAckNotice(null);
    historyLoadSeqRef.current += 1;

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
          accessMode: accessModeRef.current,
          voiceReplyMode: true,
        },
        modelPresetId,
        modelName,
        thinkingLevel: thinkingLevel && thinkingLevel !== 'standard' ? thinkingLevel : undefined,
        signal: ctrl.signal,
        onTaskStarted: (taskId) => {
          if (abortCtrlRef.current === ctrl) {
            activeTaskIdRef.current = taskId;
            lastTaskIdRef.current = taskId;
          } else if (taskId) {
            void cancelAgentTask(taskId).catch(() => {});
          }
        },
        onToolResult: (event) => {
          if (ctrl.signal.aborted) return;
          const tr = event.toolResult;
          if (!tr || (tr.status !== 'denied' && tr.status !== 'error')) return;
          const dataObj = tr.data && typeof tr.data === 'object' ? (tr.data as GuardAckActivity['resultData']) : undefined;
          const activity: GuardAckActivity = {
            status: tr.status,
            name: event.name || tr.tool,
            resultData: dataObj,
            approval: tr.approval,
          };
          setGuardActivities((prev) => [...prev, activity]);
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

  const handleGuardAck = useCallback((mode: GuardScope, updatedInput?: unknown): void => {
    const taskId = activeTaskIdRef.current || lastTaskIdRef.current;
    if (!pendingGuardAck || !taskId) return;
    setGuardAckBusy(true);
    const token = getToken();
    void fetch(`${getPlatformApiPrefix()}/ai/agent/task/${encodeURIComponent(taskId)}/guard-ack`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        guardKey: pendingGuardAck.guardKey,
        scope: mode,
        ...(pendingGuardAck.requestId ? { requestId: pendingGuardAck.requestId, decision: 'approve' } : {}),
        ...(updatedInput !== undefined ? { updatedInput } : {}),
      }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { ok?: unknown; message?: unknown; error?: unknown };
        if (data && data.ok) {
          setAckedGuardKeys((current) => [...current, pendingGuardAck.guardKey]);
          if (updatedInput !== undefined) {
            setGuardAckNotice('已按你编辑的参数批准；模型重试该调用时将执行生效参数。');
          } else if (mode === 'session' || mode === 'project' || mode === 'global') {
            setGuardAckNotice('已记住相同读取，可在工具审批策略中撤销。');
          } else if (mode === 'always') {
            setGuardAckNotice('已将该 MCP 服务的信任位改为 allow。');
          }
          return;
        }
        const reason = typeof data.message === 'string' && data.message
          ? data.message
          : typeof data.error === 'string' && data.error ? data.error : `HTTP ${response.status}`;
        setGuardAckNotice(`审批未生效：${reason}`);
      })
      .catch(() => {
        setGuardAckNotice('审批未生效：网络错误，请重试。');
      })
      .finally(() => setGuardAckBusy(false));
  }, [pendingGuardAck]);

  const handleGuardDismiss = useCallback((): void => {
    if (!pendingGuardAck) return;
    const taskId = activeTaskIdRef.current || lastTaskIdRef.current;
    setAckedGuardKeys((current) => [...current, pendingGuardAck.guardKey]);
    if (!pendingGuardAck.requestId || !taskId) return;
    const token = getToken();
    void fetch(`${getPlatformApiPrefix()}/ai/agent/task/${encodeURIComponent(taskId)}/guard-ack`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ requestId: pendingGuardAck.requestId, guardKey: pendingGuardAck.guardKey, decision: 'deny', scope: 'once' }),
    }).catch(() => {});
  }, [pendingGuardAck]);

  const handleHandsFreeChange = useCallback((listening: boolean): void => {
    enabledRef.current = listening;
    setEnabled(listening);
    if (listening) {
      loadedScopeRef.current = null;
      void loadLatestVoiceHistory(activeProjectRef.current);
    } else {
      loadedScopeRef.current = null;
      resetVoiceSession();
    }
  }, [loadLatestVoiceHistory, resetVoiceSession]);

  const toggleAccessMode = useCallback((): void => {
    const hasProject = Boolean(activeProjectRef.current);
    setAccessMode((prev) => {
      let next: VoiceAccessMode;
      if (hasProject) {
        next = prev === 'full' ? 'workspace-write' : prev === 'workspace-write' ? 'read' : 'full';
      } else {
        next = prev === 'full' ? 'read' : 'full';
      }
      accessModeRef.current = next;
      return next;
    });
  }, []);

  const handleClosePanel = useCallback((): void => {
    enabledRef.current = false;
    loadedScopeRef.current = null;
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
    if (action.kind === 'clear_session') {
      resetVoiceSession();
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
  }, [clearPendingSubmit, dispatchVoicePrompt, resetVoiceSession]);

  return {
    enabled,
    turns,
    draftText,
    pendingSend,
    streaming,
    error,
    accessMode: effectiveAccessMode,
    canToggleWrite: true,
    pendingGuardAck,
    guardAckBusy,
    guardAckNotice,
    ackedGuardKeys,
    handsFreeUi,
    replySpeaking,
    handsFreeControlRef,
    setHandsFreeUi,
    toggleAccessMode,
    handleGuardAck,
    handleGuardDismiss,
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
