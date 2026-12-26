/**
 * pcmStreamPlayer.ts — UI-807：24kHz 16-bit mono PCM 流式播放器（零依赖）。
 *
 * - 当语速 ≈ 1.0× 时经 Web Audio `AudioBufferSourceNode` 逐帧无缝排期播放（首块到达即出声）；
 * - 当用户显式调速（speed ≠ 1.0×）时收集 PCM 并封装标准 RIFF WAV 交给 HTMLAudioElement，
 *   配合 `preservesPitch = true` 变速不跑调（避免 Web Audio playbackRate 花栗鼠音）。
 */

export function encodePcm16MonoToWavBlob(chunks: Uint8Array[], sampleRate: number): Blob {
  let dataLen = 0;
  for (const chunk of chunks) dataLen += chunk.byteLength;
  const alignedLen = dataLen - (dataLen % 2);
  const buffer = new ArrayBuffer(44 + alignedLen);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + alignedLen, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, alignedLen, true);

  const out = new Uint8Array(buffer, 44, alignedLen);
  let cursor = 0;
  for (const chunk of chunks) {
    if (cursor >= alignedLen) break;
    const take = Math.min(chunk.byteLength, alignedLen - cursor);
    out.set(chunk.subarray(0, take), cursor);
    cursor += take;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function readAllPcmChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  isAborted: () => boolean,
): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  while (!isAborted()) {
    const step = await reader.read();
    if (step.done) break;
    if (step.value && step.value.byteLength > 0) chunks.push(step.value);
  }
  return chunks;
}

export async function playPcm16StreamLive(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  sampleRate: number,
  isAborted: () => boolean,
  onRegisterStop: (stopFn: () => void) => void,
): Promise<void> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    // 无 Web Audio 时由调用方回退到 WAV。
    throw new Error('audiocontext_unavailable');
  }
  const ctx = new AudioCtx({ sampleRate });
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  const activeNodes = new Set<AudioBufferSourceNode>();
  let stopped = false;
  let nextTime = ctx.currentTime;
  let carry: number | null = null;
  let lastEndedPromise: Promise<void> = Promise.resolve();

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    try { void reader.cancel(); } catch { /* ignore */ }
    for (const node of activeNodes) {
      try { node.stop(); } catch { /* ignore */ }
      try { node.disconnect(); } catch { /* ignore */ }
    }
    activeNodes.clear();
    try { void ctx.close(); } catch { /* ignore */ }
  };
  onRegisterStop(stop);

  try {
    while (!stopped && !isAborted()) {
      const step = await reader.read();
      if (step.done) break;
      const raw = step.value;
      if (!raw || raw.byteLength === 0) continue;

      let merged: Uint8Array;
      if (carry !== null) {
        merged = new Uint8Array(raw.byteLength + 1);
        merged[0] = carry;
        merged.set(raw, 1);
        carry = null;
      } else {
        merged = raw;
      }
      if (merged.byteLength % 2 === 1) {
        carry = merged[merged.byteLength - 1] ?? null;
        merged = merged.subarray(0, merged.byteLength - 1);
      }
      const sampleCount = merged.byteLength >> 1;
      if (sampleCount === 0) continue;

      const view = new DataView(merged.buffer, merged.byteOffset, merged.byteLength);
      const audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
      const samples = Float32Array.from({ length: sampleCount }, (_, i) => view.getInt16(i * 2, true) / 32768);
      audioBuffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      const startAt = Math.max(nextTime, ctx.currentTime);
      nextTime = startAt + audioBuffer.duration;
      activeNodes.add(source);
      lastEndedPromise = new Promise<void>((resolve) => {
        source.onended = () => {
          activeNodes.delete(source);
          resolve();
        };
      });
      source.start(startAt);
    }
    if (!stopped && !isAborted()) {
      await lastEndedPromise;
    }
  } finally {
    stop();
  }
}
