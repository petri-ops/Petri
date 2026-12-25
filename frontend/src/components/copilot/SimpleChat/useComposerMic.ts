/**
 * useComposerMic — BLOCK-519 阶段二 + 实时语音第 1 步包 A：composer 麦克风输入 hook。
 *
 * 采集链优先使用同源 AudioWorkletNode（/audio/pcm-capture-processor.js，严守 CSP
 * script-src 'self'，消除 ScriptProcessorNode 弃用警告），并开启系统回声消除/降噪/
 * 自动增益 + 300ms 环形预缓冲（防启动吞首字）+ devicechange 蓝牙切换重连；
 * 仅在环境不支持或 worklet 加载失败时诚实回退 ScriptProcessorNode。
 * 编码为 16kHz 单声道 16bit PCM WAV → POST /api/speech/transcribe → onTranscript
 * 插入输入框（**不自动发送**）。失败经 error 诚实上报，不插入伪文本。零新依赖。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { PcmRingBuffer } from './pcmRingBuffer';
import { stopVoicePlayback } from './voicePlaybackController';
import { encodePcm16Wav } from './wavEncode';

export const VOICE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

const WORKLET_MODULE_URL = '/audio/pcm-capture-processor.js';
const WORKLET_PROCESSOR_NAME = 'petri-pcm-capture';
const WORKLET_FLUSH_TIMEOUT_MS = 50;

export interface UseComposerMicOptions {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

export interface ComposerMicState {
  recording: boolean;
  busy: boolean;
  error: string | null;
  supported: boolean;
  toggle: () => void;
  stop: () => void;
}

interface CaptureGraph {
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  captureNode: AudioWorkletNode | ScriptProcessorNode;
  isWorklet: boolean;
}

interface CaptureSession {
  ctx: AudioContext;
  silentGain: GainNode;
  graph: CaptureGraph;
  chunks: Float32Array[];
  preRoll: PcmRingBuffer;
  committed: boolean;
  sampleRate: number;
  reconnecting: boolean;
  deviceChangeHandler: (() => void) | null;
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
    try { (graph.captureNode as AudioWorkletNode).port.onmessage = null; } catch { /* ignore */ }
  } else {
    try { (graph.captureNode as ScriptProcessorNode).onaudioprocess = null; } catch { /* ignore */ }
  }
  try { graph.source.disconnect(); } catch { /* ignore */ }
  try { graph.captureNode.disconnect(); } catch { /* ignore */ }
  graph.stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
}

function releaseCapture(session: CaptureSession): void {
  if (session.deviceChangeHandler && typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
    try { navigator.mediaDevices.removeEventListener('devicechange', session.deviceChangeHandler); } catch { /* ignore */ }
  }
  session.deviceChangeHandler = null;
  disconnectGraph(session.graph);
  try { session.silentGain.disconnect(); } catch { /* ignore */ }
  session.preRoll.clear();
  void session.ctx.close().catch(() => {});
}

async function flushWorkletIfNeeded(graph: CaptureGraph): Promise<void> {
  if (!graph.isWorklet) return;
  const port = (graph.captureNode as AudioWorkletNode).port;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, WORKLET_FLUSH_TIMEOUT_MS);
    const prev = port.onmessage;
    port.onmessage = (event: MessageEvent) => {
      if (typeof prev === 'function') prev.call(port, event);
      const data = event.data as { type?: string } | undefined;
      if (data?.type === 'flushed') {
        window.clearTimeout(timer);
        resolve();
      }
    };
    try {
      port.postMessage({ type: 'flush' });
    } catch {
      window.clearTimeout(timer);
      resolve();
    }
  });
}

async function buildCaptureGraph(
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
      return { stream, source, captureNode: workletNode, isWorklet: true };
    } catch {
      // 诚实回退：沙箱/旧运行时不支持 worklet 时降级 ScriptProcessorNode，保住点按可用性。
    }
  }

  const processor = ctx.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    const input = event.inputBuffer.getChannelData(0);
    if (input.length > 0) onChunk(new Float32Array(input));
  };
  source.connect(processor);
  processor.connect(silentGain);
  return { stream, source, captureNode: processor, isWorklet: false };
}

