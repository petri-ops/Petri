// UI-837 — 右侧辅助工作区标签批量关闭：右键 5 项（含关闭左侧与边界禁用）+ 多标签一键关闭全部。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TitleBarRightZone } from './TitleBarRightZone';
import type { IconName } from '@/components/icons/Icon';

vi.mock('@/components/desktop/WorkspacePanelsContext', () => ({
  useWorkspacePanelsContext: () => mockPanels,
}));

const mockPanels = {
  rightOpen: true,
  bottomTerminalOpen: false,
  toggleBottomTerminal: vi.fn(),
  toggleRight: vi.fn(),
  titleBar: {
    tabs: [] as Array<{ id: string; label: string; icon: IconName; closable?: boolean }>,
    activeTabId: null as string | null,
    reviewCount: 0,
    reviewStat: null as { added: number; removed: number } | null,
    onSelectTab: vi.fn(),
    onCloseTab: vi.fn(),
    onCloseOtherTabs: vi.fn(),
    onCloseTabsToLeft: vi.fn(),
    onCloseTabsToRight: vi.fn(),
    onCloseAllTabs: vi.fn(),
    onMoreAction: vi.fn(),
    toolMenuOpen: false,
    toolMenuItems: [],
    onSelectToolItem: vi.fn(),
  },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockPanels.titleBar.tabs = [];
  mockPanels.titleBar.activeTabId = null;
});

function renderZone(tabs: Array<{ id: string; label: string; icon: IconName; closable?: boolean }>) {
  mockPanels.titleBar.tabs = tabs;
  mockPanels.titleBar.activeTabId = tabs[0]?.id ?? null;
  return render(
    <MemoryRouter initialEntries={['/project/p_ui837_bulk_close']}>
      <TitleBarRightZone />
    </MemoryRouter>,
  );
}

describe('TitleBarRightZone 批量关闭（UI-837）', () => {
  it('单标签不显示「关闭全部」按钮；右键菜单仅允许关闭与关闭全部', () => {
    renderZone([{ id: 'files', label: '文件', icon: 'folder', closable: true }]);
    expect(screen.queryByTestId('work-surface-close-all')).toBeNull();
    const tabPill = document.querySelector('[data-tab-id="files"]') as HTMLElement;
    fireEvent.contextMenu(tabPill);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-close').disabled).toBe(false);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeOthers').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeLeft').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeRight').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeAll').disabled).toBe(false);
  });

  it('多标签显示一键「关闭全部」按钮并触发 onCloseAllTabs', () => {
    renderZone([
      { id: 'files', label: '文件', icon: 'folder', closable: true },
      { id: 'review', label: '审阅', icon: 'git-branch', closable: true },
      { id: 'browser', label: '浏览器', icon: 'globe', closable: true },
    ]);
    const closeAllBtn = screen.getByTestId('work-surface-close-all');
    fireEvent.click(closeAllBtn);
    expect(mockPanels.titleBar.onCloseAllTabs).toHaveBeenCalledTimes(1);
  });

  it('中间标签右键 5 项全可用，点击「关闭左侧」回调 onCloseTabsToLeft 并收起菜单', () => {
    renderZone([
      { id: 'files', label: '文件', icon: 'folder', closable: true },
      { id: 'review', label: '审阅', icon: 'git-branch', closable: true },
      { id: 'browser', label: '浏览器', icon: 'globe', closable: true },
    ]);
    const midPill = document.querySelector('[data-tab-id="review"]') as HTMLElement;
    fireEvent.contextMenu(midPill);
    const menu = screen.getByTestId('work-surface-tab-menu');
    expect(menu.parentElement).toBe(document.body);
    const closeLeft = screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeLeft');
    const closeRight = screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeRight');
    expect(closeLeft.disabled).toBe(false);
    expect(closeRight.disabled).toBe(false);
    fireEvent.click(closeLeft);
    expect(mockPanels.titleBar.onCloseTabsToLeft).toHaveBeenCalledWith('review');
    expect(screen.queryByTestId('work-surface-tab-menu')).toBeNull();
  });

  it('首位标签禁用「关闭左侧」，末位标签禁用「关闭右侧」', () => {
    renderZone([
      { id: 'files', label: '文件', icon: 'folder', closable: true },
      { id: 'browser', label: '浏览器', icon: 'globe', closable: true },
    ]);
    fireEvent.contextMenu(document.querySelector('[data-tab-id="files"]') as HTMLElement);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeLeft').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeRight').disabled).toBe(false);
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.contextMenu(document.querySelector('[data-tab-id="browser"]') as HTMLElement);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeLeft').disabled).toBe(false);
    expect(screen.getByTestId<HTMLButtonElement>('work-surface-tab-menu-closeRight').disabled).toBe(true);
  });
});
