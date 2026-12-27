import { useEffect, useMemo } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useWorkspacePanelsContext } from '@/components/desktop/WorkspacePanelsContext';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import type { RightPanelMode } from './rightPanelTabs';
import type { WorkSurfaceDescriptor, WorkSurfaceTab } from '@/lib/workSurface/types';
import { isTabSurface } from '@/lib/workSurface/registry';
import { useToolCatalog } from '@/lib/tool-catalog';
// UI-446 — 审阅 tab 未读圆点数据源（当前会话工作区改动索引）
import { useConversationUnreviewedCount, useConversationShortstat } from '@/components/copilot/conversationChangesStore';

/**
 * 右栏减负（第一批 + UI-838 + UI-840）— 低频/合并工作面默认从「+」菜单隐藏，但保留 CORE_WORK_SURFACES 描述符与按需打开路径：
 * - generated：并入「文件」面板顶部「全部 / 本次生成」切换；保留描述符兼容既有 URL/tab
 * - model3d：按需打开（petriEvents.model3dOpen / openRightPanel('model3d')）
 * - agent：按需打开（会话工具行/活动条点击子智能体详情 → agentOpenInRail）
 * - io：UI-838 并入「审计」（trace）工作面分段切换；保留描述符兼容既有 URL/tab
 * - jobs：UI-838 并入「总览」（overview）工作面分段切换；保留描述符兼容既有 URL/tab
 * - overview：UI-840 移出默认菜单（保留全局 /overview 路由与持久化 tab 兼容）
 * - plan：UI-840 移出默认菜单（保留 petriEvents.planSurfaceOpen 按需自动弹出与审批链）
 */
const HIDDEN_MENU_SURFACE_IDS: ReadonlySet<string> = new Set([
  'generated',
  'model3d',
  'agent',
  'io',
  'jobs',
  'overview',
  'plan',
]);

/** 右侧栏工具菜单三组呈现（UI-840 收敛后 5 项常驻；分析仅在已装插件有工具时显现） */
const MENU_GROUPS = [
  { title: '主工作区', ids: ['files', 'browser', 'chat', 'overview'] },
  { title: '分析治理', ids: ['review', 'analyze'] },
  { title: '审计证据', ids: ['trace', 'plan'] },
] as const;

function menuGroupFor(id: string): string {
  return MENU_GROUPS.find((group) => (group.ids as readonly string[]).includes(id))?.title ?? '扩展视图';
}

function menuGroupRank(id: string): number {
  const index = MENU_GROUPS.findIndex((group) => (group.ids as readonly string[]).includes(id));
  return index >= 0 ? index : MENU_GROUPS.length;
}

function menuItemRank(id: string): number {
  for (const group of MENU_GROUPS) {
    const index = (group.ids as readonly string[]).indexOf(id);
    if (index >= 0) return index;
  }
  return Number.MAX_SAFE_INTEGER;
}

// BLOCK-92 Wave B-1 — TitleBar 注册 effect 簇外迁（原 ProjectWorkspace 内联，纯搬运零行为变化）。
// TitleBar 注册 —— 8f3d55a5 曾误删整段（右侧工具菜单「+」/ 标签 pills / 结果
// 选择器随之全部失效），UI-309 从 e689f867 恢复。BLOCK-62 P2：宽度两字段
// （leftPanelWidth/rightPanelWidth）已从 TitleBarState 退役——regular 顶栏是
// 列内 ColumnHeader（宽=aside 宽，同 commit），compact/loading/error 的 fixed
// 条宽度改由本页 props 同树直传，不再每拖拽帧跨树推送 context。

type UpdateTitleBar = ReturnType<typeof useWorkspacePanelsContext>['updateTitleBar'];

