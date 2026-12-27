import React from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Icon } from '@/components/icons/Icon';
import { useWorkspacePanelsContext } from '../WorkspacePanelsContext';
import styles from '../TitleBar.module.css';
import badgeStyles from './TitleBarBadges.module.css';
import { getIsMac, getIsProjection, parseWorkspaceRoute, WindowControls } from './shared';
import { NotificationCenterBell } from './NotificationCenterBell';
import { GlobalVoiceButton } from './GlobalVoiceButton';
// UI-705 — 标题栏更新 pill（对标 Qoder「⬇ 更新」形态；推送制，有新版本才出现）
import { UpdatePill } from './UpdatePill';
// UI-843 — 右上角实时异步任务看板（空闲纯图标，运行中/待确认显动态胶囊与步骤进度）
import { AsyncTaskBoardPill } from './AsyncTaskBoardPill';

/**
 * BLOCK-62 P1a — TitleBar 右区片段（右栏标签 pills +「+」工具菜单 + 底部终端 /
 * 右侧栏开关 + 非 mac 自绘窗口控件）。
 *
 * 容器无关：既被 fixed 整条 [TitleBar.tsx](../TitleBar.tsx) 复用，也被 P1b
 * 列级 header-slot 复用。
 *
 * UI-359 — 路由上下文裁剪：右栏 tab pills 与「底部终端/右侧栏」两个开关只在
 * 工作区路由（/project/:id/*，results 除外——该子路径为独立 ResultStudio 页，
 * 无右栏/底部终端）渲染；其余路由这些面板不存在，不再渲染点了无可见效果的
 * 死开关。窗口控件恒在。
 *
 * UI-361/362 — 指挥中心入口迁入右栏 tab 体系（原 windowTools cpu 按钮移除）。
 * UI-365 — modeUsesRightRail 随 settings 模式退役移除：右栏开合只由路由
 * 与用户偏好决定。
 */
/**
 * UI-615 — 右栏顶部标签条自适应判据：按标签数与可用宽度估算「完整标签」所需宽度，
 * 不足则折叠为图标态（文本进 title/aria）；单标签或布局未就绪（宽 0）不折叠。
 * 估算口径：图标 14 + 关闭 14 + 内边距/间距 ≈ 58，标签文本最多 96；尾部更多按钮 ≈ 32。
 */
export function tabStripShouldCompact(labels: readonly string[], railWidth: number): boolean {
  if (labels.length <= 1 || railWidth <= 0) return false;
  const estimated = labels.reduce((sum, label) => sum + 58 + Math.min(label.length * 13, 96), 0) + 32;
  return railWidth < estimated;
}

function renderShortstatBadge(
  count: number,
  stat: { added: number; removed: number } | null | undefined,
): React.ReactNode {
  if (count <= 0) return null;
  if (stat && (stat.added > 0 || stat.removed > 0)) {
    return (
      <>
        <span>{count}</span>
        <span className={badgeStyles.diffSep}>·</span>
        <span className={badgeStyles.diffAdded}>+{stat.added}</span>
        <span className={badgeStyles.diffRemoved}>−{stat.removed}</span>
      </>
    );
  }
  return String(count);
}

