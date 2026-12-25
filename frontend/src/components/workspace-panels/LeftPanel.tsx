import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { treeRovingIntent, rovingTabIndex } from './treeRoving';
import { Icon } from '@/components/icons/Icon';
import { SshStatusDot } from './SshStatusDot';
import type { Project } from '@/lib/project-types';
import { listConversations, type ConversationSummary } from '@/components/copilot/copilotConversationsClient';
import type { WorkspaceMode } from '@/hooks/useWorkspaceRouting';
import styles from '@/pages/project-workspace.module.css';
import button from '@/components/ui/controls/button.module.css';
import type { LeftPanelContext, LeftPanelProps } from './leftPanelTypes';
import { LeftSidebarFooter } from './LeftPanelFooter';
import { ConversationItem } from './LeftPanelConversationItem';

export type { LeftPanelContext, LeftPanelProps };

/**
 * Left column — project list + conversations. Pure renderer: all state and
 * handlers live in the parent (ProjectWorkspace) and are passed via `ctx`.
 *
 * Layout:
 *   ┌─ leftQuickActions ────────────┐
 *   │  Workspace eyebrow           │
 *   │  Project title + new btn     │
 *   │  Workspace path row          │
 *   │  Mode quick-actions          │
 *   ├─ projectTreeScroll ──────────┤
 *   │  Project tree (recursive)    │
 *   │  Each project → conversations│
 *   └──────────────────────────────┘
 */
