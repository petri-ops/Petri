import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PcmRingBuffer } from './pcmRingBuffer';
import { useComposerMic, VOICE_AUDIO_CONSTRAINTS } from './useComposerMic';

describe('PcmRingBuffer（300ms 环形预缓冲）', () => {
  it('按时间顺序保留最近 N 个样本并支持回绕与 drain 清空', () => {
    const rb = new PcmRingBuffer(10, 400); // 4 samples
    rb.push(new Float32Array([1, 2, 3]));
    rb.push(new Float32Array([4, 5]));
    expect(Array.from(rb.drain()[0] ?? [])).toEqual([2, 3, 4, 5]);
    expect(rb.drain()).toEqual([]);
  });

  it('单块超容量时只保留末尾最新样本', () => {
    const rb = new PcmRingBuffer(10, 300); // 3 samples
    rb.push(new Float32Array([10, 20, 30, 40, 50]));
    expect(Array.from(rb.drain()[0] ?? [])).toEqual([30, 40, 50]);
  });
});

interface FakeTrack {
  readyState: 'live' | 'ended';
  stop: ReturnType<typeof vi.fn>;
}

function installAudioMocks(options: { workletRejects?: boolean } = {}) {
  const addModule = options.workletRejects
    ? vi.fn().mockRejectedValue(new Error('worklet blocked'))
    : vi.fn().mockResolvedValue(undefined);
  const createScriptProcessor = vi.fn(() => ({
    onaudioprocess: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  const tracks: FakeTrack[] = [{ readyState: 'live', stop: vi.fn() }];
  const deviceListeners = new Map<string, Set<() => void>>();

  const getUserMedia = vi.fn().mockImplementation(() => Promise.resolve({
    getTracks: () => tracks,
    getAudioTracks: () => tracks,
  }));

  const addEventListener = vi.fn((event: string, cb: () => void) => {
    const set = deviceListeners.get(event) ?? new Set<() => void>();
    set.add(cb);
    deviceListeners.set(event, set);
  });
  const removeEventListener = vi.fn((event: string, cb: () => void) => {
    deviceListeners.get(event)?.delete(cb);
  });

  let lastWorkletPort: {
    onmessage: ((ev: MessageEvent) => void) | null;
    postMessage: ReturnType<typeof vi.fn>;
  } | null = null;

  class FakeAudioWorkletNode {
    port: { onmessage: ((ev: MessageEvent) => void) | null; postMessage: ReturnType<typeof vi.fn> };
    connect = vi.fn();
    disconnect = vi.fn();
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: vi.fn((msg: { type?: string }) => {
          if (msg.type === 'flush' && this.port.onmessage) {
            this.port.onmessage({ data: { type: 'flushed' } } as MessageEvent);
          }
        }),
      };
      lastWorkletPort = this.port;
    }
  }

  class FakeAudioContext {
    sampleRate = 16000;
    destination = {};
    audioWorklet = { addModule };
    createGain = () => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() });
    createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    createScriptProcessor = createScriptProcessor;
    close = vi.fn().mockResolvedValue(undefined);
  }

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia, addEventListener, removeEventListener } },
  });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);

  return {
    addModule,
    createScriptProcessor,
    getUserMedia,
    tracks,
    emitDeviceChange: () => { deviceListeners.get('devicechange')?.forEach((cb) => cb()); },
    getLastPort: () => lastWorkletPort,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useComposerMic（包 A：AudioWorklet + 回声消除 + 蓝牙重连）', () => {
  it('开启回声消除/降噪/自动增益，优先走同源 AudioWorkletNode 并上传 WAV', async () => {
    const mocks = installAudioMocks();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', text: '测试语音' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const onTranscript = vi.fn();

    const { result } = renderHook(() => useComposerMic({ onTranscript }));
    await act(async () => {
      result.current.toggle();
      await Promise.resolve();
    });

    expect(mocks.getUserMedia).toHaveBeenCalledWith({ audio: VOICE_AUDIO_CONSTRAINTS });
    expect(mocks.addModule).toHaveBeenCalledWith('/audio/pcm-capture-processor.js');
    expect(mocks.createScriptProcessor).not.toHaveBeenCalled();
    expect(result.current.recording).toBe(true);

    act(() => {
      mocks.getLastPort()?.onmessage?.({
        data: { type: 'chunk', samples: new Float32Array(1600).fill(0.1) },
      } as MessageEvent);
    });

    await act(async () => {
      result.current.stop();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onTranscript).toHaveBeenCalledWith('测试语音');
    expect(result.current.recording).toBe(false);
  });

  it('AudioWorklet 加载失败时诚实回退 ScriptProcessorNode', async () => {
    const mocks = installAudioMocks({ workletRejects: true });
    const { result } = renderHook(() => useComposerMic({ onTranscript: vi.fn() }));
    await act(async () => {
      result.current.toggle();
      await Promise.resolve();
    });
    expect(mocks.createScriptProcessor).toHaveBeenCalledTimes(1);
    expect(result.current.recording).toBe(true);
    act(() => { result.current.stop(); });
  });

  it('蓝牙/麦克风设备断开且重连失败时诚实报错并退出录音态', async () => {
    const mocks = installAudioMocks();
    const { result } = renderHook(() => useComposerMic({ onTranscript: vi.fn() }));
    await act(async () => {
      result.current.toggle();
      await Promise.resolve();
    });
    expect(result.current.recording).toBe(true);

    mocks.tracks[0].readyState = 'ended';
    mocks.getUserMedia.mockRejectedValueOnce(new Error('device gone'));
    await act(async () => {
      mocks.emitDeviceChange();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.recording).toBe(false);
    expect(result.current.error).toContain('音频输入设备已断开');
  });
});
