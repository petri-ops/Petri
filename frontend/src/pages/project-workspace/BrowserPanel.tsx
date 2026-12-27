// ============================================================
// BrowserPanel — UI-305 P1 从 project-workspace.tsx 尾部整簇平移，UI-827 升级单行胶囊地址栏、
// 对称导航图标、复制/系统浏览器打开、细加载条与卡片式错误态。
// 主文件按既有惯例再导出保持 '@/pages/project-workspace' 导入路径兼容。
// ============================================================
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Icon } from '@/components/icons/Icon';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import { getBrowserViewportSize, isNavigableWebUrl, isPetriLocalBrowserUrl, normalizeBrowserUrl } from '@/lib/browser-url';
import { useInvalidationStream } from '@/hooks/useInvalidationStream';
import { ProjectionStreamBanner } from '@/components/_ProjectionStreamBanner';
import {
  performBrowserAction,
  postActionResult,
  type BrowserActionParams,
  type WebviewActionBridge,
} from '@/lib/browser-action-bridge';
import {
  fetchBrowserControlStatus,
  IDLE_BROWSER_CONTROL_STATE,
  pingBrowserTakeoverActivity,
  releaseBrowserTakeover,
  startBrowserTakeover,
  type BrowserControlState,
} from '@/lib/browser-control-client';
import { BrowserTakeoverBar } from './BrowserTakeoverBar';
import styles from './BrowserPanel.module.css';

interface WebviewEventLike {
  preventDefault?: () => void;
  title?: string;
  errorCode?: number | string;
  errorDescription?: string;
  url?: string;
  targetURL?: string;
}

interface WebviewLike extends HTMLElement {
  src: string;
  loadURL(url: string): void;
  getURL?(): string;
  getTitle?(): string;
  canGoBack?(): boolean;
  canGoForward?(): boolean;
  goBack(): void;
  goForward(): void;
  reload?(): void;
  executeJavaScript?(code: string): Promise<unknown>;
  capturePage?(): Promise<{ size?: { width?: number; height?: number } }>;
  addEventListener(type: string, listener: (event: WebviewEventLike) => void): void;
  removeEventListener(type: string, listener: (event: WebviewEventLike) => void): void;
}

function formatBrowserError(code: string): string {
  if (code === 'blocked_scheme_or_host') {
    return '仅支持打开 http/https 外部网页或本机报告';
  }
  return code;
}