export function LeftPanel({ ctx, open = true }: LeftPanelProps): React.ReactElement {
  const navigate = useNavigate();
  // item26 — 🌐 SSH 创建并入 home 统一面板；item99/0C — 消费方 HomePage(/projects) 才展开 SSH 面板
  const openSshCreateInHome = React.useCallback(() => void navigate('/projects?create=ssh'), [navigate]);
  // BLOCK-53 P1 — 拖拽目录直达创建：drop 到左栏 → validateDirectory 校验 →
  // 打开既有内联创建面板（ctx.createPanel）并回填路径。复用 UI-257 既有确认链，
  // 用户仍需看到完整路径并点「创建项目」，拖拽不绕过任何确认环节。
  const [dropActive, setDropActive] = useState(false);
  const [dropHint, setDropHint] = useState<string | null>(null);
  // item26（创建入口重构）— SSH 行内向导已并入 home 统一创建面板（?create=ssh）；
  // 左栏 🌐 改为跳转 home 触发，本组件不再持有第二套创建面板态。
  // UI-445 — 会话标题搜索（搜索钮切换；跨项目按标题过滤，点结果直达会话）
  const [convSearchOpen, setConvSearchOpen] = useState(false);
  const [convSearchQuery, setConvSearchQuery] = useState('');

  const handlePanelDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) {
      setDropHint('拖入的不是有效的文件/文件夹');
      return;
    }
    const pathFor = window.petriDesktop?.files?.pathForFile;
    const raw = typeof pathFor === 'function'
      ? pathFor(file)
      : (file as File & { path?: string }).path || null;
    if (!raw) {
      setDropHint('无法读取拖入项的路径');
      return;
    }
    const validate = window.petriDesktop?.files?.validateDirectory;
    if (typeof validate !== 'function') {
      setDropHint('当前运行环境不支持路径校验（请在 Petri 桌面应用中使用）。');
      return;
    }
    try {
      const res = await validate(raw);
      if (!res.ok || !res.data?.path) {
        setDropHint(res.error || '拖入的路径校验失败');
        return;
      }
      // UI-282 — 校验通过的拖拽路径直接走创建链（UI-304 后无内联面板可回填）
      await ctx.createPanel.onPickExternal(res.data.path);
      setDropHint(null);
    } catch (err) {
      setDropHint(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <aside
      className={`${styles.leftCol}${open ? '' : ` ${styles.leftColCollapsed}`}`}
      style={{ width: open ? `var(--petri-live-left-width, ${ctx.width}px)` : 0 }}
      aria-hidden={!open}
      // BLOCK-378（S3 / G-13）——折叠态对称 a11y：aria-hidden 只挡读屏，折叠内容仍可
      // Tab 聚焦（隐藏层可聚焦=幽灵焦点）。inert 使整棵子树不可聚焦不可交互。
      {...(open ? {} : ({ inert: '' } as Record<string, string>))}
      data-petri-motion="functional"
    >
      {ctx.columnHeader}
      <div
        className={styles.leftPanelWrap}
        style={dropActive ? { outline: '1px dashed var(--petri-accent)', outlineOffset: '-4px' } : undefined}
        onDragOver={(e) => {
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          setDropActive(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropActive(false);
        }}
        onDrop={(e) => void handlePanelDrop(e)}
      >
        <QuickActions ctx={ctx} />
        <ProjectTreeHeader
          ctx={ctx}
          onOpenSshCreate={openSshCreateInHome}
          convSearchOpen={convSearchOpen}
          onToggleConvSearch={() => {
            setConvSearchOpen((v) => !v);
            setConvSearchQuery('');
          }}
        />
        {convSearchOpen && (
          <div className={styles.convSearchBox}>
            <input
              className={styles.treeRenameInput}
              style={{ width: '100%' }}
              value={convSearchQuery}
              onChange={(e) => setConvSearchQuery(e.target.value)}
              placeholder="搜索会话标题…"
              aria-label="搜索会话标题"
              autoFocus
            />
          </div>
        )}
        {convSearchOpen && convSearchQuery.trim() ? (
          <ConversationSearchResults ctx={ctx} query={convSearchQuery.trim()} />
        ) : (
          <ProjectTree ctx={ctx} />
        )}
        {dropHint && (
          <p className={styles.leftCreateError} role="alert" style={{ padding: '0 12px' }}>{dropHint}</p>
        )}
        <LeftSidebarFooter ctx={ctx} />
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function QuickActions({ ctx }: { ctx: LeftPanelContext }): React.ReactElement {
  // UI-714 加映二 — 导航项 aria-current 随路由派生（乙5 读数：isActive 恒 false、无 aria-current）。
  // 全局页（/extensions、/knowledge）标 page；「新建任务」是动作钮（切工作台视图）不标。
  const { pathname } = useLocation();
  const routeActiveKey: string | null = pathname.startsWith('/extensions')
    ? 'extensions'
    : pathname.startsWith('/overview')
      ? 'overview'
      : pathname.startsWith('/knowledge')
        ? 'knowledge'
        : null;
  const items: Array<{
    // BLOCK-156 — 'plugins'/'skills' 收敛为 'extensions'（扩展中心四货架）
    key: WorkspaceMode | 'skills' | 'knowledge' | 'backend' | 'newtask' | 'extensions' | 'overview';
    mode: WorkspaceMode | null;
    label: string;
    icon: Parameters<typeof Icon>[0]['name'];
    onClick: () => void;
    title: string;
  }> = [
    {
      // UI-335 — 「新建任务」移入工作台分组首位（原 UI-328 左栏顶部悬浮行，用户裁决归组）
      key: 'newtask',
      mode: null,
      label: '新建任务',
      icon: 'plus',
      onClick: ctx.handleNavigateToHome,
      title: '新建任务：在当前项目新建会话（点即出）',
    },
    // FEATURE-SLIMMING-S4 W3 — 入口收敛：主面外 4 入口（/projects、/extensions、/knowledge、/overview）
    // 统一走命令面板（Cmd+K，useAppCommands 全覆盖）与既有路由深链；左栏「工作台」快捷组只留「新建任务」。
    // 页面/能力/路由不删（BLOCK-156 扩展中心单入口与总览路由保留）。
  ];

  return (
    <div className={styles.leftQuickActions}>
      <div className={styles.leftQuickSectionLabel}>工作台</div>
      {items.map((item) => {
        const isActive = (Boolean(item.mode) && ctx.workspaceMode === item.mode) || item.key === routeActiveKey;
        return (
          <button
            key={item.key}
            type="button"
            className={`${styles.leftQuickAction} ${isActive ? styles.leftQuickActionActive : ''}`}
            onClick={item.onClick}
            title={item.title}
            aria-current={isActive ? 'page' : undefined}
          >
            <Icon name={item.icon} size={15} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function ProjectTreeHeader({ ctx, onOpenSshCreate, convSearchOpen, onToggleConvSearch }: { ctx: LeftPanelContext; onOpenSshCreate: () => void; convSearchOpen: boolean; onToggleConvSearch: () => void }): React.ReactElement {
  return (
    <>
      <div className={styles.leftPanelHeader}>
        <span className={styles.leftPanelTitle}>项目</span>
        <div className={styles.leftPanelHeaderActions}>
          {/* UI-445 — 会话标题搜索开关（跨项目过滤，点结果直达会话） */}
          <button
            className={`${button.iconBase} ${styles.iconBtn} ${convSearchOpen ? styles.iconBtnInactive : ''}`}
            onClick={onToggleConvSearch}
            title={convSearchOpen ? '收起会话搜索' : '搜索会话标题'}
            aria-label={convSearchOpen ? '收起会话搜索' : '搜索会话标题'}
            aria-expanded={convSearchOpen}
          >
            <Icon name="search" size={14} />
          </button>
          {/* item26 — 🌐 SSH 创建并入 home 统一面板（能力不丢、组件去重）。 */}
          <button
            className={`${button.iconBase} ${styles.iconBtn}`}
            onClick={onOpenSshCreate}
            title="新建 SSH 远程项目（在工作台创建区）"
            aria-label="新建 SSH 远程项目"
          >
            <Icon name="globe" size={14} />
          </button>
          {/* item26 — 项目区 ➕ 建项目入口撤销：项目创建唯一入口为工作台创建区。
              拖拽建项目链（handlePanelDrop → ctx.createPanel.onPickExternal）保留。 */}
        </div>
      </div>
      {/* UI-304 简化版 — 错误提示（如果有）*/}
      {ctx.createPanel.error && (
        <div className={styles.leftCreatePanel} data-testid="left-create-panel">
          <p className={styles.leftCreateError} role="alert">{ctx.createPanel.error}</p>
        </div>
      )}
    </>
  );
}

function ProjectTree({ ctx }: { ctx: LeftPanelContext }): React.ReactElement {
  // BLOCK-395 B-10 — roving tabindex：整棵树只保留一个 tab stop，树内方向键移动。
  const [activeIndex, setActiveIndex] = React.useState(0);
  const count = ctx.visibleProjects.length;
  const rowRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const onTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const intent = treeRovingIntent(event.key, activeIndex, count);
    if (intent.kind === 'none') return;
    event.preventDefault();
    setActiveIndex(intent.index);
    rowRefs.current[intent.index]?.focus();
    if (intent.kind === 'toggle') {
      const target = ctx.visibleProjects[intent.index];
      if (target) ctx.toggleProjectExpand(target.id);
    }
  };
  return (
    // BLOCK-369（NSO-W3 F-18）树语义：role=tree + 节点 treeitem/aria-expanded。
    // BLOCK-395 B-10：方向键/Home/End 由纯映射驱动，左右键 = 展开折叠意图。
    <div
      className={styles.projectTreeScroll}
      role="tree"
      aria-label="项目树"
      onKeyDown={onTreeKeyDown}
    >
      {ctx.visibleProjects.map((p, index) => (
        <ProjectNode
          key={p.id}
          project={p}
          ctx={ctx}
          isCurrent={p.id === ctx.projectId}
          treeTabIndex={rovingTabIndex(index, activeIndex)}
          onTreeFocus={() => setActiveIndex(index)}
          rowRef={(el: HTMLDivElement | null) => { rowRefs.current[index] = el; }}
          isExpanded={ctx.expandedProjects.has(p.id)}
          conversations={
            p.id === ctx.projectId
              ? ctx.conversations
              : (ctx.projectConversations[p.id] || [])
          }
        />
      ))}
    </div>
  );
}

/** UI-445 — 会话标题搜索结果（跨项目；250ms 防抖后全量拉取按标题过滤，上限 50）。 */
function ConversationSearchResults({ ctx, query }: { ctx: LeftPanelContext; query: string }): React.ReactElement {
  const [results, setResults] = useState<ConversationSummary[] | null>(null);
  const projectNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of ctx.visibleProjects) map.set(p.id, p.name);
    return map;
  }, [ctx.visibleProjects]);

  React.useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      listConversations('all', undefined, { includeFederated: true })
        .then((all) => {
          if (!alive) return;
          const q = query.toLowerCase();
          setResults(all.filter((c) => c.title.toLowerCase().includes(q)).slice(0, 50));
        })
        .catch(() => { if (alive) setResults([]); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [query]);

  return (
    <div className={styles.projectTreeScroll} data-testid="conv-search-results">
      <ul className={styles.convList}>
        {results === null && <li className={styles.convEmpty}>搜索中…</li>}
        {results !== null && results.length === 0 && <li className={styles.convEmpty}>无匹配会话</li>}
        {results !== null && results.map((c) => (
          <li
            key={c.id}
            className={styles.convItem}
            onClick={() => {
              if (c.project_id && c.project_id !== ctx.projectId) ctx.switchConversationInProject(c.id, c.project_id);
              else ctx.handleSwitchConversation(c.id);
            }}
            title={c.title}
          >
            <Icon name="message-circle" size={12} />
            <span className={styles.convItemTitle}>{c.title}</span>
            <span className={styles.convEmpty} style={{ marginLeft: 'auto', fontSize: 'var(--petri-font-size-xs, 11px)' }}>
              {c.project_id ? (projectNameById.get(c.project_id) || '其他项目') : '未绑定项目'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProjectNode({
  project: p,
  ctx,
  isCurrent,
  isExpanded,
  conversations: convs,
  treeTabIndex,
  onTreeFocus,
  rowRef,
}: {
  project: Project;
  ctx: LeftPanelContext;
  isCurrent: boolean;
  isExpanded: boolean;
  conversations: ConversationSummary[];
  treeTabIndex: 0 | -1;
  onTreeFocus: () => void;
  rowRef: (el: HTMLDivElement | null) => void;
}): React.ReactElement {
  const [editingProject, setEditingProject] = React.useState(false);
  const [projectName, setProjectName] = React.useState(p.name);
  // BLOCK-88 P2（D3）— 联邦委托会话独立可见：默认视图已由服务端隔离，
  // 此开关显式拉取 origin='federation-delegation' 会话并列出（可清理=既有归档/删除）。
  const [showFedConvs, setShowFedConvs] = React.useState(false);
  const [fedConvs, setFedConvs] = React.useState<ConversationSummary[]>([]);

  const [prevProjectName, setPrevProjectName] = React.useState(p.name);
  if (prevProjectName !== p.name) {
    setPrevProjectName(p.name);
    setProjectName(p.name);
  }

  React.useEffect(() => {
    if (!showFedConvs || !isExpanded) return;
    let alive = true;
    // 联邦委托会话无项目绑定（delegation 项目绑定=BLOCK-88 P3 待修缺口），
    // 全局拉取后按 origin 过滤，不按 project_id 过滤。
    listConversations('all', undefined, { includeFederated: true })
      .then((all) => {
        if (alive) setFedConvs(all.filter((c) => c.origin === 'federation-delegation'));
      })
      .catch(() => { if (alive) setFedConvs([]); });
    return () => { alive = false; };
  }, [showFedConvs, isExpanded, p.id]);

  const finishProjectRename = async () => {
    const name = projectName.trim();
    if (!name || name === p.name) {
      setProjectName(p.name);
      setEditingProject(false);
      return;
    }
    const ok = await ctx.renameProject(p.id, name);
    if (!ok) setProjectName(p.name);
    setEditingProject(false);
  };

  return (
    <div className={styles.projectTreeNode} role="treeitem" aria-expanded={isExpanded}>
      <div
        className={`${styles.projectTreeRow} ${isCurrent ? styles.projectTreeRowActive : ''}`}
        tabIndex={treeTabIndex}
        ref={rowRef}
        onFocus={onTreeFocus}
        data-tree-row-index={treeTabIndex}
        onClick={() => {
          if (!isCurrent) ctx.switchToProject(p.id);
          ctx.toggleProjectExpand(p.id);
        }}
      >
        <Icon name={isExpanded ? 'chevron-down' : 'chevron-right'} size={12} />
        {/* BLOCK-67 加映（UI-325）：ssh 项目树图标 = globe（对齐 ZCode 远程项目云标语义） */}
        <Icon name={p.workspaceKind === 'ssh' ? 'globe' : 'folder'} size={14} />
        {editingProject ? (
          <input
            className={styles.treeRenameInput}
            value={projectName}
            onChange={(event) => setProjectName(event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onBlur={() => void finishProjectRename()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void finishProjectRename();
              if (event.key === 'Escape') {
                setProjectName(p.name);
                setEditingProject(false);
              }
            }}
            autoFocus
          />
        ) : (
          <button
            type="button"
            className={styles.projectTreeName}
            onDoubleClick={(event) => {
              event.stopPropagation();
              setEditingProject(true);
            }}
            title="双击重命名项目"
          >
            {p.name}
          </button>
        )}
        {/* UI-397 — 远程项目连接呼吸灯（绿在线/黄连接中/红断联，点击手动重试） */}
        {p.workspaceKind === 'ssh' && !editingProject && (
          <span className={styles.projectTreeSshDot} onClick={(e) => e.stopPropagation()}>
            <SshStatusDot projectId={p.id} />
          </span>
        )}
        {p.workspaceKind === 'ssh' && (
          <button
            className={styles.projectTreeAddBtn}
            onClick={(e) => {
              e.stopPropagation();
              void ctx.sshConnectProject(p);
            }}
            title={`远程连接 · ${p.sshHost}:${p.remotePath}`}
          >
            <Icon name="refresh" size={12} />
          </button>
        )}
        <button
          className={styles.projectTreeAddBtn}
          onClick={(e) => {
            e.stopPropagation();
            void ctx.createConversationForProject(p.id);
          }}
          title="创建新对话"
          disabled={ctx.creatingConversation}
        >
          <Icon name="plus" size={12} />
        </button>
        <button
          className={styles.projectTreeAddBtn}
          onClick={(event) => {
            event.stopPropagation();
            setShowFedConvs((v) => !v);
          }}
          title="联邦委托会话（访客工程师）"
          aria-pressed={showFedConvs}
          data-testid="fed-conv-toggle"
        >
          <Icon name="globe" size={12} />
        </button>
        <button
          className={styles.projectTreeAddBtn}
          onClick={(event) => {
            event.stopPropagation();
            void ctx.archiveProject(p.id);
          }}
          title="移入回收站"
        >
          <Icon name="trash" size={12} />
        </button>
      </div>
      {isExpanded && (
        <ul className={styles.convList}>
          {convs.length === 0 && <li className={styles.convEmpty}>暂无对话</li>}
          {convs.map((c) => (
            <ConversationItem key={c.id} conversation={c} projectId={p.id} ctx={ctx} isCurrent={isCurrent} />
          ))}
        </ul>
      )}
      {isExpanded && showFedConvs && (
        <ul className={styles.convList} data-testid="fed-conv-list">
          <li className={styles.convEmpty}>联邦委托会话（{fedConvs.length}）</li>
          {fedConvs.map((c) => (
            <li
              key={c.id}
              className={`${styles.convItem} ${isCurrent && c.id === ctx.activeConvId ? styles.convItemActive : ''}`}
              onClick={() => {
                if (!isCurrent) ctx.switchConversationInProject(c.id, p.id);
                else ctx.handleSwitchConversation(c.id);
              }}
              title={c.title}
            >
              <span className={styles.fedConvBadge} aria-hidden="true">委</span>
              <span className={styles.convItemTitle}>{c.title}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}



// ============================================================
// UI-327 — 左栏行内 SSH 创建面板（globe 切换；别名 / IP+密码 双模式）
// 表单态本地持有；校验/注册/创建/导航全部走 ctx.sshCreate（单一链路）。
// ============================================================
