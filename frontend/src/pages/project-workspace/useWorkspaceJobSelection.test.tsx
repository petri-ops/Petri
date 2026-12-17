import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolJob } from '@/lib/project-types';
import { useWorkspaceJobSelection } from './useWorkspaceJobSelection';

afterEach(cleanup);

function job(id: string, status: ToolJob['status'], conversationId?: string | null): ToolJob {
  return {
    id,
    tool_id: 'tool',
    status,
    created_at: 0,
    conversationId: conversationId ?? undefined,
  };
}

function setup(overrides: Record<string, unknown> = {}) {
  const bindActiveJob = vi.fn();
  const options = {
    activeJobId: null as string | null,
    activeConvId: null as string | null,
    conversationJobs: [] as ToolJob[],
    jobs: [] as ToolJob[],
    loading: false,
    bindActiveJob,
    ...overrides,
  };
  const hook = renderHook((props) => useWorkspaceJobSelection(props as never), { initialProps: options });
  return { hook, bindActiveJob };
}

describe('useWorkspaceJobSelection (HOST-REFACTOR-F2)', () => {
  it('会话归属 job 必须匹配当前会话；无会话归属按项目结果放行', () => {
    const convJob = job('j1', 'done', 'c1');
    const projectJob = job('j2', 'done', null);
    const { hook } = setup({ activeJobId: 'j1', activeConvId: 'c2', conversationJobs: [convJob] });
    expect(hook.result.current.activeJob).toBeNull();
    act(() => { hook.rerender({ activeJobId: 'j2', activeConvId: 'c2', conversationJobs: [], jobs: [projectJob], loading: false, bindActiveJob: vi.fn() }); });
    expect(hook.result.current.activeJob).toBe(projectJob);
  });

  it('jobStats 按状态计数并保留 liveJobsPreview（最多 3 条）', () => {
    const { hook } = setup({
      conversationJobs: [
        job('1', 'running'), job('2', 'pending'), job('3', 'running'), job('4', 'pending'),
        job('5', 'done'), job('6', 'failed'), job('7', 'cancelled'),
      ],
    });
    expect(hook.result.current.jobStats).toEqual({ running: 2, failed: 1, done: 1, pending: 3 });
    expect(hook.result.current.liveJobsPreview.map((j) => j.id)).toEqual(['1', '2', '3']);
  });

  it('加载完成后无选中任务时绑定会话首条结果', () => {
    const first = job('j1', 'done');
    const { bindActiveJob } = setup({ loading: false, activeJobId: null, conversationJobs: [first] });
    expect(bindActiveJob).toHaveBeenCalledWith('j1');
  });

  it('加载中或已有选中任务时不自动绑定', () => {
    const first = job('j1', 'done');
    const { bindActiveJob: bindLoading } = setup({ loading: true, activeJobId: null, conversationJobs: [first] });
    expect(bindLoading).not.toHaveBeenCalled();
    const { bindActiveJob: bindSelected } = setup({ loading: false, activeJobId: 'other', conversationJobs: [first] });
    expect(bindSelected).not.toHaveBeenCalled();
  });
});
