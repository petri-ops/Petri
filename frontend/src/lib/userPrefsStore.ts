/**
 * userPrefsStore — W9-02 服务端偏好读去重（并发合并 + 短 TTL）。
 *
 * 设计边界：本 store 只合并「同时发生的同 URL 读取」，不缓存失败、不替代服务端权威。
 * ThemeProvider 的 15s 跨设备 pull 必须传 force:true 绕过 TTL——否则跨端同步会被静默截断。
 * 写路径不碰（各模块既有 PUT 原样保留），避免引入乐观覆盖语义。
 */
export interface PrefsFetchOptions {
  url: string;
  headers: Record<string, string>;
  /** true = 绕过 TTL（跨设备轮询/回前台）；默认 false 用 2s 短 TTL 吸收 StrictMode 双挂载。 */
  force?: boolean;
  signal?: AbortSignal;
}

const TTL_MS = 2_000;
const cache = new Map<string, { at: number; data: Record<string, unknown> }>();
const inflight = new Map<string, Promise<Record<string, unknown>>>();

function cacheKey(url: string): string {
  return url;
}

/** 读取偏好；并发同 URL 合并为一次 fetch，失败不缓存（退避重试保留）。 */
export async function fetchServerPrefs(opts: PrefsFetchOptions): Promise<Record<string, unknown>> {
  const key = cacheKey(opts.url);
  const cached = cache.get(key);
  if (!opts.force && cached && Date.now() - cached.at < TTL_MS) return cached.data;
  const pending = inflight.get(key);
  if (pending && !opts.force) return pending;

  const request = (async () => {
    const response = await fetch(opts.url, { headers: opts.headers, signal: opts.signal });
    if (!response.ok) throw new Error(`prefs fetch failed: ${response.status}`);
    // 兼容测试/降级响应无 json()：视为空偏好，不抛（与既有挂载行为一致）
    const body = typeof response.json === 'function'
      ? (await response.json()) as { ok?: unknown; prefs?: unknown }
      : null;
    const data = body?.prefs && typeof body.prefs === 'object'
      ? (body.prefs as Record<string, unknown>)
      : {};
    cache.set(key, { at: Date.now(), data });
    return data;
  })();
  inflight.set(key, request);
  try {
    return await request;
  } finally {
    inflight.delete(key);
  }
}

/** 测试钩子：清空缓存与在途（生产路径不调用）。 */
export function __resetUserPrefsStoreForTests(): void {
  cache.clear();
  inflight.clear();
}