interface UseWorkspaceTitleBarOptions {
  updateTitleBar: UpdateTitleBar;
  projectName: string | undefined;
  /** UI-449（C-16）— shortstat 取数需要项目根（badge ±行数权威源）。 */
  projectId?: string;
  titleBarTitle: string;
  rightTab: string;
  rightToolMenuOpen: boolean;
  /** Ordered tab records (core + pack) — labels/identity come from here. */
  tabs: WorkSurfaceTab[];
  /** Registry-declared tab surfaces (excludes result surfaces). */
  surfaces: WorkSurfaceDescriptor[];
  activeJobId: string | null;
  conversationJobs: Array<{ id: string; status?: string; name?: string; tool_id?: string; created_at: number | string }>;
  browserCanGoBack: boolean;
  browserCanGoForward: boolean;
  // UI-309：旧版遗漏——缺失会让顶栏会话选择器持有过期闭包（仅作依赖项）
  conversations: readonly unknown[];
  activeConvId: string | null;
  handleSwitchConversation: unknown;
  handleOpenRightResults?: () => void;
  handleSelectTitleBarResult?: (jobId: string) => void;
  openRightPanel: (tab: RightPanelMode) => void;
  closeRightPanelTab: (tab: RightPanelMode) => void;
  closeOtherTabs?: (tabId: string) => void;
  closeTabsToLeft?: (tabId: string) => void;
  closeTabsToRight?: (tabId: string) => void;
  closeAllTabs?: () => void;
  setRightOpen: (open: boolean) => void;
  setRightTab: (tab: RightPanelMode) => void;
  setRightToolMenuOpen: Dispatch<SetStateAction<boolean>>;
  // 右栏减负第一批：host:terminal 与 host:side-chat 已从「⋯」菜单移除（终端常驻标题栏钮+快捷键，侧聊由 core chat tab 承载）；
  // 以下三项保留可选以保持宿主调用面兼容（免触碰受 code-size 指纹锁定的 project-workspace.tsx）。
  bottomTerminalOpen?: boolean;
  onToggleBottomTerminal?: () => void;
  onToggleSideChat?: () => void;
  /** 可选覆写：存在已安装插件/领域包工具时在「⋯」菜单显示「分析」；缺省取 useToolCatalog()。 */
  hasCatalogTools?: boolean;
  /** item 102 — chat tab 标签拖拽释放时弹出原生独立窗。 */
  onPopOutChat?: () => void;
}

