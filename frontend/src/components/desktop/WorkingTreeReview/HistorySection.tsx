// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 历史分区提交列表
// （stash 只读列表 / 提交行 / 行内展开详情 / 加载更多）原样外迁。
import { Fragment, type Dispatch, type SetStateAction } from 'react';
import type { UseWorkingTreeReviewReturn } from './useWorkingTreeReview';
import { formatCommitDate } from './reviewModeHelpers';
import { ExpandedCommitDetail } from './ExpandedCommitDetail';

type CommitSummary = { files: number; added: number; removed: number };

export interface HistorySectionProps {
  review: UseWorkingTreeReviewReturn;
  commitSummaries: Record<string, CommitSummary>;
  setCommitSummaries: Dispatch<SetStateAction<Record<string, CommitSummary>>>;
  expandedCommits: Set<string>;
  setExpandedCommits: Dispatch<SetStateAction<Set<string>>>;
}

export function HistorySection({
  review,
  commitSummaries,
  setCommitSummaries,
  expandedCommits,
  setExpandedCommits,
}: HistorySectionProps) {
  return (
    <>
      {/* UI-249 — BLOCK-29.5 两提交区间对比（对比按钮 + compareMode 视图）已按用户裁决移除：
          低频且入口语义不自明；`git:commit-diff` IPC 保留（历史提交展开详情仍消费） */}
      <div className="rvw-history-list" data-testid="rvw-history-list">
        {/* UI-247 — 历史第二行（rvw-history-head：过滤徽标/分支/⋯）已并入顶部 summary 行 */}
        {/* BLOCK-29.5 — stash 只读列表（有内容才显示，不含写操作） */}
        {review.stashes && review.stashes.length > 0 && (
          <div className="rvw-stash-list" data-testid="rvw-stash-list">
            {review.stashes.map((s) => (
              <div key={s.ref} className="rvw-stash-row" title={s.subject}>
                <span className="rvw-blame-sha">{s.ref}</span>
                <span className="rvw-history-subject">{s.subject}</span>
                <span className="rvw-history-meta">{formatCommitDate(s.isoDate)}</span>
              </div>
            ))}
          </div>
        )}
        {review.commitsLoading && <div className="wt-diff-loading">提交历史加载中…</div>}
        {review.commits && review.commits.length === 0 && (
          <div className="wt-empty">{review.historyFileFilter ? '该文件暂无提交记录。' : '暂无提交记录。'}</div>
        )}
        {review.commits?.map((c) => {
          // UI-234 — 统计默认随 log 到达；展开回退（旧桥桩无 stats 时）仍走 commitSummaries
          const rowStats = c.stats ?? commitSummaries[c.sha] ?? null;
          return (
          <Fragment key={c.sha}>
            <button
              type="button"
              className="rvw-history-row"
              aria-expanded={expandedCommits.has(c.sha)}
              onClick={() => {
                setExpandedCommits((prev) => {
                  const next = new Set(prev);
                  if (next.has(c.sha)) next.delete(c.sha);
                  else next.add(c.sha);
                  return next;
                });
              }}
              title={c.subject}
            >
              <span className="rvw-history-sha">{c.shortSha}</span>
              <span className="rvw-history-subject">{c.subject}</span>
              {rowStats && (
                <span className="rvw-history-row-stats" title="该提交改动统计">
                  {rowStats.files} 文件
                  <span className="rvw-stat-add">+{rowStats.added}</span>
                  <span className="rvw-stat-del">−{rowStats.removed}</span>
                </span>
              )}
              <span className="rvw-history-meta">{c.author} · {formatCommitDate(c.isoDate)}</span>
            </button>
            {expandedCommits.has(c.sha) && (
              <ExpandedCommitDetail
                commit={c}
                onSummary={(s) => setCommitSummaries((prev) => ({ ...prev, [c.sha]: s }))}
              />
            )}
          </Fragment>
          );
        })}
        {review.hasMoreHistory && !review.commitsLoading && (
          <button
            type="button"
            className="rvw-history-more"
            onClick={() => void review.loadHistory({ skip: review.commits?.length ?? 0, append: true })}
          >
            加载更多
          </button>
        )}
      </div>
    </>
  );
}
