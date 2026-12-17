// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 主区 mode 形态右栏大空间 diff
// 原样外迁；DOM/文案/样式/交互逐字不变。
import type { Dispatch, SetStateAction } from 'react';
import { Icon } from '@/components/icons/Icon';
import { type DiffFile, type UseWorkingTreeReviewReturn } from './useWorkingTreeReview';
import { computeFileDiffStats, hunkDecisionList } from './reviewModeHelpers';
import { CodeMirrorDiffView } from './CodeMirrorDiffView';

export interface ModeDiffAreaProps {
  review: UseWorkingTreeReviewReturn;
  selectedFile: DiffFile | null;
  focusedHunk: number;
  setIsEditDrawerOpen: Dispatch<SetStateAction<boolean>>;
}

export function ModeDiffArea({
  review,
  selectedFile,
  focusedHunk,
  setIsEditDrawerOpen,
}: ModeDiffAreaProps) {
  return (
    <main className="rvw-diff-area" data-testid="rvw-diff-area">
      {!selectedFile && !review.loading && !review.error && (
        <div className="rvw-empty-state">
          <span className="rvw-empty-icon"><Icon name="git-branch" size={22} /></span>
          <span className="rvw-empty-title">审阅</span>
          <span className="rvw-empty-hint">
            在这里审阅工作区改动：接受或拒绝 hunk，然后提交。
            A/Y 接受 · R 拒绝 · ↑↓ 切换 hunk。
          </span>
        </div>
      )}
      {selectedFile && (
        <div className="rvw-file">
          <div className="wt-file-header rvw-file-header">
            <span className={`wt-file-status wt-file-status-${review.status?.files.find((s) => s.path === selectedFile.path)?.status ?? '?'}`}>
              {review.status?.files.find((s) => s.path === selectedFile.path)?.status ?? '?'}
            </span>
            <span className="wt-file-path">{selectedFile.path}</span>
            {selectedFile.oldPath && selectedFile.oldPath !== selectedFile.path && (
              <span className="wt-file-old-path">← {selectedFile.oldPath}</span>
            )}
            <span className="rvw-file-stats">
              <span className="rvw-stat-add">+{computeFileDiffStats(selectedFile).added}</span>
              <span className="rvw-stat-del">−{computeFileDiffStats(selectedFile).removed}</span>
            </span>
            <span className="wt-file-hunk-count">{selectedFile.hunks.length} 个 hunk</span>
            {/* BLOCK-29.6 UI-243 — 编辑动作移到文件头行内（选中非二进制才出现） */}
            {!selectedFile.binary && (
              <button
                type="button"
                className="wt-btn rvw-inline-edit-btn"
                onClick={() => setIsEditDrawerOpen(true)}
                title={`在行内编辑器中打开 ${selectedFile.path}`}
              >
                编辑
              </button>
            )}
          </div>
          <CodeMirrorDiffView
            filePath={selectedFile.path}
            isBinary={selectedFile.binary}
            hunks={selectedFile.hunks}
            hunkDecisions={hunkDecisionList(selectedFile, review.decisions)}
            onAcceptHunk={(i) => void review.decideHunk(selectedFile.path, i, 'accept')}
            onRejectHunk={(i) => void review.decideHunk(selectedFile.path, i, 'reject')}
            focusedHunkIndex={focusedHunk}
          />
        </div>
      )}
    </main>
  );
}
