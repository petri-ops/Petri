// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx dock 形态左栏手风琴文件列表
// + 右侧可开合文件树原样外迁；DOM/文案/样式/交互逐字不变。
import type { Dispatch, SetStateAction } from 'react';
import { Icon } from '@/components/icons/Icon';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import { type DiffFile, type UseWorkingTreeReviewReturn, type WorkingTreeStatus } from './useWorkingTreeReview';
import {
  computeFileDiffStats,
  groupDisplayName,
  hunkDecisionList,
  isFileReviewed,
  type FileTreeGroup,
} from './reviewModeHelpers';
import { CodeMirrorDiffView } from './CodeMirrorDiffView';
import { UntrackedFilePreview } from './UntrackedFilePreview';

type StatusFile = WorkingTreeStatus['files'][number];

export interface DockFileListProps {
  review: UseWorkingTreeReviewReturn;
  stagedGroups: FileTreeGroup<StatusFile>[];
  unstagedGroups: FileTreeGroup<StatusFile>[];
  fileGroups: FileTreeGroup<StatusFile>[];
  collapsedDirs: Record<string, boolean>;
  toggleDir: (dir: string) => void;
  diffForStatusFile: (f: { path: string; staged: boolean }) => DiffFile | undefined;
  diffByPath: Map<string, DiffFile>;
  expandedPaths: Set<string>;
  toggleAccordionRow: (path: string) => void;
  focusedHunk: number;
  scheduleHoverPreview: (path: string, el: HTMLElement) => void;
  scheduleHoverClose: () => void;
  setIsEditDrawerOpen: Dispatch<SetStateAction<boolean>>;
  dockTreeOpen: boolean;
  openFileFromTree: (path: string) => void;
}

