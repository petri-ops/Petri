import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { petriEvents } from '@/lib/events';

vi.mock('@/components/copilot/conversationRunStore', () => ({
  isConversationRunning: () => false,
}));

import { useWorkspaceConversationSeed } from './useWorkspaceConversationSeed';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe('useWorkspaceConversationSeed (HOST-REFACTOR-F2)', () => {
  it('无活跃会话时自动选首条会话', () => {
    const setActiveConvId = vi.fn();
    renderHook(() => useWorkspaceConversationSeed({
      projectId: 'p1',
      conversations: [{ id: 'c1' }, { id: 'c2' }],
      activeConvId: null,
      setActiveConvId,
    }));
    expect(setActiveConvId).toHaveBeenCalledWith('c1');
  });

  it('消费一次性 preselect 交接并清理 key', () => {
    sessionStorage.setItem('petri.conversationPreselect', JSON.stringify({ conversationId: 'c2' }));
    const setActiveConvId = vi.fn();
    renderHook(() => useWorkspaceConversationSeed({
      projectId: 'p1',
      conversations: [{ id: 'c1' }, { id: 'c2' }],
      activeConvId: null,
      setActiveConvId,
    }));
    expect(setActiveConvId).toHaveBeenCalledWith('c2');
    expect(sessionStorage.getItem('petri.conversationPreselect')).toBeNull();
  });

  it('只在 projectId 变化时清空活跃会话（mount 不清）', () => {
    const setActiveConvId = vi.fn();
    const { rerender } = renderHook(
      ({ projectId }) => useWorkspaceConversationSeed({
        projectId,
        conversations: [],
        activeConvId: null,
        setActiveConvId,
      }),
      { initialProps: { projectId: 'p1' } },
    );
    expect(setActiveConvId).not.toHaveBeenCalled();
    rerender({ projectId: 'p2' });
    expect(setActiveConvId).toHaveBeenCalledWith(null);
  });

  it('欢迎页首问交接：命中 activeConvId 后派发 copilotAsk 并清理', () => {
    sessionStorage.setItem('petri.welcomeLaunch', JSON.stringify({ conversationId: 'c1', prompt: '开始分析' }));
    const details: unknown[] = [];
    const listener = (event: Event) => details.push((event as CustomEvent).detail);
    window.addEventListener(petriEvents.copilotAsk, listener);
    renderHook(() => useWorkspaceConversationSeed({
      projectId: 'p1',
      conversations: [{ id: 'c1' }],
      activeConvId: 'c1',
      setActiveConvId: vi.fn(),
    }));
    expect(details).toEqual([{ prompt: '开始分析' }]);
    expect(sessionStorage.getItem('petri.welcomeLaunch')).toBeNull();
    window.removeEventListener(petriEvents.copilotAsk, listener);
  });

  it('非当前会话的首问交接不派发也不消费', () => {
    sessionStorage.setItem('petri.welcomeLaunch', JSON.stringify({ conversationId: 'other', prompt: '开始分析' }));
    const details: unknown[] = [];
    const listener = (event: Event) => details.push((event as CustomEvent).detail);
    window.addEventListener(petriEvents.copilotAsk, listener);
    renderHook(() => useWorkspaceConversationSeed({
      projectId: 'p1',
      conversations: [{ id: 'c1' }],
      activeConvId: 'c1',
      setActiveConvId: vi.fn(),
    }));
    expect(details).toEqual([]);
    expect(sessionStorage.getItem('petri.welcomeLaunch')).not.toBeNull();
    window.removeEventListener(petriEvents.copilotAsk, listener);
  });
});
