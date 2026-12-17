import type { MutableRefObject } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { NavigateFunction } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceUrlActions } from './useWorkspaceUrlActions';

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
});

function setup(overrides: Record<string, unknown> = {}) {
  const navigate = vi.fn() as unknown as NavigateFunction;
  const openSurface = vi.fn();
  const setRightOpen = vi.fn();
  const bindActiveJob = vi.fn();
  const openResultRequestSequenceRef: MutableRefObject<number> = { current: 0 };
  const options = {
    projectId: 'p1',
    navigate,
    searchParams: new URLSearchParams(),
    workspaceMode: 'chat' as const,
    openSurface,
    setRightOpen,
    bindActiveJob,
    openResultRequestSequenceRef,
    ...overrides,
  };
  const hook = renderHook(() => useWorkspaceUrlActions(options as never));
  return { navigate, openSurface, setRightOpen, bindActiveJob, openResultRequestSequenceRef, hook };
}

describe('useWorkspaceUrlActions (HOST-REFACTOR-F2)', () => {
  it('旧 ?mode= 深链归一化到子路径并去掉 query', () => {
    const { navigate } = setup({ searchParams: new URLSearchParams('mode=scheduled&job=j1') });
    expect(navigate).toHaveBeenCalledWith('/project/p1/scheduled?job=j1', { replace: true });
  });

  it('updateWorkspaceMode 写路径段并保留当前 query', () => {
    window.history.replaceState({}, '', '/project/p1?job=j1');
    const { hook, navigate } = setup();
    act(() => { hook.result.current.updateWorkspaceMode('scheduled'); });
    expect(navigate).toHaveBeenCalledWith('/project/p1/scheduled?job=j1', { replace: true });
  });

  it('syncResultQuery 换任务时清 artifact 并推进打开序号', () => {
    window.history.replaceState({}, '', '/project/p1?job=j1&artifact=a1');
    const { hook, navigate, openResultRequestSequenceRef } = setup();
    act(() => { hook.result.current.syncResultQuery('j2'); });
    expect(openResultRequestSequenceRef.current).toBe(1);
    expect(navigate).toHaveBeenCalledWith('/project/p1?job=j2', { replace: true });
  });

  it('syncResultQuery 同任务保留 artifact 且不推进序号', () => {
    window.history.replaceState({}, '', '/project/p1?job=j1&artifact=a1');
    const { hook, openResultRequestSequenceRef } = setup();
    act(() => { hook.result.current.syncResultQuery('j1'); });
    expect(openResultRequestSequenceRef.current).toBe(0);
  });

  it('openRightPanel 打开 surface 并展开右栏', () => {
    const { hook, openSurface, setRightOpen } = setup();
    act(() => { hook.result.current.openRightPanel('files'); });
    expect(openSurface).toHaveBeenCalledWith('files');
    expect(setRightOpen).toHaveBeenCalledWith(true);
  });

  it('openResultInRail 绑定任务、展开右栏 jobs 并同步 URL', () => {
    window.history.replaceState({}, '', '/project/p1');
    const { hook, openSurface, setRightOpen, bindActiveJob, navigate } = setup();
    act(() => { hook.result.current.openResultInRail('j9'); });
    expect(bindActiveJob).toHaveBeenCalledWith('j9');
    expect(setRightOpen).toHaveBeenCalledWith(true);
    expect(openSurface).toHaveBeenCalledWith('jobs');
    expect(navigate).toHaveBeenCalledWith('/project/p1?job=j9', { replace: true });
  });
});
