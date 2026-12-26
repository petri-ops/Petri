import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { petriEvents } from '@/lib/events';

const acknowledgeConversationChanges = vi.fn<(conversationId: string) => void>();
vi.mock('@/components/copilot/conversationChangesStore', () => ({
  acknowledgeConversationChanges: (conversationId: string) => acknowledgeConversationChanges(conversationId),
}));

import { useWorkspaceSurfaceEvents } from './useWorkspaceSurfaceEvents';

afterEach(() => {
  cleanup();
  acknowledgeConversationChanges.mockReset();
});

function dispatch(name: string, detail?: unknown) {
  act(() => {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  });
}

function setup(overrides: Record<string, unknown> = {}) {
  const openRightPanel = vi.fn();
  const setRightToolMenuOpen = vi.fn();
  const options = {
    rightOpen: true,
    rightTab: 'home',
    activeConvId: 'c1',
    openRightPanel,
    setRightToolMenuOpen,
    ...overrides,
  };
  const hook = renderHook((props) => useWorkspaceSurfaceEvents(props as never), { initialProps: options });
  return { hook, openRightPanel, setRightToolMenuOpen };
}

describe('useWorkspaceSurfaceEvents (HOST-REFACTOR-F2)', () => {
  it('右栏关闭时收起工具菜单', () => {
    const { hook, setRightToolMenuOpen } = setup();
    hook.rerender({ rightOpen: false, rightTab: 'home', activeConvId: 'c1', openRightPanel: vi.fn(), setRightToolMenuOpen });
    expect(setRightToolMenuOpen).toHaveBeenCalledWith(false);
  });

  it('reviewOpenFile / planSurfaceOpen 事件切到对应右栏 tab', () => {
    const { openRightPanel } = setup();
    dispatch(petriEvents.reviewOpenFile);
    dispatch(petriEvents.planSurfaceOpen);
    expect(openRightPanel).toHaveBeenNthCalledWith(1, 'review');
    expect(openRightPanel).toHaveBeenNthCalledWith(2, 'plan');
  });

  it('model3dOpen 有来源时写请求并切 model3d；空来源忽略', () => {
    const { hook, openRightPanel } = setup();
    dispatch(petriEvents.model3dOpen, {});
    expect(openRightPanel).not.toHaveBeenCalled();
    dispatch(petriEvents.model3dOpen, { scenePath: '/tmp/a.glb' });
    expect(openRightPanel).toHaveBeenCalledWith('model3d');
    expect(hook.result.current.model3dOpenRequest?.scenePath).toBe('/tmp/a.glb');
  });

  it('agentOpenInRail 记录 runId 并切 agent', () => {
    const { hook, openRightPanel } = setup();
    dispatch(petriEvents.agentOpenInRail, { runId: 'r1' });
    expect(openRightPanel).toHaveBeenCalledWith('agent');
    expect(hook.result.current.agentTabRunId).toBe('r1');
  });

  it('激活 review tab 时回写当前会话已读', () => {
    setup({ rightTab: 'review', activeConvId: 'c1' });
    expect(acknowledgeConversationChanges).toHaveBeenCalledWith('c1');
  });

  it('UI-825: browserOpen 合法 http(s) 切内置浏览器并写 URL，非法协议忽略', () => {
    const setBrowserUrl = vi.fn();
    const { openRightPanel } = setup({ setBrowserUrl });
    dispatch(petriEvents.browserOpen, { url: 'javascript:alert(1)' });
    expect(setBrowserUrl).not.toHaveBeenCalled();
    expect(openRightPanel).not.toHaveBeenCalled();

    dispatch(petriEvents.browserOpen, { url: 'https://github.com/petri-ops/petri' });
    expect(setBrowserUrl).toHaveBeenCalledWith('https://github.com/petri-ops/petri');
    expect(openRightPanel).toHaveBeenCalledWith('browser');
  });
});
