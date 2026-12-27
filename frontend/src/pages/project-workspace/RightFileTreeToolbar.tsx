/**
 * RightFileTreeToolbar.tsx — UI-841 文件区顶栏重构：
 * 左侧「工作区 / 产物」分段切换 + 带文件类型图标的面包屑；
 * 右侧收敛为 4 个紧凑图标控件（⋮ 更多 5 项菜单 / ↵ 自动换行 / ↻ 刷新 / ≡ 文件树开关）。
 */
import * as React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons/Icon';
import { SshStatusDot } from '@/components/workspace-panels/SshStatusDot';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import type { Project } from '@/lib/project-types';
import type { ActiveWorkspaceFile } from './types';
import styles from './RightFileTreeToolbar.module.css';

export type RightFileScope = 'all' | 'generated';

interface ToolbarProps {
  project: Project;
  activeFile: ActiveWorkspaceFile | null;
  fileScope: RightFileScope;
  onChangeFileScope: (scope: RightFileScope) => void;
  workspaceRootName: string;
  breadcrumbSegments: string[];
  onRevealBreadcrumbDirectory: (index: number) => void;
  onRootClick: () => void;
  onRefresh: () => void;
  wordWrap: boolean;
  onToggleWordWrap: () => void;
  treeOpen: boolean;
  onToggleTreeOpen: () => void;
  canCopyContent: boolean;
  onCopyContent: () => void;
  onDownload: () => void;
  onCopyPath: () => void;
  onSearch: () => void;
  onShowInFolder: () => void;
  noticeText: string;
}

