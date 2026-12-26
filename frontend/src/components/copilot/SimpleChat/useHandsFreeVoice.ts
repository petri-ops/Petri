/**
 * useHandsFreeVoice — 实时语音第 1 步包 D：免按键监听模式 hook。
 *
 * 串联包 A（AudioWorklet + 回声消除 + 300ms 预缓冲 + devicechange 蓝牙重连）、
 * 包 B（LocalVadGate + stopVoicePlayback 开口即停播）与包 C（常驻 SenseVoice worker）。
 * 默认关闭；仅在用户显式点击开关后开启麦克风监听；转写结果经 onTranscript 插入输入框，
 * **不自动发送**（加入上下文 ≠ 立即执行），停播绝不误杀任何后台任务。零新依赖。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { LocalVadGate } from './localVadGate';
import { PcmRingBuffer } from './pcmRingBuffer';
import { VOICE_AUDIO_CONSTRAINTS } from './useComposerMic';
import { isVoicePlaybackActive, stopVoicePlayback } from './voicePlaybackController';
import { encodePcm16Wav } from './wavEncode';

const WORKLET_MODULE_URL = '/audio/pcm-capture-processor.js';
const WORKLET_PROCESSOR_NAME = 'petri-pcm-capture';
/** 播报自然结束后额外丢弃 180ms 尾音回声；播报期间改由 AEC + 高阈值持续 200ms 支持正常开口打断（UI-808）。 */
const PLAYBACK_COOLDOWN_MS = 180;
/** 播报期间人声打断确认时长（ms）：过滤扬声器瞬态回声，正常说一句话约 200ms 即刻停播。 */
const BARGE_IN_CONFIRM_MS = 200;
/** UI-812：自然说话默认停顿 1.0s 收句（可在浮窗快捷设置 0.75s / 1.0s / 1.4s 实时调整）。 */
const HANDSFREE_END_SILENCE_MS = 1000;
const HANDSFREE_MIN_THRESHOLD = 0.012;
/** Freefall-style local speculative early ASR pause threshold (ms). */
const EARLY_PAUSE_MS = 300;

export interface UseHandsFreeVoiceOptions {
  onTranscript: (text: string) => void;
  disabled?: boolean;
  endSilenceMs?: number;
}

export interface HandsFreeVoiceState {
  listening: boolean;
  speaking: boolean;
  busy: boolean;
  error: string | null;
  supported: boolean;
  toggle: () => void;
  stop: () => void;
}

interface CaptureGraph {
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  node: AudioWorkletNode | ScriptProcessorNode;
  isWorklet: boolean;
}

interface EarlySpeculation {
  controller: AbortController;
  promise: Promise<string | null>;
  valid: boolean;
}

interface HandsFreeSession {
  ctx: AudioContext;
  silentGain: GainNode;
  graph: CaptureGraph;
  sampleRate: number;
  vad: LocalVadGate;
  preRoll: PcmRingBuffer;
  utterance: Float32Array[];
  uploadQueue: Promise<void>;
  wasPlaybackActive: boolean;
  cooldownUntilMs: number;
  reconnecting: boolean;
  deviceChangeHandler: (() => void) | null;
  earlySpeculation: EarlySpeculation | null;
}

function cancelEarlySpeculation(session: HandsFreeSession): void {
  const spec = session.earlySpeculation;
  if (!spec) return;
  spec.valid = false;
  session.earlySpeculation = null;
  try { spec.controller.abort(); } catch { /* ignore */ }
}

async function transcribeEarlyLocal(
  chunks: Float32Array[],
  sampleRate: number,
  signal: AbortSignal,
): Promise<string | null> {
  const blob = encodePcm16Wav(chunks, sampleRate);
  if (blob.size <= 44) return null;
  try {
    const token = getToken();
    const res = await fetch(`${getPlatformApiPrefix()}/speech/transcribe?filename=handsfree-early.wav&localOnly=1`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: blob,
      signal,
    });
    const data = await res.json().catch(() => ({})) as { status?: string; text?: string };
    if (res.ok && data?.status === 'ok' && typeof data.text === 'string' && data.text.trim().length > 0) {
      return data.text.trim();
    }
    return null;
  } catch {
    return null;
  }
}

function resolveAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function disconnectGraph(graph: CaptureGraph | null): void {
  if (!graph) return;
  if (graph.isWorklet) {
    try { (graph.node as AudioWorkletNode).port.onmessage = null; } catch { /* ignore */ }
  } else {
    try { (graph.node as ScriptProcessorNode).onaudioprocess = null; } catch { /* ignore */ }
  }
  try { graph.source.disconnect(); } catch { /* ignore */ }
  try { graph.node.disconnect(); } catch { /* ignore */ }
  graph.stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
}

