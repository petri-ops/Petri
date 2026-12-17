/**
 * 呈现面错误文案归一（UI-757 / A1 裁决）：
 * 浏览器原始 TypeError「Failed to fetch」不含原因与下一步，直接展示违反
 * 「失败/降级给真实原因 + 下一步」偏好；这里只做文案映射，不改错误本身。
 */
export function friendlyNetworkError(reason: unknown, fallback: string): string {
  const raw = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return `${fallback}：网络或服务暂不可用，请稍后重试。`;
  }
  if (!raw) return `${fallback}：未知错误，请稍后重试。`;
  return `${fallback}：${raw}`;
}
