import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout'; // W9-04
import styles from './MobileSync.module.css';

// 配对码后端 TTL 5 分钟；面板按固定 4 分钟自动续码，保持「打开即可扫」。
const PAIRING_AUTO_REFRESH_MS = 4 * 60 * 1000;

function formatRelativeTime(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(delta) || delta < 0) return '刚刚';
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function linkHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface MobileDevice {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  revoked: boolean;
}

interface MobileStatus {
  ok: boolean;
  enabled: boolean;
  port: number;
  restartHint: string;
  lanAddresses: string[];
  activeDevices: number;
  devices: MobileDevice[];
  pairingPending: number;
}

interface PairingInfo {
  token: string;
  expiresAt: number;
  urls: string[];
  primaryUrl: string;
}

interface TunnelStatus {
  configured: boolean;
  enabled: boolean;
  state: 'disabled' | 'connecting' | 'connected' | 'reconnecting';
  host: string;
  remotePort: number;
  localPort: number;
  publicUrl: string;
  lastError: string;
  /** 当前状态起始时刻（后端时钟，epoch ms；tunnel.js status() 已返回）。 */
  stateSinceTs: number;
  /** BLOCK-152 T — publicUrl 周期自探活结论（tunnel.js status()；旧后端缺省 → 按 unknown 处理）。 */
  probeState?: 'ok' | 'fail' | 'unknown';
  /** BLOCK-152 T — 最近一次探活取证时刻（后端时钟，epoch ms；无结论为 null）。 */
  probedAt?: number | null;
}

// BLOCK-149 A5（审视发现 #5）—— 隧道徽标诚实化：
// 后端 state=connected 是「转发已建立」的 10s 强启发（tunnel.js STABLE_CONNECTED_MS，
// ExitOnForwardFailure + 存活），不是端到端探活——反代未配好/半开 TCP 时手机实际打不开。
// 「公网可用」只在连接持续 ≥15min（对齐台账健康判据）后宣称；此前如实显示「尚未确认」。
const PUBLIC_READY_MS = 15 * 60 * 1000;
// 时钟偏差取舍（plan §6）：stateSinceTs 是后端时钟、判定用前端时钟。同机双进程偏差
// 趋近 0，但拿不准从紧——表观时长偏大 1min 裕量内仍不宣称（宁晚勿假，不宣称优于假宣称）。
const CLOCK_SKEW_MARGIN_MS = 60 * 1000;

/**
 * 是否可宣称「公网可用」（BLOCK-152 T：时长 + 端到端探活双判据，从紧）：
 * - probeState='fail'（公网门实测打不通：非 401/超时/网络错）→ 即使时长跨线也不宣称；
 * - probeState='ok' / 'unknown' / 旧后端缺省 → 维持 BLOCK-149 A5 的 stateSinceTs 时长判据
 *   （unknown = 后端尚无探活结论或未配 publicUrl，时长证据仍是可用下界）。
 */
function isTunnelPublicReady(tunnel: TunnelStatus): boolean {
  if (tunnel.state !== 'connected') return false;
  if (tunnel.probeState === 'fail') return false;
  return Number.isFinite(tunnel.stateSinceTs)
    && Date.now() - tunnel.stateSinceTs >= PUBLIC_READY_MS + CLOCK_SKEW_MARGIN_MS;
}

// BLOCK-87 — 中转服务器档案（配过的服务器存档，切换免重填）
interface TunnelProfile {
  name: string;
  host: string;
  publicUrl: string;
  remotePort: number;
}

