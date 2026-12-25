import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { QoderRow } from './rows';
import type { ToolActivityItem } from '../toolActivity';

afterEach(() => cleanup());

function item(overrides: Partial<ToolActivityItem> = {}): ToolActivityItem {
  return {
    key: 'k1',
    name: 'workspace_read',
    actionLabel: '已读取',
    actionDetail: 'src/missing.ts',
    status: 'error',
    terminationReason: 'handler_error',
    message: 'ENOENT: no such file or directory',
    resultData: { ok: false, error: 'ENOENT', message: 'ENOENT: no such file or directory' },
    ...overrides,
  };
}

describe('QoderRow 失败与拦截呈现收敛', () => {
  it('有 message 时隐藏内部 handler_error 并以纯图标呈现（语义保留于 aria-label/title）', () => {
    render(<QoderRow activity={item()} />);
    const head = screen.getByTestId('qoder-row-head');
    expect(head.getAttribute('aria-label')).toBe('展开 读取未果');
    expect(head.getAttribute('title')).toBe('展开 读取未果');
    expect(head.textContent).not.toContain('已读取');
    expect(head.textContent).not.toContain('读取未果');
    fireEvent.click(head);
    expect(screen.getByTestId('tool-failure-reason').textContent).toBe('失败原因：ENOENT: no such file or directory');
    expect(document.body.textContent).not.toContain('原因：handler_error');
  });

  it('无 message 时回退显示 terminationReason', () => {
    render(<QoderRow activity={item({ message: undefined })} />);
    fireEvent.click(screen.getByTestId('qoder-row-head'));
    expect(document.body.textContent).toContain('原因：handler_error');
  });

  it('denied（安全边界拦截）使用温和文案且保留 JSON 审计体', () => {
    render(<QoderRow activity={item({
      status: 'denied',
      terminationReason: 'policy_denied',
      message: '符号链接指向项目工作区外部',
      resultData: { ok: false, error: 'symlink_escape', reason: 'policy_denied' },
    })} />);
    const head = screen.getByTestId('qoder-row-head');
    expect(head.getAttribute('aria-label')).toBe('展开 读取已拦截');
    expect(head.textContent).not.toContain('读取已拦截');
    fireEvent.click(head);
    expect(screen.getByTestId('tool-failure-reason').textContent).toBe('已按安全边界拦截：符号链接指向项目工作区外部');
    expect(document.body.textContent).not.toContain('原因：policy_denied');
    expect(document.body.textContent).toContain('symlink_escape');
  });

  it('终端命令非 0 退出以纯图标呈现（语义保留于 aria-label/title）并保留真实错误输出', () => {
    render(<QoderRow activity={item({
      name: 'workspace_exec',
      actionLabel: '已运行',
      command: 'sqlite3 db "select source_fingerprint from incidents"',
      message: 'no such column: source_fingerprint',
      output: { tail: 'Parse error: no such column: source_fingerprint', truncated: false },
    })} />);
    const head = screen.getByTestId('qoder-row-head');
    expect(head.getAttribute('aria-label')).toBe('展开 未果');
    expect(head.textContent).not.toContain('终端命令');
    expect(head.textContent).not.toContain('失败');
    fireEvent.click(head);
    expect(screen.getByTestId('tool-failure-reason').textContent).toBe('失败原因：no such column: source_fingerprint');
    expect(document.body.textContent).toContain('Parse error: no such column: source_fingerprint');
  });
});
