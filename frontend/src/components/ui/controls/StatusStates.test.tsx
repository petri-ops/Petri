import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmptyState, ErrorNotice, LoadingBlock, RecoveryNotice } from './Status';

afterEach(cleanup);

describe('状态单源组件（空/载/错/恢复，UPG-P0-05）', () => {
  it('空态渲染标题/描述/动作', () => {
    render(<EmptyState title="暂无结果" description="运行一个任务后出现" actions={<button type="button">新建</button>} />);
    expect(screen.getByText('暂无结果')).toBeTruthy();
    expect(screen.getByText('运行一个任务后出现')).toBeTruthy();
    expect(screen.getByText('新建')).toBeTruthy();
  });

  it('加载态默认文案内置且可覆盖', () => {
    const { rerender } = render(<LoadingBlock />);
    expect(screen.getByRole('status').textContent).toContain('加载中…');
    rerender(<LoadingBlock label="正在读取速记…" />);
    expect(screen.getByRole('status').textContent).toContain('正在读取速记…');
  });

  it('错误态展示原因并支持重试动作', () => {
    const onRetry = vi.fn();
    render(<ErrorNotice message="加载失败：boom" onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('加载失败：boom');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('恢复态默认重试文案内置，动作可触发', () => {
    const onAction = vi.fn();
    render(<RecoveryNotice title="项目列表加载失败" description="检查本地服务后重试" onAction={onAction} />);
    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('data-state')).toBe('recovery');
    expect(alert.textContent).toContain('项目列表加载失败');
    expect(alert.textContent).toContain('检查本地服务后重试');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});
