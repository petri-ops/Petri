import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalTtsPreferenceBlock } from './LocalTtsPreferenceBlock';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LocalTtsPreferenceBlock（UI-803 本地自然人声与语速设置）', () => {
  it('加载 Kokoro 模型状态、切换引擎/音色与调整语速均实时 PUT local-tts-config', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/speech/local-tts-config') && init?.method === 'PUT') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            status: 'ok',
            config: { engine: 'kokoro', modelId: 'kokoro-int8-multi-lang-v1_1', speakerId: 3, speed: 1.05, systemVoice: 'Tingting', ...body },
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          status: 'ok',
          config: { engine: 'system', modelId: 'kokoro-int8-multi-lang-v1_1', speakerId: 3, speed: 1.05, systemVoice: 'Tingting' },
          models: [{ id: 'kokoro-int8-multi-lang-v1_1', label: 'Kokoro v1.1', installed: true }],
          systemVoices: [{ id: 'Tingting', label: 'Tingting（中文普通话）' }],
          kokoroSpeakers: [{ id: 3, label: '中文女声 · zf_001（默认）' }, { id: 58, label: '中文男声 · zm_009' }],
        }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<LocalTtsPreferenceBlock />);
    await waitFor(() => {
      expect(screen.getByTestId('local-tts-use-kokoro')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('local-tts-use-kokoro'));
    await waitFor(() => {
      expect(screen.getByTestId('local-tts-speaker')).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId('local-tts-speed'), { target: { value: '1.25' } });
    await waitFor(() => {
      const putCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT');
      expect(putCalls.length).toBeGreaterThanOrEqual(2);
      const lastBody = (putCalls.at(-1)?.[1] as RequestInit | undefined)?.body;
      expect(typeof lastBody === 'string' ? lastBody : '').toContain('1.25');
    });
  });

  it('UI-805：云端 DeepSeek 模式下同样展示朗读语速滑块并实时保存', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/speech/local-tts-config') && init?.method === 'PUT') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            status: 'ok',
            config: { engine: 'deepseek', modelId: 'kokoro-int8-multi-lang-v1_1', speakerId: 3, speed: 1.05, systemVoice: 'Tingting', deepseekVoice: 'stella', ...body },
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          status: 'ok',
          config: { engine: 'deepseek', modelId: 'kokoro-int8-multi-lang-v1_1', speakerId: 3, speed: 1.05, systemVoice: 'Tingting', deepseekVoice: 'stella' },
          models: [{ id: 'kokoro-int8-multi-lang-v1_1', label: 'Kokoro v1.1', installed: true }],
          deepseekVoices: [{ id: 'stella', label: 'stella（女声）' }, { id: 'tide', label: 'tide（男声）' }],
        }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<LocalTtsPreferenceBlock mode="deepseek" />);
    await waitFor(() => {
      expect(screen.getByTestId('channel-speech-voice')).toBeTruthy();
      expect(screen.getByTestId('local-tts-speed')).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId('local-tts-speed'), { target: { value: '1.3' } });
    await waitFor(() => {
      const putCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT');
      const lastBody = (putCalls.at(-1)?.[1] as RequestInit | undefined)?.body;
      expect(typeof lastBody === 'string' ? lastBody : '').toContain('1.3');
    });
  });

  it('UI-806：未下载 Kokoro 时下拉选择诚实提示先下载，不静默切走', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        status: 'ok',
        config: { engine: 'system', modelId: 'kokoro-int8-multi-lang-v1_1', speakerId: 3, speed: 1.05, systemVoice: 'Tingting' },
        models: [{ id: 'kokoro-int8-multi-lang-v1_1', label: 'Kokoro v1.1', installed: false }],
        systemVoices: [{ id: 'Tingting', label: 'Tingting（中文普通话）' }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<LocalTtsPreferenceBlock mode="local" />);
    await waitFor(() => {
      expect(screen.getByTestId('local-tts-engine')).toBeTruthy();
      expect(screen.getByTestId('local-tts-download-kokoro')).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId('local-tts-engine'), { target: { value: 'kokoro' } });
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('下载');
    });
    const putCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT');
    expect(putCalls).toHaveLength(0);
  });
});
