// item 102 HK-01 — 侧聊改造契约测试（红→绿先行）。
// 覆盖：右栏 chat tab 内嵌 SimpleChat（复用 SideChatWindowPage 实例配置）、
// tab 内按钮弹出、拖拽 tab 标签弹出且 tab 保留、主题 token 与主体一致。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RightPanel, type RightPanelContext } from './RightPanel';
import { TitleBarRightZone } from '@/components/desktop/titlebar/TitleBarRightZone';
import { CORE_WORK_SURFACE_IDS, CORE_WORK_SURFACES } from '@/lib/workSurface/registry';

// SimpleChat 探针：把「实例配置」以 data-* 投影出来，断言内嵌复用同一紧凑配置。
vi.mock('@/components/copilot/SimpleChat', () => ({
  SimpleChat: (props: {
    projectId: string;
    conversationId: string | null;
    compact?: boolean;
    slimComposer?: boolean;
    lockedAccessMode?: string;
    inputHeight?: number;
  }) => (
    <div
      data-testid="embedded-simple-chat"
      data-project-id={props.projectId}
      data-conversation-id={props.conversationId ?? ''}
      data-compact={String(!!props.compact)}
      data-slim={String(!!props.slimComposer)}
      data-access={props.lockedAccessMode ?? ''}
      data-input-height={String(props.inputHeight ?? '')}
    />
  ),
}));
vi.mock('@/pages/project-workspace/EmptyResult', () => ({
  EmptyResult: () => <div>empty</div>,
  readLastPanel: () => null,
  writeLastPanel: () => undefined,
}));
vi.mock('@/pages/project-workspace/RightFileTree', () => ({
  RightFileTree: () => <div>files</div>,
}));
vi.mock('@/pages/project-workspace/BrowserPanel', () => ({
  BrowserPanel: () => <div>browser</div>,
}));
vi.mock('@/components/desktop/WorkspacePanelsContext', () => ({
  useWorkspacePanelsContext: () => mockPanels,
}));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 599 } as unknown as Response)));
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mockPanels: Record<string, unknown> = {
  rightOpen: true,
  bottomTerminalOpen: false,
  toggleBottomTerminal: vi.fn(),
  toggleRight: vi.fn(),
  titleBar: {
    tabs: [{ id: 'chat', label: '侧聊', icon: 'message-circle', closable: true }],
    activeTabId: 'chat',
    reviewCount: 0,
    reviewStat: null,
    onSelectTab: vi.fn(),
    onCloseTab: vi.fn(),
    onMoreAction: vi.fn(),
    onPopOutChat: vi.fn(),
    toolMenuOpen: false,
    toolMenuItems: [],
    onSelectToolItem: vi.fn(),
  },
};

function makeCtx(overrides: Partial<RightPanelContext> = {}): RightPanelContext {
  return {
    width: 380,
    project: { id: 'project-1', name: 'Project' },
    projectId: 'project-1',
    activeConvId: 'conversation-1',
    openRightTabs: ['chat'],
    rightTab: 'chat',
    rightToolMenuOpen: false,
    openWorkspaceFiles: [],
    activeWorkspaceFile: null,
    backendStatus: {},
    browserUrl: 'about:blank',
    setRightTab: vi.fn(), setRightToolMenuOpen: vi.fn(), openRightPanel: vi.fn(), closeRightPanelTab: vi.fn(),
    setActiveWorkspaceFile: vi.fn(),
    setBottomTerminalOpen: vi.fn(), setRightOpen: vi.fn(),
    setActiveConvId: vi.fn(), handleAskAgent: vi.fn(), handleOpenWorkspaceFile: vi.fn(),
    handleActivateWorkspaceFile: vi.fn(), handleCloseWorkspaceFiles: vi.fn(),
    handleReorderWorkspaceFiles: vi.fn(), handleRenameWorkspaceFile: vi.fn(),
    handleReopenWorkspaceFile: vi.fn(), hasReopenableWorkspaceFile: false,
    handleWorkspaceFileDirtyMapChange: vi.fn(),
    handleOpenRightBrowser: vi.fn(), handleOpenRightFiles: vi.fn(),
    handleOpenRightChat: vi.fn(),
    onPopOutChat: vi.fn(),
    setBrowserUrl: vi.fn(), setBrowserCanGoBack: vi.fn(), setBrowserCanGoForward: vi.fn(),
    ...overrides,
  } as unknown as RightPanelContext;
}

