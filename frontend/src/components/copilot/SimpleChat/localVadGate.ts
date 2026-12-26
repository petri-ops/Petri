/**
 * localVadGate.ts — 实时语音第 1 步包 B：本地自适应能量门限语音检测（零依赖）。
 *
 * 仅做本地帧级状态机（SPEECH_START / SPEECH_END），不依赖网络或额外权重文件；
 * 后续可按需替换为 sherpa-onnx Silero VAD 实现同一事件契约。
 *
 * 边界保障：
 *  - 底噪基线仅在非说话帧慢跟踪，防止说话声或短暂噪音拉偏门限；
 *  - 播放期间（playbackActive=true）自动抬高触发阈值，降低外放回声自激；
 *  - 连续 active >= startConfirmMs 才触发 speech_start（默认 80ms 防误触）；
 *  - 连续静音 >= endSilenceMs 触发 speech_end（默认 600ms）；
 *  - 单句超过 maxUtteranceMs 强制截断（默认 30s），防麦卡死一直录。
 */

type VadEvent = 'speech_start' | 'speech_end';

export interface LocalVadConfig {
  /** 最低绝对触发能量（避免极静环境下底噪波动误触）。 */
  minThreshold?: number;
  /** 触发阈值相对底噪基线的倍率。 */
  noiseMultiplier?: number;
  /** 外放播报期间额外倍率（防回声自激）。 */
  playbackMultiplier?: number;
  /** 连续高于阈值多久确认开口（ms）。 */
  startConfirmMs?: number;
  /** 外放播报期间确认打断所需时长（ms），默认同 startConfirmMs。 */
  playbackStartConfirmMs?: number;
  /** 连续低于阈值多久确认说完（ms）。 */
  endSilenceMs?: number;
  /** 单句最大时长（ms），超限强制截断。 */
  maxUtteranceMs?: number;
  /** 初始底噪估计（RMS）。 */
  initialNoiseFloor?: number;
}

export interface VadStepResult {
  events: VadEvent[];
  rms: number;
  threshold: number;
  noiseFloor: number;
  speaking: boolean;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples.at(i) ?? 0;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

export class LocalVadGate {
  private readonly minThreshold: number;
  private readonly noiseMultiplier: number;
  private readonly playbackMultiplier: number;
  private readonly startConfirmMs: number;
  private readonly playbackStartConfirmMs: number;
  private endSilenceMs: number;
  private readonly maxUtteranceMs: number;

  private noiseFloor: number;
  private speaking = false;
  private activeMs = 0;
  private silenceMs = 0;
  private utteranceMs = 0;

  constructor(config: LocalVadConfig = {}) {
    this.minThreshold = config.minThreshold ?? 0.015;
    this.noiseMultiplier = config.noiseMultiplier ?? 3.0;
    this.playbackMultiplier = config.playbackMultiplier ?? 2.2;
    this.startConfirmMs = config.startConfirmMs ?? 80;
    this.playbackStartConfirmMs = config.playbackStartConfirmMs ?? this.startConfirmMs;
    this.endSilenceMs = config.endSilenceMs ?? 600;
    this.maxUtteranceMs = config.maxUtteranceMs ?? 30_000;
    this.noiseFloor = Math.max(0.0005, config.initialNoiseFloor ?? 0.003);
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  processFrame(samples: Float32Array, frameDurationMs: number, playbackActive = false): VadStepResult {
    const dt = Number.isFinite(frameDurationMs) && frameDurationMs > 0 ? frameDurationMs : 20;
    const rms = computeRms(samples);
    const baseThreshold = Math.max(this.minThreshold, this.noiseFloor * this.noiseMultiplier);
    const threshold = playbackActive ? baseThreshold * this.playbackMultiplier : baseThreshold;
    const voiced = rms >= threshold;
    const events: VadEvent[] = [];

    if (!this.speaking) {
      if (voiced) {
        this.activeMs += dt;
        this.silenceMs = 0;
        const confirmMs = playbackActive ? this.playbackStartConfirmMs : this.startConfirmMs;
        if (this.activeMs >= confirmMs) {
          this.speaking = true;
          this.utteranceMs = this.activeMs;
          this.activeMs = 0;
          events.push('speech_start');
        }
      } else {
        this.activeMs = 0;
        // 仅在安静非播报帧慢跟踪底噪（避免把外放回声算进环境底噪）。
        if (!playbackActive) {
          this.noiseFloor = this.noiseFloor * 0.95 + Math.max(0.0005, rms) * 0.05;
        }
      }
    } else {
      this.utteranceMs += dt;
      if (voiced) {
        this.silenceMs = 0;
      } else {
        this.silenceMs += dt;
      }
      if (this.silenceMs >= this.endSilenceMs || this.utteranceMs >= this.maxUtteranceMs) {
        this.speaking = false;
        this.activeMs = 0;
        this.silenceMs = 0;
        this.utteranceMs = 0;
        events.push('speech_end');
      }
    }

    return {
      events,
      rms,
      threshold,
      noiseFloor: this.noiseFloor,
      speaking: this.speaking,
    };
  }

  reset(): void {
    this.speaking = false;
    this.activeMs = 0;
    this.silenceMs = 0;
    this.utteranceMs = 0;
  }

  /** UI-812：允许在监听不断麦的情况下实时调整收句停顿窗口（600–2000ms）。 */
  setEndSilenceMs(ms: number): void {
    if (!Number.isFinite(ms)) return;
    this.endSilenceMs = Math.min(2000, Math.max(600, ms));
  }
}
