import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { ConversationRunSnapshot } from '@/components/copilot/conversationRunStore/types';
import { clearConversationRunListeners, emitConversationRun } from '@/components/copilot/conversationRunStore/runListeners';
import { clearConversationTodosForTests, setConversationTodoList } from '@/components/copilot/conversationRunStore/conversationTodos';
import { __resetSubAgentTaskStoresForTests, recordModelSubAgent } from '@/components/copilot/conversationRunStore/subAgentTasks';
import { listAllJobs } from '@/lib/project-store';
import { listBackgroundProcesses, type BackgroundProcessView } from '@/components/copilot/backgroundProcesses';
import { useApprovalCardFocus } from '@/components/copilot/SimpleChat/hooks/useApprovalCardFocus';
import { petriEvents } from '@/lib/events';

let activeConvId = 'c1';
vi.mock('@/components/desktop/AppRailContext', () => ({
  useAppRailOptional: () => ({ activeConvId, currentProjectId: 'p1', switchConversation: vi.fn() }),
}));

const mockRuns = new Map<string, ConversationRunSnapshot>();
const mockStopRun = vi.fn<(convId: string) => void>();
const mockCancelAgentTask = vi.fn<(taskId: string) => Promise<void>>(() => Promise.resolve());

vi.mock('@/components/copilot/conversationRunStore', () => ({
  listConversationRuns: () => [...mockRuns.values()],
  stopConversationRun: (convId: string) => mockStopRun(convId),
}));

vi.mock('@/components/copilot/copilotClient', () => ({
  cancelAgentTask: (taskId: string) => mockCancelAgentTask(taskId),
  streamChat: vi.fn(),
  subscribeAgentTask: vi.fn(),
  getApiPrefix: () => '/api',
  getAuthHeader: () => ({}),
}));

vi.mock('@/lib/project-store', () => ({
  listAllJobs: vi.fn(() => Promise.resolve([])),
}));

vi.mock('@/components/copilot/backgroundProcesses', () => ({
  listBackgroundProcesses: vi.fn(() => Promise.resolve([])),
}));

vi.mock('@/hooks/useInvalidationStream', () => ({
  useInvalidationStream: () => ({ phase: 'connected' }),
}));

import { AsyncTaskBoardPill } from './AsyncTaskBoardPill';

function renderPill() {
  return render(
    <MemoryRouter initialEntries={['/project/p1/chat']}>
      <AsyncTaskBoardPill />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  activeConvId = 'c1';
  vi.mocked(listAllJobs).mockReset().mockResolvedValue([]);
  vi.mocked(listBackgroundProcesses).mockReset().mockResolvedValue([]);
  mockRuns.clear();
  mockStopRun.mockClear();
  mockCancelAgentTask.mockClear();
  clearConversationRunListeners();
  clearConversationTodosForTests();
  __resetSubAgentTaskStoresForTests();
});

afterEach(cleanup);

