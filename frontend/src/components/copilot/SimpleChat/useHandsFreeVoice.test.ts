import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerPlaybackStopper } from './voicePlaybackController';
import { VOICE_AUDIO_CONSTRAINTS } from './useComposerMic';
import { useHandsFreeVoice } from './useHandsFreeVoice';

function installMockAudio() {
  const tracks = [{ readyState: 'live' as 'live' | 'ended', stop: vi.fn() }];
  const getUserMedia = vi.fn().mockResolvedValue({
    getTracks: () => tracks,
    getAudioTracks: () => tracks,
  });
  const addModule = vi.fn().mockResolvedValue(undefined);
  let workletPort: { onmessage: ((ev: MessageEvent) => void) | null } | null = null;

  class FakeAudioWorkletNode {
    port: { onmessage: ((ev: MessageEvent) => void) | null } = { onmessage: null };
    connect = vi.fn();
    disconnect = vi.fn();
    constructor() {
      workletPort = this.port;
    }
  }
  const resume = vi.fn().mockResolvedValue(undefined);
  class FakeAudioContext {
    state: 'suspended' | 'running' = 'suspended';
    sampleRate = 16000;
    destination = {};
    audioWorklet = { addModule };
    createGain = () => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() });
    createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    createScriptProcessor = vi.fn();
    resume = resume;
    close = vi.fn().mockResolvedValue(undefined);
  }

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    },
  });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);

  return {
    tracks,
    resume,
    getUserMedia,
    pushFrame: (amp: number, samples = 640) => {
      workletPort?.onmessage?.({
        data: { type: 'chunk', samples: new Float32Array(samples).fill(amp) },
      } as MessageEvent);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useHandsFreeVoice（包 D：免按键监听 + 开口停播 + 自动转写）', () => {
  it('默认关闭且不请求麦克风权限', () => {
    const mocks = installMockAudio();
    const { result } = renderHook(() => useHandsFreeVoice({ onTranscript: vi.fn() }));
    expect(result.current.listening).toBe(false);
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it('开启后检测到开口立即停播，静音收尾后自动转写插入输入框（不自动发送）', async () => {
    const mocks = installMockAudio();
    const stopSpy = vi.fn();
    const unreg = registerPlaybackStopper(stopSpy);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', text: '免按键你好' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const onTranscript = vi.fn();

    const { result } = renderHook(() => useHandsFreeVoice({ onTranscript }));
    await act(async () => {
      result.current.toggle();
      await Promise.resolve();
    });
    expect(mocks.resume).toHaveBeenCalledTimes(1);
    expect(mocks.getUserMedia).toHaveBeenCalledWith({ audio: VOICE_AUDIO_CONSTRAINTS });
    expect(result.current.listening).toBe(true);

    // 2 帧安静入 preRoll
    act(() => {
      mocks.pushFrame(0.002, 640); // 40ms
      mocks.pushFrame(0.002, 640); // 40ms
    });
    expect(stopSpy).not.toHaveBeenCalled();

    // 播放期间阈值抬高（0.015 * 2.2 = 0.033），用 0.08 持续 80ms 触发开口停播
    act(() => {
      mocks.pushFrame(0.08, 640); // 40ms
      mocks.pushFrame(0.08, 640); // 80ms -> speech_start
    });
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(result.current.speaking).toBe(true);

    // 持续静音 640ms (>= 600ms) -> speech_end 触发转写
    await act(async () => {
      for (let i = 0; i < 16; i += 1) {
        mocks.pushFrame(0.002, 640);
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.speaking).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onTranscript).toHaveBeenCalledWith('免按键你好');

    act(() => { result.current.stop(); });
    expect(result.current.listening).toBe(false);
    expect(mocks.tracks[0]?.stop).toHaveBeenCalled();
    unreg();
  });
});