export function DockFileList({
  review,
  stagedGroups,
  unstagedGroups,
  fileGroups,
  collapsedDirs,
  toggleDir,
  diffForStatusFile,
  diffByPath,
  expandedPaths,
  toggleAccordionRow,
  focusedHunk,
  scheduleHoverPreview,
  scheduleHoverClose,
  setIsEditDrawerOpen,
  dockTreeOpen,
  openFileFromTree,
}: DockFileListProps) {
  return (
    <div className="rvw-dock-split">
      <div className="rvw-accordion" data-testid="rvw-file-list" role="list" aria-label="改动文件">
        {review.status && review.status.files.length === 0 && (
          <div className="wt-empty">暂无工作区改动。</div>
        )}
        {/* BLOCK-41 — 暂存两栏分组（porcelain X）：staged 行 diff 走 HEAD→index，unstaged 行走组合 diff */}
        {([
          { key: 'staged', label: '暂存的更改', sectionIcon: 'minus' as const, groups: stagedGroups },
          { key: 'unstaged', label: '更改', sectionIcon: 'plus' as const, groups: unstagedGroups },
        ]).filter((section) => section.groups.length > 0).map((section) => (
          <div key={section.key} className={`rvw-stage-section rvw-stage-section--${section.key}`} data-testid={`rvw-section-${section.key}`}>
            <div className="rvw-stage-section-title">
              <Icon name={section.sectionIcon} size={12} />
              <span>{section.label}</span>
              <span className="rvw-group-count">{section.groups.reduce((n, g) => n + g.files.length, 0)}</span>
            </div>
            {section.groups.map((group) => {
              const collapsed = !!collapsedDirs[group.dir];
              return (
                <div key={group.dir || '/'} className="rvw-acc-group">
                  <button
                    type="button"
                    className="rvw-group-header"
                    onClick={() => toggleDir(group.dir)}
                    aria-expanded={!collapsed}
                    title={group.dir || '（根目录）'}
                  >
                    <span className={`rvw-caret${collapsed ? ' rvw-caret-collapsed' : ''}`}>
                      <span className="rvw-caret-icon"><Icon name="chevron-down" size={12} /></span>
                    </span>
                    <span className="rvw-group-name">{groupDisplayName(group.dir)}</span>
                    <span className="rvw-group-count">{group.files.length}</span>
                  </button>
                  {!collapsed && (
                    <div className="rvw-acc-group-files">
                      {group.files.map((f) => {
                        const diffFile = diffForStatusFile(f);
                        const stats = computeFileDiffStats(diffFile);
                        const reviewed = isFileReviewed(diffFile, review.decisions);
                        const selected = review.selectedFilePath === f.path;
                        const expanded = expandedPaths.has(f.path);
                        const fileName = f.path.slice(f.path.lastIndexOf('/') + 1);
                        return (
                          <div
                            key={f.path}
                            className={`rvw-acc-item rvw-acc-item--nested${selected ? ' active' : ''}${reviewed ? ' rvw-file-reviewed' : ''}`}
                          >
                            <button
                              type="button"
                              className="rvw-acc-row"
                              aria-expanded={expanded}
                              data-acc-path={f.path}
                              onClick={() => toggleAccordionRow(f.path)}
                              onMouseEnter={(e) => {
                                // 行内 diff 已展开时不弹悬浮预览（信息重复）
                                if (!expandedPaths.has(f.path)) scheduleHoverPreview(f.path, e.currentTarget);
                              }}
                              onMouseLeave={scheduleHoverClose}
                              title={f.path}
                            >
                              <span className={`rvw-caret${expanded ? '' : ' rvw-caret-collapsed'}`}>
                                <span className="rvw-caret-icon"><Icon name="chevron-down" size={12} /></span>
                              </span>
                              <WorkspaceFileIcon name={f.path} type="file" />
                              <span className="rvw-acc-name">{fileName}</span>
                              {reviewed ? (
                                <span className="rvw-reviewed-mark"><Icon name="check" size={12} /></span>
                              ) : (stats.added > 0 || stats.removed > 0) ? (
                                <span className="rvw-file-stats">
                                  {stats.added > 0 && <span className="rvw-stat-add">+{stats.added}</span>}
                                  {stats.removed > 0 && <span className="rvw-stat-del">−{stats.removed}</span>}
                                </span>
                              ) : null}
                              {/* BLOCK-41 — 行内 stage/unstage（staged 行取消暂存，unstaged 行暂存） */}
                              <span
                                role="button"
                                tabIndex={-1}
                                className="rvw-acc-action rvw-acc-action-stage"
                                title={f.staged ? '取消暂存' : '暂存'}
                                aria-label={f.staged ? `取消暂存 ${fileName}` : `暂存 ${fileName}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void (f.staged ? review.unstagePaths([f.path]) : review.stagePaths([f.path]));
                                }}
                              >
                                <Icon name={f.staged ? 'minus' : 'plus'} size={12} />
                              </span>
                              {/* BLOCK-29.2 — 行内操作：查看该文件历史 / 放弃更改（span 嵌于按钮行内） */}
                              {/* BLOCK-29.6 UI-243 — 行内「编辑」取代原 summary 全局按钮（已知二进制才隐藏） */}
                              {!diffFile?.binary && (
                                <span
                                  role="button"
                                  tabIndex={-1}
                                  className="rvw-acc-action rvw-acc-action-edit"
                                  title={`在行内编辑器中打开 ${fileName}`}
                                  aria-label={`编辑 ${fileName}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsEditDrawerOpen(true);
                                  }}
                                >
                                  <Icon name="wrench" size={12} />
                                </span>
                              )}
                              <span
                                role="button"
                                tabIndex={-1}
                                className="rvw-acc-action"
                                title="查看该文件的历史提交"
                                aria-label={`查看 ${fileName} 的历史提交`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  review.setHistoryView('history');
                                  void review.loadHistory({ file: f.path });
                                }}
                              >
                                <Icon name="clock" size={12} />
                              </span>
                              <span
                                role="button"
                                tabIndex={-1}
                                className="rvw-acc-action rvw-acc-action-danger"
                                title="放弃更改（未跟踪文件将被删除）"
                                aria-label={`放弃对 ${fileName} 的更改`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (window.confirm(`放弃对 ${fileName} 的更改？未跟踪文件将被删除，此操作不可撤销。`)) {
                                    void review.discardFile(f.path);
                                  }
                                }}
                              >
                                <Icon name="trash" size={12} />
                              </span>
                            </button>
                            {expanded && (
                              <div className="rvw-acc-diff">
                                {diffFile ? (
                                  <CodeMirrorDiffView
                                    filePath={f.path}
                                    isBinary={diffFile.binary}
                                    hunks={diffFile.hunks}
                                    hunkDecisions={hunkDecisionList(diffFile, review.decisions)}
                                    onAcceptHunk={(i) => void review.decideHunk(f.path, i, 'accept')}
                                    onRejectHunk={(i) => void review.decideHunk(f.path, i, 'reject')}
                                    focusedHunkIndex={review.selectedFilePath === f.path ? focusedHunk : -1}
                                  />
                                ) : (
                                  <UntrackedFilePreview path={f.path} />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {/* UI-254/260 — 右侧文件树：按钮切换显示（默认收起），树仅作导航（点击=展开/收起左侧行并滚动定位） */}
      {dockTreeOpen && (
        <aside className="rvw-dock-tree" data-testid="rvw-dock-tree" aria-label="改动文件树">
          <div className="rvw-dock-tree-title">文件树</div>
          {fileGroups.map((group) => {
            const collapsed = !!collapsedDirs[group.dir];
            return (
              <div key={group.dir || '/'} className="rvw-dock-tree-group">
                <button
                  type="button"
                  className="rvw-dock-tree-dir"
                  aria-expanded={!collapsed}
                  title={group.dir || '（根目录）'}
                  onClick={() => toggleDir(group.dir)}
                >
                  <span className={`rvw-caret${collapsed ? ' rvw-caret-collapsed' : ''}`}>
                    <span className="rvw-caret-icon"><Icon name="chevron-down" size={12} /></span>
                  </span>
                  <span className="rvw-group-name">{groupDisplayName(group.dir)}</span>
                  <span className="rvw-group-count">{group.files.length}</span>
                </button>
                {!collapsed && group.files.map((f) => {
                  const diffFile = diffByPath.get(f.path);
                  const stats = computeFileDiffStats(diffFile);
                  const reviewed = isFileReviewed(diffFile, review.decisions);
                  const fileName = f.path.slice(f.path.lastIndexOf('/') + 1);
                  const rowExpanded = expandedPaths.has(f.path);
                  return (
                    <button
                      key={f.path}
                      type="button"
                      className={`rvw-dock-tree-file${review.selectedFilePath === f.path ? ' active' : ''}${reviewed ? ' rvw-file-reviewed' : ''}`}
                      aria-expanded={rowExpanded}
                      title={f.path}
                      onClick={() => openFileFromTree(f.path)}
                    >
                      <WorkspaceFileIcon name={f.path} type="file" />
                      <span className="rvw-dock-tree-file-name">{fileName}</span>
                      {reviewed ? (
                        <span className="rvw-reviewed-mark"><Icon name="check" size={12} /></span>
                      ) : (stats.added > 0 || stats.removed > 0) ? (
                        <span className="rvw-file-stats">
                          {stats.added > 0 && <span className="rvw-stat-add">+{stats.added}</span>}
                          {stats.removed > 0 && <span className="rvw-stat-del">−{stats.removed}</span>}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </aside>
      )}
    </div>
  );
}
