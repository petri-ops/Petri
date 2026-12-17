import type { MutableRefObject } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import type { NavigateFunction } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolJob } from '@/lib/project-types';

vi.mock('@/lib/authClient', () => ({
  getToken: () => 'token',
  getApiPrefix: () => 'http://backend.test',
}));

import { useWorkspaceOpenResult } from './useWorkspaceOpenResult';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function job(id: string, conversationId?: string | null, projectId?: string | null): ToolJob {
  return {
    id,
    tool_id: 'tool',
    status: 'done',
    created_at: 0,
    conversationId: conversationId ?? undefined,
    project_id: projectId ?? null,
  };
}

function setup(overrides: Record<string, unknown> = {}) {
  const navigate = vi.fn() as unknown as NavigateFunction;
  const setActiveConvId = vi.fn();
  const setJobs = vi.fn();
  const bindActiveJob = vi.fn();
  const openResultInRail = vi.fn();
  const setWorkspaceNotice = vi.fn();
  const openResultRequestSequenceRef: MutableRefObject<number> = { current: 0 };
  const state = {
    conversationJobs: [] as ToolJob[],
    jobs: [] as ToolJob[],
    activeConvId: null as string | null,
  };
  const options = {
    projectId: 'p1',
    activeConvId: state.activeConvId,
    setActiveConvId,
    conversationJobs: state.conversationJobs,
    jobs: state.jobs,
    setJobs,
    navigate,
    bindActiveJob,
    openResultInRail,
    setWorkspaceNotice,
    openResultRequestSequenceRef,
    ...overrides,
  };
  const hook = renderHook(() => useWorkspaceOpenResult(options as never));
  return {
    handleOpenResult: hook.result.current.handleOpenResult,
    navigate, setActiveConvId, setJobs, bindActiveJob, openResultInRail, setWorkspaceNotice,
    openResultRequestSequenceRef,
  };
}

describe('useWorkspaceOpenResult (HOST-REFACTOR-F2)', () => {
  it('已匹配会话归属 job 时直接绑定并打开右栏', async () => {
    const convJob = job('j1', 'c1');
    const ctx = setup({ activeConvId: 'c1', conversationJobs: [convJob] });
    const ok = await ctx.handleOpenResult('j1');
    expect(ok).toBe(true);
    expect(ctx.setActiveConvId).not.toHaveBeenCalled();
    expect(ctx.openResultInRail).toHaveBeenCalledWith('j1');
    expect(ctx.openResultRequestSequenceRef.current).toBe(1);
  });

  it('会话归属不同时先切会话再打开', async () => {
    const convJob = job('j1', 'c2');
    const ctx = setup({ activeConvId: 'c1', conversationJobs: [convJob] });
    const ok = await ctx.handleOpenResult('j1');
    expect(ok).toBe(true);
    expect(ctx.setActiveConvId).toHaveBeenCalledWith('c2');
    expect(ctx.openResultInRail).toHaveBeenCalledWith('j1');
  });

  it('目标项目不同时直接 navigate 并返回 true', async () => {
    const ctx = setup();
    const ok = await ctx.handleOpenResult('j1', 'p2');
    expect(ok).toBe(true);
    expect(ctx.navigate).toHaveBeenCalledWith('/project/p2?job=j1');
    expect(ctx.openResultInRail).not.toHaveBeenCalled();
  });

  it('本地找不到且 status 查询失败时提示并清空选中', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      json: () => Promise.resolve({ ok: false }),
    })));
    const ctx = setup();
    const ok = await ctx.handleOpenResult('missing');
    expect(ok).toBe(false);
    expect(ctx.bindActiveJob).toHaveBeenCalledWith(null);
    expect(ctx.setWorkspaceNotice).toHaveBeenCalledWith('找不到这个结果，或当前项目无权访问它。');
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('http://backend.test/tools/status/missing', expect.anything());
  });

  it('冷启动 status 查询取回任务后写入列表并打开（completed 归一为 done）', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      json: () => Promise.resolve({
        ok: true,
        id: 'j9',
        toolId: 'deg',
        status: 'completed',
        createdAt: 100,
        conversationId: null,
        projectId: 'p1',
      }),
    })));
    const ctx = setup();
    const ok = await ctx.handleOpenResult('j9');
    expect(ok).toBe(true);
    expect(ctx.setJobs).toHaveBeenCalledTimes(1);
    const updater = ctx.setJobs.mock.calls[0][0] as (prev: ToolJob[]) => ToolJob[];
    const next = updater([]);
    expect(next[0]).toMatchObject({ id: 'j9', status: 'done', name: 'deg via agent' });
    expect(ctx.openResultInRail).toHaveBeenCalledWith('j9');
  });

  it('status 查询归属其他项目时 navigate 返回 true 且不写 jobs', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      json: () => Promise.resolve({ ok: true, id: 'j9', status: 'running', projectId: 'p2' }),
    })));
    const ctx = setup();
    const ok = await ctx.handleOpenResult('j9');
    expect(ok).toBe(true);
    expect(ctx.navigate).toHaveBeenCalledWith('/project/p2?job=j9');
    expect(ctx.setJobs).not.toHaveBeenCalled();
    expect(ctx.openResultInRail).not.toHaveBeenCalled();
  });
});
