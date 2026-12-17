import React from 'react';
import { Icon } from '@/components/icons/Icon';
import styles from '../project-workspace.module.css';

/** HOST-REFACTOR-F2 — 工作区顶部横幅簇（运行时缺失 / 轻提示 / 轮询瞬时错误；原内联，纯搬运零行为变化）。 */
export function WorkspaceBanners({
  showRuntimeBanner,
  runtimeBannerMessage,
  compactLayout,
  onShowPlugins,
  workspaceNotice,
  error,
}: {
  showRuntimeBanner: boolean | null | undefined;
  runtimeBannerMessage: string;
  compactLayout: boolean;
  onShowPlugins: () => void;
  workspaceNotice: string;
  error: string;
}): React.ReactElement {
  return (
    <>
      {showRuntimeBanner && (
        <div
          className={`${styles.runtimeMissingBanner} ${compactLayout ? '' : styles.runtimeMissingBannerOverlay}`}
          role="alert"
        >
          <span className={styles.runtimeMissingBannerText}>
            <Icon name="cpu" size={15} />
            <span>{runtimeBannerMessage}</span>
          </span>
          <button
            type="button"
            className={styles.runtimeMissingBannerBtn}
            onClick={onShowPlugins}
          >
            去插件商店安装
          </button>
        </div>
      )}
      {workspaceNotice && (
        <div className={styles.workspaceNotice} role="status" aria-live="polite">
          {workspaceNotice}
        </div>
      )}
      {error && (
        <div className={styles.workspaceNotice} role="alert" aria-live="assertive">
          数据刷新暂时失败：{error}（将在下一轮自动重试）
        </div>
      )}
    </>
  );
}
