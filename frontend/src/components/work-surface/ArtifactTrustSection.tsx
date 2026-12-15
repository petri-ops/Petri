import React, { useCallback, useEffect, useState } from 'react';
import { getApiPrefix } from '@/lib/env';
import { getToken } from '@/lib/authClient';
import styles from './WorkSurfacePanels.module.css';

interface ProvenanceStep {
  step: string;
  label: string;
  detail?: string;
}

interface ProvenanceItem {
  path: string | null;
  artifact?: { path?: string | null; verified?: boolean; sha256?: string | null; bytes?: number | null };
  sections?: {
    input?: { userRequest?: string; inputFiles?: string[] };
    commands?: Array<{ tool?: string | null; path?: string | null; command?: string | null }>;
    models?: Array<{ model?: string; provider?: string; calls?: number; estimatedCostCny?: number }>;
    approvals?: Array<{ decision?: string | null; event?: string }>;
    fileDiff?: { available?: boolean; added?: number; removed?: number; reason?: string };
    verification?: Array<{ type?: string }>;
  };
  reproduction?: { steps?: string[] };
  sourceChain?: ProvenanceStep[];
}

interface EvidenceBundleShape {
  bundleHash?: string;
  artifactCount?: number;
  artifacts?: unknown[];
  [key: string]: unknown;
}

function authHeaders(json = false): Record<string, string> {
  const token = getToken();
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * UPG-P1-05 — 产物来源链与证据包（GeneratedFilesSurface 内嵌，不新增独立入口）。
 * 数据源 = /api/ai/agent/provenance（task_events + ai_usage 只读聚合）；
 * 导出证据包后可在本地离线校验（POST /api/ai/evidence-bundle/verify 或 scripts/verify-evidence-bundle.mjs）。
 */
export function ArtifactTrustSection({ conversationId }: { conversationId: string | null }): React.ReactElement | null {
  const [items, setItems] = useState<ProvenanceItem[]>([]);
  const [bundle, setBundle] = useState<EvidenceBundleShape | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!conversationId || typeof fetch !== 'function') return undefined;
    let cancelled = false;
    const query = new URLSearchParams({ conversationId }).toString();
    void fetch(`${getApiPrefix()}/ai/agent/provenance?${query}`, { headers: authHeaders() })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { ok?: boolean; items?: ProvenanceItem[] };
      })
      .then((data) => {
        if (cancelled) return;
        setItems(Array.isArray(data?.items) ? data.items.filter((item) => item && item.path) : []);
      })
      .catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [conversationId]);

  const exportBundle = useCallback(async (path?: string) => {
    if (!conversationId) return;
    setBusy(true);
    setNotice('');
    try {
      const query = new URLSearchParams({ conversationId });
      if (path) query.set('path', path);
      const response = await fetch(`${getApiPrefix()}/ai/agent/evidence-bundle?${query.toString()}`, { headers: authHeaders() });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; bundle?: EvidenceBundleShape; error?: string };
      if (!response.ok || !data.ok || !data.bundle) throw new Error(data.error || `HTTP ${response.status}`);
      setBundle(data.bundle);
      const hash = String(data.bundle.bundleHash || '');
      setNotice(`已生成证据包（hash ${hash.slice(0, 12)}…，离线校验可验证完整性与产物 sha256）`);
      try {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
          const blob = new Blob([JSON.stringify(data.bundle, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `petri-evidence-${hash.slice(0, 12) || 'bundle'}.json`;
          anchor.click();
          URL.revokeObjectURL(url);
        }
      } catch { /* 下载环境不可用：已展示 hash，可通过校验接口/脚本继续 */ }
    } catch (error) {
      setNotice(`导出失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  }, [conversationId]);

  const verifyBundle = useCallback(async () => {
    if (!bundle) {
      setNotice('请先导出证据包，再做离线校验');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${getApiPrefix()}/ai/evidence-bundle/verify`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ bundle }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        verification?: { ok?: boolean; contentChecked?: number; issues?: Array<{ name?: string; detail?: string }> };
      };
      const verification = data.verification;
      if (!response.ok || !verification) throw new Error('校验接口不可用');
      if (verification.ok) {
        setNotice(`离线校验通过：bundleHash 与 ${verification.contentChecked ?? 0} 个产物内容 sha256 匹配，来源链完整`);
      } else {
        const issue = (verification.issues || []).map((item) => item.name).filter(Boolean).join('、');
        setNotice(`离线校验失败：${issue || '完整性不匹配'}`);
      }
    } catch (error) {
      setNotice(`离线校验失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  }, [bundle]);

  if (!conversationId || items.length === 0) return null;

  return (
    <div className={styles.panel} data-testid="artifact-trust-section">
      <div className={styles.panelHeader}>
        <strong>来源链与证据包</strong>
        <span className={styles.muted}>{items.length} 个产物</span>
      </div>
      {items.map((item, index) => (
        <article key={item.path || index} className={styles.row} data-testid={`provenance-item-${index}`}>
          <div className={styles.rowHeader}>
            <span className={styles.path} title={item.path || ''}>{item.path}</span>
            <span className={styles.badge} data-tone={item.artifact?.verified ? 'valid' : 'degraded'}>
              {item.artifact?.verified ? '已验证' : '未验证'}
            </span>
          </div>
          <div className={styles.meta}>
            {(item.sourceChain || []).slice(0, 8).map((step, stepIndex) => (
              <span key={`${step.step}-${stepIndex}`} className={styles.muted}>
                {step.label}{step.detail ? ` · ${step.detail}` : ''}
              </span>
            ))}
          </div>
          {item.sections?.fileDiff && !item.sections.fileDiff.available && (
            <p className={styles.muted}>
              diff 不可用：{item.sections.fileDiff.reason || '未记录'}
            </p>
          )}
          {Array.isArray(item.reproduction?.steps) && item.reproduction.steps.length > 0 && (
            <div className={styles.detail}>
              <span className={styles.muted}>复现步骤：</span>
              <pre className={styles.code}>{item.reproduction.steps.join('\n')}</pre>
            </div>
          )}
          <div className={styles.actions}>
            <button
              type="button"
              className="petri-btn petri-btn--ghost petri-btn--sm"
              disabled={busy}
              data-testid={`export-bundle-${index}`}
              onClick={() => void exportBundle(item.path || undefined)}
            >
              导出证据包
            </button>
            <button
              type="button"
              className="petri-btn petri-btn--ghost petri-btn--sm"
              disabled={busy}
              data-testid="verify-bundle"
              onClick={() => void verifyBundle()}
            >
              离线校验
            </button>
          </div>
        </article>
      ))}
      {notice && <p className={styles.muted} data-testid="artifact-trust-notice">{notice}</p>}
    </div>
  );
}