export function BrowserPanel({
  initialUrl,
  onUrlChange,
  onNavigationStateChange,
  obscured = false,
}: {
  initialUrl: string;
  onUrlChange: (url: string) => void;
  onNavigationStateChange?: (state: { canGoBack: boolean; canGoForward: boolean }) => void;
  obscured?: boolean;
}): React.ReactElement {
  const startUrlRef = useRef(normalizeBrowserUrl(initialUrl));
  const copyTimerRef = useRef<number | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const webviewRef = useRef<WebviewLike | null>(null);
  const [currentUrl, setCurrentUrl] = useState(() => normalizeBrowserUrl(initialUrl));
  const [inputUrl, setInputUrl] = useState(() => normalizeBrowserUrl(initialUrl));
  const [frameUrl, setFrameUrl] = useState(() => {
    const normalized = normalizeBrowserUrl(initialUrl);
    return isPetriLocalBrowserUrl(normalized) ? normalized : '';
  });
  const [frameKey, setFrameKey] = useState(0);
  const [title, setTitle] = useState('浏览器');
  const [loading, setLoading] = useState(true);
  const [browserError, setBrowserError] = useState('');
  const [copied, setCopied] = useState(false);
  const [navState, setNavState] = useState({ canGoBack: false, canGoForward: false });
  const [control, setControl] = useState<BrowserControlState>(IDLE_BROWSER_CONTROL_STATE);
  const [remainingMs, setRemainingMs] = useState(0);
  const [controlBusy, setControlBusy] = useState(false);
  const [securityDismissed, setSecurityDismissed] = useState(false);
  const lastActivityPingRef = useRef(0);

  const applyControlState = useCallback((next: BrowserControlState | null) => {
    if (!next) return;
    setControl((prev) => {
      const prevSig = prev.lastSecurity?.injectionSignals.join(',') ?? '';
      const nextSig = next.lastSecurity?.injectionSignals.join(',') ?? '';
      if (next.lastSecurity?.injectionDetected && nextSig !== prevSig) {
        setSecurityDismissed(false);
      }
      return next;
    });
    setRemainingMs(next.active ? next.remainingMs : 0);
  }, []);

  useEffect(() => {
    let alive = true;
    void fetchBrowserControlStatus().then((snap) => {
      if (alive && snap) applyControlState(snap);
    });
    return () => { alive = false; };
  }, [applyControlState]);

  useEffect(() => {
    if (!control.active) return undefined;
    const timer = window.setInterval(() => {
      setRemainingMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [control.active]);

  const notifyHumanActivity = useCallback(() => {
    if (!control.active) return;
    const now = Date.now();
    if (now - lastActivityPingRef.current < 15_000) return;
    lastActivityPingRef.current = now;
    void pingBrowserTakeoverActivity().then((snap) => {
      if (snap) applyControlState(snap);
    });
  }, [applyControlState, control.active]);

  const handleToggleTakeover = useCallback(() => {
    if (controlBusy) return;
    setControlBusy(true);
    const req = control.active
      ? releaseBrowserTakeover({ outcome: 'completed' })
      : startBrowserTakeover({ reason: 'manual', url: currentUrl });
    void req
      .then((snap) => { if (snap) applyControlState(snap); })
      .finally(() => setControlBusy(false));
  }, [applyControlState, control.active, controlBusy, currentUrl]);

  const handleReleaseTakeover = useCallback(() => {
    if (controlBusy) return;
    setControlBusy(true);
    void releaseBrowserTakeover({ outcome: 'completed' })
      .then((snap) => { if (snap) applyControlState(snap); })
      .finally(() => setControlBusy(false));
  }, [applyControlState, controlBusy]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const reportNavState = useCallback((next: { canGoBack: boolean; canGoForward: boolean }) => {
    setNavState(next);
    onNavigationStateChange?.(next);
  }, [onNavigationStateChange]);

  const syncWebviewViewport = useCallback(() => {
    const host = hostRef.current;
    const webview = webviewRef.current;
    if (!host || !webview) return;
    const bounds = host.getBoundingClientRect();
    const viewport = getBrowserViewportSize(bounds.width, bounds.height);
    if (!viewport) return;
    webview.style.setProperty('width', `${viewport.width}px`, 'important');
    webview.style.setProperty('height', `${viewport.height}px`, 'important');
  }, []);

  useEffect(() => {
    if (!webviewRef.current) return;
    webviewRef.current.style.visibility = obscured ? 'hidden' : 'visible';
    webviewRef.current.style.pointerEvents = obscured ? 'none' : 'auto';
    if (!obscured) {
      requestAnimationFrame(() => requestAnimationFrame(syncWebviewViewport));
    }
  }, [obscured, syncWebviewViewport]);

  const navigate = useCallback(
    (value: string) => {
      const nextUrl = normalizeBrowserUrl(value);
      // L1-4（蓝图 L-53）：每次 loadURL 前强制 http(s)+非回环主机白名单（本地面走 iframe 通道）
      if (!isPetriLocalBrowserUrl(nextUrl) && !isNavigableWebUrl(nextUrl)) {
        setFrameUrl('');
        setBrowserError('blocked_scheme_or_host');
        setLoading(false);
        reportNavState({ canGoBack: false, canGoForward: false });
        return;
      }
      startUrlRef.current = nextUrl;
      setCurrentUrl(nextUrl);
      setInputUrl(nextUrl);
      onUrlChange(nextUrl);
      if (isPetriLocalBrowserUrl(nextUrl)) {
        setFrameUrl(nextUrl);
        setBrowserError('');
        setLoading(true);
        reportNavState({ canGoBack: false, canGoForward: false });
        return;
      }
      setFrameUrl('');
      setBrowserError('');
      setLoading(true);
      if (webviewRef.current) {
        try {
          webviewRef.current.loadURL(nextUrl);
        } catch {
          webviewRef.current.src = nextUrl;
        }
      }
    },
    [onUrlChange, reportNavState],
  );

  useEffect(() => {
    const nextUrl = normalizeBrowserUrl(initialUrl);
    if (nextUrl !== startUrlRef.current) navigate(nextUrl);
  }, [initialUrl, navigate]);

  useEffect(() => {
    if (frameUrl) return undefined;
    const host = hostRef.current;
    if (!host) return undefined;
    host.innerHTML = '';

    const webview = document.createElement('webview') as WebviewLike;
    webview.style.border = '0';
    webview.style.display = 'flex';
    webview.setAttribute('partition', 'persist:petri-browser');
    // SEC-HARDEN — 撤掉 allowpopups；主进程 src/main/security-hardening.js 另装 setWindowOpenHandler
    webview.src = startUrlRef.current;

    const syncState = () => {
      try {
        const current = typeof webview.getURL === 'function' ? webview.getURL() : webview.src;
        if (current) {
          startUrlRef.current = current;
          setCurrentUrl(current);
          setInputUrl(current);
          onUrlChange(current);
        }
        if (typeof webview.getTitle === 'function') {
          setTitle(webview.getTitle() || '浏览器');
        }
        reportNavState({
          canGoBack: Boolean(webview.canGoBack?.()),
          canGoForward: Boolean(webview.canGoForward?.()),
        });
      } catch {
        /* noop */
      }
    };

    const onStart = () => {
      setLoading(true);
      setBrowserError('');
      webview.style.visibility = obscured ? 'hidden' : 'visible';
    };
    const onStop = () => {
      setLoading(false);
      syncWebviewViewport();
      syncState();
    };
    const onTitle = (event: WebviewEventLike) => {
      setTitle(String(event?.title || '浏览器'));
    };
    const onFail = (event: WebviewEventLike) => {
      if (Number(event?.errorCode) === -3) return;
      setLoading(false);
      setBrowserError(String(event?.errorDescription || '网页加载失败'));
      webview.style.visibility = 'hidden';
      reportNavState({ canGoBack: false, canGoForward: false });
    };
    const onNewWindow = (event: WebviewEventLike) => {
      event.preventDefault?.();
      const next = String(event?.url || event?.targetURL || '').trim();
      if (next) navigate(next);
    };

    webview.addEventListener('did-start-loading', onStart);
    webview.addEventListener('did-stop-loading', onStop);
    webview.addEventListener('did-navigate', onStop);
    webview.addEventListener('did-navigate-in-page', onStop);
    webview.addEventListener('page-title-updated', onTitle);
    webview.addEventListener('did-fail-load', onFail);
    webview.addEventListener('new-window', onNewWindow);

    host.appendChild(webview);
    webviewRef.current = webview;
    const resizeObserver = new ResizeObserver(syncWebviewViewport);
    resizeObserver.observe(host);
    const initialResizeFrame = requestAnimationFrame(syncWebviewViewport);
    window.addEventListener('resize', syncWebviewViewport);
    setTitle('浏览器');
    setLoading(true);

    return () => {
      try {
        webview.removeEventListener('did-start-loading', onStart);
        webview.removeEventListener('did-stop-loading', onStop);
        webview.removeEventListener('did-navigate', onStop);
        webview.removeEventListener('did-navigate-in-page', onStop);
        webview.removeEventListener('page-title-updated', onTitle);
        webview.removeEventListener('did-fail-load', onFail);
        webview.removeEventListener('new-window', onNewWindow);
      } catch (e) { console.warn('[BrowserPanel] webview listener detach failed', e); }
      cancelAnimationFrame(initialResizeFrame);
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncWebviewViewport);
      host.innerHTML = '';
      webviewRef.current = null;
      reportNavState({ canGoBack: false, canGoForward: false });
    };
  }, [frameUrl, navigate, obscured, onUrlChange, reportNavState, startUrlRef, syncWebviewViewport]);

  const goBack = useCallback(() => {
    try {
      const wv = webviewRef.current;
      if (wv?.canGoBack?.()) wv.goBack();
    } catch (e) { console.warn('[BrowserPanel] goBack failed', e); }
  }, []);

  const goForward = useCallback(() => {
    try {
      const wv = webviewRef.current;
      if (wv?.canGoForward?.()) wv.goForward();
    } catch (e) { console.warn('[BrowserPanel] goForward failed', e); }
  }, []);

  const reload = useCallback(() => {
    if (frameUrl) {
      setLoading(true);
      setFrameKey((value) => value + 1);
      return;
    }
    if (browserError === 'blocked_scheme_or_host') {
      navigate(currentUrl);
      return;
    }
    try {
      webviewRef.current?.reload?.();
    } catch (e) { console.warn('[BrowserPanel] reload failed', e); }
  }, [browserError, currentUrl, frameUrl, navigate]);

  const handleCopyUrl = useCallback(() => {
    const target = currentUrl || inputUrl.trim();
    if (!target || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(target).then(() => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {
      /* clipboard may be unavailable */
    });
  }, [currentUrl, inputUrl]);

  const canOpenExternal = isNavigableWebUrl(currentUrl);
  const handleOpenExternal = useCallback(() => {
    if (!isNavigableWebUrl(currentUrl)) return;
    window.open(currentUrl, '_blank', 'noopener,noreferrer');
  }, [currentUrl]);

  useEffect(() => {
    const offBack = subscribePetriEvent(petriEvents.browserBack, () => goBack());
    const offForward = subscribePetriEvent(petriEvents.browserForward, () => goForward());
    return () => {
      offBack();
      offForward();
    };
  }, [goBack, goForward]);

  const performBridgeRef = useRef<WebviewActionBridge | null>(null);

  useEffect(() => {
    performBridgeRef.current = {
      async navigate(url) {
        const webview = webviewRef.current;
        if (!webview) throw new Error('webview_not_ready');
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            webview.removeEventListener('did-navigate', done);
            webview.removeEventListener('did-navigate-in-page', done);
            webview.removeEventListener('did-fail-load', onFail);
            resolve();
          };
          const onFail = (event: WebviewEventLike) => {
            if (Number(event?.errorCode) === -3) return;
            if (settled) return;
            settled = true;
            webview.removeEventListener('did-navigate', done);
            webview.removeEventListener('did-navigate-in-page', done);
            webview.removeEventListener('did-fail-load', onFail);
            reject(new Error(String(event?.errorDescription || 'navigation_failed')));
          };
          webview.addEventListener('did-navigate', done);
          webview.addEventListener('did-navigate-in-page', done);
          webview.addEventListener('did-fail-load', onFail);
          try {
            webview.loadURL(url);
          } catch {
            webview.src = url;
          }
          setTimeout(done, 12_000);
        });
      },
      async executeJavaScript(code) {
        const webview = webviewRef.current;
        if (!webview || typeof webview.executeJavaScript !== 'function') {
          throw new Error('webview_not_ready');
        }
        return webview.executeJavaScript(code);
      },
      async capturePage() {
        const webview = webviewRef.current;
        if (!webview || typeof webview.capturePage !== 'function') {
          throw new Error('webview_not_ready');
        }
        return webview.capturePage();
      },
    };
  }, []);

  const invalidationPhase = useInvalidationStream(true, (info) => {
    if (info.domain !== 'browser-connector') return;
    const payload = info.payload as {
      kind?: string;
      actionId?: string;
      params?: BrowserActionParams;
      control?: BrowserControlState;
    } | undefined;
    if (!payload) return;
    if (payload.kind === 'browser-control' && payload.control) {
      applyControlState(payload.control);
      return;
    }
    if (payload.kind !== 'browser-action' || !payload.actionId || !payload.params) return;
    const bridge = performBridgeRef.current;
    if (!bridge) {
      void postActionResult(payload.actionId, { ok: false, error: 'webview_not_ready' });
      return;
    }
    void performBrowserAction(payload.params, bridge)
      .then((outcome) => postActionResult(payload.actionId as string, outcome));
  })?.phase ?? 'connected';

  const submitUrl = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      navigate(inputUrl);
    },
    [inputUrl, navigate],
  );

  return (
    <div
      className={`${styles.panel}${obscured ? ` ${styles.panelObscured}` : ''}`}
      onPointerDownCapture={notifyHumanActivity}
      onKeyDownCapture={notifyHumanActivity}
    >
      <ProjectionStreamBanner phase={invalidationPhase} />
      <div className={styles.toolbar} data-testid="browser-toolbar">
        <div className={styles.navGroup}>
          <button
            type="button"
            className={styles.toolAction}
            onClick={goBack}
            disabled={!navState.canGoBack}
            title="后退"
            aria-label="后退"
          >
            <Icon name="arrow-left" size={14} />
          </button>
          <button
            type="button"
            className={styles.toolAction}
            onClick={goForward}
            disabled={!navState.canGoForward}
            title="前进"
            aria-label="前进"
          >
            <Icon name="arrow-right" size={14} />
          </button>
          <button
            type="button"
            className={styles.toolAction}
            onClick={reload}
            title="刷新"
            aria-label="刷新"
          >
            <Icon name="refresh" size={14} />
          </button>
        </div>

        <form className={styles.addressForm} onSubmit={submitUrl}>
          <span className={styles.addressLead} title={title} aria-hidden="true">
            <Icon name="globe" size={13} />
          </span>
          <input
            className={styles.addressInput}
            value={inputUrl}
            onChange={(event) => setInputUrl(event.target.value)}
            placeholder="输入网址或搜索词"
            title={title}
            spellCheck={false}
          />
          <button
            type="submit"
            className={styles.addressSubmit}
            title="前往网址"
            aria-label="打开"
          >
            <Icon name="arrow-right" size={13} />
          </button>
        </form>

        <div className={styles.actionGroup}>
          <button
            type="button"
            className={`${styles.toolAction}${control.active ? ` ${styles.toolActionTakeover}` : ''}`}
            data-testid="browser-takeover-toggle"
            onClick={handleToggleTakeover}
            disabled={controlBusy}
            aria-pressed={control.active}
            title={control.active ? '完成并交还控制权' : '接管浏览器控制权'}
            aria-label={control.active ? '完成并交还控制权' : '接管浏览器控制权'}
          >
            <Icon name="mouse-pointer" size={14} />
          </button>
          <button
            type="button"
            className={`${styles.toolAction}${copied ? ` ${styles.toolActionActive}` : ''}`}
            onClick={handleCopyUrl}
            title={copied ? '已复制链接' : '复制链接'}
            aria-label={copied ? '已复制链接' : '复制链接'}
          >
            <Icon name={copied ? 'check' : 'copy'} size={14} />
          </button>
          <button
            type="button"
            className={styles.toolAction}
            onClick={handleOpenExternal}
            disabled={!canOpenExternal}
            title="在系统浏览器打开"
            aria-label="在系统浏览器打开"
          >
            <Icon name="arrow-up-right" size={14} />
          </button>
        </div>

        <div
          className={`${styles.loadingBar}${loading ? ` ${styles.loadingBarActive}` : ''}`}
          data-testid="browser-loading-bar"
          data-loading={loading ? 'true' : 'false'}
          aria-hidden="true"
        >
          <div className={styles.loadingBarInner} />
        </div>
      </div>

      <BrowserTakeoverBar
        control={control}
        remainingMs={remainingMs}
        busy={controlBusy}
        securityDismissed={securityDismissed}
        onRelease={handleReleaseTakeover}
        onDismissSecurity={() => setSecurityDismissed(true)}
      />

      {frameUrl ? (
        <iframe
          key={frameKey}
          className={styles.frame}
          src={frameUrl}
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
          title="Petri HTML 报告"
          onLoad={() => {
            setLoading(false);
            setBrowserError('');
          }}
        />
      ) : (
        <div className={styles.host} ref={hostRef} />
      )}

      {browserError && (
        <div
          className={styles.errorOverlay}
          data-testid="browser-error"
          data-error-code={browserError}
          role="alert"
        >
          <div className={styles.errorCard}>
            <span className={styles.errorBadge} aria-hidden="true">
              <Icon name="globe" size={18} />
            </span>
            <strong className={styles.errorTitle}>无法打开网页</strong>
            <span className={styles.errorDetail}>{formatBrowserError(browserError)}</span>
            <div className={styles.errorActions}>
              <button className={styles.errorAction} type="button" onClick={reload}>
                <Icon name="refresh" size={13} />
                <span>重新加载</span>
              </button>
              {canOpenExternal && browserError !== 'blocked_scheme_or_host' && (
                <button className={styles.errorAction} type="button" onClick={handleOpenExternal}>
                  <Icon name="arrow-up-right" size={13} />
                  <span>在系统浏览器打开</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
