// BLOCK-250 — 标题栏注册 effect 的复位必须只在卸载；effect 重跑不得把标题打回默认。
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/copilot/conversationChangesStore', () => ({
  useConversationUnreviewedCount: () => 0,
  useConversationShortstat: () => null,
}));

import { useWorkspaceTitleBar } from './useWorkspaceTitleBar';

type TitleBarPatch = {
  title?: string;
  toolMenuItems?: Array<{ id: string; label: string; icon: string; isOpen?: boolean }>;
  onSelectToolItem?: ((id: string) => void) | null;
};
const updateTitleBar = vi.fn<(patch: TitleBarPatch) => void>();

function options(overrides: Record<string, unknown> = {}) {
  return {
    updateTitleBar,
    projectName: 'P',
    projectId: 'p1',
    titleBarTitle: '标题',
    rightTab: 'home',
    rightToolMenuOpen: false,
    tabs: [],
    surfaces: [],
    activeJobId: null,
    conversationJobs: [],
    browserCanGoBack: false,
    browserCanGoForward: false,
    conversations: [],
    activeConvId: null,
    handleSwitchConversation: null,
    handleOpenRightResults: vi.fn(),
    handleSelectTitleBarResult: vi.fn(),
    openRightPanel: vi.fn(),
    closeRightPanelTab: vi.fn(),
    closeOtherTabs: vi.fn(),
    closeTabsToRight: vi.fn(),
    closeAllTabs: vi.fn(),
    setRightOpen: vi.fn(),
    setRightTab: vi.fn(),
    setRightToolMenuOpen: vi.fn(),
    bottomTerminalOpen: false,
    onToggleBottomTerminal: vi.fn(),
    sideChatOpen: false,
    onToggleSideChat: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  updateTitleBar.mockReset();
});

describe('useWorkspaceTitleBar (BLOCK-250 loop regression)', () => {
  it('effect 重跑不重置标题栏；复位只在卸载发生', () => {
    const { rerender, unmount } = renderHook((props) => useWorkspaceTitleBar(props), {
      initialProps: options(),
    });
    expect(updateTitleBar).toHaveBeenCalledWith(expect.objectContaining({ title: '标题' }));

    updateTitleBar.mockClear();
    rerender(options({ rightToolMenuOpen: true }));
    const resetOnRerun = updateTitleBar.mock.calls.filter(([patch]) => patch && patch.title === 'Petri');
    expect(resetOnRerun).toHaveLength(0);

    unmount();
    expect(updateTitleBar.mock.calls.some(([patch]) => patch && patch.title === 'Petri')).toBe(true);
  });
});

/**
 * item 99 / Wave 0C HK-01 — 清理过期依赖。
 * conversations / activeConvId / handleSwitchConversation 仅作为 effect 依赖出现
 * （effect 体内零消费：顶栏会话选择器早已退役），却让每次会话切换都重跑整段
 * updateTitleBar 注册。清理后：改变这三者不得触发重复注册。
 */
describe('useWorkspaceTitleBar stale deps (item 99 / Wave 0C)', () => {
  it('HK-0C-TB-1：conversations/activeConvId/handleSwitchConversation 变化不触发重注册', () => {
    // 固定其余 props 身份（options() 每次新建 vi.fn() 会让无关依赖也变化），只变过期依赖。
    const base = options();
    // 用可变引用承载 props：renderHook 回调用它取当前 props，rerender 只改引用值，
    // 其余回调身份保持不变（避免无关依赖变化触发重注册）。
    type Opts = Parameters<typeof useWorkspaceTitleBar>[0];
    const current: { value: Opts } = { value: base };
    const { rerender } = renderHook(() => useWorkspaceTitleBar(current.value));
    updateTitleBar.mockClear();
    current.value = {
      ...base,
      conversations: [{ id: 'c1' }],
      activeConvId: 'conv-1',
      handleSwitchConversation: vi.fn(),
    };
    rerender();
    expect(updateTitleBar).not.toHaveBeenCalled();
  });
});

describe('useWorkspaceTitleBar host entries (BLOCK-253 E1)', () => {
  it('lists terminal/side-chat and dispatches via one menu; center result modes retired (BLOCK-334)', () => {
    const onToggleBottomTerminal = vi.fn();
    const onToggleSideChat = vi.fn();
    renderHook((props) => useWorkspaceTitleBar(props), {
      initialProps: options({ onToggleBottomTerminal, onToggleSideChat }),
    });
    const patch = updateTitleBar.mock.calls.at(-1)?.[0];
    expect(patch).toBeTruthy();
    if (!patch) return;
    const ids = (patch.toolMenuItems || []).map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['host:terminal', 'host:side-chat']));
    // 结果子态切换只在右栏结果 tab 内，标题栏菜单不再列中央四态项
    expect(ids.some((id) => String(id).startsWith('host:mode:'))).toBe(false);
    expect(patch.onSelectToolItem).toBeTruthy();
    const onSelect = patch.onSelectToolItem;
    if (!onSelect) return;
    onSelect('host:terminal');
    expect(onToggleBottomTerminal).toHaveBeenCalledTimes(1);
    onSelect('host:side-chat');
    expect(onToggleSideChat).toHaveBeenCalledTimes(1);
  });
});
