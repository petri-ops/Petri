import { describe, expect, it } from 'vitest';
import { downsampleTo16k, encodePcm16WavBuffer, TARGET_SAMPLE_RATE } from './wavEncode';

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

describe('wavEncode（16kHz 单声道 16bit PCM WAV）', () => {
  it('编码合法 RIFF/WAVE 头与 16kHz/mono/16bit 参数（对齐后端 ASR 魔数校验）', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 2, -2]);
    const buf = encodePcm16WavBuffer([samples], TARGET_SAMPLE_RATE);
    const view = new DataView(buf);
    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(readAscii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(readAscii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(buf.byteLength).toBe(44 + samples.length * 2);
    // 越界采样被钳制到 [-1, 1]
    expect(view.getInt16(44 + 6, true)).toBe(0x7fff);
    expect(view.getInt16(44 + 8, true)).toBe(-0x8000);
  });

  it('48kHz 下采样到 16kHz（长度按 3:1 收敛）', () => {
    const input = new Float32Array(4800);
    input.fill(0.25);
    const out = downsampleTo16k(input, 48000);
    expect(out.length).toBe(1600);
    expect(out[0]).toBeCloseTo(0.25, 5);
  });
});