export function useWorkspaceTitleBar(options: UseWorkspaceTitleBarOptions): void {
  const {
    updateTitleBar,
    projectId,
    titleBarTitle,
    rightTab,
    rightToolMenuOpen,
    tabs,
    surfaces,
    browserCanGoBack,
    browserCanGoForward,
    activeConvId,
    openRightPanel,
    closeRightPanelTab,
    closeOtherTabs,
    closeTabsToLeft,
    closeTabsToRight,
    closeAllTabs,
    setRightOpen,
    setRightTab,
    setRightToolMenuOpen,
    hasCatalogTools,
    onPopOutChat,
  } = options;

  const { tools: catalogTools } = useToolCatalog();
  const showAnalyzeInMenu = hasCatalogTools ?? catalogTools.length > 0;

  // UI-446 v4 — 审阅 tab 计数徽章：当前会话未审工作区改动文件数（激活审阅 tab 即归零）
  const reviewCount = useConversationUnreviewedCount(activeConvId);
  // UI-449（C-16）— ±行数（权威源=git shortstat；有未审改动才拉，TTL 节流）
  const reviewStat = useConversationShortstat(activeConvId, projectId ?? null, reviewCount > 0);

  const titleBarTabs = useMemo(
    () =>
      tabs
        .filter((tab) => tab.surfaceId !== 'home' && tab.surfaceId !== 'results')
        .map((tab) => {
          const descriptor = surfaces.find((candidate) => candidate.id === tab.surfaceId);
          return {
            id: tab.id,
            label: tab.title || descriptor?.title || tab.surfaceId,
            icon: descriptor?.icon || 'folder',
            closable: descriptor?.closeable !== false,
            reviewCount: tab.surfaceId === 'review' ? reviewCount : undefined,
            reviewStat:
              tab.surfaceId === 'review' && reviewStat
                ? { added: reviewStat.tracked.added, removed: reviewStat.tracked.removed }
                : undefined,
          };
        }),
    [tabs, surfaces, reviewCount, reviewStat]
  );
  const toolSurfaceItems = useMemo(
    () =>
      surfaces.filter(
        (surface) =>
          surface.id !== 'home' &&
          surface.id !== 'results' &&
          !HIDDEN_MENU_SURFACE_IDS.has(surface.id) &&
          (surface.id !== 'analyze' || showAnalyzeInMenu) &&
          isTabSurface(surface),
      ),
    [surfaces, showAnalyzeInMenu],
  );
  // 标题栏是壳层共享状态：复位只放在**卸载**（effect cleanup 每次重跑都会 setState；
  // 与依赖抖动叠加会形成 "Maximum update depth" 环——BLOCK-250 实机抓真）。
  useEffect(() => () => {
    updateTitleBar({
      title: 'Petri',
      tabs: [],
      activeTabId: null,
      reviewCount: 0,
      reviewStat: null,
      onSelectTab: null,
      onCloseTab: null,
      onCloseOtherTabs: null,
      onCloseTabsToLeft: null,
      onCloseTabsToRight: null,
      onCloseAllTabs: null,
      onMoreAction: null,
      toolMenuOpen: false,
      toolMenuItems: [],
      onSelectToolItem: null,
      onPopOutChat: null,
      resultItems: [],
      activeResultId: null,
      onSelectResult: null,
      canGoBack: false,
      canGoForward: false,
      onGoBack: null,
      onGoForward: null,
    });
  }, [updateTitleBar]);

  useEffect(() => {
    updateTitleBar({
      title: titleBarTitle,
      tabs: titleBarTabs,
      activeTabId: rightTab === 'home' ? null : rightTab,
      // UI-446 v4 — 审阅 tab 未打开时计数挂「+」按钮（当前会话有未看工作区改动）
      reviewCount,
      reviewStat: reviewStat ? { added: reviewStat.tracked.added, removed: reviewStat.tracked.removed } : null,
      onSelectTab: (tabId) => {
        setRightTab(tabId as RightPanelMode);
        setRightToolMenuOpen(false);
        setRightOpen(true);
      },
      onCloseTab: (tabId) => closeRightPanelTab(tabId as RightPanelMode),
      onCloseOtherTabs: closeOtherTabs ? (tabId) => closeOtherTabs(tabId) : null,
      onCloseTabsToLeft: closeTabsToLeft ? (tabId) => closeTabsToLeft(tabId) : null,
      onCloseTabsToRight: closeTabsToRight ? (tabId) => closeTabsToRight(tabId) : null,
      onCloseAllTabs: closeAllTabs ? () => closeAllTabs() : null,
      onMoreAction: () => setRightToolMenuOpen((value) => !value),
      toolMenuOpen: rightToolMenuOpen,
      toolMenuItems: toolSurfaceItems
        .map((surface) => ({
          id: surface.id,
          label: surface.title,
          icon: surface.icon,
          isOpen: tabs.some((tab) => tab.surfaceId === surface.id),
        }))
        .map((item) => ({ ...item, group: menuGroupFor(item.id) }))
        .sort((a, b) => menuGroupRank(a.id) - menuGroupRank(b.id) || menuItemRank(a.id) - menuItemRank(b.id)),
      onSelectToolItem: (itemId) => {
        openRightPanel(itemId as RightPanelMode);
        setRightToolMenuOpen(false);
      },
      onPopOutChat: onPopOutChat ?? null,
      resultItems: [],
      activeResultId: null,
      onSelectResult: null,
      canGoBack: rightTab === 'browser' && browserCanGoBack,
      canGoForward: rightTab === 'browser' && browserCanGoForward,
      onGoBack:
        rightTab === 'browser' && browserCanGoBack
          ? () => dispatchPetriEvent(petriEvents.browserBack)
          : null,
      onGoForward:
        rightTab === 'browser' && browserCanGoForward
          ? () => dispatchPetriEvent(petriEvents.browserForward)
          : null,
    });
  }, [
    closeRightPanelTab,
    closeOtherTabs,
    closeTabsToLeft,
    closeTabsToRight,
    closeAllTabs,
    browserCanGoBack,
    browserCanGoForward,
    openRightPanel,
    tabs,
    surfaces,
    toolSurfaceItems,
    onPopOutChat,
    titleBarTitle,
    rightTab,
    rightToolMenuOpen,
    setRightOpen,
    setRightToolMenuOpen,
    setRightTab,
    titleBarTabs,
    updateTitleBar,
    // UI-449（C-16）— 缺失会让 ±行数徽章闭包过期
    projectId,
    reviewCount,
    reviewStat,
    // item 99 / Wave 0C — 清理过期依赖：conversations / activeConvId /
    // handleSwitchConversation 仅作 deps 出现（effect 体内零消费：顶栏会话选择器
    // 早已退役），却让每次会话切换都重跑整段注册。移除以止血。
  ]);
}
