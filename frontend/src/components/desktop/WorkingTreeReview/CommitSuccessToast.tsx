// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 提交成功内嵌 toast 原样外迁。
import type { CommitSuccess } from './reviewModeHelpers';

export interface CommitSuccessToastProps {
  commitSuccess: CommitSuccess;
  onDismiss: () => void;
}

export function CommitSuccessToast({ commitSuccess, onDismiss }: CommitSuccessToastProps) {
  return (
    <div className="wt-commit-success" role="status">
      <span>
        <strong>已提交</strong>
        {commitSuccess.commit && (
          <span className="wt-commit-hash"> {commitSuccess.commit.slice(0, 7)}</span>
        )}
        {' — '}
        {commitSuccess.files.length} 个文件
      </span>
      <button
        type="button"
        className="wt-commit-success-close"
        onClick={onDismiss}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}