export function TitleBarRightZone(): React.ReactElement {
  const panels = useWorkspacePanelsContext();
  const location = useLocation();
  const isMac = getIsMac();
  const workspacePanelsAvailable = !!parseWorkspaceRoute(location.pathname);
  // 快捷键监听器挂 ProjectWorkspace（useWorkspacePanelShortcuts），提示跟随平台记法。
  const rightToggleHint = isMac ? '（⌘⇧B）' : '（Ctrl+Shift+B）';
  const terminalToggleHint = isMac ? '（⌘`）' : '（Ctrl+`）';
  const {
    tabs,
    activeTabId,
    onSelectTab,
    onCloseTab,
    onCloseOtherTabs,
    onCloseTabsToLeft,
    onCloseTabsToRight,
    onCloseAllTabs,
    onMoreAction,
    toolMenuOpen,
    toolMenuItems,
    onSelectToolItem,
    onPopOutChat,
  } = panels.titleBar;
  // BLOCK-216 Q5 — tab 生命周期菜单（close / others / right / all）
  const [tabMenu, setTabMenu] = React.useState<{ x: number; y: number; id: string; label: string } | null>(null);
  const moreButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const [menuAnchor, setMenuAnchor] = React.useState<{ top: number; left: number } | null>(null);
  const tabsRailRef = React.useRef<HTMLDivElement | null>(null);
  const [compactTabs, setCompactTabs] = React.useState(false);
  const tabLabels = React.useMemo(() => tabs.map((tab) => tab.label), [tabs]);
  const closableTabCount = React.useMemo(
    () => tabs.filter((tab) => tab.closable !== false).length,
    [tabs],
  );

  // UI-615 — 标签多/栏窄时自动折叠为图标（仍放不下则保留横向滚动兜底）。
  React.useLayoutEffect(() => {
    const rail = tabsRailRef.current;
    if (!rail || !panels.rightOpen) {
      setCompactTabs(false);
      return undefined;
    }
    const measure = () => {
      setCompactTabs(tabStripShouldCompact(tabLabels, rail.clientWidth));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [panels.rightOpen, tabLabels]);

  // 多 surface 横向滚动后，激活项必须自动回到视野（新开 pack 视图不在首屏时尤其重要）。
  React.useEffect(() => {
    if (!activeTabId) return;
    const rail = tabsRailRef.current;
    if (!rail) return;
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(activeTabId) : activeTabId;
    const el = rail.querySelector(`[data-tab-id="${escaped}"]`);
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeTabId, tabs.length]);

  React.useEffect(() => {
    if (!tabMenu) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTabMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabMenu]);

  return (
    <div className={`${styles.rightZone} ${!panels.rightOpen || !workspacePanelsAvailable ? styles.rightZoneCollapsed : ''}`}>
      {panels.rightOpen && workspacePanelsAvailable && (
        <div
          className={`${styles.tabsRail} ${compactTabs ? styles.tabsRailCompact : ''}`}
          data-compact={compactTabs ? 'true' : 'false'}
          ref={tabsRailRef}
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                data-tab-id={tab.id}
                className={`${styles.tabPill} ${active ? styles.tabPillActive : ''}`}
                // item 102 — chat 标签拖拽释放弹出原生独立窗；tab 不移除（owner 裁决保留）。
                draggable={tab.id === 'chat' && !!onPopOutChat}
                onDragEnd={tab.id === 'chat' ? () => onPopOutChat?.() : undefined}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setTabMenu({ x: event.clientX, y: event.clientY, id: tab.id, label: tab.label });
                }}
              >
                <button
                  type="button"
                  className={styles.tabPillMain}
                  onClick={() => onSelectTab?.(tab.id)}
                  title={tab.label}
                  aria-label={tab.label}
                  aria-pressed={active}
                >
                  <Icon name={tab.icon} size={14} />
                  <span className={styles.tabPillText}>{tab.label}</span>
                  {/* UI-446 v4 — tab 级未审文件数徽章；UI-449（C-16）带 ±行数；UI-836 语义绿/红着色 */}
                  {tab.reviewCount ? (
                    <span className={`${styles.tabCountBadge} ${badgeStyles.badgeInline}`} data-testid="review-tab-count">
                      {renderShortstatBadge(tab.reviewCount, tab.reviewStat)}
                    </span>
                  ) : null}
                </button>
                {tab.closable && onCloseTab && (
                  <button
                    type="button"
                    className={styles.tabClose}
                    onClick={() => onCloseTab(tab.id)}
                    aria-label={`关闭${tab.label}`}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
          {/* UI-836 — 审阅 tab 未打开但有未审改动时，给独立的「审阅」快捷胶囊直达入口，
              不再把计数塞进固定 28×28 的「⋯」纯图标按钮导致挤压变形。 */}
          {(panels.titleBar.reviewCount ?? 0) > 0 && !tabs.some((tab) => tab.id === 'review') && (
            <button
              type="button"
              className={badgeStyles.reviewQuickPill}
              onClick={() => onSelectToolItem?.('review')}
              title={`打开审阅（${panels.titleBar.reviewCount} 个待审改动）`}
              aria-label={`打开审阅（${panels.titleBar.reviewCount} 个待审改动）`}
              data-testid="review-quick-pill"
            >
              <Icon name="git-branch" size={13} />
              <span className={badgeStyles.reviewQuickLabel}>审阅</span>
              <span className={`${styles.tabCountBadge} ${badgeStyles.badgeInline}`} data-testid="review-menu-count">
                {renderShortstatBadge(panels.titleBar.reviewCount ?? 0, panels.titleBar.reviewStat)}
              </span>
            </button>
          )}
          <div className={styles.toolMenuAnchor}>
            <button
              ref={moreButtonRef}
              type="button"
              className={styles.iconBtn}
              onClick={() => {
                const rect = moreButtonRef.current?.getBoundingClientRect();
                if (rect) {
                  // item 103 — 菜单出现在按钮右侧（左缘对齐按钮右缘 + 6px），
                  // 不再向左覆盖右栏边缘线。右侧空间不足（窄窗口）时回退到窗口右缘。
                  const MENU_W = 176;
                  const desiredLeft = rect.right + 6;
                  const left = desiredLeft + MENU_W + 8 <= window.innerWidth
                    ? desiredLeft
                    : Math.max(8, window.innerWidth - MENU_W - 8);
                  setMenuAnchor({ top: rect.bottom + 4, left });
                }
                onMoreAction?.();
              }}
              title="展开更多工具"
              aria-label="展开更多工具"
              aria-haspopup="menu"
              aria-expanded={toolMenuOpen}
              aria-controls="titlebar-tool-menu"
            >
              {/* UI-838 — 菜单已收敛为 7 个核心工作面，图标由 more-horizontal 回归 plus（+），直观表达打开新面板。 */}
              <Icon name="plus" size={15} />
            </button>
            {toolMenuOpen && createPortal(
              <>
                <button
                  type="button"
                  className={styles.toolMenuOverlay}
                  onClick={() => onMoreAction?.()}
                  aria-label="关闭工具菜单"
                />
                <div
                  id="titlebar-tool-menu"
                  className={styles.toolMenu}
                  role="menu"
                  style={{ position: 'fixed', top: menuAnchor?.top ?? 42, left: menuAnchor?.left ?? 42, right: 'auto' }}
                >
                  {toolMenuItems.map((item, itemIndex) => (
                    <React.Fragment key={item.id}>
                    {(itemIndex === 0 || toolMenuItems[itemIndex - 1]?.group !== item.group) && (
                      <div className={styles.toolMenuGroupTitle} role="presentation">{item.group}</div>
                    )}
                    <button
                      key={item.id}
                      type="button"
                      className={item.isOpen ? styles.toolMenuItemActive : ''}
                      onClick={() => onSelectToolItem?.(item.id)}
                      role="menuitem"
                    >
                      <Icon name={item.icon} size={14} />
                      <span>{item.label}</span>
                      {/* UI-446 v4 — 菜单内审阅入口的未审文件数徽章（与 + 钮/药丸同源） */}
                      {item.id === 'review' && panels.titleBar.reviewCount ? (
                        <span className={styles.tabCountBadge} data-testid="review-menu-item-count">{panels.titleBar.reviewCount}</span>
                      ) : null}
                      {item.isOpen && <Icon name="check" size={13} />}
                    </button>
                    </React.Fragment>
                  ))}
                </div>
              </>,
              document.body,
            )}
          </div>
          {/* UI-837 — 多标签一键关闭全部（仅 ≥2 个可关标签时呈现，0-1 标签保持零噪音） */}
          {closableTabCount >= 2 && onCloseAllTabs && (
            <button
              type="button"
              className={badgeStyles.closeAllAction}
              onClick={() => onCloseAllTabs()}
              title={`关闭全部标签（${closableTabCount}）`}
              aria-label="关闭全部标签"
              data-testid="work-surface-close-all"
            >
              <Icon name="x" size={12} />
              {!compactTabs && <span>关闭全部</span>}
            </button>
          )}
        </div>
      )}

      {tabMenu && createPortal(
        (() => {
          const tabIndex = tabs.findIndex((candidate) => candidate.id === tabMenu.id);
          const targetTab = tabs.find((candidate) => candidate.id === tabMenu.id) ?? null;
          const canCloseSelf = Boolean(onCloseTab) && targetTab?.closable !== false;
          const canCloseOthers = Boolean(onCloseOtherTabs) && tabs.some((candidate) => candidate.id !== tabMenu.id && candidate.closable !== false);
          const canCloseLeft = Boolean(onCloseTabsToLeft) && tabIndex > 0 && tabs.slice(0, tabIndex).some((candidate) => candidate.closable !== false);
          const canCloseRight = Boolean(onCloseTabsToRight) && tabIndex >= 0 && tabs.slice(tabIndex + 1).some((candidate) => candidate.closable !== false);
          const canCloseAll = Boolean(onCloseAllTabs) && closableTabCount > 0;
          const clampedLeft = typeof window !== 'undefined'
            ? Math.max(8, Math.min(tabMenu.x, window.innerWidth - 176))
            : tabMenu.x;
          const clampedTop = typeof window !== 'undefined'
            ? Math.max(8, Math.min(tabMenu.y, window.innerHeight - 208))
            : tabMenu.y;
          return (
            <>
              <button
                type="button"
                className={styles.toolMenuOverlay}
                onClick={() => setTabMenu(null)}
                aria-label="关闭标签菜单"
              />
              <div
                className={styles.toolMenu}
                role="menu"
                data-testid="work-surface-tab-menu"
                style={{ position: 'fixed', left: clampedLeft, top: clampedTop, right: 'auto', zIndex: 'var(--petri-z-dropdown)' }}
              >
                <button
                  type="button"
                  className={`${styles.toolMenuItem} ${badgeStyles.tabMenuAction}`}
                  role="menuitem"
                  data-testid="work-surface-tab-menu-close"
                  disabled={!canCloseSelf}
                  onClick={() => { onCloseTab?.(tabMenu.id); setTabMenu(null); }}
                >
                  <Icon name="x" size={13} />
                  <span>关闭</span>
                </button>
                <button
                  type="button"
                  className={`${styles.toolMenuItem} ${badgeStyles.tabMenuAction}`}
                  role="menuitem"
                  data-testid="work-surface-tab-menu-closeOthers"
                  disabled={!canCloseOthers}
                  onClick={() => { onCloseOtherTabs?.(tabMenu.id); setTabMenu(null); }}
                >
                  <Icon name="minus" size={13} />
                  <span>关闭其他</span>
                </button>
                <button
                  type="button"
                  className={`${styles.toolMenuItem} ${badgeStyles.tabMenuAction}`}
                  role="menuitem"
                  data-testid="work-surface-tab-menu-closeLeft"
                  disabled={!canCloseLeft}
                  onClick={() => { onCloseTabsToLeft?.(tabMenu.id); setTabMenu(null); }}
                >
                  <Icon name="arrow-left" size={13} />
                  <span>关闭左侧</span>
                </button>
                <button
                  type="button"
                  className={`${styles.toolMenuItem} ${badgeStyles.tabMenuAction}`}
                  role="menuitem"
                  data-testid="work-surface-tab-menu-closeRight"
                  disabled={!canCloseRight}
                  onClick={() => { onCloseTabsToRight?.(tabMenu.id); setTabMenu(null); }}
                >
                  <Icon name="arrow-right" size={13} />
                  <span>关闭右侧</span>
                </button>
                <button
                  type="button"
                  className={`${styles.toolMenuItem} ${badgeStyles.tabMenuAction}`}
                  role="menuitem"
                  data-testid="work-surface-tab-menu-closeAll"
                  disabled={!canCloseAll}
                  onClick={() => { onCloseAllTabs?.(); setTabMenu(null); }}
                >
                  <Icon name="square-stack" size={13} />
                  <span>关闭全部</span>
                </button>
              </div>
            </>
          );
        })(),
        document.body,
      )}

      <div className={styles.windowTools}>
        {/* UI-705 — 更新 pill：检测到新版本（主进程推送）才出现，点击就地面板 */}
        <UpdatePill />
        <AsyncTaskBoardPill />
        <GlobalVoiceButton />
        <NotificationCenterBell />
        {/* UI-361 — 指挥中心入口迁入壳层左栏底部（LeftSidebarFooter）：
            它是全局单例窗（跨项目/会话的全部作业俯瞰），不属于列级 chrome，
            原先在右栏 header 里视觉上像右栏的附属控件。快捷键 Ctrl/Cmd+Shift+C
            仍为全局（App.tsx）。 */}
        {workspacePanelsAvailable && (
          <button
            type="button"
            className={`${styles.iconBtn} ${!panels.bottomTerminalOpen ? styles.iconBtnInactive : ''}`}
            onClick={panels.toggleBottomTerminal}
            title={`${panels.bottomTerminalOpen ? '收起底部终端' : '展开底部终端'}${terminalToggleHint}`}
            aria-label={panels.bottomTerminalOpen ? '收起底部终端' : '展开底部终端'}
          >
            <Icon name="panel-bottom" size={15} />
          </button>
        )}
        {workspacePanelsAvailable && (
          <button
            type="button"
            className={`${styles.iconBtn} ${!panels.rightOpen ? styles.iconBtnInactive : ''}`}
            onClick={panels.toggleRight}
            title={`${panels.rightOpen ? '收起右侧栏' : '展开右侧栏'}${rightToggleHint}`}
            aria-label={panels.rightOpen ? '收起右侧栏' : '展开右侧栏'}
          >
            <Icon name="panel-right" size={15} />
          </button>
        )}
      </div>

      {/* BLOCK-87 L3-2 — 投影环境（手机/平板浏览器）下窗口控件是垫片 no-op
          死按钮（截图实证：— □ × 常驻手机顶栏右端），一律隐藏。
          UI-377 — 非工作区路由 windowTools 为空，windowControls 左缘分隔线
          无所分隔（悬空线），随路由撤下。 */}
      {!isMac && !getIsProjection() && <WindowControls divider={workspacePanelsAvailable} />}
    </div>
  );
}