describe('AsyncTaskBoardPill（UI-843）', () => {
  it('空闲态仅显示图标不渲染 0，打开弹层显示空态并支持 Escape 关闭', () => {
    renderPill();
    const trigger = screen.getByTestId('async-task-board-trigger');
    expect(trigger.textContent).toBe('');
    expect(screen.queryByText(/^0$/)).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByTestId('async-task-board-popover')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    expect(trigger.getAttribute('aria-controls')).toBe(screen.getByRole('dialog').id);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('async-task-board-popover')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('订阅主任务与 task_todo 实时更新步骤胶囊，支持停止主任务与子任务', () => {
    renderPill();
    act(() => {
      mockRuns.set('c1', {
        conversationId: 'c1',
        projectId: 'p1',
        status: 'running',
        userContent: '重构顶栏任务看板',
        userTs: '2026-12-27T08:00:00.000Z',
        assistantContent: '',
        assistantTs: '2026-12-27T08:00:01.000Z',
        assistantPending: true,
        assistantError: false,
        progressUpdates: [],
        resultEditProgress: [],
        toolActivities: [],
        pendingApproval: null,
        startedAt: Date.now() - 4000,
      });
      setConversationTodoList('c1', [
        { id: '1', content: '分析订阅源', status: 'completed' },
        { id: '2', content: '编写弹层组件', status: 'in_progress' },
        { id: '3', content: '实机截图', status: 'pending' },
      ]);
      emitConversationRun('c1');
    });

    const trigger = screen.getByTestId('async-task-board-trigger');
    expect(trigger.textContent).toContain('进行中 · 2/3');

    fireEvent.click(trigger);
    expect(screen.getAllByText('编写弹层组件').length).toBeGreaterThanOrEqual(1);

    // 登记并行子代理后，胶囊切为多任务计数
    act(() => {
      recordModelSubAgent('c1', 'p1', 'sub-42', '核查单测覆盖', '校验员');
    });
    expect(trigger.textContent).toContain('运行中 · 2');

    const cards = screen.getAllByTestId('async-task-board-item');
    expect(cards).toHaveLength(2);
    const primaryCard = cards.find((el) => el.getAttribute('data-kind') === 'primary');
    const subCard = cards.find((el) => el.getAttribute('data-kind') === 'subagent');
    fireEvent.click(primaryCard!.querySelector('[data-testid="async-task-board-stop"]')!);
    expect(mockStopRun).toHaveBeenCalledWith('c1');
    fireEvent.click(subCard!.querySelector('[data-testid="async-task-board-stop"]')!);
    expect(mockCancelAgentTask).toHaveBeenCalledWith('sub-42');
  });

  it('待审批任务高亮显示 待确认 · 1，点击去确认在目标会话挂载后派发 approvalCardFocus', async () => {
    const listener = vi.fn();
    window.addEventListener(petriEvents.approvalCardFocus, listener);
    try {
      renderPill();
      act(() => {
        mockRuns.set('c-app', {
          conversationId: 'c-app',
          projectId: 'p1',
          status: 'running',
          userContent: '执行清理命令',
          userTs: '2026-12-27T08:00:00.000Z',
          assistantContent: '',
          assistantTs: '2026-12-27T08:00:01.000Z',
          assistantPending: true,
          assistantError: false,
          progressUpdates: [],
          resultEditProgress: [],
          toolActivities: [],
          pendingApproval: { ackToken: 'tok-9', toolId: 'workspace_exec', message: '确认清理临时目录' },
          startedAt: Date.now() - 2000,
        });
        emitConversationRun('c-app');
      });

      const trigger = screen.getByTestId('async-task-board-trigger');
      expect(trigger.textContent).toContain('待确认 · 1');

      fireEvent.click(trigger);
      fireEvent.click(screen.getByTestId('async-task-board-locate'));
      expect(listener).not.toHaveBeenCalled();
      const root = document.createElement('div');
      const card = document.createElement('div');
      card.className = 'sc-approval-card';
      const scroll = vi.fn();
      card.scrollIntoView = scroll;
      root.append(card);
      const messages = { current: root };
      const target = renderHook((id: string) => useApprovalCardFocus(id, messages, 'tok-9'), { initialProps: 'other' });
      expect(listener).not.toHaveBeenCalled();
      target.rerender('c-app');
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(scroll).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(petriEvents.approvalCardFocus, listener);
    }
  });

  it('切换会话后不串用旧进程，迟到的响应不得覆盖当前结果，关闭后不保留过期计数', async () => {
    let resolveOld!: (rows: BackgroundProcessView[]) => void;
    const old = new Promise<BackgroundProcessView[]>((resolve) => { resolveOld = resolve; });
    const proc = { processId: 'proc', command: '旧进程', pid: 42, status: 'running' as const,
      startedAtIso: new Date().toISOString(), durationMs: 1 };
    vi.mocked(listBackgroundProcesses).mockReturnValueOnce(old).mockResolvedValueOnce([{ ...proc, command: '新进程' }]);
    const view = renderPill();
    const trigger = screen.getByTestId('async-task-board-trigger');
    expect(listAllJobs).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    await waitFor(() => expect(listBackgroundProcesses).toHaveBeenCalledWith('c1', 'p1'));
    activeConvId = 'c2';
    view.rerender(<MemoryRouter initialEntries={['/project/p1/chat']}><AsyncTaskBoardPill /></MemoryRouter>);
    await screen.findByText('新进程');
    await act(async () => { resolveOld([proc]); await old; });
    expect(screen.queryByText('旧进程')).toBeNull();
    expect(screen.getByText('新进程')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(trigger.textContent).toBe('');
  });

  it('作业读取失败时明确提示并能重试，不显示虚假空闲', async () => {
    vi.mocked(listAllJobs).mockRejectedValueOnce(new Error('offline'));
    renderPill();
    fireEvent.click(screen.getByTestId('async-task-board-trigger'));
    await screen.findByText(/作业读取失败/);
    expect(screen.queryByText('空闲')).toBeNull();
    expect(screen.queryByTestId('async-task-board-empty')).toBeNull();
    fireEvent.click(screen.getByTestId('async-task-board-refresh'));
    await screen.findByTestId('async-task-board-empty');
    expect(screen.queryByText(/读取失败/)).toBeNull();
  });
});
