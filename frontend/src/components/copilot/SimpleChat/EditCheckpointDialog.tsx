import { Icon } from '@/components/icons/Icon';

/**
 * EditCheckpointDialog — 编辑重发时的 checkpoint 回退选择（BLOCK-244 Q1-REM C5）。
 *
 * 只展示选择与诚实边界；回退/重发由 SimpleChat 调 git.checkpointRollback 后执行。
 * 部分未记录的文件可能无法恢复；回退失败不得静默继续。
 */
export interface EditCheckpointDialogProps {
  open: boolean;
  at?: number | null;
  busy?: boolean;
  error?: string | null;
  onRollback: () => void;
  onResend: () => void;
  onCancel: () => void;
}

function formatAt(at?: number | null): string {
  if (!at || !Number.isFinite(at)) return '本轮';
  try {
    return new Date(at).toLocaleTimeString();
  } catch {
    return '本轮';
  }
}

export function EditCheckpointDialog({
  open,
  at = null,
  busy = false,
  error = null,
  onRollback,
  onResend,
  onCancel,
}: EditCheckpointDialogProps): React.ReactElement | null {
  if (!open) return null;
  return (
    <div
      className="sc-checkpoint-bar"
      role="region"
      aria-label="编辑重发与文件回退"
      data-testid="edit-checkpoint-dialog"
    >
      <div className="sc-checkpoint-bar__main">
        <span className="sc-checkpoint-bar__icon" aria-hidden="true"><Icon name="restore" size={14} /></span>
        <span className="sc-checkpoint-bar__text" data-testid="edit-checkpoint-warning">
          {`检测到 ${formatAt(at)} 快照，编辑前是否同时回退本轮文件？（部分未记录或外部修改可能无法恢复）`}
        </span>
      </div>
      {error ? (
        <p className="sc-checkpoint-bar__err" role="alert" data-testid="edit-checkpoint-error">{error}</p>
      ) : null}
      <div className="sc-checkpoint-bar__actions">
        <button
          type="button"
          className="petri-btn petri-btn--primary petri-btn--sm"
          disabled={busy}
          data-testid="edit-checkpoint-resend"
          onClick={onResend}
        >
          仅编辑
        </button>
        <button
          type="button"
          className="petri-btn petri-btn--sm"
          disabled={busy}
          data-testid="edit-checkpoint-rollback"
          onClick={onRollback}
        >
          {busy ? '回退中…' : '回退并编辑'}
        </button>
        <button
          type="button"
          className="petri-btn petri-btn--ghost petri-btn--sm"
          disabled={busy}
          data-testid="edit-checkpoint-cancel"
          onClick={onCancel}
        >
          取消
        </button>
      </div>
    </div>
  );
}
