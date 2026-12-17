// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 顶部 summary 条
// （分区切换 / 分支选择 / 统计 / 同步 / 快照 / 提交 / 历史溢出菜单 / 树开合）
// 原样外迁；DOM/文案/样式/交互逐字不变。
import type { Dispatch, SetStateAction } from 'react';
import { Icon } from '@/components/icons/Icon';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import type { UseWorkingTreeReviewReturn } from './useWorkingTreeReview';

export interface ReviewHeaderProps {
  review: UseWorkingTreeReviewReturn;
  isDock: boolean;
  onClose?: () => void;
  currentBranchName: string | null;
  reviewedCount: number;
  totalFiles: number;
  hasDecisions: boolean;
  decisionCount: number;
  acceptedCount: number;
  rejectedCount: number;
  historyAggregate: { added: number; removed: number } | null;
  anyFileExpanded: boolean;
  toggleExpandAllFiles: () => void;
  handleCheckoutBranch: (name: string) => Promise<void>;
  syncBusy: 'push' | 'pull' | null;
  setSyncBusy: (busy: 'push' | 'pull' | null) => void;
  handleCheckpointCreate: () => Promise<void>;
  handleCheckpointRollback: () => Promise<void>;
  checkpointBusy: boolean;
  hasCheckpoint: boolean;
  checkpointNotice: string | null;
  handleCommitReviewClick: () => void;
  historyMenuOpen: boolean;
  setHistoryMenuOpen: Dispatch<SetStateAction<boolean>>;
  dockTreeOpen: boolean;
  setDockTreeOpen: Dispatch<SetStateAction<boolean>>;
  exitReviewMode: () => void;
}

