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

type VadEvent = 'speech_start' | 'speech_end' | 'early_pause' | 'early_cancel';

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
  /** 稳态背景底噪持续多久强制收句并抬升底噪基线（ms，0 表示关闭）。 */
  noiseEscapeMs?: number;
  /** 稳态噪音相对当前句峰值 RMS 的上限比例（默认 0.32，约 -10 dB）。 */
  noiseEscapeRatio?: number;
  /** 稳态噪音波动范围上限（hi / lo，默认 2.0，约 6 dB）。 */
  noiseSteadySpread?: number;
  /** 说话停顿多久触发抢跑转写事件 early_pause（ms，默认 0 表示关闭）。 */
  earlyPauseMs?: number;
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
  private readonly noiseEscapeMs: number;
  private readonly noiseEscapeRatio: number;
  private readonly noiseSteadySpread: number;
  private readonly earlyPauseMs: number;

  private noiseFloor: number;
  private speaking = false;
  private activeMs = 0;
  private silenceMs = 0;
  private utteranceMs = 0;
  private peakRms = 0;
  private steadyMs = 0;
  private steadyLo = 0;
  private steadyHi = 0;
  private earlyFired = false;
  private snapNoiseFloor = 0;

  constructor(config: LocalVadConfig = {}) {
    this.minThreshold = config.minThreshold ?? 0.015;
    this.noiseMultiplier = config.noiseMultiplier ?? 3.0;
    this.playbackMultiplier = config.playbackMultiplier ?? 2.2;
    this.startConfirmMs = config.startConfirmMs ?? 80;
    this.playbackStartConfirmMs = config.playbackStartConfirmMs ?? this.startConfirmMs;
    this.endSilenceMs = config.endSilenceMs ?? 600;
    this.maxUtteranceMs = config.maxUtteranceMs ?? 30_000;
    this.noiseEscapeMs = config.noiseEscapeMs ?? 750;
    this.noiseEscapeRatio = config.noiseEscapeRatio ?? 0.32;
    this.noiseSteadySpread = config.noiseSteadySpread ?? 2.0;
    this.earlyPauseMs = config.earlyPauseMs ?? 0;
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
          this.peakRms = rms;
          this.steadyMs = 0;
          this.steadyLo = 0;
          this.steadyHi = 0;
          this.earlyFired = false;
          this.snapNoiseFloor = 0;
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
      let noiseEscaped = false;
      if (voiced) {
        this.silenceMs = 0;
        this.peakRms = Math.max(this.peakRms, rms);
        if (rms > this.peakRms * this.noiseEscapeRatio) {
          this.steadyMs = 0;
        } else {
          const lo = this.steadyMs > 0 ? Math.min(this.steadyLo, rms) : rms;
          const hi = this.steadyMs > 0 ? Math.max(this.steadyHi, rms) : rms;
          if (this.steadyMs > 0 && lo > 0 && hi / lo <= this.noiseSteadySpread) {
            this.steadyLo = lo;
            this.steadyHi = hi;
            this.steadyMs += dt;
          } else {
            this.steadyLo = rms;
            this.steadyHi = rms;
            this.steadyMs = dt;
          }
          noiseEscaped = this.noiseEscapeMs > 0 && this.steadyMs >= this.noiseEscapeMs;
          if (noiseEscaped) {
            this.noiseFloor = Math.max(this.noiseFloor, this.steadyHi);
          }
        }
      } else {
        this.silenceMs += dt;
      }

      const willEnd = this.silenceMs >= this.endSilenceMs || noiseEscaped || this.utteranceMs >= this.maxUtteranceMs;
      if (this.earlyPauseMs > 0 && this.earlyPauseMs < this.endSilenceMs) {
        if (this.earlyFired) {
          const afterThreshold = Math.max(this.minThreshold * 0.55, this.snapNoiseFloor * 1.8);
          if (rms >= afterThreshold) {
            this.earlyFired = false;
            events.push('early_cancel');
          }
        } else if (!willEnd && !voiced && this.silenceMs >= this.earlyPauseMs && this.silenceMs < this.endSilenceMs) {
          this.earlyFired = true;
          this.snapNoiseFloor = this.noiseFloor;
          events.push('early_pause');
        }
      }

      if (willEnd) {
        this.reset();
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
    this.peakRms = 0;
    this.steadyMs = 0;
    this.steadyLo = 0;
    this.steadyHi = 0;
    this.earlyFired = false;
    this.snapNoiseFloor = 0;
  }

  /** UI-812：允许在监听不断麦的情况下实时调整收句停顿窗口（600–2000ms）。 */
  setEndSilenceMs(ms: number): void {
    if (!Number.isFinite(ms)) return;
    this.endSilenceMs = Math.min(2000, Math.max(600, ms));
  }
}
