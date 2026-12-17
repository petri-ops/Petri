import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceCloseDialogs } from './WorkspaceCloseDialogs';

afterEach(cleanup);

function renderDialogs(overrides: Partial<ComponentProps<typeof WorkspaceCloseDialogs>> = {}) {
  const props: ComponentProps<typeof WorkspaceCloseDialogs> = {
    pendingAppClose: false,
    pendingFilesPanelClose: null,
    workspaceFileDirtyCount: () => 0,
    onDismissAppClose: vi.fn(),
    onConfirmAppClose: vi.fn(),
    onDismissFilesPanelClose: vi.fn(),
    onConfirmFilesPanelClose: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<WorkspaceCloseDialogs {...props} />) };
}

describe('WorkspaceCloseDialogs (HOST-REFACTOR-F2)', () => {
  it('无待确认时不渲染弹层', () => {
    renderDialogs();
    expect(screen.queryByTestId('file-app-close-dialog')).toBeNull();
    expect(screen.queryByTestId('file-panel-close-dialog')).toBeNull();
  });

  it('整窗关闭脏守卫：多文件文案与取消/确认/遮罩回调', () => {
    const { props } = renderDialogs({ pendingAppClose: true, workspaceFileDirtyCount: () => 2 });
    expect(screen.getByText('关闭窗口？')).toBeTruthy();
    expect(screen.getByText(/2 个文件标签页有未保存的修改/)).toBeTruthy();
    fireEvent.click(screen.getByText('取消'));
    expect(props.onDismissAppClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('file-app-close-confirm'));
    expect(props.onConfirmAppClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(screen.getByTestId('file-app-close-dialog'));
    expect(props.onDismissAppClose).toHaveBeenCalledTimes(2);
  });

  it('文件页关闭脏守卫：单标签文案与取消/确认回调', () => {
    const { props } = renderDialogs({ pendingFilesPanelClose: 1 });
    expect(screen.getByText('关闭「文件」页？')).toBeTruthy();
    expect(screen.getByText(/当前标签页有未保存的修改/)).toBeTruthy();
    fireEvent.click(screen.getByText('取消'));
    expect(props.onDismissFilesPanelClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('file-panel-close-confirm'));
    expect(props.onConfirmFilesPanelClose).toHaveBeenCalledTimes(1);
  });
});
