import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { petriEvents } from '@/lib/events';

const mocks = vi.hoisted(() => ({
  getProject: vi.fn<(id: string) => Promise<unknown>>(),
  listProjectJobs: vi.fn<(id: string) => Promise<unknown[]>>(),
  listDatasetsByProject: vi.fn<(id: string) => Promise<unknown[]>>(),
  invalidationCallback: null as null | ((info: { domain: string }) => void),
}));

vi.mock('@/lib/project-store', () => ({
  getProject: (id: string) => mocks.getProject(id),
  listProjectJobs: (id: string) => mocks.listProjectJobs(id),
  listDatasetsByProject: (id: string) => mocks.listDatasetsByProject(id),
}));

vi.mock('@/hooks/useInvalidationStream', () => ({
  useInvalidationStream: (_enabled: boolean, onInvalidate: (info: { domain: string }) => void) => {
    mocks.invalidationCallback = onInvalidate;
    return { phase: 'connected' };
  },
}));

import { useWorkspaceProjectData } from './useWorkspaceProjectData';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.invalidationCallback = null;
});

const project = { id: 'p1', name: 'P1', createdAt: 'now', updatedAt: 'now' };
const toolJob = { id: 'j1', tool_id: 'tool', status: 'done', created_at: 0 };
const dataset = { id: 'd1', projectId: 'p1', name: 'D', ossUrl: '', size: 0, uploadedAt: 'now' };

function setup(overrides: Record<string, unknown> = {}) {
  const refreshConversationJobs = vi.fn(() => Promise.resolve([]));
  const refreshConversations = vi.fn(() => Promise.resolve([]));
  const refreshOtherConversations = vi.fn(() => Promise.resolve(undefined));
  const updateWorkspaceMode = vi.fn();
  const options = {
    projectId: 'p1',
    refreshConversationJobs,
    refreshConversations,
    refreshOtherConversations,
    updateWorkspaceMode,
    ...overrides,
  };
  const hook = renderHook(() => useWorkspaceProjectData(options as never));
  return { hook, refreshConversationJobs, refreshConversations, refreshOtherConversations, updateWorkspaceMode };
}

describe('useWorkspaceProjectData (HOST-REFACTOR-F2)', () => {
  it('加载项目/结果/数据集并清除 loading', async () => {
    mocks.getProject.mockResolvedValue(project);
    mocks.listProjectJobs.mockResolvedValue([toolJob]);
    mocks.listDatasetsByProject.mockResolvedValue([dataset]);
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    expect(hook.result.current.project).toEqual(project);
    expect(hook.result.current.jobs).toEqual([toolJob]);
    expect(hook.result.current.datasets).toEqual([dataset]);
    expect(hook.result.current.error).toBe('');
  });

  it('项目不存在时给致命错误并清空 project', async () => {
    mocks.getProject.mockResolvedValue(null);
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    expect(hook.result.current.project).toBeNull();
    expect(hook.result.current.error).toBe('项目不存在或无权访问');
    expect(mocks.listProjectJobs).not.toHaveBeenCalled();
  });

  it('轮询瞬时失败保留已加载项目并展示错误', async () => {
    mocks.getProject.mockResolvedValueOnce(project);
    mocks.listProjectJobs.mockResolvedValue([toolJob]);
    mocks.listDatasetsByProject.mockResolvedValue([dataset]);
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    mocks.getProject.mockRejectedValueOnce(new Error('network down'));
    act(() => {
      window.dispatchEvent(new CustomEvent(petriEvents.softRefresh));
    });
    await waitFor(() => expect(hook.result.current.error).toBe('network down'));
    expect(hook.result.current.project).toEqual(project);
    expect(hook.result.current.jobs).toEqual([toolJob]);
  });

  it('softRefresh 同时刷新会话结果与会话列表', async () => {
    mocks.getProject.mockResolvedValue(project);
    mocks.listProjectJobs.mockResolvedValue([]);
    mocks.listDatasetsByProject.mockResolvedValue([]);
    const { refreshConversationJobs, refreshConversations } = setup();
    await waitFor(() => expect(mocks.getProject).toHaveBeenCalled());
    await waitFor(() => expect(mocks.getProject).toHaveBeenCalledTimes(1));
    act(() => {
      window.dispatchEvent(new CustomEvent(petriEvents.softRefresh));
    });
    await waitFor(() => expect(mocks.getProject).toHaveBeenCalledTimes(2));
    expect(refreshConversationJobs).toHaveBeenCalled();
    expect(refreshConversations).toHaveBeenCalled();
  });

  it('conversationForked 切回 chat 并刷新会话列表', async () => {
    mocks.getProject.mockResolvedValue(project);
    mocks.listProjectJobs.mockResolvedValue([]);
    mocks.listDatasetsByProject.mockResolvedValue([]);
    const { updateWorkspaceMode, refreshConversations, refreshOtherConversations } = setup();
    await waitFor(() => expect(mocks.getProject).toHaveBeenCalled());
    act(() => {
      window.dispatchEvent(new CustomEvent(petriEvents.conversationForked, { detail: { newConversationId: 'c2', projectId: 'p1' } }));
    });
    expect(updateWorkspaceMode).toHaveBeenCalledWith('chat');
    expect(refreshConversations).toHaveBeenCalled();
    expect(refreshOtherConversations).toHaveBeenCalled();
  });

  it('jobs 域失效通知触发重新加载，其他域不触发', async () => {
    mocks.getProject.mockResolvedValue(project);
    mocks.listProjectJobs.mockResolvedValue([]);
    mocks.listDatasetsByProject.mockResolvedValue([]);
    setup();
    await waitFor(() => expect(mocks.getProject).toHaveBeenCalledTimes(1));
    act(() => { mocks.invalidationCallback?.({ domain: 'files' }); });
    expect(mocks.getProject).toHaveBeenCalledTimes(1);
    act(() => { mocks.invalidationCallback?.({ domain: 'jobs' }); });
    await waitFor(() => expect(mocks.getProject).toHaveBeenCalledTimes(2));
  });
});
