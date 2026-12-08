/**
 * W9-01 — 流式 delta 合帧（rAF 一枝一次 emit；末尾 delta 绝不丢）。
 *
 * 纯调度器：注入 scheduleFrame/cancelFrame 便于单测（生产传 requestAnimationFrame）。
 * 语义：
 *  - push(delta) 累加文本，只排一枝帧；
 *  - 帧到时把累计文本一次性交给 commit（commit 内部做 replaceRun + emit）；
 *  - flush() 取消待帧并同步提交剩余文本（finish / 迭代切换 / 停止时调用）。
 */
export interface FrameBatchOptions {
  scheduleFrame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
  commit: (text: string) => void;
}

export function createFrameBatch({ scheduleFrame, cancelFrame, commit }: FrameBatchOptions) {
  let acc = '';
  let frameId: number | null = null;

  const flush = (): void => {
    if (frameId !== null) {
      cancelFrame(frameId);
      frameId = null;
    }
    if (!acc) return;
    const text = acc;
    acc = '';
    commit(text);
  };

  return {
    push(delta: string): void {
      if (!delta) return;
      acc += delta;
      if (frameId !== null) return;
      frameId = scheduleFrame(() => {
        frameId = null;
        flush();
      });
    },
    flush,
    get pending(): string { return acc; },
  };
}
