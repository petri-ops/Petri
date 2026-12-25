// UI-620 — 消息排队面板：每条消息自带插话/编辑/移除 + 更多菜单。
import React from 'react';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueuedMessagesPanel } from './QueuedMessagesPanel';
import type { QueuedPrompt } from './hooks/useChatStream';

function prompt(id: string, text: string): QueuedPrompt {
  return { id, conversationId: 'conv', text, createdAt: 1 };
}

function props(overrides: Partial<React.ComponentProps<typeof QueuedMessagesPanel>> = {}) {
  return {
    prompts: [prompt('q1', '第一条排队消息'), prompt('q2', '第二条排队消息')],
    autoDrain: true,
    overflow: false,
    streaming: true,
    steeringId: null,
    queueCap: 20,
    onPause: vi.fn(),
    onResume: vi.fn(),
    onSteer: vi.fn(),
    onEdit: vi.fn(),
    onRemove: vi.fn(),
    onSendNow: vi.fn(),
    onMove: vi.fn(),
    ...overrides,
  };
}

afterEach(() => cleanup());

describe('QueuedMessagesPanel', () => {
  it('每条排队消息行内都有 插话/编辑/移除；插话可点并回调该条 id', () => {
    const p = props();
    render(<QueuedMessagesPanel {...p} />);
    expect(screen.getByTestId('queue-panel').textContent).toContain('待发送 · 2');
    const steerButtons = screen.getAllByTestId('queue-chip-steer');
    expect(steerButtons.length).toBe(2);
    expect(steerButtons[0].textContent).toContain('插话');
    expect((steerButtons[0] as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(steerButtons[0]);
    expect(p.onSteer).toHaveBeenCalledWith('q1');
    fireEvent.click(screen.getAllByTestId('queue-chip-withdraw')[0]);
    expect(p.onEdit).toHaveBeenCalledWith('q1');
    const removeButtons = screen.getAllByTestId('queue-chip-remove');
    expect(removeButtons[0].className).toContain('sc-queue-row__btn--danger');
    fireEvent.click(removeButtons[0]);
    expect(p.onRemove).toHaveBeenCalledWith('q1');
  });

  it('单条排队隐藏序号；首尾边界禁用上移/下移', () => {
    const { rerender } = render(<QueuedMessagesPanel {...props({ prompts: [prompt('q1', '继续')] })} />);
    expect(screen.queryByText('1')).toBeNull();
    fireEvent.click(screen.getByTestId('queue-chip-more'));
    expect(screen.getByTestId<HTMLButtonElement>('queue-chip-up').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('queue-chip-down').disabled).toBe(true);

    rerender(<QueuedMessagesPanel {...props()} />);
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('非运行态插话禁用并给出「继续排队」原因；插话中显示插话中', () => {
    const idle = props({ streaming: false });
    const { rerender } = render(<QueuedMessagesPanel {...idle} />);
    const disabled = screen.getAllByTestId('queue-chip-steer')[0] as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);
    expect(disabled.getAttribute('title')).toContain('继续排队');

    rerender(<QueuedMessagesPanel {...props({ steeringId: 'q1' })} />);
    const steering = screen.getAllByTestId('queue-chip-steer')[0] as HTMLButtonElement;
    expect(steering.disabled).toBe(true);
    expect(steering.textContent).toContain('插话中');
  });

  it('更多菜单：立即执行 / 上移 / 下移，选择后菜单关闭', () => {
    const p = props();
    render(<QueuedMessagesPanel {...p} />);
    fireEvent.click(screen.getAllByTestId('queue-chip-more')[0]);
    expect(screen.getByTestId('queue-chip-send-now').textContent).toContain('立即执行');
    expect(screen.getByTestId<HTMLButtonElement>('queue-chip-up').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('queue-chip-send-now'));
    expect(p.onSendNow).toHaveBeenCalledWith('q1');
    expect(screen.queryByTestId('queue-chip-send-now')).toBeNull();

    fireEvent.click(screen.getAllByTestId('queue-chip-more')[1]);
    fireEvent.click(screen.getByTestId('queue-chip-up'));
    expect(p.onMove).toHaveBeenCalledWith('q2', -1);

    fireEvent.click(screen.getAllByTestId('queue-chip-more')[0]);
    fireEvent.click(screen.getByTestId('queue-chip-down'));
    expect(p.onMove).toHaveBeenCalledWith('q1', 1);
  });

  it('暂停/继续发送与溢出提示', () => {
    const p = props();
    const { rerender } = render(<QueuedMessagesPanel {...p} />);
    expect(screen.getByTestId('queue-pause').textContent).toContain('暂停发送');
    fireEvent.click(screen.getByTestId('queue-pause'));
    expect(p.onPause).toHaveBeenCalledTimes(1);
    rerender(<QueuedMessagesPanel {...props({ autoDrain: false, overflow: true })} />);
    expect(screen.getByTestId('queue-panel').textContent).toContain('已暂停');
    expect(screen.getByTestId('queue-overflow').textContent).toContain('队列已满');
    expect(screen.getByTestId('queue-resume').textContent).toContain('继续发送');
    fireEvent.click(screen.getByTestId('queue-resume'));
  });

  it('无排队项且自动排水开启时不渲染；暂停时仍显示面板', () => {
    const { rerender, container } = render(<QueuedMessagesPanel {...props({ prompts: [] })} />);
    expect(container.firstChild).toBeNull();
    rerender(<QueuedMessagesPanel {...props({ prompts: [], autoDrain: false })} />);
    expect(screen.getByTestId('queue-panel')).toBeTruthy();
  });

  it('带附件的排队项展示图片缩略图（无 projectId 时退回图标徽标）', () => {
    const att = { name: 'shot.png', path: '.chat-attachments/1-shot.png', size: 2048, type: 'image/png' };
    const { rerender } = render(
      <QueuedMessagesPanel
        {...props({ prompts: [{ ...prompt('q1', '解读内容'), attachments: [att] }] })}
        projectId="p_test"
      />,
    );
    const img = screen.getByAltText('shot.png');
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toContain('p_test');

    rerender(
      <QueuedMessagesPanel
        {...props({ prompts: [{ ...prompt('q1', '解读内容'), attachments: [att] }] })}
      />,
    );
    expect(screen.getByTestId('queue-row-attachments')).toBeTruthy();
    expect(screen.queryByAltText('shot.png')).toBeNull();
  });

  it('支持拖拽排序：跨行落点调用 onMove，单条禁用拖拽，无效落点不触发', () => {
    const onMove = vi.fn();
    const { rerender } = render(
      <QueuedMessagesPanel
        {...props({
          prompts: [prompt('q1', '第一'), prompt('q2', '第二'), prompt('q3', '第三')],
          onMove,
        })}
      />,
    );
    const row1 = screen.getByTestId('queue-row-q1');
    const row2 = screen.getByTestId('queue-row-q2');
    const row3 = screen.getByTestId('queue-row-q3');
    expect(row1.getAttribute('draggable')).toBe('true');

    vi.spyOn(row2, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 40, height: 40, left: 0, right: 200, width: 200, x: 0, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(row1, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 40, height: 40, left: 0, right: 200, width: 200, x: 0, y: 0, toJSON: () => ({}),
    });

    const dispatchDrag = (el: HTMLElement, type: 'dragStart' | 'dragOver' | 'drop', opts: { clientY?: number; dataTransfer: Record<string, unknown> }) => {
      const ev = type === 'dragStart'
        ? createEvent.dragStart(el)
        : type === 'dragOver'
          ? createEvent.dragOver(el)
          : createEvent.drop(el);
      if (opts.clientY !== undefined) Object.defineProperty(ev, 'clientY', { value: opts.clientY });
      Object.defineProperty(ev, 'dataTransfer', { value: opts.dataTransfer });
      fireEvent(el, ev);
    };

    // q1 拖到 q2 上半区（before）= 原位无操作
    dispatchDrag(row1, 'dragStart', { dataTransfer: { effectAllowed: '', setData: vi.fn() } });
    expect(row1.getAttribute('data-dragging')).toBe('true');
    dispatchDrag(row2, 'dragOver', { clientY: 5, dataTransfer: { dropEffect: '' } });
    expect(row2.getAttribute('data-drop-place')).toBe('before');
    dispatchDrag(row2, 'drop', { clientY: 5, dataTransfer: { getData: () => 'q1' } });
    expect(onMove).not.toHaveBeenCalled();

    // q1 拖到 q2 下半区（after）→ 下移 1 步
    dispatchDrag(row1, 'dragStart', { dataTransfer: { effectAllowed: '', setData: vi.fn() } });
    dispatchDrag(row2, 'dragOver', { clientY: 35, dataTransfer: { dropEffect: '' } });
    expect(row2.getAttribute('data-drop-place')).toBe('after');
    dispatchDrag(row2, 'drop', { clientY: 35, dataTransfer: { getData: () => 'q1' } });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith('q1', 1);

    // q3 拖到 q1 上半区（before）→ 上移 2 步
    onMove.mockClear();
    dispatchDrag(row3, 'dragStart', { dataTransfer: { effectAllowed: '', setData: vi.fn() } });
    dispatchDrag(row1, 'dragOver', { clientY: 5, dataTransfer: { dropEffect: '' } });
    dispatchDrag(row1, 'drop', { clientY: 5, dataTransfer: { getData: () => 'q3' } });
    expect(onMove).toHaveBeenCalledTimes(2);
    expect(onMove).toHaveBeenNthCalledWith(1, 'q3', -1);
    expect(onMove).toHaveBeenNthCalledWith(2, 'q3', -1);
    expect(row3.getAttribute('data-dragging')).toBeNull();

    // 单条禁用拖拽
    rerender(<QueuedMessagesPanel {...props({ prompts: [prompt('q1', '唯一')] })} />);
    expect(screen.getByTestId('queue-row-q1').getAttribute('draggable')).toBe('false');
  });
});
