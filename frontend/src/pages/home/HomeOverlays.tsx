// BLOCK-92 HOST-REFACTOR-F3 — 非阻塞引导条 + 插件商店 overlay（原 home.tsx 内联 JSX 原样外迁，零行为变化）。
import React from 'react';
import { Icon } from '@/components/icons/Icon';
import { PluginStorePanel } from '@/components/desktop/PluginStorePanel';
import styles from '../home.module.css';

interface RuntimeBannerProps {
  packs: string[];
  onOpenStore: () => void;
}

export function RuntimeBanner({ packs, onOpenStore }: RuntimeBannerProps): React.ReactElement {
  return (
    <div className={styles.runtimeBanner} role="status">
      <Icon name="cpu" size={15} />
      <span className={styles.runtimeBannerText}>
        已安装领域包 {packs.map((n) => `「${n}」`).join('、')} 需要 R 运行时 ——
        对话、文件等通用功能不受影响；运行 R 类分析工具需安装 R 运行时（约 657MB）。
      </span>
      <button
        className="petri-btn petri-btn--ghost petri-btn--sm"
        type="button"
        onClick={onOpenStore}
      >
        <Icon name="puzzle" size={14} />
        前往安装
      </button>
    </div>
  );
}

interface StoreOverlayProps {
  rRuntime: boolean | null;
  relaunching: boolean;
  onClose: () => void;
  onRelaunch: () => void;
}

export function StoreOverlay({
  rRuntime,
  relaunching,
  onClose,
  onRelaunch,
}: StoreOverlayProps): React.ReactElement {
  return (
    <div className={`${styles.setupStoreShell} ${styles.setupStoreShellOverlay}`} data-petri-layer="modal">
      <div className={styles.setupStoreFrame}>
        <PluginStorePanel onClose={onClose} />
      </div>
      {rRuntime && (
        <div className={styles.setupStoreFooter}>
          <span>
            <Icon name="check" size={14} /> R 运行时已就绪，重启应用即可开始分析
          </span>
          <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" onClick={onRelaunch} disabled={relaunching}>
            {relaunching ? '正在重启…' : '立即重启应用'}
          </button>
        </div>
      )}
    </div>
  );
}
