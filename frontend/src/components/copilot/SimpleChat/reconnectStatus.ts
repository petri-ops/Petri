// BLOCK-394 B-14 — 重连次数从既有 statusMessage 文案派生（与 store 同源，不建第二真相）。
// 纯 helper，自 SimpleChat.tsx 原样平移。
export function deriveReconnectAttempt(statusMessage?: string): number | undefined {
  const m = /正在重连（第 (\d+) 次）/.exec(String(statusMessage || ''));
  return m ? Number(m[1]) : undefined;
}
