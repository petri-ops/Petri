/**
 * fetchWithTimeout — W9-04 共享 fetch 超时封装（加法，零行为变化直到调用点接入）。
 *
 * 语义：
 *  - 未给 timeoutMs / 非正数 → 原样 fetch（保持既有长任务/流式调用语义）；
 *  - 无调用方 signal → AbortSignal.timeout(timeoutMs)；
 *  - 有调用方 signal → AbortSignal.any([caller, timeout])，两者任一先到即中止。
 * Electron 44 / 现代浏览器均支持 AbortSignal.any。
 */
export interface FetchWithTimeoutInit extends RequestInit {
  timeoutMs?: number;
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: FetchWithTimeoutInit = {},
): Promise<Response> {
  const { timeoutMs, ...rest } = init;
  if (!Number.isFinite(timeoutMs) || (timeoutMs as number) <= 0) {
    return fetch(input, rest);
  }
  const timeoutSignal = AbortSignal.timeout(timeoutMs as number);
  const signal = rest.signal ? AbortSignal.any([rest.signal, timeoutSignal]) : timeoutSignal;
  return fetch(input, { ...rest, signal });
}
