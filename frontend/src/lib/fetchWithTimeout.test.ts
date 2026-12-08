import { describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from './fetchWithTimeout';

describe('W9-04 fetchWithTimeout', () => {
  it('无 timeout 时原样转发（长任务/流式零回归）', async () => {
    const mock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mock);
    await fetchWithTimeout('/x', { method: 'GET' });
    expect(mock).toHaveBeenCalledWith('/x', { method: 'GET' });
  });

  it('带 timeout 时注入 AbortSignal', async () => {
    const mock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mock);
    await fetchWithTimeout('/x', { timeoutMs: 100 });
    const init = mock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect('timeoutMs' in init).toBe(false);
  });

  it('调用方 signal 与 timeout 同时生效（AbortSignal.any）', async () => {
    const mock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mock);
    const controller = new AbortController();
    await fetchWithTimeout('/x', { signal: controller.signal, timeoutMs: 100 });
    expect((mock.mock.calls[0][1] as RequestInit).signal).not.toBe(controller.signal);
  });
});
