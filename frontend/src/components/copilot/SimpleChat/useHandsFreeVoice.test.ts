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

  it('UI-808：播报期间过滤短促回声与低能量残余，但正常持续说话（>=200ms）可即时打断停播并转写', async () => {
    vi.useFakeTimers();
    try {
      const mocks = installMockAudio();
      let active = true;
      const stopSpy = vi.fn(() => { active = false; });
      const unreg = registerPlaybackStopper(stopSpy);
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', text: '打断后提问' }),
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

      // 低能量回声残余（0.02 < 0.012*3.0=0.036）与短促爆音（<200ms）均不误打断
      act(() => {
        for (let i = 0; i < 6; i += 1) mocks.pushFrame(0.02, 640);
        mocks.pushFrame(0.2, 640);
        mocks.pushFrame(0.2, 640);
      });
      expect(stopSpy).not.toHaveBeenCalled();
      expect(result.current.speaking).toBe(false);
      expect(active).toBe(true);

      // 正常人声持续 >= 200ms（5 * 40ms）且 >= 0.036 → 即时停播并开始收音
      act(() => {
        for (let i = 0; i < 5; i += 1) mocks.pushFrame(0.08, 640);
      });
      expect(stopSpy).toHaveBeenCalledTimes(1);
      expect(active).toBe(false);
      expect(result.current.speaking).toBe(true);

      // 静音 >= 1000ms（UI-812 默认防截断）后自动收句并转写打断内容
      await act(async () => {
        for (let i = 0; i < 26; i += 1) {
          mocks.pushFrame(0.002, 640); // 26 * 40ms = 1040ms >= 1000ms
        }
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(result.current.speaking).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(onTranscript).toHaveBeenCalledWith('打断后提问');
      unreg();

      act(() => { result.current.stop(); });
      expect(result.current.listening).toBe(false);
      expect(mocks.tracks[0]?.stop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
