// ============================================================
// BrowserTakeoverBar — UI-847 内置浏览器人机共享控制权接管条与网页注入消毒提示。
// 默认空闲态返回 null（0px 不占空间）；仅在人工接管激活或检出网页注入信号时呈现。
// ============================================================
import React from 'react';
import { Icon } from '@/components/icons/Icon';
import {
  formatRemainingCountdown,
  type BrowserControlState,
} from '@/lib/browser-control-client';
import styles from './BrowserPanel.module.css';

function describeTakeoverLead(control: BrowserControlState): string {
  if (control.reason === 'auth_wall') return '人工接管 · 登录墙需要你操作';
  if (control.reason === 'captcha_challenge') return '人工接管 · 人机验证需要你完成';
  return '人工接管中';
}

export function BrowserTakeoverBar({
  control,
  remainingMs,
  busy,
  securityDismissed,
  onRelease,
  onDismissSecurity,
}: {
  control: BrowserControlState;
  remainingMs: number;
  busy: boolean;
  securityDismissed: boolean;
  onRelease: () => void;
  onDismissSecurity: () => void;
}): React.ReactElement | null {
  const showTakeover = control.active;
  const security = control.lastSecurity;
  const showSecurity = Boolean(security && security.injectionDetected && !securityDismissed);

  if (!showTakeover && !showSecurity) return null;

  return (
    <div className={styles.controlRail}>
      {showTakeover && (
        <div
          className={styles.takeoverStrip}
          data-testid="browser-takeover-banner"
          data-reason={control.reason || 'manual'}
          role="status"
          aria-live="polite"
        >
          <div className={styles.takeoverText}>
            <div className={styles.takeoverHead}>
              <span className={styles.takeoverDot} aria-hidden="true" />
              <strong className={styles.takeoverTitle}>{describeTakeoverLead(control)}</strong>
            </div>
            <span className={styles.takeoverMeta}>
              其他任务继续 · {formatRemainingCountdown(remainingMs)} 自动交还
            </span>
          </div>
          <button
            type="button"
            className={styles.takeoverRelease}
            data-testid="browser-takeover-release"
            onClick={onRelease}
            disabled={busy}
          >
            <Icon name="check" size={13} />
            <span>完成并交还</span>
          </button>
        </div>
      )}

      {showSecurity && security && (
        <div
          className={styles.securityStrip}
          data-testid="browser-security-notice"
          role="status"
        >
          <div className={styles.securityText}>
            <Icon name="shield" size={13} />
            <span>
              已消毒疑似网页注入指令（{security.injectionSignals.length} 类信号已隔离）
            </span>
          </div>
          <button
            type="button"
            className={styles.securityDismiss}
            aria-label="关闭安全提示"
            title="关闭安全提示"
            onClick={onDismissSecurity}
          >
            <Icon name="x" size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
