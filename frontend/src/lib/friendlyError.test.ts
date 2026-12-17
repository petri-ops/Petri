import { describe, expect, it } from 'vitest';
import { friendlyNetworkError } from './friendlyError';

describe('friendlyNetworkError (UI-757 / A1)', () => {
  it('把裸 fetch 失败映射为中文原因 + 下一步', () => {
    expect(friendlyNetworkError(new TypeError('Failed to fetch'), '用量加载失败'))
      .toBe('用量加载失败：网络或服务暂不可用，请稍后重试。');
  });

  it('保留服务端给出的真实原因，不再伪造', () => {
    expect(friendlyNetworkError(new Error('quota exceeded'), '用量加载失败'))
      .toBe('用量加载失败：quota exceeded');
  });

  it('空错误给诚实兜底', () => {
    expect(friendlyNetworkError(null, '决策台账读取失败'))
      .toBe('决策台账读取失败：未知错误，请稍后重试。');
  });
});