export function ReviewHeader({
  review,
  isDock,
  onClose,
  currentBranchName,
  reviewedCount,
  totalFiles,
  hasDecisions,
  decisionCount,
  acceptedCount,
  rejectedCount,
  historyAggregate,
  anyFileExpanded,
  toggleExpandAllFiles,
  handleCheckoutBranch,
  syncBusy,
  setSyncBusy,
  handleCheckpointCreate,
  handleCheckpointRollback,
  checkpointBusy,
  hasCheckpoint,
  checkpointNotice,
  handleCommitReviewClick,
  historyMenuOpen,
  setHistoryMenuOpen,
  dockTreeOpen,
  setDockTreeOpen,
  exitReviewMode,
}: ReviewHeaderProps) {
  return (
    <header className="rvw-summary">
      <div className="rvw-summary-left">
        <h1 className="wt-title">审阅</h1>
        {/* BLOCK-29 — 改动 / 历史分区切换 */}
        <div className="rvw-view-switch" role="tablist" aria-label="审阅分区">
          <button
            type="button"
            role="tab"
            aria-selected={review.historyView === 'changes'}
            className={`rvw-view-switch-btn${review.historyView === 'changes' ? ' active' : ''}`}
            onClick={() => review.setHistoryView('changes')}
          >
            改动
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={review.historyView === 'history'}
            className={`rvw-view-switch-btn${review.historyView === 'history' ? ' active' : ''}`}
            onClick={() => {
              review.setHistoryView('history');
              void review.loadHistory();
              void review.loadBranches();
              void review.loadStashesAndTags();
            }}
          >
            历史
          </button>
        </div>
        {/* UI-247 — 分支选择/对比/文件过滤并入 tabs 行，历史第二行取消：
            控件紧邻分区切换，不再单独占一行 */}
        {review.historyView === 'history' && (
          <>
            {review.historyFileFilter ? (
              <span className="rvw-history-filter" title="仅显示该文件的提交">
                文件: {review.historyFileFilter}
                <span
                  role="button"
                  tabIndex={-1}
                  className="rvw-history-filter-clear"
                  aria-label="清除文件过滤"
                  title="清除过滤"
                  onClick={() => void review.loadHistory({ file: null })}
                >
                  <Icon name="x" size={10} />
                </span>
              </span>
            ) : null}
            {/* BLOCK-29.5 — 分支选择器：只读查看其他分支历史，不切换工作区分支 */}
            <select
              className="rvw-branch-select"
              aria-label="提交历史分支"
              value={review.activeBranch ?? ''}
              onChange={(e) => void review.switchBranch(e.target.value || null)}
              title="查看其他分支的提交历史（只读，不切换工作区分支）"
            >
              <option value="">当前分支 (HEAD)</option>
              {(review.branches ?? []).map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                  {b.current ? '（当前）' : ''}
                </option>
              ))}
              {review.tags && review.tags.length > 0 && (
                <optgroup label="标签">
                  {review.tags.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name}（tag）
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </>
        )}
        {review.historyView === 'changes' ? (
          <>
            <span className="rvw-summary-stats" data-testid="rvw-summary-stats">
              <span>{review.status?.totalFiles ?? 0} 个文件</span>
              {review.diff && (
                <span className="rvw-stat-add">+{review.diff.summary.added}</span>
              )}
              {review.diff && (
                <span className="rvw-stat-del">−{review.diff.summary.removed}</span>
              )}
              <span className="rvw-review-progress" data-testid="rvw-review-progress">
                {reviewedCount}/{totalFiles} 已审
              </span>
            </span>
            {/* UI-248 — 批量展开/收起全部文件行内差异（dock 手风琴行可展开；主区文件列表为点选式不适用） */}
            {isDock && totalFiles > 0 && (
              <button
                type="button"
                className="wt-btn rvw-expand-all-btn"
                onClick={toggleExpandAllFiles}
                title={anyFileExpanded ? '收起所有文件的行内差异' : '展开所有文件的行内差异'}
              >
                {anyFileExpanded ? '收起全部' : '展开全部'}
              </button>
            )}
            {/* BLOCK-41 — 真实分支切换（写 refs；脏树拒绝并列出冲突文件）。
                与历史分区只读 ref 选择器（switchBranch）语义不同。 */}
            {(review.branches ?? []).length > 0 && (
              <select
                className="rvw-branch-select"
                aria-label="切换工作区分支"
                data-testid="rvw-branch-switch"
                value={currentBranchName ?? ''}
                onChange={(e) => {
                  const name = e.target.value;
                  if (!name || name === currentBranchName) return;
                  if (window.confirm(`切换到分支 '${name}'？有未提交改动时切换将被阻止。`)) {
                    void handleCheckoutBranch(name);
                  }
                }}
                title="切换工作区分支（有未提交改动时会被阻止）"
              >
                {(review.branches ?? []).map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                    {b.current ? '（当前）' : ''}
                  </option>
                ))}
              </select>
            )}
          </>
        ) : (
          /* UI-235 — 历史分区：工作区统计不适用，改显分支/标签 + 已加载提交数 + 合计 */
          <span className="rvw-summary-stats" data-testid="rvw-history-summary-stats">
            <span>{review.activeBranch ?? '当前分支'}</span>
            <span>已加载 {review.commits?.length ?? 0} 条提交</span>
            {historyAggregate && (
              <>
                <span>合计</span>
                <span className="rvw-stat-add">+{historyAggregate.added}</span>
                <span className="rvw-stat-del">−{historyAggregate.removed}</span>
              </>
            )}
          </span>
        )}
        {review.taskId && <span className="wt-task-id">task: {review.taskId}</span>}
      </div>
      <div className="rvw-summary-actions">
        {/* BLOCK-41 — ahead/behind 徽标 + push/pull（有上游才显徽标；无上游首推自动 -u） */}
        {review.remoteSync?.upstream && (
          <span className="rvw-sync-badge" title={`上游 ${review.remoteSync.upstream}`}>
            {(review.remoteSync.ahead ?? 0) > 0 && <span className="rvw-sync-ahead">↑{review.remoteSync.ahead}</span>}
            {(review.remoteSync.behind ?? 0) > 0 && <span className="rvw-sync-behind">↓{review.remoteSync.behind}</span>}
            {(review.remoteSync.ahead ?? 0) === 0 && (review.remoteSync.behind ?? 0) === 0 && <span>已同步</span>}
          </span>
        )}
        <button
          type="button"
          className="wt-icon-btn"
          onClick={() => { setSyncBusy('pull'); void review.pullRemote().finally(() => setSyncBusy(null)); }}
          disabled={syncBusy !== null}
          title={review.remoteSync?.upstream ? `拉取（${review.remoteSync.upstream}）` : '无上游分支，无法拉取'}
          aria-label="拉取"
          data-testid="rvw-pull-btn"
        >
          <Icon name="download" size={13} />
        </button>
        <button
          type="button"
          className="wt-icon-btn"
          onClick={() => { setSyncBusy('push'); void review.pushRemote().finally(() => setSyncBusy(null)); }}
          disabled={syncBusy !== null}
          title={review.remoteSync?.upstream ? `推送（${review.remoteSync.upstream}）` : '推送到远程并建立跟踪'}
          aria-label="推送"
          data-testid="rvw-push-btn"
        >
          <Icon name="arrow-up" size={13} />
        </button>
        {/* BLOCK-29.6 UI-243 — 快捷键提示收进 info tooltip，不再常驻占地 */}
        <span
          className="rvw-help-btn"
          title="快捷键：A/Y 接受 · R 拒绝 · ↑↓ 切换 hunk · Esc 退出"
          aria-label="快捷键说明"
        >
          <Icon name="info" size={13} />
        </span>
        {/* BLOCK-29.6 UI-243 — 刷新 icon 化 */}
        <button
          type="button"
          className="wt-icon-btn"
          onClick={() => void review.refresh()}
          title="刷新工作区差异"
          aria-label="刷新"
        >
          <Icon name="refresh" size={13} />
        </button>
        {/* BLOCK-176 CP-17 — 安全网：审阅/还原前无副作用快照 + 会话内回滚 */}
        <button
          type="button"
          className="wt-btn"
          onClick={() => void handleCheckpointCreate()}
          disabled={checkpointBusy}
          title="创建无副作用快照（不动工作树/暂存区/提交历史）"
          data-testid="checkpoint-create"
        >
          快照
        </button>
        {hasCheckpoint && (
          <button
            type="button"
            className="wt-btn"
            onClick={() => void handleCheckpointRollback()}
            disabled={checkpointBusy}
            title="回滚到最近快照（恢复跟踪文件+清理快照后新增文件）"
            data-testid="checkpoint-rollback"
          >
            回滚快照
          </button>
        )}
        {checkpointNotice && (
          <span style={{ color: 'var(--petri-text-tertiary)', fontSize: 'var(--petri-font-size-sm, 12px)' }} role="status" data-testid="checkpoint-notice">{checkpointNotice}</span>
        )}
        <button
          type="button"
          className="wt-btn wt-btn-danger"
          onClick={() => void review.revertAll()}
          disabled={!review.status || review.status.files.length === 0}
        >
          全部还原
        </button>
        <button
          type="button"
          className={`wt-btn wt-btn-commit${!hasDecisions ? ' wt-btn-disabled' : ''}`}
          onClick={handleCommitReviewClick}
          disabled={!hasDecisions}
          title={
            hasDecisions
              ? `提交 ${decisionCount} 个决策：${acceptedCount} 接受，${rejectedCount} 拒绝`
              : '请先审阅（接受或拒绝 hunk）'
          }
        >
          提交审阅{hasDecisions ? ` (${decisionCount})` : ''}
        </button>
        {/* UI-247 — 历史 ⋯ 溢出菜单（收纳破坏性「撤销上次提交」）随行内控件并入顶部行 */}
        {review.historyView === 'history' && (
          <div className="rvw-history-menu">
            <button
              type="button"
              className="wt-icon-btn"
              aria-label="更多历史操作"
              aria-haspopup="menu"
              aria-expanded={historyMenuOpen}
              title="更多操作"
              onClick={() => setHistoryMenuOpen((open) => !open)}
            >
              ⋯
            </button>
            {historyMenuOpen && (
              <>
                <div
                  className="rvw-menu-backdrop"
                  onClick={() => setHistoryMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="rvw-overflow-menu" role="menu" aria-label="历史操作菜单">
                  <button
                    type="button"
                    role="menuitem"
                    className="rvw-overflow-menu-item rvw-overflow-menu-item--danger"
                    disabled={review.commitsLoading || !review.commits || review.commits.length === 0}
                    title="撤销最近一次提交（内容回到工作区）"
                    onClick={() => {
                      setHistoryMenuOpen(false);
                      if (window.confirm('撤销最近一次提交？提交内容将回到工作区，可重新审阅。')) {
                        void review.undoLastCommit();
                      }
                    }}
                  >
                    撤销上次提交
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {/* UI-260/261 — dock 最右侧：文件树开合（chevron + 文件夹，替换退出按钮；关面板走 tab × / Esc）；
            主区 /review 形态仍保留退出按钮 */}
        {isDock && totalFiles > 0 ? (
          <button
            type="button"
            className="wt-icon-btn rvw-tree-toggle-btn"
            onClick={() => setDockTreeOpen((v) => !v)}
            aria-pressed={dockTreeOpen}
            title={dockTreeOpen ? '收起文件树' : '展开文件树'}
            aria-label={dockTreeOpen ? '收起文件树' : '展开文件树'}
          >
            <span className={`rvw-caret${dockTreeOpen ? '' : ' rvw-caret-collapsed'}`}>
              <span className="rvw-caret-icon"><Icon name="chevron-down" size={12} /></span>
            </span>
            <WorkspaceFileIcon name="" type="dir" />
          </button>
        ) : (
          <button
            type="button"
            className="wt-icon-btn rvw-exit-btn"
            onClick={() => (isDock && onClose ? onClose() : exitReviewMode())}
            title={isDock ? '关闭审阅面板 (Esc)' : '退出审阅模式'}
            aria-label="退出审阅"
            data-testid="rvw-exit-button"
          >
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
    </header>
  );
}