// BLOCK-87 — 中转服务器档案（配过的服务器存档，切换免重填）
interface TunnelProfile {
  name: string;
  host: string;
  publicUrl: string;
  remotePort: number;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * UI-354 · 手机远程面板本体（设置区与顶栏弹层共用）。
 * 移动面本体是 mobile-gateway 独立实例（默认关闭）；本面板负责
 * 开关（重启生效，诚实提示）/ 配对二维码（服务端渲染 SVG）/ 设备吊销。
 */
export function MobileSyncPanel(): React.ReactElement {
  const [status, setStatus] = useState<MobileStatus | null>(null);
  const [pairing, setPairing] = useState<PairingInfo | null>(null);
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  const [profiles, setProfiles] = useState<TunnelProfile[]>([]);
  const [tunnelHost, setTunnelHost] = useState('');
  const [tunnelPublicUrl, setTunnelPublicUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const statusRef = useRef<MobileStatus | null>(null);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const refresh = useCallback(async () => {
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/status`, { timeoutMs: 15_000, headers: authHeaders() });
      const data = (await response.json()) as MobileStatus;
      if (data.ok) {
        setStatus(data);
        setError(null);
      }
    } catch {
      setError('无法读取手机远程状态');
    }
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/tunnel`, { timeoutMs: 15_000, headers: authHeaders() });
      const data = (await response.json()) as { ok?: unknown; tunnel: TunnelStatus | null; profiles?: TunnelProfile[] };
      if (data.ok) {
        setTunnel(data.tunnel);
        setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
        setTunnelHost((prev) => prev || (data.tunnel as TunnelStatus).host || '');
        setTunnelPublicUrl((prev) => prev || (data.tunnel as TunnelStatus).publicUrl || '');
      }
    } catch {
      /* 隧道状态读取失败不阻塞主面板 */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/status`, { timeoutMs: 15_000, headers: authHeaders() })
      .then((response) => response.json() as Promise<MobileStatus>)
      .then((data) => {
        if (!cancelled && data.ok) {
          setStatus(data);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError('无法读取手机远程状态');
      });
    void fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/tunnel`, { timeoutMs: 15_000, headers: authHeaders() })
      .then((response) => response.json() as Promise<{ ok?: unknown; tunnel: TunnelStatus | null; profiles?: TunnelProfile[] }>)
      .then((data) => {
        if (!cancelled && data.ok) {
          setTunnel(data.tunnel);
          setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
          setTunnelHost((prev) => prev || (data.tunnel as TunnelStatus).host || '');
          setTunnelPublicUrl((prev) => prev || (data.tunnel as TunnelStatus).publicUrl || '');
        }
      })
      .catch(() => { /* 隧道状态读取失败不阻塞主面板 */ });
    return () => { cancelled = true; };
  }, []);