describe('item 102 HK-01 — 侧聊默认内嵌右栏', () => {
  it('HK-102-1：work surface 注册表声明 chat tab（标签/图标单源）', () => {
    expect(CORE_WORK_SURFACE_IDS.chat).toBe('chat');
    const descriptor = CORE_WORK_SURFACES.find((surface) => surface.id === 'chat');
    expect(descriptor).toBeTruthy();
    expect(descriptor?.title).toBe('侧聊');
    expect(descriptor?.icon).toBe('message-circle');
  });

  it('HK-102-2：右栏 chat tab 内嵌 SimpleChat，完整配置（与左栏一致）+ 只读锁', () => {
    render(<RightPanel ctx={makeCtx()} visible workspaceMode="chat" />);
    const chat = screen.getByTestId('embedded-simple-chat');
    expect(chat).toBeTruthy();
    expect(chat.getAttribute('data-project-id')).toBe('project-1');
    // item 104 — 右栏是宽面板（非 300px 窄悬浮面），输入框用完整提示+底部计量条，
    // 与左侧主会话一致；仅保留侧聊业务语义的只读锁。
    expect(chat.getAttribute('data-compact')).toBe('false');
    expect(chat.getAttribute('data-slim')).toBe('false');
    expect(chat.getAttribute('data-access')).toBe('read');
  });

  it('HK-102-3：chat tab 内「弹出独立窗」按钮触发 onPopOutChat', () => {
    const onPopOutChat = vi.fn();
    render(<RightPanel ctx={makeCtx({ onPopOutChat })} visible workspaceMode="chat" />);
    fireEvent.click(screen.getByTestId('side-chat-popout-btn'));
    expect(onPopOutChat).toHaveBeenCalledTimes(1);
  });
});

describe('item 102 HK-01 — 拖拽 tab 标签弹出且 tab 保留', () => {
  it('HK-102-4：chat tab 标签可拖拽，释放触发 onPopOutChat，tab 仍在', () => {
    const onPopOutChat = vi.fn();
    (mockPanels.titleBar as Record<string, unknown>).onPopOutChat = onPopOutChat;
    const { container } = render(
      <MemoryRouter initialEntries={['/project/project-1']}>
        <TitleBarRightZone />
      </MemoryRouter>,
    );
    const pill = container.querySelector('[data-tab-id="chat"]');
    expect(pill).toBeTruthy();
    expect(pill?.getAttribute('draggable')).toBe('true');
    fireEvent.dragStart(pill!);
    fireEvent.dragEnd(pill!);
    expect(onPopOutChat).toHaveBeenCalledTimes(1);
    // owner 裁决：弹出后右栏 tab 保留（关窗后仍可再次弹出）
    expect(container.querySelector('[data-tab-id="chat"]')).toBeTruthy();
  });
});

describe('item 102 HK-01 — 主题 token 统一', () => {
  it('HK-102-5：独立窗 .page 背景用 --petri-bg-surface（暗色不再差一档）', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const css = fs.readFileSync(path.resolve(here, '../../pages/window/SideChatWindowPage.module.css'), 'utf8');
    const pageBlock = css.match(/\.page\s*\{([\s\S]*?)\}/)?.[1] ?? '';
    expect(pageBlock).toContain('--petri-bg-surface');
    expect(pageBlock).not.toContain('--petri-bg-elevated');
  });
});
