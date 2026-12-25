/**
 * PcmRingBuffer — 固定时长单声道 PCM 环形预缓冲（默认 300ms）。
 * 用于采集启动/后续 VAD 开口确认前保留首字音频，避免吞字；零依赖、零下标计算访问。
 */
export class PcmRingBuffer {
  private readonly buf: Float32Array;
  private writePos = 0;
  private filled = 0;

  constructor(sampleRate: number, preRollMs = 300) {
    const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 16000;
    const safeMs = Number.isFinite(preRollMs) && preRollMs > 0 ? preRollMs : 300;
    const cap = Math.max(1, Math.round((safeRate * safeMs) / 1000));
    this.buf = new Float32Array(cap);
  }

  get capacity(): number {
    return this.buf.length;
  }

  push(chunk: Float32Array): void {
    if (chunk.length === 0) return;
    const cap = this.buf.length;
    if (chunk.length >= cap) {
      this.buf.set(chunk.subarray(chunk.length - cap), 0);
      this.writePos = 0;
      this.filled = cap;
      return;
    }
    const firstPart = Math.min(chunk.length, cap - this.writePos);
    this.buf.set(chunk.subarray(0, firstPart), this.writePos);
    const secondPart = chunk.length - firstPart;
    if (secondPart > 0) {
      this.buf.set(chunk.subarray(firstPart), 0);
    }
    this.writePos = (this.writePos + chunk.length) % cap;
    this.filled = Math.min(cap, this.filled + chunk.length);
  }

  drain(): Float32Array[] {
    if (this.filled === 0) return [];
    const cap = this.buf.length;
    const out = new Float32Array(this.filled);
    const start = (this.writePos - this.filled + cap) % cap;
    const firstLen = Math.min(this.filled, cap - start);
    out.set(this.buf.subarray(start, start + firstLen), 0);
    if (firstLen < this.filled) {
      out.set(this.buf.subarray(0, this.filled - firstLen), firstLen);
    }
    this.writePos = 0;
    this.filled = 0;
    return [out];
  }

  clear(): void {
    this.writePos = 0;
    this.filled = 0;
  }
}
