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

  it('抢跑转写返回 skipped 时，speech_end 静默回退完整 handsfree.wav 上传', async () => {
    const mocks = installMockAudio();
    const calls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      calls.push(url);
      if (url.includes('localOnly=1')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ status: 'skipped', reason: 'local_asr_only_skipped' }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', text: '回退完整转写' }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const onTranscript = vi.fn();

    const { result } = renderHook(() => useHandsFreeVoice({ onTranscript }));
    await act(async () => {
      result.current.toggle();
      await Promise.resolve();
    });

    // 开口 120ms（3 * 40ms）
    act(() => {
      for (let i = 0; i < 3; i += 1) mocks.pushFrame(0.08, 640);
    });
    expect(result.current.speaking).toBe(true);

    // 静音 1040ms（26 * 40ms）：触发 early_pause → skipped，再触发 speech_end → handsfree.wav
    await act(async () => {
      for (let i = 0; i < 26; i += 1) mocks.pushFrame(0.002, 640);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(calls.length).toBe(2);
    expect(calls[0]).toContain('localOnly=1');
    expect(calls[1]).toContain('filename=handsfree.wav');
    expect(calls[1]).not.toContain('localOnly=1');
    expect(onTranscript).toHaveBeenCalledWith('回退完整转写');
    expect(result.current.error).toBeNull();
    act(() => { result.current.stop(); });
  });

  it('early_pause 后出现轻声尾词会 abort 抢跑请求，并在 speech_end 上传完整音频', async () => {
    const mocks = installMockAudio();
    let earlySignal: AbortSignal | undefined;
    const calls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.includes('localOnly=1')) {
        earlySignal = init?.signal ?? undefined;
        return new Promise(() => { /* keep pending to verify abort */ });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', text: '完整句子' }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const onTranscript = vi.fn();

    const { result } = renderHook(() => useHandsFreeVoice({ onTranscript }));
    await act(async () => {
      result.current.toggle();
      await Promise.resolve();
    });

    // 开口 120ms
    act(() => {
      for (let i = 0; i < 3; i += 1) mocks.pushFrame(0.08, 640);
    });
    // 静音 320ms（8 * 40ms）→ 触发 early_pause
    act(() => {
      for (let i = 0; i < 8; i += 1) mocks.pushFrame(0.002, 640);
    });
    expect(earlySignal).toBeDefined();
    expect(earlySignal?.aborted).toBe(false);

    // 轻声尾词 0.01（低于语音门限 0.012，高于 afterThreshold 0.0066）→ 触发 early_cancel 并 abort
    act(() => {
      mocks.pushFrame(0.01, 640);
    });
    expect(earlySignal?.aborted).toBe(true);

    // 随后静音 1040ms → 新一次 early_pause（我们忽略其 pending），再 speech_end → 上传完整音频
    // 为了验证完整上传能直接拿到结果，把后续 localOnly 请求返回 skipped。
    fetchMock.mockImplementation((url: string) => {
      calls.push(url);
      if (url.includes('localOnly=1')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ status: 'skipped', reason: 'local_asr_only_skipped' }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', text: '完整句子' }),
      });
    });

    await act(async () => {
      for (let i = 0; i < 26; i += 1) mocks.pushFrame(0.002, 640);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(calls.some((u) => u.includes('filename=handsfree.wav') && !u.includes('localOnly=1'))).toBe(true);
    expect(onTranscript).toHaveBeenCalledWith('完整句子');
    act(() => { result.current.stop(); });
  });
});