function releaseSession(session: HandsFreeSession): void {
  cancelEarlySpeculation(session);
  if (session.deviceChangeHandler && typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
    try { navigator.mediaDevices.removeEventListener('devicechange', session.deviceChangeHandler); } catch { /* ignore */ }
  }
  session.deviceChangeHandler = null;
  disconnectGraph(session.graph);
  try { session.silentGain.disconnect(); } catch { /* ignore */ }
  session.preRoll.clear();
  session.utterance.length = 0;
  session.vad.reset();
  void session.ctx.close().catch(() => {});
}

async function buildGraph(
  ctx: AudioContext,
  silentGain: GainNode,
  onChunk: (samples: Float32Array) => void,
): Promise<CaptureGraph> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE_AUDIO_CONSTRAINTS });
  const source = ctx.createMediaStreamSource(stream);
  const canTryWorklet = typeof AudioWorkletNode === 'function'
    && Boolean(ctx.audioWorklet && typeof ctx.audioWorklet.addModule === 'function');

  if (canTryWorklet) {
    try {
      await ctx.audioWorklet.addModule(WORKLET_MODULE_URL);
      const workletNode = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME);
      workletNode.port.onmessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; samples?: Float32Array } | undefined;
        if (data?.type === 'chunk' && data.samples instanceof Float32Array && data.samples.length > 0) {
          onChunk(data.samples);
        }
      };
      source.connect(workletNode);
      workletNode.connect(silentGain);
      return { stream, source, node: workletNode, isWorklet: true };
    } catch {
      // 诚实回退 ScriptProcessorNode，保证受限沙箱也可使用。
    }
  }

  const processor = ctx.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    const input = event.inputBuffer.getChannelData(0);
    if (input.length > 0) onChunk(new Float32Array(input));
  };
  source.connect(processor);
  processor.connect(silentGain);
  return { stream, source, node: processor, isWorklet: false };
}

