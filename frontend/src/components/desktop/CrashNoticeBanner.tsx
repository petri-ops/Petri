/**
 * CrashNoticeBanner — BLOCK-228 Q9 K2 异常退出提示（UI-817 防重弹与文案收敛）。
 *
 * 启动时向主进程查询上次是否干净退出；异常时显示一条可关闭横幅：
 * - 同会话（sessionStorage）已关闭的同一次记录不再重弹（HMR / 刷新不干扰）；
 * - 主进程已将旧残留标记 acknowledged，下次重启不翻旧账；
 * - 提供「不再提示」直接写入 `/api/user/prefs` `{ crashNotice: false }`；
 * - 文案明确诊断日志仅存本机，消除「未上传=数据未同步」误解。
 */

import React, { useEffect, useState } from 'react';
import { getBridge } from '@/lib/desktopBridge';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';

const DISMISS_STORAGE_KEY = 'petri:crash-notice-dismissed';

interface CrashStatus {
  uncleanExit?: boolean;
  previousStartedAt?: string | null;
  dumps?: Array<{ name: string; size: number; mtime: string }>;
}

interface CrashDumpSummary {
  ok: boolean;
  name?: string;
  modules?: Array<{ name: string; size: number }>;
  exception?: { threadId: number; code: string; address: string | null } | null;
  system?: { arch: string; processors: number; osVersion: string } | null;
  processId?: number | null;
  error?: string;
}

function formatTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `（${date.toLocaleString()}）`;
}

function readDismissedKey(): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(DISMISS_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

function writeDismissedKey(key: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(DISMISS_STORAGE_KEY, key);
  } catch {
    // 隐私模式或存储受限时仍允许内存关闭。
  }
}

export function CrashNoticeBanner(): React.ReactElement | null {
  const [status, setStatus] = useState<CrashStatus | null>(null);
  const [summary, setSummary] = useState<CrashDumpSummary | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const bridge = getBridge('diagnostic');
        const result = await bridge?.crashStatus?.();
        if (cancelled || !result?.ok || !result.uncleanExit) return;
        const dismissKey = result.previousStartedAt || 'unclean';
        if (readDismissedKey() === dismissKey) return;
        const response = await fetch(`${getPlatformApiPrefix()}/user/prefs`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (response.ok) {
          const body: unknown = await response.json();
          const prefs = body && typeof body === 'object'
            ? (body as Record<string, unknown>).prefs
            : null;
          if (prefs && typeof prefs === 'object' && (prefs as Record<string, unknown>).crashNotice === false) {
            return;
          }
        }
        if (!cancelled) setStatus(result);
        if (result.dumps?.[0]?.name) {
          const parsed = await bridge?.crashDumpSummary?.(result.dumps[0].name);
          if (!cancelled && parsed) setSummary(parsed);
        }
      } catch {
        // 查询失败=不打扰。
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (!status || dismissed) return null;
  const dismissKey = status.previousStartedAt || 'unclean';
  const dump = status.dumps?.[0];
  const summaryText = summary
    ? summary.ok
      ? `${summary.modules?.length || 0} 个模块${summary.system ? ` · ${summary.system.arch} ${summary.system.osVersion}` : ''}${summary.exception ? ` · 异常 ${summary.exception.code}` : ''}`
      : `摘要不可用（${summary.error || 'unknown'}）`
    : null;

  const handleDismiss = () => {
    writeDismissedKey(dismissKey);
    setDismissed(true);
  };

  const handleNeverShow = () => {
    writeDismissedKey(dismissKey);
    setDismissed(true);
    void fetch(`${getPlatformApiPrefix()}/user/prefs`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ crashNotice: false }),
    }).catch(() => {
      // 偏好落盘失败不阻塞本次关闭。
    });
  };

  return (
    <div
      role="status"
      data-testid="crash-notice"
      style={{
        position: 'fixed',
        top: 48,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 'var(--petri-z-toast)',
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        maxWidth: 'min(760px, calc(100vw - 32px))',
        padding: '8px 14px',
        border: '1px solid var(--petri-border-card)',
        borderRadius: 'var(--petri-radius-lg)',
        background: 'var(--petri-bg-elevated)',
        color: 'var(--petri-text-secondary)',
        fontSize: 'var(--petri-font-size-sm, 12px)',
        boxShadow: 'var(--petri-shadow-float)',
      }}
    >
      <span>
        上次退出未正常收尾{formatTime(status.previousStartedAt)} · 诊断日志仅存本机
        {dump ? ` · 转储：${dump.name}` : ''}
        {summaryText ? `（${summaryText}）` : ''}
      </span>
      {summary?.ok && (
        <button
          type="button"
          data-testid="crash-notice-details-toggle"
          onClick={() => setDetailsOpen((open) => !open)}
          style={{ background: 'transparent', border: 'none', color: 'var(--petri-text)', cursor: 'pointer', fontSize: 'var(--petri-font-size-sm, 12px)', fontWeight: 500 }}
        >
          {detailsOpen ? '收起详情' : '详情'}
        </button>
      )}
      {detailsOpen && summary?.ok && (
        <div data-testid="crash-notice-details" style={{ flexBasis: '100%', color: 'var(--petri-text-tertiary)', fontSize: 'var(--petri-font-size-xs, 11px)' }}>
          {summary.processId ? `进程 ${summary.processId} · ` : ''}
          {summary.exception ? `线程 ${summary.exception.threadId} 异常 ${summary.exception.code}${summary.exception.address ? ` @ ${summary.exception.address}` : ''} · ` : ''}
          模块：{(summary.modules || []).slice(0, 5).map((module) => module.name).join('、') || '未记录'}
        </div>
      )}
      {dump && (
        <button
          type="button"
          onClick={() => { void getBridge('diagnostic')?.crashOpenDumps?.(); }}
          style={{ background: 'transparent', border: 'none', color: 'var(--petri-text)', cursor: 'pointer', fontSize: 'var(--petri-font-size-sm, 12px)', fontWeight: 500 }}
        >
          打开崩溃目录
        </button>
      )}
      <button
        type="button"
        data-testid="crash-notice-never"
        onClick={handleNeverShow}
        style={{ background: 'transparent', border: 'none', color: 'var(--petri-text-tertiary)', cursor: 'pointer', fontSize: 'var(--petri-font-size-sm, 12px)' }}
      >
        不再提示
      </button>
      <button
        type="button"
        data-testid="crash-notice-dismiss"
        onClick={handleDismiss}
        style={{ background: 'transparent', border: 'none', color: 'var(--petri-text)', cursor: 'pointer', fontSize: 'var(--petri-font-size-sm, 12px)', fontWeight: 500 }}
      >
        知道了
      </button>
    </div>
  );
}
