import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GuardAckCard } from './GuardAckCard';
import { ErrorBanner } from './ErrorBanner';
import { ApprovalCard } from './ApprovalCard';
import { TimelineRows } from '../tool-activity/TimelineRows';

afterEach(cleanup);

it('原参数只读规则要二次确认，写工具不提供保存', () => {
  const props = { toolName: 'workspace_read', guardKey: 'tool:workspace_read', onAck: vi.fn(), onDismiss: vi.fn(),
    requestId: 'apr_a', message: '需要审批', inputEditable: true, argsPreview: '{"path":"a"}', hasProject: true };
  const { rerender } = render(<GuardAckCard {...props} />);
  fireEvent.change(screen.getByLabelText('记住相同读取'), { target: { value: 'project' } });
  expect(props.onAck).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('确认'));
  expect(props.onAck).toHaveBeenCalledWith('project');
  rerender(<GuardAckCard {...props} toolName="workspace_write" guardKey="tool:workspace_write" />);
  expect(screen.queryByLabelText('记住相同读取')).toBeNull();
});
it('桌面批准显示真实动作，确认令牌不展示', () => {
  render(<ApprovalCard approval={{ toolId: 'computer_click', ackToken: 'ack_secret', params: { summary: '邮件 · 点击 · 发送' } }}
    busy={false} repairState={{ status: 'idle' }} onApprove={vi.fn()} onReject={vi.fn()} />);
  expect(screen.getByText('邮件 · 点击 · 发送')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/自动启动|ack_secret/);
});
it('恢复卡可重试且追踪编号只读，技术详情默认收起', () => {
  const retry = vi.fn();
  render(<ErrorBanner message="网络不可用" severity="warning" showDetails technicalDetails="stack-raw" traceId="trace-17" onRetry={retry} />);
  expect(screen.getByText('trace-17')).toBeTruthy();
  expect(screen.queryByText('stack-raw')).toBeNull();
  fireEvent.click(screen.getByText('重试'));
  expect(retry).toHaveBeenCalledOnce();
});
it('时间线按成功调用去重，失败不计入增删', () => {
  const item = { key: '1', name: 'workspace_write', actionLabel: '写入', status: 'success' as const,
    callId: 'call-1', changeDiff: { added: 4, removed: 2, hunks: [] } };
  render(<TimelineRows items={[item, { ...item, key: '2' }, { ...item, key: '3', callId: 'call-2', status: 'error' }]} />);
  expect(screen.getByLabelText('累计改动，新增 4 行，删除 2 行')).toBeTruthy();
});
