import React from 'react';
import { Link } from 'react-router-dom';
import { TitleBar } from '@/components/desktop/TitleBar';
import styles from '../project-workspace.module.css';

/** HOST-REFACTOR-F2 — 工作区组件级早退屏（原 ProjectWorkspace 内联，纯搬运零行为变化）。 */
export function WorkspaceLoadingState(): React.ReactElement {
  return (
    <div className={styles.earlyReturnWrap}>
      <TitleBar />
      <div className={styles.loadingWrap}>
        <p>加载项目中…</p>
      </div>
    </div>
  );
}

export function WorkspaceFatalErrorState({ message }: { message: string }): React.ReactElement {
  return (
    <div className={styles.earlyReturnWrap}>
      <TitleBar />
      <div className={styles.errorWrap}>
        <p>{message}</p>
        <Link to="/" className={styles.backLink}>← 返回工作台</Link>
      </div>
    </div>
  );
}
