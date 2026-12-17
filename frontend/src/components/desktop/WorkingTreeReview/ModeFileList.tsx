// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 主区 mode 形态左侧文件列表
// 原样外迁；DOM/文案/样式/交互逐字不变。
import { Icon } from '@/components/icons/Icon';
import { type DiffFile, type UseWorkingTreeReviewReturn, type WorkingTreeStatus } from './useWorkingTreeReview';
import {
  computeFileDiffStats,
  groupDisplayName,
  isFileReviewed,
  type FileTreeGroup,
} from './reviewModeHelpers';

type StatusFile = WorkingTreeStatus['files'][number];

export interface ModeFileListProps {
  review: UseWorkingTreeReviewReturn;
  stagedGroups: FileTreeGroup<StatusFile>[];
  unstagedGroups: FileTreeGroup<StatusFile>[];
  collapsedDirs: Record<string, boolean>;
  toggleDir: (dir: string) => void;
  diffForStatusFile: (f: { path: string; staged: boolean }) => DiffFile | undefined;
  scheduleHoverPreview: (path: string, el: HTMLElement) => void;
  scheduleHoverClose: () => void;
  fileDecisionSummary: (path: string) => { accepted: number; rejected: number; total: number } | null;
}

export function ModeFileList({
  review,
  stagedGroups,
  unstagedGroups,
  collapsedDirs,
  toggleDir,
  diffForStatusFile,
  scheduleHoverPreview,
  scheduleHoverClose,
  fileDecisionSummary,
}: ModeFileListProps) {
  return (
    <aside className="rvw-sidebar" data-testid="rvw-file-list">
      <div className="wt-file-list-title">
        文件 ({review.status?.totalFiles ?? 0})
      </div>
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
              <div key={group.dir || '/'} className="rvw-group">
                <button
                  type="button"
                  className="rvw-group-header"
                  onClick={() => toggleDir(group.dir)}
                  aria-expanded={!collapsed}
                >
                  <span className={`rvw-caret${collapsed ? ' rvw-caret-collapsed' : ''}`}>
                    <span className="rvw-caret-icon"><Icon name="chevron-down" size={12} /></span>
                  </span>
                  <span className="rvw-group-name">{groupDisplayName(group.dir)}</span>
                  <span className="rvw-group-count">{group.files.length}</span>
                </button>
                {!collapsed &&
                  group.files.map((f) => {
                    const diffFile = diffForStatusFile(f);
                    const stats = computeFileDiffStats(diffFile);
                    const reviewed = isFileReviewed(diffFile, review.decisions);
                    const summary = fileDecisionSummary(f.path);
                    const fileName = f.path.slice(f.path.lastIndexOf('/') + 1);
                    return (
                      <button
                        key={f.path}
                        type="button"
                        className={`wt-file-list-item rvw-file-row ${review.selectedFilePath === f.path ? 'active' : ''}${reviewed ? ' rvw-file-reviewed' : ''}`}
                        onClick={() => review.setSelectedFilePath(f.path)}
                        onMouseEnter={(e) => {
                          // 选中文件的 diff 已在主区展示，不弹悬浮预览（信息重复）
                          if (review.selectedFilePath !== f.path) scheduleHoverPreview(f.path, e.currentTarget);
                        }}
                        onMouseLeave={scheduleHoverClose}
                        title={f.path}
                      >
                        <span className={`wt-file-status wt-file-status-${f.status}`}>{f.status}</span>
                        <span className="rvw-file-icon"><Icon name="file" size={13} /></span>
                        <span className="wt-file-list-path">{fileName}</span>
                        <span className="wt-file-list-badge">
                          {summary && summary.accepted > 0 && (
                            <span className="wt-badge-mini wt-badge-accept-mini">{summary.accepted}</span>
                          )}
                          {summary && summary.rejected > 0 && (
                            <span className="wt-badge-mini wt-badge-reject-mini">{summary.rejected}</span>
                          )}
                          {reviewed && (
                            <span className="rvw-reviewed-mark" title="Reviewed"><Icon name="check" size={12} /></span>
                          )}
                        </span>
                        {!reviewed && (stats.added > 0 || stats.removed > 0) && (
                          <span className="rvw-file-stats">
                            {stats.added > 0 && <span className="rvw-stat-add">+{stats.added}</span>}
                            {stats.removed > 0 && <span className="rvw-stat-del">−{stats.removed}</span>}
                          </span>
                        )}
                        {/* BLOCK-41 — 行内 stage/unstage（span 嵌于按钮行内） */}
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
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
