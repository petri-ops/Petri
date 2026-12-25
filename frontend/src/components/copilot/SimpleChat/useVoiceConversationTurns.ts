/**
 * useVoiceConversationTurns — UI-798 独立语音面板会话视图状态 hook。
 *
 * 仅投影当前语音开启期间的用户口语回合与绑定的模型回复流，
 * 不复制主对话历史、不建第二套执行器或消息真源。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceTurn } from './VoiceConversationPanel';

const EMPTY_TURNS: VoiceTurn[] = [];

interface UseVoiceConversationTurnsOptions {
  enabled: boolean;
  replyRunKey: string;
  assistantContent: string;
  streaming: boolean;
  assistantError: boolean;
}

export function useVoiceConversationTurns({
  enabled,
  replyRunKey,
  assistantContent,
  streaming,
  assistantError,
}: UseVoiceConversationTurnsOptions): {
  turns: VoiceTurn[];
  recordUserTurn: (text: string) => void;
  clearTurns: () => void;
} {
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const seqRef = useRef(0);
  const awaitingRef = useRef(false);
  const resetOnNextTurnRef = useRef(false);
  const baselineRunKeyRef = useRef('');
  const boundRunKeyRef = useRef('');
  const latestRunKeyRef = useRef(replyRunKey);

  useEffect(() => {
    latestRunKeyRef.current = replyRunKey;
  }, [replyRunKey]);

  useEffect(() => {
    if (!enabled) {
      awaitingRef.current = false;
      resetOnNextTurnRef.current = true;
      baselineRunKeyRef.current = '';
      boundRunKeyRef.current = '';
    }
  }, [enabled]);

  const recordUserTurn = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    seqRef.current += 1;
    const id = `voice-u-${seqRef.current}`;
    const shouldReset = resetOnNextTurnRef.current;
    resetOnNextTurnRef.current = false;
    awaitingRef.current = true;
    baselineRunKeyRef.current = latestRunKeyRef.current;
    boundRunKeyRef.current = '';
    const nextUserTurn: VoiceTurn = { id, role: 'user', text: trimmed };
    setTurns((prev) => (shouldReset ? [nextUserTurn] : [...prev, nextUserTurn]));
  }, []);

  const clearTurns = useCallback(() => {
    setTurns([]);
    awaitingRef.current = false;
    resetOnNextTurnRef.current = false;
    boundRunKeyRef.current = '';
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (awaitingRef.current && replyRunKey && (replyRunKey !== baselineRunKeyRef.current || streaming)) {
      boundRunKeyRef.current = replyRunKey;
      awaitingRef.current = false;
    }
    const targetRunKey = boundRunKeyRef.current;
    if (!targetRunKey || replyRunKey !== targetRunKey) return;

    const text = assistantError && !assistantContent
      ? '本轮回复出错，请在主会话查看详情'
      : assistantContent;
    if (!text) return;

    const assistantId = `voice-a-${targetRunKey}`;
    setTurns((prev) => {
      const existing = prev.find((item) => item.id === assistantId);
      if (!existing) {
        return [...prev, { id: assistantId, role: 'assistant', text, error: assistantError }];
      }
      if (existing.text === text && Boolean(existing.error) === assistantError) return prev;
      return prev.map((item) => (
        item.id === assistantId ? { id: assistantId, role: 'assistant', text, error: assistantError } : item
      ));
    });
  }, [assistantContent, assistantError, enabled, replyRunKey, streaming]);

  return { turns: enabled ? turns : EMPTY_TURNS, recordUserTurn, clearTurns };
}