export function RightFileTreeToolbar({
  project,
  activeFile,
  fileScope,
  onChangeFileScope,
  workspaceRootName,
  breadcrumbSegments,
  onRevealBreadcrumbDirectory,
  onRootClick,
  onRefresh,
  wordWrap,
  onToggleWordWrap,
  treeOpen,
  onToggleTreeOpen,
  canCopyContent,
  onCopyContent,
  onDownload,
  onCopyPath,
  onSearch,
  onShowInFolder,
  noticeText,
}: ToolbarProps) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [menuPos, setMenuPos] = React.useState<{ top: number; left: number }>({ top: 44, left: 16 });
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');
  const showInFolderLabel = isMac ? '在“访达”中显示' : '在文件管理器中显示';

  const closeMenu = React.useCallback(() => setMenuOpen(false), []);

  const toggleMenu = React.useCallback(() => {
    setMenuOpen((prev) => {
      if (prev) return false;
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect && typeof window !== 'undefined') {
        const menuW = 192;
        const menuH = 196;
        const left = Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8));
        const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - menuH - 8));
        setMenuPos({ top, left });
      }
      return true;
    });
  }, []);

  React.useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [menuOpen]);

  const runMenuAction = (action: () => void) => {
    closeMenu();
    action();
  };

  return (
    <>
      <div className={styles.toolbar}>
        <div
          className={styles.scopeSwitch}
          role="tablist"
          aria-label="文件视图范围"
          data-testid="files-scope-switch"
        >
          <button
            type="button"
            role="tab"
            aria-selected={fileScope === 'all'}
            className={`${styles.scopeOption}${fileScope === 'all' ? ` ${styles.scopeOptionActive}` : ''}`}
            onClick={() => onChangeFileScope('all')}
            data-testid="files-scope-all"
          >
            工作区
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={fileScope === 'generated'}
            className={`${styles.scopeOption}${fileScope === 'generated' ? ` ${styles.scopeOptionActive}` : ''}`}
            onClick={() => onChangeFileScope('generated')}
            data-testid="files-scope-generated"
          >
            产物
          </button>
        </div>
        {fileScope === 'all' ? (
          <>
            <span className={styles.divider} aria-hidden="true" />
            <div className={styles.breadcrumb} title={activeFile?.path || project.workspacePath || project.name}>
              <button
                type="button"
                className={styles.breadcrumbSegment}
                onClick={onRootClick}
              >
                {workspaceRootName}
              </button>
              {breadcrumbSegments.map((segment, index) => {
                const isFile = index === breadcrumbSegments.length - 1;
                return (
                  <React.Fragment key={`${segment}-${index}`}>
                    <Icon name="chevron-right" size={12} className={styles.breadcrumbSep} />
                    {isFile ? (
                      <span className={styles.breadcrumbFile}>
                        {activeFile ? (
                          <span className={styles.breadcrumbFileIcon}>
                            <WorkspaceFileIcon name={activeFile.name} type="file" />
                          </span>
                        ) : null}
                        <span className={styles.breadcrumbFileName}>{segment}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={styles.breadcrumbSegment}
                        onClick={() => onRevealBreadcrumbDirectory(index)}
                      >
                        {segment}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
              {!activeFile && <span className={styles.breadcrumbEmpty}>选择文件预览</span>}
            </div>
            {project.workspaceKind === 'ssh' && <SshStatusDot projectId={project.id} withLabel />}
            <div className={styles.actions}>
              {activeFile && (
                <button
                  ref={triggerRef}
                  type="button"
                  className={`${styles.iconAction}${menuOpen ? ` ${styles.iconActionActive}` : ''}`}
                  onClick={toggleMenu}
                  title="更多操作"
                  aria-label="更多操作"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  data-testid="file-more-actions-trigger"
                >
                  <Icon name="more-vertical" size={15} />
                </button>
              )}
              {activeFile && (
                <button
                  type="button"
                  className={`${styles.iconAction}${wordWrap ? ` ${styles.iconActionActive}` : ''}`}
                  onClick={onToggleWordWrap}
                  aria-pressed={wordWrap}
                  title={wordWrap ? '关闭自动换行' : '开启自动换行'}
                  aria-label={wordWrap ? '关闭自动换行' : '开启自动换行'}
                  data-testid="file-wrap-toggle"
                >
                  <Icon name="wrap-text" size={14} />
                </button>
              )}
              <button
                type="button"
                className={styles.iconAction}
                onClick={onRefresh}
                title="刷新文件树"
                aria-label="刷新文件树"
                data-testid="file-tree-refresh"
              >
                <Icon name="refresh" size={14} />
              </button>
              <button
                type="button"
                className={`${styles.iconAction}${treeOpen ? ` ${styles.iconActionActive}` : ''}`}
                onClick={onToggleTreeOpen}
                aria-pressed={treeOpen}
                title={treeOpen ? '收起文件树' : '展开文件树'}
                aria-label={treeOpen ? '收起文件树' : '展开文件树'}
                data-testid="file-tree-toggle"
              >
                <Icon name="list-details" size={14} />
              </button>
            </div>
          </>
        ) : null}
      </div>
      {fileScope === 'all' && noticeText ? (
        <div className={styles.noticeBar} role="status" data-testid="file-show-in-folder-status">
          {noticeText}
        </div>
      ) : null}
      {menuOpen && activeFile && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              className={styles.moreMenu}
              role="menu"
              aria-label="文件操作"
              data-testid="file-more-actions-menu"
              style={{ top: menuPos.top, left: menuPos.left }}
            >
              <button
                type="button"
                role="menuitem"
                className={styles.moreItem}
                disabled={!canCopyContent}
                onClick={() => runMenuAction(onCopyContent)}
                data-testid="file-action-copy-content"
                title={canCopyContent ? '复制文件内容' : '当前文件不支持直接复制文本内容'}
              >
                <span className={styles.moreItemIcon}><Icon name="copy" size={14} /></span>
                复制内容
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.moreItem}
                onClick={() => runMenuAction(onDownload)}
                data-testid="file-download"
              >
                <span className={styles.moreItemIcon}><Icon name="download" size={14} /></span>
                下载文件
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.moreItem}
                onClick={() => runMenuAction(onCopyPath)}
                data-testid="file-action-copy-path"
              >
                <span className={styles.moreItemIcon}><Icon name="copy" size={14} /></span>
                复制路径
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.moreItem}
                onClick={() => runMenuAction(onSearch)}
                data-testid="file-action-search"
              >
                <span className={styles.moreItemIcon}><Icon name="search" size={14} /></span>
                搜索
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.moreItem}
                onClick={() => runMenuAction(onShowInFolder)}
                data-testid="file-show-in-folder"
              >
                <span className={styles.moreItemIcon}><Icon name="folder" size={14} /></span>
                {showInFolderLabel}
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
