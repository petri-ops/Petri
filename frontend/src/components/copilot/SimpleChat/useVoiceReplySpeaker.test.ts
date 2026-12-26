import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isVoicePlaybackActive, stopVoicePlayback } from './voicePlaybackController';
import { resolveSpokenBubbleText, useVoiceReplySpeaker } from './useVoiceReplySpeaker';

afterEach(() => {
  stopVoicePlayback();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useVoiceReplySpeaker（第 2A 步：按句朗读与开口停播）', () => {
  it('未开启免按键模式时保持静音，不请求 speak-local', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderHook(() => useVoiceReplySpeaker({
      enabled: false,
      runKey: 'c1:u1',
      text: '你好，我在听。',
      streaming: true,
    }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isVoicePlaybackActive()).toBe(false);
  });

  it('开启后遇到完整句立即请求朗读并注册停播钩子，stopVoicePlayback 可立刻切断', async () => {
    const pause = vi.fn();
    const audioInstances: Array<{ onended: (() => void) | null }> = [];
    class FakeAudio {
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        audioInstances.push(this);
      }
      play = vi.fn().mockResolvedValue(undefined);
      pause = pause;
    }

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-tts'),
      revokeObjectURL: vi.fn(),
    });

    const { rerender } = renderHook(
      ({ text, streaming }) => useVoiceReplySpeaker({
        enabled: true,
        runKey: 'c1:u2',
        text,
        streaming,
      }),
      { initialProps: { text: '你好！', streaming: true } },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/speech/speak-stream');
    expect(isVoicePlaybackActive()).toBe(true);

    // 开口打断 → 立即暂停当前音频并注销停播钩子
    act(() => { stopVoicePlayback(); });
    expect(pause).toHaveBeenCalledTimes(1);
    expect(isVoicePlaybackActive()).toBe(false);

    // 若 audio.onended 事后触发也不能抛错
    audioInstances[0]?.onended?.();

    rerender({ text: '你好！第二句。', streaming: false });
    await act(async () => { await Promise.resolve(); });
  });

  it('UI-800：多句完整回复全部按句排队朗读不提前截断，非流式历史消息仍跳过', async () => {
    class FakeAudio {
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = vi.fn(() => {
        Promise.resolve().then(() => { this.onended?.(); }).catch(() => {});
        return Promise.resolve();
      });
      pause = vi.fn();
    }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-tts'),
      revokeObjectURL: vi.fn(),
    });

    const longText = '第一句先说结论。第二句简短补充细节。第三句继续完整播报。第四句也必须读完。';
    renderHook(() => useVoiceReplySpeaker({
      enabled: true,
      runKey: 'c1:u3',
      text: longText,
      streaming: false,
    }));

    for (let i = 0; i < 8; i += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(fetchMock).toHaveBeenCalledTimes(0); // 非流式历史消息跳过朗读

    renderHook(() => useVoiceReplySpeaker({
      enabled: true,
      runKey: 'c1:u4',
      text: longText,
      streaming: true,
    }));

    for (let i = 0; i < 20; i += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const spoken = fetchMock.mock.calls.map((c) => {
      const body = (c[1] as RequestInit).body;
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as { text?: string };
      return parsed.text ?? '';
    });
    expect(spoken[0]).toContain('第一句');
    expect(spoken[1]).toContain('第二句');
    expect(spoken[2]).toContain('第三句');
    expect(spoken[3]).toContain('第四句');
  });

  it('UI-801：出现 --- 分隔线时仅完整朗读总结段，跳过 --- 后的屏幕细节', async () => {
    class FakeAudio {
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = vi.fn(() => {
        Promise.resolve().then(() => { this.onended?.(); }).catch(() => {});
        return Promise.resolve();
      });
      pause = vi.fn();
    }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-tts'),
      revokeObjectURL: vi.fn(),
    });

    renderHook(() => useVoiceReplySpeaker({
      enabled: true,
      runKey: 'c1:u5',
      text: '总结一下，三个服务都正常。\n\n---\n- Vite 200\n- Backend ok\n- Electron online',
      streaming: true,
    }));

    for (let i = 0; i < 10; i += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = (fetchMock.mock.calls[0]?.[1] as RequestInit).body;
    const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as { text?: string };
    expect(parsed.text).toBe('总结一下，三个服务都正常。');
  });

  it('UI-804：第 1 句仍在播报时并行预取第 2 句，消除句间静音断层', async () => {
    const audioInstances: Array<{ onended: (() => void) | null }> = [];
    class FakeAudio {
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        audioInstances.push(this);
      }
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
    }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-tts'),
      revokeObjectURL: vi.fn(),
    });

    renderHook(() => useVoiceReplySpeaker({
      enabled: true,
      runKey: 'c1:u6',
      text: '第一句正在播放。第二句需要提前预取。第三句随后排队。',
      streaming: true,
    }));

    for (let i = 0; i < 8; i += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(audioInstances).toHaveLength(1);
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    act(() => { stopVoicePlayback(); });
  });

  it('UI-805：云端 DeepSeek 返回时按 X-Petri-Tts-Speed 启用保音高 playbackRate 变速', async () => {
    const audioInstances: Array<{ playbackRate: number; preservesPitch: boolean; onended: (() => void) | null }> = [];
    class FakeAudio {
      currentTime = 0;
      playbackRate = 1;
      preservesPitch = false;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        audioInstances.push(this);
      }
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
    }
    const headers = new Headers({
      'X-Petri-Tts-Provider': 'deepseek',
      'X-Petri-Tts-Speed': '1.3',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      headers,
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    }));
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-tts'),
      revokeObjectURL: vi.fn(),
    });

    renderHook(() => useVoiceReplySpeaker({
      enabled: true,
      runKey: 'c1:u7',
      text: '云端语速测试。',
      streaming: true,
    }));

    for (let i = 0; i < 6; i += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(audioInstances).toHaveLength(1);
    expect(audioInstances[0]?.preservesPitch).toBe(true);
    expect(audioInstances[0]?.playbackRate).toBe(1.3);
    act(() => { stopVoicePlayback(); });
  });

  it('UI-807：首句在 >=10 字逗号处提前发起流式合成请求', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('Audio', class {
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
    });
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() });

    renderHook(() => useVoiceReplySpeaker({
      enabled: true,
      runKey: 'c1:u8',
      text: '目前三个服务都已经正常启动，接下来可以继续',
      streaming: true,
    }));

    for (let i = 0; i < 6; i += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/speech/speak-stream');
    const body = (fetchMock.mock.calls[0]?.[1] as RequestInit).body;
    expect(JSON.parse(typeof body === 'string' ? body : '{}')).toEqual({ text: '目前三个服务都已经正常启动，' });
    act(() => { stopVoicePlayback(); });
  });

  it('UI-808：resolveSpokenBubbleText 过滤 --- 后屏幕细节与未闭合代码围栏，只保留实际播报文本', () => {
    expect(resolveSpokenBubbleText('三个服务正常。\n\n---\n- Vite 200\n- Backend ok', false)).toBe('三个服务正常。');
    expect(resolveSpokenBubbleText('先看结论。```ts\nconst x = 1;', true)).toBe('先看结论。');
  });
});
