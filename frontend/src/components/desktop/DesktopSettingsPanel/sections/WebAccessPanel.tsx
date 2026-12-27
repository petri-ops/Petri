import { useCallback, useEffect, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import styles from './SettingsQuickwins.module.css';

/**
 * WebAccessPanel — 联网检索与抓取的授权面（BLOCK-247 / Q2b）。
 *
 * 诚实边界（与后端 `web-search-config` / `web-fetch-policy` 同一口径）：
 *  · **默认关**：未开启时 `web_search` / `web_fetch` 直接拒绝（模型会拿到可读的
 *    拒绝原因，而不是空结果或假装搜过）。
 *  · **即时生效**：与「网络代理」不同，这里改完立刻生效（没有"需重启后端"话术）。
 *  · **只认自建检索实例**：SearXNG 不需要密钥；厂商搜索 API 暂不在本面（避免把
 *    凭据塞进普通配置文件）。
 *  · **抓取有硬边界**：拒绝本机/内网/保留地址、逐跳校验重定向、只收文本类内容、
 *    超时与字节上限都会如实标注在结果里（界面上也照抄这些约束，别写成"抓任意网页"）。
 */

interface WebAccessEffective {
  enabled: boolean;
  provider: string;
  searxngBaseUrl: string;
  maxResults: number;
  timeoutMs: number;
  fetchMaxBytes: number;
  allowedHosts: string;
  blockedHosts: string;
}

interface WebAccessSnapshot {
  effective: WebAccessEffective;
  stored: Partial<WebAccessEffective>;
  allowedHosts: string[];
  blockedHosts: string[];
  capabilities: { search: boolean; fetch: boolean };
  diagnostics: Array<{ code?: string; path?: string; message?: string }>;
}

interface TrustOverview {
  outbound?: {
    web?: Array<{ at?: string; tool?: string; source?: string; query?: string; ok?: boolean; status?: number; code?: string }>;
    webCount?: number;
    memoryCount?: number;
  };
  credentials?: { configuredProviders?: string[]; profilesConfigured?: number; profilesTotal?: number; backend?: string };
  permissions?: { total?: number; tiers?: { readAuto?: number; writeApproval?: number; destructiveConfirm?: number } };
  sandbox?: { workspaceBoundary?: string; networkBoundary?: string; credentialBoundary?: string };
}

const EMPTY: WebAccessEffective = {
  enabled: false,
  provider: 'none',
  searxngBaseUrl: '',
  maxResults: 5,
  timeoutMs: 10000,
  fetchMaxBytes: 1048576,
  allowedHosts: '',
  blockedHosts: '',
};

function authHeader(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function WebAccessPanel(): React.ReactElement {
  const [snapshot, setSnapshot] = useState<WebAccessSnapshot | null>(null);
  const [form, setForm] = useState<WebAccessEffective>({ ...EMPTY });
  const [notice, setNotice] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Array<{ path?: string; message?: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [trustOverview, setTrustOverview] = useState<TrustOverview | null>(null);

  const applySnapshot = useCallback((next: WebAccessSnapshot) => {
    setSnapshot(next);
    setForm({ ...EMPTY, ...next.effective });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`${getPlatformApiPrefix()}/web-access`, { headers: authHeader() });
        const data = (await response.json().catch(() => ({}))) as { status?: string; webAccess?: WebAccessSnapshot };
        if (!cancelled && response.ok && data.webAccess) applySnapshot(data.webAccess);
        else if (!cancelled) setNotice('加载失败');
      } catch {
        if (!cancelled) setNotice('加载失败');
      }
    })();
    void (async () => {
      try {
        const response = await fetch(`${getPlatformApiPrefix()}/ai/trust/overview`, { headers: authHeader() });
        const data = (await response.json().catch(() => ({}))) as TrustOverview & { ok?: boolean };
        if (!cancelled && response.ok && data.outbound) setTrustOverview(data);
      } catch { /* 信任概览读取失败不阻塞联网授权面 */ }
    })();
    return () => { cancelled = true; };
  }, [applySnapshot]);

  const save = useCallback(async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    setDiagnostics([]);
    try {
      const response = await fetch(`${getPlatformApiPrefix()}/web-access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeader() },
        body: JSON.stringify(form),
      });
      const data = (await response.json().catch(() => ({}))) as {
        status?: string; webAccess?: WebAccessSnapshot; diagnostics?: Array<{ path?: string; message?: string }>; error?: string;
      };
      if (response.ok && data.status === 'ok' && data.webAccess) {
        applySnapshot(data.webAccess);
        setNotice('已保存并即时生效。');
      } else {
        setDiagnostics(data.diagnostics || [{ message: data.error || `HTTP ${response.status}` }]);
      }
    } catch (error) {
      setDiagnostics([{ message: error instanceof Error ? error.message : String(error) }]);
    } finally {
      setBusy(false);
    }
  }, [form, applySnapshot]);

  // conv 分析裁决①（owner msg_1d935cbef8a7）：开关勾选即持久化——旧实现勾选只是内存态、
  // 需另点保存按钮，导致 owner 03:00 勾选后 03:06 仍 web_access_disabled。
  const toggleEnabled = useCallback(async (checked: boolean): Promise<void> => {
    setForm((prev) => ({ ...prev, enabled: checked }));
    setBusy(true);
    setNotice(null);
    setDiagnostics([]);
    try {
      const response = await fetch(`${getPlatformApiPrefix()}/web-access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeader() },
        body: JSON.stringify({ enabled: checked }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        status?: string; webAccess?: WebAccessSnapshot; diagnostics?: Array<{ path?: string; message?: string }>; error?: string;
      };
      if (response.ok && data.status === 'ok' && data.webAccess) {
        applySnapshot(data.webAccess);
        setNotice(checked ? '联网检索已开启并即时生效。' : '联网检索已关闭。');
      } else {
        setDiagnostics(data.diagnostics || [{ message: data.error || `HTTP ${response.status}` }]);
      }
    } catch (error) {
      setDiagnostics([{ message: error instanceof Error ? error.message : String(error) }]);
    } finally {
      setBusy(false);
    }
  }, [applySnapshot]);

  return (
    <div className={styles.panel} data-testid="web-access-panel">
      <div className="petri-settings-section__heading">
        <h4>联网检索与抓取</h4>
        <p>
          默认<strong>关闭</strong>。开启后 agent 才能使用 <code>web_search</code> / <code>web_fetch</code>；
          每次出网都会记录到审计（访问了哪个主机、拿到多少字节）。抓取拒绝本机与内网地址，
          重定向逐跳复检，只接受文本类内容。
        </p>
      </div>

      <div className={styles.field}>
        <div className="petri-toggle-row">
          <input
            id="web-access-enabled"
            data-testid="web-access-enabled"
            type="checkbox"
            className="petri-toggle"
            checked={form.enabled}
            onChange={(event) => void toggleEnabled(event.target.checked)}
          />
          <label htmlFor="web-access-enabled" className="petri-toggle-label">
            允许联网检索与抓取
          </label>
        </div>
        <span className={styles.hint}>
          当前：{snapshot?.capabilities.fetch ? '抓取可用' : '抓取不可用'} ·
          {' '}{snapshot?.capabilities.search ? '检索可用' : '检索不可用（未配置检索后端）'}
        </span>
      </div>

      <p className={styles.hint} data-testid="web-access-provider-pointer">
        当前仅管理出网授权与 SearXNG 实例地址（检索后端由服务端默认策略控制）。
      </p>

      <div className={styles.field}>
        <label htmlFor="web-access-base-url">SearXNG 实例地址</label>
        <input
          id="web-access-base-url"
          data-testid="web-access-base-url"
          value={form.searxngBaseUrl}
          placeholder="http://127.0.0.1:8080"
          onChange={(event) => setForm((prev) => ({ ...prev, searxngBaseUrl: event.target.value }))}
        />
        <span className={styles.hint}>实例需开启 JSON 输出（search.formats 含 json），否则检索会返回可读错误而不是空结果。</span>
      </div>

      <details className="petri-settings-advanced-details" data-testid="web-access-advanced-boundary">
        <summary>访问边界（高级）：条数、超时、字节与域名黑白名单</summary>
        <div className={styles.field}>
          <label htmlFor="web-access-max-results">检索条数上限（1–20）</label>
          <input
            id="web-access-max-results"
            data-testid="web-access-max-results"
            type="number"
            min={1}
            max={20}
            value={form.maxResults}
            onChange={(event) => setForm((prev) => ({ ...prev, maxResults: Number(event.target.value) }))}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="web-access-timeout">单次请求超时（毫秒，1000–30000）</label>
          <input
            id="web-access-timeout"
            data-testid="web-access-timeout"
            type="number"
            min={1000}
            max={30000}
            step={500}
            value={form.timeoutMs}
            onChange={(event) => setForm((prev) => ({ ...prev, timeoutMs: Number(event.target.value) }))}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="web-access-max-bytes">单页抓取字节上限（64KB–4MB）</label>
          <input
            id="web-access-max-bytes"
            data-testid="web-access-max-bytes"
            type="number"
            min={65536}
            max={4194304}
            step={65536}
            value={form.fetchMaxBytes}
            onChange={(event) => setForm((prev) => ({ ...prev, fetchMaxBytes: Number(event.target.value) }))}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="web-access-allowed">访问白名单（逗号分隔域名，留空=不限制）</label>
          <input
            id="web-access-allowed"
            data-testid="web-access-allowed"
            value={form.allowedHosts}
            placeholder="example.org,docs.example.org"
            onChange={(event) => setForm((prev) => ({ ...prev, allowedHosts: event.target.value }))}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="web-access-blocked">访问黑名单（优先于白名单）</label>
          <input
            id="web-access-blocked"
            data-testid="web-access-blocked"
            value={form.blockedHosts}
            placeholder="tracker.example.net"
            onChange={(event) => setForm((prev) => ({ ...prev, blockedHosts: event.target.value }))}
          />
        </div>
      </details>

      <div className={styles.actions}>
        <button type="button" className="petri-btn petri-btn--primary petri-btn--sm" disabled={busy} onClick={() => void save()}>
          {busy ? '保存中…' : '保存联网设置'}
        </button>
      </div>
      {notice && <p className={styles.hint} data-testid="web-access-notice">{notice}</p>}
      {diagnostics.length > 0 && (
        <div className={styles.diagnostics} data-testid="web-access-diagnostics">
          {diagnostics.map((row, index) => (
            <span key={`${row.path || 'diag'}-${index}`} className={styles.diagnosticRow}>
              {[row.path, row.message].filter(Boolean).join('：')}
            </span>
          ))}
        </div>
      )}
      {snapshot && snapshot.diagnostics.length > 0 && (
        <div className={styles.diagnostics} data-testid="web-access-config-diagnostics">
          {snapshot.diagnostics.map((row, index) => (
            <span key={`${row.path || 'cfg'}-${index}`} className={styles.diagnosticRow}>
              {[row.path, row.message].filter(Boolean).join('：')}
            </span>
          ))}
        </div>
      )}
      {trustOverview && (
        <details className="petri-settings-advanced-details" data-testid="trust-boundary-panel">
          <summary>
            出网记录、凭据与权限边界（{trustOverview.outbound?.webCount ?? 0} 条联网 · 本机只读）
          </summary>
          <div className={styles.field}>
            <span className={styles.hint} data-testid="trust-outbound-summary">
              出网记录：{trustOverview.outbound?.webCount ?? 0} 条联网访问 · {trustOverview.outbound?.memoryCount ?? 0} 条记忆/模型调用
              （只记元信息，不落正文）
            </span>
            {(trustOverview.outbound?.web || []).slice(0, 5).map((row, index) => (
              <span key={`out-${index}`} className={styles.hint} data-testid="trust-outbound-row">
                {String(row.at || '').slice(0, 19).replace('T', ' ')} · {row.tool || 'web'} · {row.source || row.query || '—'} · {row.ok ? 'ok' : (row.code || `status ${row.status ?? '—'}`)}
              </span>
            ))}
            <span className={styles.hint} data-testid="trust-credentials-summary">
              凭据：已配置 {trustOverview.credentials?.profilesConfigured ?? 0}/{trustOverview.credentials?.profilesTotal ?? 0} 个模型渠道
              （{(trustOverview.credentials?.configuredProviders || []).join('、') || '无'}）；仅展示配置状态，密钥不返回、不进入导出/证据包。
            </span>
            <span className={styles.hint} data-testid="trust-permissions-summary">
              权限分级：只读自动 {trustOverview.permissions?.tiers?.readAuto ?? 0} · 写入审批 {trustOverview.permissions?.tiers?.writeApproval ?? 0} · 破坏确认 {trustOverview.permissions?.tiers?.destructiveConfirm ?? 0} 个工具
            </span>
            {trustOverview.sandbox?.workspaceBoundary && (
              <span className={styles.hint} data-testid="trust-sandbox-summary">
                沙箱与边界：{trustOverview.sandbox.workspaceBoundary}；{trustOverview.sandbox.networkBoundary || ''}
              </span>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
