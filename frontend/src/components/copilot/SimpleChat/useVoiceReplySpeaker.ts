/**
 * useVoiceReplySpeaker.ts — 实时语音第 2A 步：按句排队朗读与开口即闭嘴钩子。
 *
 * 仅在 enabled=true（用户显式开启免按键语音模式）时工作；默认静音。
 * 每句走 POST /api/speech/speak-local（macOS 本机 /usr/bin/say → WAV）并经
 * HTMLAudioElement 播放；播放前注册至 stopVoicePlayback() 注册表——一旦用户开口说话、
 * 说「停/别说了」、切会话或关闭监听，立即（<5ms）暂停播放、释放 blob URL、abort 请求并清空队列。
 * 零新依赖。
 */
import { useEffect, useRef, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { extractSpeakableSentences } from './speechSentenceQueue';
import { registerPlaybackStopper } from './voicePlaybackController';

const MAX_TTS_CHUNK_CHARS = 500;

function splitForTtsLimit(sentence: string): string[] {
  const trimmed = sentence.trim();
  if (!trimmed) return [];
  if (trimmed.length <= MAX_TTS_CHUNK_CHARS) return [trimmed];
  const chunks: string[] = [];
  let rest = trimmed;
  while (rest.length > MAX_TTS_CHUNK_CHARS) {
    const windowSlice = rest.slice(0, MAX_TTS_CHUNK_CHARS);
    const cutComma = Math.max(windowSlice.lastIndexOf('，'), windowSlice.lastIndexOf(','), windowSlice.lastIndexOf(' '));
    const cutAt = cutComma >= Math.floor(MAX_TTS_CHUNK_CHARS * 0.5) ? cutComma + 1 : MAX_TTS_CHUNK_CHARS;
    const head = rest.slice(0, cutAt).trim();
    if (head) chunks.push(head);
    rest = rest.slice(cutAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export interface UseVoiceReplySpeakerOptions {
  enabled: boolean;
  runKey: string;
  text: string;
  streaming: boolean;
  assistantError?: boolean;
  voice?: string;
}

export function useVoiceReplySpeaker({
  enabled,
  runKey,
  text,
  streaming,
  assistantError = false,
  voice = 'Tingting',
}: UseVoiceReplySpeakerOptions): { speaking: boolean } {
  const [speaking, setSpeaking] = useState(false);
  const mountedRef = useRef(true);
  const activeRunKeyRef = useRef('');
  const offsetRef = useRef(0);
  const queueRef = useRef<string[]>([]);
  const playingRef = useRef(false);
  const abortedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const unregisterStopperRef = useRef<(() => void) | null>(null);
  const failedTurnRef = useRef('');

  const setSpeakingSafe = useRef((next: boolean) => {
    if (mountedRef.current) setSpeaking(next);
  });

  const stopAll = useRef(() => {
    abortedRef.current = true;
    queueRef.current.length = 0;
    if (abortCtrlRef.current) {
      try { abortCtrlRef.current.abort(); } catch { /* ignore */ }
      abortCtrlRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch { /* ignore */ }
      audioRef.current = null;
    }
    if (blobUrlRef.current) {
      try { URL.revokeObjectURL(blobUrlRef.current); } catch { /* ignore */ }
      blobUrlRef.current = null;
    }
    if (unregisterStopperRef.current) {
      unregisterStopperRef.current();
      unregisterStopperRef.current = null;
    }
    playingRef.current = false;
    setSpeakingSafe.current(false);
  });

  const pumpNext = useRef(async (targetVoice: string, currentRunKey: string): Promise<void> => {
    if (playingRef.current) return;
    if (queueRef.current.length === 0) return;

    playingRef.current = true;
    abortedRef.current = false;
    setSpeakingSafe.current(true);
    if (!unregisterStopperRef.current) {
      unregisterStopperRef.current = registerPlaybackStopper(() => {
        stopAll.current();
      });
    }

    try {
      while (!abortedRef.current && queueRef.current.length > 0) {
        const sentence = queueRef.current.shift();
        if (!sentence) continue;

        const ctrl = new AbortController();
        abortCtrlRef.current = ctrl;
        const token = getToken();
        const res = await fetch(`${getPlatformApiPrefix()}/speech/speak-local`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ text: sentence, voice: targetVoice }),
          signal: ctrl.signal,
        });
        if (abortedRef.current || ctrl.signal.aborted) break;
        if (!res.ok) {
          // 诚实静默停本轮朗读（如非 macOS 或旧后端未重启），绝不刷屏报错或伪造播报。
          failedTurnRef.current = currentRunKey;
          break;
        }
        const blob = await res.blob();
        if (abortedRef.current || ctrl.signal.aborted || blob.size <= 44) continue;

        const url = URL.createObjectURL(blob);
        blobUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        await new Promise<void>((resolve) => {
          const finish = (): void => {
            audio.onended = null;
            audio.onerror = null;
            resolve();
          };
          audio.onended = finish;
          audio.onerror = finish;
          const playPromise: unknown = audio.play();
          if (playPromise instanceof Promise) {
            playPromise.catch(finish);
          }
        });

        if (blobUrlRef.current === url) {
          try { URL.revokeObjectURL(url); } catch { /* ignore */ }
          blobUrlRef.current = null;
        }
        if (audioRef.current === audio) audioRef.current = null;
      }
    } catch {
      // abort 或网络中断直接收尾，不抛未捕获 promise。
    } finally {
      abortCtrlRef.current = null;
      if (unregisterStopperRef.current) {
        unregisterStopperRef.current();
        unregisterStopperRef.current = null;
      }
      playingRef.current = false;
      setSpeakingSafe.current(false);
    }
  });

  // 关闭免按键或卸载时立即停播并清状态。
  useEffect(() => {
    mountedRef.current = true;
    const stopFn = stopAll.current;
    return () => {
      mountedRef.current = false;
      stopFn();
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      stopAll.current();
      activeRunKeyRef.current = '';
      offsetRef.current = 0;
    }
  }, [enabled]);

  // 监听当前回复流，按句切分入队播放（只对开启免按键后新产生的回复出声）。
  useEffect(() => {
    if (!enabled) return;
    if (!runKey || assistantError) return;
    if (failedTurnRef.current === runKey) return;

    if (activeRunKeyRef.current !== runKey) {
      stopAll.current();
      activeRunKeyRef.current = runKey;
      // 如果刚开启模式时当前消息已经不是流式输出，跳过历史旧消息不突兀朗读。
      offsetRef.current = streaming ? 0 : text.length;
      if (!streaming) return;
    }

    // UI-800：移除旧的 2 句 / 90 字硬截断，完整按句排队朗读；仅对超长无标点单句按
    // ≤500 字切块对齐后端 local-tts.js 600 字单次上限。可随时点「停播」或开启下一轮中断。
    const { sentences, nextOffset } = extractSpeakableSentences(text, offsetRef.current, !streaming);
    offsetRef.current = nextOffset;
    const accepted: string[] = [];
    for (const sentence of sentences) {
      accepted.push(...splitForTtsLimit(sentence));
    }
    if (accepted.length > 0) {
      queueRef.current.push(...accepted);
      void pumpNext.current(voice, runKey);
    }
  }, [assistantError, enabled, runKey, streaming, text, voice]);

  return { speaking };
}
