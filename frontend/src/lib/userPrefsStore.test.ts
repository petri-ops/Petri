import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchServerPrefs, __resetUserPrefsStoreForTests } from './userPrefsStore';

const opts = { url: '/api/user/prefs', headers: {} };

afterEach(() => {
  __resetUserPrefsStoreForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeFetch() {
  const mock = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ ok: true, prefs: { theme: 'dark' } }),
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

describe('W9-02 fetchServerPrefs', () => {
  it('并发读取合并为一次 fetch', async () => {
    const mock = fakeFetch();
    const [a, b] = await Promise.all([fetchServerPrefs(opts), fetchServerPrefs(opts)]);
    expect(a).toEqual({ theme: 'dark' });
    expect(a).toEqual(b);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('短 TTL 内复用，force 绕过 TTL（跨设备 pull 不被截断）', async () => {
    const mock = fakeFetch();
    await fetchServerPrefs(opts);
    await fetchServerPrefs(opts);
    expect(mock).toHaveBeenCalledTimes(1);
    await fetchServerPrefs({ ...opts, force: true });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('失败不缓存，下一次立即重试', async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true, prefs: { theme: 'light' } }),
      });
    vi.stubGlobal('fetch', mock);
    await expect(fetchServerPrefs(opts)).rejects.toThrow('prefs fetch failed');
    await expect(fetchServerPrefs(opts)).resolves.toEqual({ theme: 'light' });
    expect(mock).toHaveBeenCalledTimes(2);
  });
});
