import { describe, expect, it, vi } from 'vitest';
import { createFrameBatch } from './frameBatch';

describe('W9-01 frameBatch 合帧', () => {
  it('一帧内的多个 delta 合并为一次 commit', () => {
    let cb: (() => void) | undefined;
    const schedule = vi.fn((fn: () => void) => { cb = fn; return 7; });
    const cancel = vi.fn();
    const commit = vi.fn();
    const batch = createFrameBatch({ scheduleFrame: schedule, cancelFrame: cancel, commit });
    batch.push('a'); batch.push('b'); batch.push('c');
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    cb?.();
    expect(commit).toHaveBeenCalledExactlyOnceWith('abc');
  });

  it('flush 取消待帧并同步提交剩余文本（末尾 delta 不丢）', () => {
    let cb: (() => void) | undefined;
    const schedule = vi.fn((fn: () => void) => { cb = fn; return 9; });
    const cancel = vi.fn();
    const commit = vi.fn();
    const batch = createFrameBatch({ scheduleFrame: schedule, cancelFrame: cancel, commit });
    batch.push('x');
    batch.flush();
    expect(cancel).toHaveBeenCalledWith(9);
    expect(commit).toHaveBeenCalledExactlyOnceWith('x');
    cb?.(); // 已取消的帧即使被触发也不重复提交
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('空 flush 不产生 commit', () => {
    const commit = vi.fn();
    const batch = createFrameBatch({ scheduleFrame: () => 1, cancelFrame: () => {}, commit });
    batch.flush();
    expect(commit).not.toHaveBeenCalled();
  });
});
