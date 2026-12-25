// BLOCK-244 Q1-REM — 编辑重发 checkpoint 选择弹层契约。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { EditCheckpointDialog } from './EditCheckpointDialog';

afterEach(cleanup);

describe('EditCheckpointDialog（BLOCK-244 C5）', () => {
  it('内联展示回退边界与两个动作（回退并编辑/取消）；错误可见；busy 禁用', () => {
    const onRollback = vi.fn();
    const onCancel = vi.fn();
    const { container, rerender } = render(
      <EditCheckpointDialog open at={Date.now()} onRollback={onRollback} onCancel={onCancel} />,
    );
    expect(container.querySelector('.sc-full-access-overlay')).toBeNull();
    expect(screen.getByTestId('edit-checkpoint-warning').textContent).toContain('部分未记录');
    expect(screen.queryByTestId('edit-checkpoint-resend')).toBeNull();
    fireEvent.click(screen.getByTestId('edit-checkpoint-rollback'));
    expect(onRollback).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('edit-checkpoint-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <EditCheckpointDialog open busy error="回退失败" onRollback={onRollback} onCancel={onCancel} />,
    );
    expect(screen.getByTestId('edit-checkpoint-error').textContent).toContain('回退失败');
    expect(screen.getByTestId<HTMLButtonElement>('edit-checkpoint-rollback').disabled).toBe(true);
  });
});
