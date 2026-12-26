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
const SPOKEN_SUMMARY_HR_RE = /\r?\n[ \t]*---+[ \t]*(?:\r?\n|$)/u;
const PENDING_HR_TAIL_RE = /\r?\n[ \t]*-{1,2}$/u;

function resolveSpokenSummary(raw: string, streaming: boolean): { source: string; isFinal: boolean } {
  const hrMatch = SPOKEN_SUMMARY_HR_RE.exec(raw);
  if (hrMatch) {
    return { source: raw.slice(0, hrMatch.index), isFinal: true };
  }
  if (streaming) {
    const pendingMatch = PENDING_HR_TAIL_RE.exec(raw);
    if (pendingMatch) {
      return { source: raw.slice(0, pendingMatch.index), isFinal: false };
    }
  }
  return { source: raw, isFinal: !streaming };
}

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

interface PrefetchedItem {
  promise: Promise<{ blob: Blob; playbackRate: number } | null>;
  ctrl: AbortController;
}

export function useVoiceReplySpeaker({
  enabled,
  runKey,
  text,
  streaming,
  assistantError = false,
  voice,
}: UseVoiceReplySpeakerOptions): { speaking: boolean } {
  const [speaking, setSpeaking] = useState(false);
  const mountedRef = useRef(true);
  const activeRunKeyRef = useRef('');
  const offsetRef = useRef(0);
  const queueRef = useRef<string[]>([]);
  const prefetchedRef = useRef<PrefetchedItem[]>([]);
  const playingRef = useRef(false);
  const abortedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortCtrlsRef = useRef<Set<AbortController>>(new Set());
  const blobUrlRef = useRef<string | null>(null);
  const unregisterStopperRef = useRef<(() => void) | null>(null);
  const failedTurnRef = useRef('');
  const activeVoiceRef = useRef<string | undefined>(voice);

  useEffect(() => {
    activeVoiceRef.current = voice;
  }, [voice]);

  const setSpeakingSafe = useRef((next: boolean) => {
    if (mountedRef.current) setSpeaking(next);
  });

  const stopAll = useRef(() => {
    abortedRef.current = true;
    queueRef.current.length = 0;
    prefetchedRef.current.length = 0;
    for (const ctrl of abortCtrlsRef.current) {
      try { ctrl.abort(); } catch { /* ignore */ }
    }
    abortCtrlsRef.current.clear();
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

  const startSynthFetch = useRef((sentence: string, targetVoice: string | undefined, currentRunKey: string): PrefetchedItem => {
    const ctrl = new AbortController();
    abortCtrlsRef.current.add(ctrl);
    const token = getToken();
    const promise = fetch(`${getPlatformApiPrefix()}/speech/speak-local`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(targetVoice ? { text: sentence, voice: targetVoice } : { text: sentence }),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (ctrl.signal.aborted || abortedRef.current) return null;
        if (!res.ok) {
          failedTurnRef.current = currentRunKey;
          return null;
        }
        const blob = await res.blob();
        if (ctrl.signal.aborted || abortedRef.current || blob.size <= 44) return null;
        // DeepSeek REST 接口无服务端语速参数；仅云端返回时按 X-Petri-Tts-Speed 本机保音高变速。
        const provider = res.headers?.get?.('X-Petri-Tts-Provider');
        const rawSpeed = Number(res.headers?.get?.('X-Petri-Tts-Speed'));
        const playbackRate = provider === 'deepseek' && Number.isFinite(rawSpeed)
          ? Math.min(1.5, Math.max(0.7, rawSpeed))
          : 1;
        return { blob, playbackRate };
      })
      .catch(() => null)
      .finally(() => {
        abortCtrlsRef.current.delete(ctrl);
      });
    return { promise, ctrl };
  });

  // UI-804：流水线预取——播放第 N 句时同步向后端预取第 N+1 句，消除句间 1.8s 静音断层。
  const fillPrefetch = useRef((targetVoice: string | undefined, currentRunKey: string): void => {
    while (!abortedRef.current && failedTurnRef.current !== currentRunKey && queueRef.current.length > 0 && prefetchedRef.current.length < 2) {
      const sentence = queueRef.current.shift();
      if (!sentence) continue;
      prefetchedRef.current.push(startSynthFetch.current(sentence, targetVoice, currentRunKey));
    }
  });

  const pumpNext = useRef(async (targetVoice: string | undefined, currentRunKey: string): Promise<void> => {
    abortedRef.current = false;
    fillPrefetch.current(targetVoice, currentRunKey);
    if (playingRef.current) return;
    if (prefetchedRef.current.length === 0) return;

    playingRef.current = true;
    setSpeakingSafe.current(true);
    if (!unregisterStopperRef.current) {
      unregisterStopperRef.current = registerPlaybackStopper(() => {
        stopAll.current();
      });
    }

    try {
      while (!abortedRef.current) {
        fillPrefetch.current(activeVoiceRef.current, currentRunKey);
        const item = prefetchedRef.current.shift();
        if (!item) break;
        const result = await item.promise;
        if (abortedRef.current || item.ctrl.signal.aborted) break;
        if (!result || result.blob.size <= 44) continue;

        // 本句开始播放前再补一次预取，让下一句在本句播放期间并行合成完成。
        fillPrefetch.current(activeVoiceRef.current, currentRunKey);

        const url = URL.createObjectURL(result.blob);
        blobUrlRef.current = url;
        const audio = new Audio(url);
        if (result.playbackRate !== 1) {
          audio.preservesPitch = true;
          audio.playbackRate = result.playbackRate;
        }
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

    // UI-800 / UI-801：单次生成双通道（`口语总结\n---\n屏幕细节`）——完整朗读 --- 之前的总结，
    // 跳过 --- 之后的参考细节（零额外大模型总结延迟与 token）；无 --- 时整段按句播报，
    // 超长无标点单句按 ≤500 字切块对齐后端 local-tts.js 600 字单次上限。
    const { source: spokenSource, isFinal } = resolveSpokenSummary(text, streaming);
    const { sentences, nextOffset } = extractSpeakableSentences(spokenSource, offsetRef.current, isFinal);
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
