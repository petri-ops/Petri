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

  it('播报期间及 350ms 冷却期内硬屏蔽收音防回声自转写，冷却后正常听写', async () => {
    vi.useFakeTimers();
    try {
      const mocks = installMockAudio();
      const stopSpy = vi.fn();
      const unreg = registerPlaybackStopper(stopSpy);
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', text: '真人说话' }),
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

      // 播报期间即使大声外放也硬屏蔽，不触发停播、不录音、不转写
      act(() => {
        mocks.pushFrame(0.2, 640);
        mocks.pushFrame(0.2, 640);
        mocks.pushFrame(0.2, 640);
      });
      expect(stopSpy).not.toHaveBeenCalled();
      expect(result.current.speaking).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();

      // 播报结束，立即进 350ms 尾音冷却期
      act(() => { unreg(); });
      act(() => {
        mocks.pushFrame(0.2, 640); // 记录冷却起点
        vi.advanceTimersByTime(100);
        mocks.pushFrame(0.2, 640); // 冷却期内仍屏蔽
        mocks.pushFrame(0.2, 640);
      });
      expect(result.current.speaking).toBe(false);

      // 冷却期结束，真人说话 >= 80ms 触发 speaking，再静音 >= 750ms 触发转写（UI-807）
      act(() => {
        vi.advanceTimersByTime(300);
        mocks.pushFrame(0.08, 640); // 40ms
        mocks.pushFrame(0.08, 640); // 80ms -> speech_start
      });
      expect(result.current.speaking).toBe(true);

      await act(async () => {
        for (let i = 0; i < 20; i += 1) {
          mocks.pushFrame(0.002, 640); // 20 * 40ms = 800ms >= 750ms
        }
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(result.current.speaking).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(onTranscript).toHaveBeenCalledWith('真人说话');

      act(() => { result.current.stop(); });
      expect(result.current.listening).toBe(false);
      expect(mocks.tracks[0]?.stop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
