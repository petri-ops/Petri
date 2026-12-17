// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 底部提交框（审阅决策提交 +
// 暂存区提交）原样外迁；DOM/文案/样式/交互逐字不变。
import type { RefObject } from 'react';
import type { UseWorkingTreeReviewReturn } from './useWorkingTreeReview';

export interface ReviewCommitBoxProps {
  review: UseWorkingTreeReviewReturn;
  acceptedCount: number;
  rejectedCount: number;
  decisionCount: number;
  commitMsg: string;
  setCommitMsg: (msg: string) => void;
  commitError: string | null;
  setCommitError: (error: string | null) => void;
  textareaRef: RefObject<HTMLInputElement>;
  handleCommitConfirm: () => Promise<void>;
}

export function ReviewCommitBox({
  review,
  acceptedCount,
  rejectedCount,
  decisionCount,
  commitMsg,
  setCommitMsg,
  commitError,
  setCommitError,
  textareaRef,
  handleCommitConfirm,
}: ReviewCommitBoxProps) {
  return (
    <footer className="rvw-commitbox" data-testid="rvw-commitbox">
      <div className="rvw-commitbox-meta">
        <span className="rvw-commitbox-stat">接受 {acceptedCount}</span>
        <span className="rvw-commitbox-stat rvw-commitbox-stat-reject">拒绝 {rejectedCount}</span>
        {review.pendingCount > 0 && (
          <span className="rvw-commitbox-stat rvw-commitbox-stat-pending" data-testid="rvw-pending-stat">
            待定 {review.pendingCount}
          </span>
        )}
        {review.diff?.truncated && <span className="wt-warning">输出已截断</span>}
        {review.loading && <span>加载中…</span>}
        {commitError && (
          <span className="rvw-commitbox-error" role="alert">{commitError}</span>
        )}
      </div>
      <input
        ref={textareaRef}
        className="rvw-commitbox-input"
        type="text"
        value={commitMsg}
        onChange={(e) => {
          setCommitMsg(e.target.value);
          if (commitError) setCommitError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void handleCommitConfirm();
          }
        }}
        placeholder={`提交信息（⌘+Enter 提交：接受 ${acceptedCount}，拒绝 ${rejectedCount}）`}
        aria-label="提交信息"
      />
      <button
        type="button"
        className={`wt-btn wt-btn-commit${!commitMsg.trim() ? ' wt-btn-disabled' : ''}`}
        onClick={() => void handleCommitConfirm()}
        disabled={!commitMsg.trim() || review.loading}
        title={`提交 ${decisionCount} 个决策：${acceptedCount} 接受，${rejectedCount} 拒绝`}
      >
        {review.loading ? '提交中…' : `提交 (${decisionCount})`}
      </button>
    </footer>
  );
}

export interface StagedCommitBoxProps {
  stagedFileCount: number;
  stagedCommitMsg: string;
  setStagedCommitMsg: (msg: string) => void;
  stagedCommitError: string | null;
  setStagedCommitError: (error: string | null) => void;
  handleStagedCommitGuarded: () => Promise<void>;
  stagedCommitting: boolean;
}

export function StagedCommitBox({
  stagedFileCount,
  stagedCommitMsg,
  setStagedCommitMsg,
  stagedCommitError,
  setStagedCommitError,
  handleStagedCommitGuarded,
  stagedCommitting,
}: StagedCommitBoxProps) {
  return (
    <footer className="rvw-commitbox rvw-commitbox--staged" data-testid="rvw-staged-commitbox">
      <div className="rvw-commitbox-meta">
        <span className="rvw-commitbox-stat">暂存 {stagedFileCount} 个文件</span>
        {stagedCommitError && (
          <span className="rvw-commitbox-error" role="alert">{stagedCommitError}</span>
        )}
      </div>
      <input
        className="rvw-commitbox-input"
        type="text"
        value={stagedCommitMsg}
        onChange={(e) => {
          setStagedCommitMsg(e.target.value);
          if (stagedCommitError) setStagedCommitError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void handleStagedCommitGuarded();
          }
        }}
        placeholder={`提交信息（⌘+Enter 提交暂存的 ${stagedFileCount} 个文件）`}
        aria-label="暂存区提交信息"
      />
      <button
        type="button"
        className={`wt-btn wt-btn-commit${!stagedCommitMsg.trim() ? ' wt-btn-disabled' : ''}`}
        onClick={() => void handleStagedCommitGuarded()}
        disabled={!stagedCommitMsg.trim() || stagedCommitting}
        title={`提交暂存的 ${stagedFileCount} 个文件`}
      >
        {stagedCommitting ? '提交中…' : '提交暂存'}
      </button>
    </footer>
  );
}