export function useHandsFreeVoice({
  onTranscript,
  disabled = false,
  endSilenceMs = HANDSFREE_END_SILENCE_MS,
}: UseHandsFreeVoiceOptions): HandsFreeVoiceState {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<HandsFreeSession | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const endSilenceMsRef = useRef(endSilenceMs);
  const inFlightRef = useRef(0);
  useEffect(() => { onTranscriptRef.current = onTranscript; }, [onTranscript]);
  useEffect(() => {
    endSilenceMsRef.current = endSilenceMs;
    sessionRef.current?.vad.setEndSilenceMs(endSilenceMs);
  }, [endSilenceMs]);

  const supported = typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function'
    && resolveAudioContextCtor() !== null;

  const stop = useCallback(() => {
    const active = sessionRef.current;
    sessionRef.current = null;
    if (active) releaseSession(active);
    setListening(false);
    setSpeaking(false);
  }, []);

  const uploadUtterance = useCallback(async (chunks: Float32Array[], sampleRate: number) => {
    const blob = encodePcm16Wav(chunks, sampleRate);
    if (blob.size <= 44) return;
    inFlightRef.current += 1;
    setBusy(true);
    try {
      const token = getToken();
      const res = await fetch(`${getPlatformApiPrefix()}/speech/transcribe?filename=handsfree.wav`, {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: blob,
      });
      const data = await res.json().catch(() => ({})) as { status?: string; text?: string; message?: string; error?: string };
      if (!res.ok || !data || data.status !== 'ok') {
        setError(data?.message || data?.error || '转写失败');
        return;
      }
      if (typeof data.text === 'string' && data.text.trim().length > 0) {
        onTranscriptRef.current(data.text);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlightRef.current = Math.max(0, inFlightRef.current - 1);
      setBusy(inFlightRef.current > 0);
    }
  }, []);

  const start = useCallback(async () => {
    if (disabled || !supported || sessionRef.current) return;
    const AudioCtx = resolveAudioContextCtor();
    if (!AudioCtx) return;
    setError(null);
    let ctx: AudioContext | null = null;
    let silentGain: GainNode | null = null;
    let graph: CaptureGraph | null = null;
    try {
      ctx = new AudioCtx();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        await ctx.resume().catch(() => {});
      }
      silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      silentGain.connect(ctx.destination);
      const sampleRate = ctx.sampleRate || 16000;
      const session: HandsFreeSession = {
        ctx,
        silentGain,
        graph: null as unknown as CaptureGraph,
        sampleRate,
        vad: new LocalVadGate({
          minThreshold: HANDSFREE_MIN_THRESHOLD,
          noiseMultiplier: 2.6,
          playbackMultiplier: 3.0,
          playbackStartConfirmMs: BARGE_IN_CONFIRM_MS,
          endSilenceMs: endSilenceMsRef.current,
          earlyPauseMs: EARLY_PAUSE_MS,
        }),
        preRoll: new PcmRingBuffer(sampleRate, 300),
        utterance: [],
        uploadQueue: Promise.resolve(),
        wasPlaybackActive: false,
        cooldownUntilMs: 0,
        reconnecting: false,
        deviceChangeHandler: null,
        earlySpeculation: null,
      };

      const onChunk = (samples: Float32Array): void => {
        if (sessionRef.current !== session) return;
        const now = Date.now();
        const playbackActive = isVoicePlaybackActive();
        // UI-808：播报期间不再硬屏蔽全帧（否则正常说话无法打断）；
        // 依靠系统 AEC + 3.0× 抬高阈值 + 200ms 持续确认，滤掉回声的同时支持任意自然话语即时停播。
        if (!playbackActive && session.wasPlaybackActive) {
          cancelEarlySpeculation(session);
          session.wasPlaybackActive = false;
          session.cooldownUntilMs = now + PLAYBACK_COOLDOWN_MS;
          session.vad.reset();
          session.preRoll.clear();
          session.utterance.length = 0;
          return;
        }
        if (playbackActive) {
          session.wasPlaybackActive = true;
        } else if (now < session.cooldownUntilMs) {
          return;
        }

        const durationMs = (samples.length / session.sampleRate) * 1000;
        const step = session.vad.processFrame(samples, durationMs, playbackActive);
        const started = step.events.includes('speech_start');
        const ended = step.events.includes('speech_end');
        const earlyPaused = step.events.includes('early_pause');
        const earlyCancelled = step.events.includes('early_cancel');

        if (earlyCancelled) {
          cancelEarlySpeculation(session);
        }
        if (started) {
          cancelEarlySpeculation(session);
          if (playbackActive) {
            session.wasPlaybackActive = false;
            session.cooldownUntilMs = 0;
          }
          stopVoicePlayback();
          session.utterance.push(...session.preRoll.drain());
          setSpeaking(true);
        }
        if (started || step.speaking || ended) {
          session.utterance.push(samples);
        } else {
          session.preRoll.push(samples);
        }
        if (earlyPaused && !ended) {
          cancelEarlySpeculation(session);
          const controller = new AbortController();
          const snapshot = session.utterance.slice();
          session.earlySpeculation = {
            controller,
            valid: true,
            promise: transcribeEarlyLocal(snapshot, session.sampleRate, controller.signal),
          };
        }
        if (ended) {
          const spec = session.earlySpeculation;
          session.earlySpeculation = null;
          const captured = session.utterance.splice(0);
          setSpeaking(false);
          session.uploadQueue = session.uploadQueue
            .then(async () => {
              if (spec && spec.valid) {
                const earlyText = await spec.promise;
                if (earlyText) {
                  onTranscriptRef.current(earlyText);
                  return;
                }
              }
              await uploadUtterance(captured, session.sampleRate);
            })
            .catch(() => {});
        }
      };

      graph = await buildGraph(ctx, silentGain, onChunk);
      session.graph = graph;

      if (typeof navigator.mediaDevices?.addEventListener === 'function') {
        const handleDeviceChange = (): void => {
          if (sessionRef.current !== session || session.reconnecting) return;
          const tracks = session.graph.stream.getAudioTracks();
          const ended = tracks.length === 0 || tracks.every((t) => t.readyState === 'ended');
          if (!ended) return;
          session.reconnecting = true;
          void (async () => {
            try {
              const nextGraph = await buildGraph(session.ctx, session.silentGain, onChunk);
              if (sessionRef.current !== session) {
                disconnectGraph(nextGraph);
                return;
              }
              disconnectGraph(session.graph);
              session.graph = nextGraph;
            } catch {
              if (sessionRef.current === session) {
                sessionRef.current = null;
                releaseSession(session);
                setListening(false);
                setSpeaking(false);
                setError('音频输入设备已断开，已关闭免按键监听');
              }
            } finally {
              session.reconnecting = false;
            }
          })();
        };
        session.deviceChangeHandler = handleDeviceChange;
        navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      }

      sessionRef.current = session;
      setListening(true);
    } catch (e) {
      disconnectGraph(graph);
      if (silentGain) { try { silentGain.disconnect(); } catch { /* ignore */ } }
      if (ctx) void ctx.close().catch(() => {});
      setError(e instanceof Error ? e.message : '无法开启免按键语音');
      setListening(false);
      setSpeaking(false);
    }
  }, [disabled, supported, uploadUtterance]);

  const toggle = useCallback(() => {
    if (listening || sessionRef.current) stop();
    else void start();
  }, [listening, start, stop]);

  useEffect(() => () => stop(), [stop]);

  return { listening, speaking, busy, error, supported, toggle, stop };
}
