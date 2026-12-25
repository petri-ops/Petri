/**
 * useComposerMic — BLOCK-519 阶段二：composer 麦克风输入 hook。
 *
 * Web Audio 采集并编码为 16kHz 单声道 16bit PCM WAV → POST /api/speech/transcribe
 * （复用现有 ASR provider 链，与后端文件魔数校验严格对齐）→ 转写文本经
 * onTranscript 插入输入框。动作语义：只插文本，**不自动发送**。
 * 失败经 error 诚实上报，不插入伪文本。零新依赖。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { encodePcm16Wav } from './wavEncode';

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

interface CaptureSession {
  stream: MediaStream;
  ctx: AudioContext;
  source: MediaStreamAudioSourceNode;
  processor: ScriptProcessorNode;
  silentGain: GainNode;
  chunks: Float32Array[];
  sampleRate: number;
}

function resolveAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function releaseCapture(session: CaptureSession): void {
  try { session.processor.onaudioprocess = null; } catch { /* ignore */ }
  try { session.source.disconnect(); } catch { /* ignore */ }
  try { session.processor.disconnect(); } catch { /* ignore */ }
  try { session.silentGain.disconnect(); } catch { /* ignore */ }
  session.stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
  void session.ctx.close().catch(() => {});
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

  const stop = useCallback(() => {
    const active = sessionRef.current;
    sessionRef.current = null;
    if (!active) return;
    const { chunks, sampleRate } = active;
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
    void uploadWav(blob);
  }, [uploadWav]);

  const start = useCallback(async () => {
    if (disabled || busy || !supported) return;
    const AudioCtx = resolveAudioContextCtor();
    if (!AudioCtx) return;
    setError(null);
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      const chunks: Float32Array[] = [];
      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        const input = event.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      sessionRef.current = {
        stream,
        ctx,
        source,
        processor,
        silentGain,
        chunks,
        sampleRate: ctx.sampleRate || 16000,
      };
      setRecording(true);
    } catch (e) {
      if (stream) stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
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
