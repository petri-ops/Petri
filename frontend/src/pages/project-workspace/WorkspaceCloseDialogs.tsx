import React from 'react';
import styles from '../project-workspace.module.css';

/**
 * HOST-REFACTOR-F2 — 工作区关闭守卫确认弹层簇（原 ProjectWorkspace 内联，纯搬运零行为变化）：
 * UI-451 加映 v3 (P2-8) 整窗关闭脏守卫弹层 + UI-451 加映 v2 (P1-2) 关右栏「文件」tab 脏确认弹层。
 */
export function WorkspaceCloseDialogs({
  pendingAppClose,
  pendingFilesPanelClose,
  workspaceFileDirtyCount,
  onDismissAppClose,
  onConfirmAppClose,
  onDismissFilesPanelClose,
  onConfirmFilesPanelClose,
}: {
  pendingAppClose: boolean;
  pendingFilesPanelClose: number | null;
  workspaceFileDirtyCount: () => number;
  onDismissAppClose: () => void;
  onConfirmAppClose: () => void;
  onDismissFilesPanelClose: () => void;
  onConfirmFilesPanelClose: () => void;
}): React.ReactElement {
  return (
    <>
      {/* UI-451 加映 v3 (P2-8) — 整窗关闭脏守卫确认弹层（beforeunload 拦下后出现） */}
      {pendingAppClose && (
        <div
          className={styles.fileTreeDialogBackdrop} data-petri-layer="modal"
          data-testid="file-app-close-dialog"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onDismissAppClose();
          }}
        >
          <div className={styles.fileTreeDialog}>
            <p className={styles.fileTreeDialogTitle}>关闭窗口？</p>
            <div className={styles.fileTreeDeleteList}>
              <p className={styles.fileTreeDialogHint}>
                {workspaceFileDirtyCount() > 1
                  ? `${workspaceFileDirtyCount()} 个文件标签页有未保存的修改，关闭窗口将丢弃这些修改（自动保存已落盘的内容不受影响）。`
                  : '当前文件标签页有未保存的修改，关闭窗口将丢弃修改（自动保存已落盘的内容不受影响）。'}
              </p>
            </div>
            <div className={styles.fileTreeDialogActions}>
              <button
                type="button"
                className={styles.fileTreeDialogButton}
                onClick={onDismissAppClose}
              >
                取消
              </button>
              <button
                type="button"
                className={`${styles.fileTreeDialogButton} ${styles.fileTreeDialogButtonDanger}`}
                data-testid="file-app-close-confirm"
                onClick={onConfirmAppClose}
              >
                放弃修改并关闭
              </button>
            </div>
          </div>
        </div>
      )}
      {/* UI-451 加映 v2 (P1-2) — 关右栏「文件」tab 的脏确认弹层（复用 fileTreeDialog 样式族） */}
      {pendingFilesPanelClose !== null && (
        <div
          className={styles.fileTreeDialogBackdrop} data-petri-layer="modal"
          data-testid="file-panel-close-dialog"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onDismissFilesPanelClose();
          }}
        >
          <div className={styles.fileTreeDialog}>
            <p className={styles.fileTreeDialogTitle}>关闭「文件」页？</p>
            <div className={styles.fileTreeDeleteList}>
              <p className={styles.fileTreeDialogHint}>
                {pendingFilesPanelClose > 1
                  ? `${pendingFilesPanelClose} 个标签页有未保存的修改，关闭「文件」页将丢弃这些修改（自动保存已落盘的内容不受影响）。`
                  : '当前标签页有未保存的修改，关闭「文件」页将丢弃修改（自动保存已落盘的内容不受影响）。'}
              </p>
            </div>
            <div className={styles.fileTreeDialogActions}>
              <button
                type="button"
                className={styles.fileTreeDialogButton}
                onClick={onDismissFilesPanelClose}
              >
                取消
              </button>
              <button
                type="button"
                className={`${styles.fileTreeDialogButton} ${styles.fileTreeDialogButtonDanger}`}
                data-testid="file-panel-close-confirm"
                onClick={onConfirmFilesPanelClose}
              >
                放弃修改并关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
