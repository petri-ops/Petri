// BLOCK-250 — 标题栏注册 effect 的复位必须只在卸载；effect 重跑不得把标题打回默认。
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE_WORK_SURFACES } from '@/lib/workSurface/registry';

const mockCatalog = vi.hoisted<{ tools: Array<{ id: string }> }>(() => ({ tools: [] }));

vi.mock('@/lib/tool-catalog', () => ({
  useToolCatalog: () => ({ tools: mockCatalog.tools, loading: false, error: null, reload: vi.fn() }),
}));

vi.mock('@/components/copilot/conversationChangesStore', () => ({
  useConversationUnreviewedCount: () => 0,
  useConversationShortstat: () => null,
}));

import { useWorkspaceTitleBar } from './useWorkspaceTitleBar';

type TitleBarPatch = {
  title?: string;
  toolMenuItems?: Array<{ id: string; label: string; icon: string; isOpen?: boolean; group?: string }>;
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
  mockCatalog.tools = [];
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

describe('useWorkspaceTitleBar slimmed tool menu (right panel slimming batch 1)', () => {
  it('removes duplicate host:terminal/host:side-chat and groups all visible core surfaces into 3 contiguous groups', () => {
    const openRightPanel = vi.fn();
    renderHook((props) => useWorkspaceTitleBar(props), {
      initialProps: options({
        surfaces: [...CORE_WORK_SURFACES],
        openRightPanel,
      }),
    });
    const patch = updateTitleBar.mock.calls.at(-1)?.[0];
    expect(patch).toBeTruthy();
    if (!patch) return;

    const items = patch.toolMenuItems || [];
    const ids = items.map((item) => item.id);
    // Removed duplicates & hidden low-frequency/merged surfaces
    expect(ids).not.toContain('host:terminal');
    expect(ids).not.toContain('host:side-chat');
    expect(ids).not.toContain('model3d');
    expect(ids).not.toContain('agent');
    expect(ids).not.toContain('generated');
    expect(ids).not.toContain('analyze');
    expect(ids).not.toContain('io');
    expect(ids).not.toContain('jobs');
    expect(ids.some((id) => String(id).startsWith('host:mode:'))).toBe(false);

    // Core descriptors remain intact for on-demand/legacy open paths
    const coreIds = CORE_WORK_SURFACES.map((surface) => surface.id);
    expect(coreIds).toEqual(expect.arrayContaining(['model3d', 'agent', 'generated', 'analyze', 'io', 'jobs']));

    // Explicit group membership for chat & overview, 3 groups total (no 环境入口), 7 default items
    const groups = items.map((item) => item.group);
    expect(groups).not.toContain('环境入口');
    expect(items.find((item) => item.id === 'chat')?.group).toBe('主工作区');
    expect(items.find((item) => item.id === 'overview')?.group).toBe('主工作区');
    expect(items.map((item) => [item.group, item.id])).toEqual([
      ['主工作区', 'files'],
      ['主工作区', 'browser'],
      ['主工作区', 'chat'],
      ['主工作区', 'overview'],
      ['分析治理', 'review'],
      ['审计证据', 'trace'],
      ['审计证据', 'plan'],
    ]);

    patch.onSelectToolItem?.('chat');
    expect(openRightPanel).toHaveBeenCalledWith('chat');
  });

  it('includes analyze in 分析治理 only when installed packs provide catalog tools', () => {
    mockCatalog.tools = [{ id: 'tool-1' }];
    renderHook((props) => useWorkspaceTitleBar(props), {
      initialProps: options({ surfaces: [...CORE_WORK_SURFACES] }),
    });
    const patch = updateTitleBar.mock.calls.at(-1)?.[0];
    const analyzeItem = (patch?.toolMenuItems || []).find((item) => item.id === 'analyze');
    expect(analyzeItem).toBeTruthy();
    expect(analyzeItem?.group).toBe('分析治理');
  });
});
