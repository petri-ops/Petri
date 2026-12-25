/**
 * wavEncode — 零依赖 16kHz 单声道 16bit PCM WAV 编码器。
 * 后端 /api/speech/transcribe（SenseVoice / DeepSeek ASR）按魔数仅接受
 * 16bit PCM WAV 或 Ogg Opus；直接导出标准 WAV 可避免 webm 被拒。
 */

export const TARGET_SAMPLE_RATE = 16000;

function concatFloat32(chunks: readonly Float32Array[]): Float32Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function downsampleTo16k(samples: Float32Array, sourceSampleRate: number): Float32Array {
  if (!Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0 || sourceSampleRate === TARGET_SAMPLE_RATE) {
    return samples;
  }
  const ratio = sourceSampleRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);
  if (ratio > 1) {
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < samples.length; i += 1) {
        accum += samples.at(i) ?? 0;
        count += 1;
      }
      result.fill(count > 0 ? accum / count : 0, offsetResult, offsetResult + 1);
      offsetResult += 1;
      offsetBuffer = nextOffsetBuffer;
    }
    return result;
  }
  for (let i = 0; i < newLength; i += 1) {
    const srcIdx = i * ratio;
    const left = Math.floor(srcIdx);
    const right = Math.min(left + 1, samples.length - 1);
    const frac = srcIdx - left;
    const l = samples.at(left) ?? 0;
    const r = samples.at(right) ?? 0;
    result.fill(l * (1 - frac) + r * frac, i, i + 1);
  }
  return result;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodePcm16WavBuffer(chunks: readonly Float32Array[], sourceSampleRate: number): ArrayBuffer {
  const merged = concatFloat32(chunks);
  const pcmSamples = downsampleTo16k(merged, sourceSampleRate);
  const byteLength = pcmSamples.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + byteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // audioFormat = PCM
  view.setUint16(22, 1, true); // numChannels = mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true); // byteRate
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeAscii(view, 36, 'data');
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < pcmSamples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, pcmSamples.at(i) ?? 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

export function encodePcm16Wav(chunks: readonly Float32Array[], sourceSampleRate: number): Blob {
  return new Blob([encodePcm16WavBuffer(chunks, sourceSampleRate)], { type: 'audio/wav' });
}