  // 加映 4：面板打开且已启用 → 自动生成并常驻续码（不再要求手动点击）；
  // 卸载/停用即停。手动「重新生成」按钮保留为即时换码入口。
  useEffect(() => {
    if (!status?.enabled) return undefined;
    let cancelled = false;
    let timer: number | undefined;
    const generate = async () => {
      if (cancelled) return;
      try {
        const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/pairing/token`, { timeoutMs: 15_000,
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({}),
        });
        const data = (await response.json()) as PairingInfo & { ok?: unknown };
        if (!cancelled && data.ok) setPairing(data);
      } catch {
        /* 静默：下一轮续码或手动重试 */
      }
      if (!cancelled) timer = window.setTimeout(() => void generate(), PAIRING_AUTO_REFRESH_MS);
    };
    void generate();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [status?.enabled]);

  const toggleEnabled = useCallback(async () => {
    if (!status) return;
    setBusy(true);
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/config`, { timeoutMs: 15_000,
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ enabled: !status.enabled }),
      });
      const data = (await response.json()) as { ok?: unknown; config: { enabled: boolean; port: number } };
      if (data.ok) {
        setStatus((prev) => (prev ? { ...prev, enabled: data.config.enabled, port: data.config.port } : prev));
        setPairing(null);
      }
    } catch {
      setError('开关设置失败');
    } finally {
      setBusy(false);
    }
  }, [status]);

  const revokeDevice = useCallback(async (id: string) => {
    setBusy(true);
    try {
      await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/devices/${encodeURIComponent(id)}/revoke`, { timeoutMs: 15_000,
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      await refresh();
    } catch {
      setError('吊销失败');
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  // 加映 4：一键吊销全部活跃设备（逐个调用既有吊销端点，权限语义不变）。
  const revokeAllDevices = useCallback(async () => {
    const active = (statusRef.current?.devices ?? []).filter((device) => !device.revoked);
    if (active.length === 0) return;
    setBusy(true);
    try {
      for (const device of active) {
        await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/devices/${encodeURIComponent(device.id)}/revoke`, { timeoutMs: 15_000,
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({}),
        });
      }
      await refresh();
    } catch {
      setError('批量吊销失败');
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  // P3 — 反向隧道配置保存（enabled 切换 + host/publicUrl 编辑）。
  const saveTunnel = useCallback(async (patch: { enabled?: boolean; profileSave?: string }) => {
    setBusy(true);
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/mobile/tunnel/config`, { timeoutMs: 15_000,
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          ...patch,
          host: tunnelHost.trim(),
          publicUrl: tunnelPublicUrl.trim(),
        }),
      });
      const data = (await response.json()) as { ok?: unknown; message?: string; tunnel: TunnelStatus | null };
      if (data.ok) {
        setTunnel(data.tunnel);
        setTunnelHost((data.tunnel as TunnelStatus).host || '');
        setTunnelPublicUrl((data.tunnel as TunnelStatus).publicUrl || '');
        await refresh();
      } else {
        setError(data.message || '隧道配置保存失败');
      }
    } catch {
      setError('隧道配置保存失败');
    } finally {
      setBusy(false);
    }
  }, [tunnelHost, tunnelPublicUrl, refresh]);

  // 修订 4：复制配对链接（不再裸露展示长 token URL）。
  const copyLink = useCallback(async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.primaryUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('复制失败，请手动复制');
    }
  }, [pairing]);

  return (
    <div className={styles.msPanel} data-testid="mobile-sync-panel">
      <div className={styles.topRow}>
        <span className={styles.statusPill}>
          <span className={`${styles.statusDot} ${status?.enabled ? styles.statusDotOn : ''}`} />
          {status?.enabled ? '手机远程已开启' : '手机远程未开启'}
        </span>
        {status && (
          <button
            type="button"
            className="petri-btn petri-btn--ghost petri-btn--sm"
            disabled={busy}
            onClick={() => void toggleEnabled()}
          >
            {status.enabled ? '关闭' : '开启'}
          </button>
        )}
      </div>
      {!status && <p className="petri-field__hint">正在读取状态…</p>}
      {status && !status.enabled && (
        <p className="petri-field__hint">开启后需重启桌面端生效。内容只在你的局域网内传输，端口 {status.port}。</p>
      )}
      {error && <p className="petri-field__hint" role="alert">{error}</p>}

      {status?.enabled && (
        <>
          <div className={styles.qrCard}>
            <div className={styles.qrImageWrap}>
              {pairing ? (
                <img
                  data-testid="mobile-pairing-qr"
                  className={styles.qrImage}
                  src={`${getPlatformApiPrefix()}/mobile/pairing/qr.svg?token=${encodeURIComponent(pairing.token)}`}
                  alt="手机配对二维码"
                />
              ) : (
                <div className={styles.qrImage} aria-label="二维码生成中" />
              )}
            </div>
            <p className={styles.qrHint}>
              手机扫码直达工作区
              <br />
              已配对手机重扫直接进入，不会新增设备
              <br />
              此链接也可粘贴到另一台电脑的格物，将本机添加为它的协作节点
            </p>
            {pairing && (
              <div className={styles.linkRow}>
                <span className={styles.linkHost} title={pairing.primaryUrl}>{linkHost(pairing.primaryUrl)}</span>
                <button
                  type="button"
                  data-testid="mobile-copy-link"
                  className="petri-btn petri-btn--ghost petri-btn--sm"
                  onClick={() => { void copyLink(); }}
                >
                  {copied ? '已复制' : '复制链接'}
                </button>
              </div>
            )}
          </div>

          <div className={styles.sectionHead}>
            <span>活跃设备 {status.activeDevices}</span>
            {status.devices.some((device) => !device.revoked) && (
              <button
                type="button"
                data-testid="mobile-revoke-all"
                className="petri-btn petri-btn--danger-ghost petri-btn--sm"
                disabled={busy}
                onClick={() => { void revokeAllDevices(); }}
              >
                全部吊销
              </button>
            )}
          </div>

          {(() => {
            const activeDevices = status.devices.filter((device) => !device.revoked);
            if (activeDevices.length === 0) {
              return <p className={styles.emptyHint}>还没有设备连接 · 手机扫码后这里会显示</p>;
            }
            return (
              <ul className={styles.deviceList}>
                {activeDevices.map((device) => (
                  <li key={device.id} className={styles.deviceRow} data-testid="mobile-device-row">
                    <span className={styles.deviceName}>{device.name}</span>
                    <span className={styles.deviceMeta}>{formatRelativeTime(device.lastSeenAt)}</span>
                    <button
                      type="button"
                      className="petri-btn petri-btn--danger-ghost petri-btn--sm"
                      disabled={busy}
                      onClick={() => { void revokeDevice(device.id); }}
                    >
                      吊销
                    </button>
                  </li>
                ))}
              </ul>
            );
          })()}
        </>
      )}

      {tunnel && (() => {
        // BLOCK-149 A5 + BLOCK-152 T：连接持续 ≥15min（含 1min 时钟偏差裕量，从紧）
        // 且探活未见 fail，才宣称「公网可用」；probe fail（公网门实测打不通）降级
        // 「公网未确认」；stateSinceTs 缺失/非法（旧后端）同样从紧——绝不假宣称。
        const publicReady = isTunnelPublicReady(tunnel);
        return (
        <div className={styles.tunnelSection} data-testid="mobile-tunnel-section">
          <div className={styles.tunnelHead}>
            <h4 className={styles.tunnelTitle}>真远程</h4>
            <span
              data-testid="tunnel-state-badge"
              className={[
                styles.tunnelBadge,
                publicReady ? styles.tunnelBadgeOn : '',
                !publicReady && tunnel.state !== 'disabled' ? styles.tunnelBadgeWarn : '',
              ].join(' ')}
            >
              {publicReady ? '● 已连接 · 公网可用'
                : tunnel.state === 'connected'
                  ? (tunnel.probeState === 'fail' ? '● 连接建立中 · 公网未确认' : '● 连接建立中 · 尚未确认公网可用')
                  : tunnel.state === 'connecting' ? '连接中'
                    : tunnel.state === 'reconnecting' ? `重连中${tunnel.lastError ? ` · ${tunnel.lastError}` : ''}`
                      : '未启用'}
            </span>
          </div>
          <p className={styles.tunnelHint}>
            通过你自己的 SSH 服务器中转，不在同一 WiFi 也能用。桌面端只发出站连接。
          </p>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className={styles.tunnelInput}
              style={{ flex: 1 }}
              value={tunnelHost}
              onChange={(event) => setTunnelHost(event.target.value)}
              placeholder="SSH 主机别名（如 aliyun）"
            />
            {profiles.length > 0 && (
              <select
                className={styles.tunnelInput}
                style={{ width: 'auto', cursor: 'pointer' }}
                value=""
                onChange={(event) => {
                  const target = profiles.find((p) => p.name === event.target.value);
                  if (target) {
                    setTunnelHost(target.host);
                    setTunnelPublicUrl(target.publicUrl || '');
                  }
                }}
                data-testid="tunnel-profile-select"
              >
                <option value="">已存服务器…</option>
                {profiles.map((profile) => (
                  <option key={profile.name} value={profile.name}>{profile.name}</option>
                ))}
              </select>
            )}
          </div>
          <input
            type="text"
            className={styles.tunnelInput}
            value={tunnelPublicUrl}
            onChange={(event) => setTunnelPublicUrl(event.target.value)}
            placeholder="公网地址（反代配置好后填）"
          />
          <div className={styles.tunnelActions}>
            <button
              type="button"
              className="petri-btn petri-btn--primary petri-btn--sm"
              disabled={busy}
              onClick={() => { void saveTunnel({}); }}
            >
              保存配置
            </button>
            <button
              type="button"
              className="petri-btn petri-btn--ghost petri-btn--sm"
              disabled={busy || !tunnelHost.trim()}
              onClick={() => { void saveTunnel({ profileSave: tunnelHost.trim() }); }}
              data-testid="tunnel-profile-save"
            >
              存为档案
            </button>
            <button
              type="button"
              className="petri-btn petri-btn--ghost petri-btn--sm"
              disabled={busy}
              onClick={() => { void saveTunnel({ enabled: !tunnel.enabled }); }}
            >
              {tunnel.enabled ? '停用隧道' : '启用隧道'}
            </button>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
