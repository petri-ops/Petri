// BLOCK-92 HOST-REFACTOR-F3 — 启动/配置引导页（原 home.tsx 内联 JSX 原样外迁，零行为变化）。
import React from 'react';
import { Icon } from '@/components/icons/Icon';
import styles from '../home.module.css';

interface SetupGateProps {
  rRuntime: boolean | null;
  pyRuntime: boolean | null;
  downReason: string | null;
  relaunching: boolean;
  onRetry: () => void;
  onRelaunch: () => void;
}

export function SetupGate({
  rRuntime,
  pyRuntime,
  downReason,
  relaunching,
  onRetry,
  onRelaunch,
}: SetupGateProps): React.ReactElement {
  return (
    <section className={styles.setupHome} aria-label="本地分析服务未启动">
      <div className={styles.setupIcon}>
        <Icon name="cpu" size={26} />
      </div>
      <h1>本地分析服务未就绪</h1>
      <p className={styles.setupLead}>
        本次启动中后端服务未在预期时间内连上。这与「是否安装分析运行时」无关 ——
        未安装运行时只是分析功能受限，不影响进入应用与通用功能。
      </p>

      <div className={styles.setupChecklist}>
        <div className={`${styles.setupCheckItem} ${rRuntime ? styles.setupCheckOk : ''}`}>
          <Icon name={rRuntime ? 'check' : 'cpu'} size={15} />
          <span className={styles.setupCheckName}>R 运行时</span>
          <span className={styles.setupCheckMeta}>分析功能组件</span>
          <span className={styles.setupCheckState}>
            {rRuntime ? '已安装' : '未安装'}
          </span>
        </div>
        <div className={`${styles.setupCheckItem} ${pyRuntime ? styles.setupCheckOk : ''}`}>
          <Icon name={pyRuntime ? 'check' : 'cpu'} size={15} />
          <span className={styles.setupCheckName}>Python 运行时</span>
          <span className={styles.setupCheckMeta}>分析功能组件</span>
          <span className={styles.setupCheckState}>
            {pyRuntime ? '已安装' : '未安装'}
          </span>
        </div>
      </div>

      <div className={styles.setupActions}>
        <button
          type="button"
          className={styles.setupPrimary}
          onClick={onRetry}
        >
          <Icon name="refresh" size={15} />
          重试连接
        </button>
        <button
          type="button"
          className={styles.setupSecondary}
          onClick={onRelaunch}
          disabled={relaunching}
        >
          {relaunching ? '正在重启…' : '重启应用'}
        </button>
      </div>

      {downReason && (
        <p className={styles.setupReason}>{downReason}</p>
      )}
    </section>
  );
}
