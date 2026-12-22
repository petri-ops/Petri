/**
 * RightFileTreeCloseDialog.tsx — 脏 tab 关闭确认弹层（复用 fileTreeDialog 样式族）。
 * 自 RightFileTree.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取零视觉改动）。
 */

import { Icon } from '@/components/icons/Icon';
import styles from '../project-workspace.module.css';

interface CloseDialogProps {
  closeConfirm: { paths: string[]; dirtyNames: string[] };
  onCancel: () => void;
  onConfirm: () => void;
}

export function RightFileTreeCloseDialog({ closeConfirm, onCancel, onConfirm }: CloseDialogProps) {
  return (
    <div
      className={styles.fileTreeDialogBackdrop} data-petri-layer="modal"
      data-testid="file-tab-close-dialog"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className={styles.fileTreeDialog}>
        <p className={styles.fileTreeDialogTitle}>
          {closeConfirm.paths.length === 1
            ? `关闭「${closeConfirm.dirtyNames[0]}」？`
            : `关闭 ${closeConfirm.paths.length} 个标签页？`}
        </p>
        <div className={styles.fileTreeDeleteList}>
          {closeConfirm.dirtyNames.map((name) => (
            <p key={name} className={styles.fileTreeDeleteItem}>
              <Icon name="file" size={13} />
              {name}
            </p>
          ))}
          <p className={styles.fileTreeDialogHint}>
            以上标签页有未保存的修改，关闭后将丢弃（自动保存已落盘的内容不受影响）。
          </p>
        </div>
        <div className={styles.fileTreeDialogActions}>
          <button
            type="button"
            className={styles.fileTreeDialogButton}
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className={`${styles.fileTreeDialogButton} ${styles.fileTreeDialogButtonDanger}`}
            data-testid="file-tab-close-confirm"
            onClick={onConfirm}
          >
            放弃修改并关闭
          </button>
        </div>
      </div>
    </div>
  );
}