export function useComposerMic({ onTranscript, disabled = false }: UseComposerMicOptions): ComposerMicState {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<CaptureSession | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => { onTranscriptRef.current = onTranscript; }, [onTranscript]);

  const supported = typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function'
    && resolveAudioContextCtor() !== null;

  const abortCapture = useCallback(() => {
    const active = sessionRef.current;
    sessionRef.current = null;
    if (active) releaseCapture(active);
  }, []);

  const uploadWav = useCallback(async (blob: Blob) => {
    setBusy(true);
    try {
      const token = getToken();
      const res = await fetch(`${getPlatformApiPrefix()}/speech/transcribe?filename=mic.wav`, {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: blob,
      });
      const data = await res.json().catch(() => ({})) as { status?: string; text?: string; message?: string; error?: string };
      if (!res.ok || !data || data.status !== 'ok' || typeof data.text !== 'string' || data.text.length === 0) {
        setError(data?.message || data?.error || '转写失败（未获得文本）');
        return;
      }
      onTranscriptRef.current(data.text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setRecording(false);
    }
  }, []);

  const finalizeStop = useCallback(async (active: CaptureSession) => {
    await flushWorkletIfNeeded(active.graph);
    const { chunks, preRoll, sampleRate } = active;
    if (preRoll) chunks.push(...preRoll.drain());
    releaseCapture(active);
    if (chunks.length === 0) {
      setRecording(false);
      return;
    }
    const blob = encodePcm16Wav(chunks, sampleRate);
    if (blob.size <= 44) {
      setRecording(false);
      return;
    }
    await uploadWav(blob);
  }, [uploadWav]);

  const stop = useCallback(() => {
    const active = sessionRef.current;
    sessionRef.current = null;
    if (!active) return;
    void finalizeStop(active);
  }, [finalizeStop]);

  const start = useCallback(async () => {
    if (disabled || busy || !supported) return;
    const AudioCtx = resolveAudioContextCtor();
    if (!AudioCtx) return;
    // UI-792 — 开口/点按开始录音即刻切断当前前台语音播报（不影响任何后台任务）。
    stopVoicePlayback();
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
      const chunks: Float32Array[] = [];
      const preRoll = new PcmRingBuffer(sampleRate, 300);

      const session: CaptureSession = {
        ctx,
        silentGain,
        graph: null as unknown as CaptureGraph,
        chunks,
        preRoll,
        committed: false,
        sampleRate,
        reconnecting: false,
        deviceChangeHandler: null,
      };

      const pushChunk = (samples: Float32Array): void => {
        if (session.committed) {
          session.chunks.push(samples);
        } else {
          session.preRoll.push(samples);
        }
      };

      graph = await buildCaptureGraph(ctx, silentGain, pushChunk);
      session.graph = graph;
      session.chunks.push(...session.preRoll.drain());
      session.committed = true;

      if (typeof navigator.mediaDevices?.addEventListener === 'function') {
        const handleDeviceChange = (): void => {
          if (sessionRef.current !== session || session.reconnecting) return;
          const activeTracks = session.graph.stream.getAudioTracks();
          const ended = activeTracks.length === 0 || activeTracks.every((t) => t.readyState === 'ended');
          if (!ended) return;
          session.reconnecting = true;
          void (async () => {
            try {
              const nextGraph = await buildCaptureGraph(session.ctx, session.silentGain, pushChunk);
              if (sessionRef.current !== session) {
                disconnectGraph(nextGraph);
                return;
              }
              disconnectGraph(session.graph);
              session.graph = nextGraph;
            } catch {
              if (sessionRef.current === session) {
                sessionRef.current = null;
                releaseCapture(session);
                setError('音频输入设备已断开，请重试');
                setRecording(false);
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
      setRecording(true);
    } catch (e) {
      disconnectGraph(graph);
      if (silentGain) { try { silentGain.disconnect(); } catch { /* ignore */ } }
      if (ctx) void ctx.close().catch(() => {});
      setError(e instanceof Error ? e.message : '麦克风不可用');
      setRecording(false);
    }
  }, [busy, disabled, supported]);

  const toggle = useCallback(() => {
    if (recording || sessionRef.current) stop();
    else void start();
  }, [recording, start, stop]);

  useEffect(() => () => abortCapture(), [abortCapture]);

  return { recording, busy, error, supported, toggle, stop };
}
