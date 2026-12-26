import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getBridge } from '@/lib/desktopBridge';
import styles from './LessonEvidencePanel.module.css';

type Lesson = {
  id: number;
  source_fingerprint: string;
  title: string;
  action?: string;
  scope: string;
  status: string;
  confidence: number;
  evidence?: string;
  occurrences_before: number;
  occurrences_after: number;
  created_at: string;
  last_seen_at: string;
};

type Payload = {
  ok: boolean;
  lessons?: Lesson[];
  incidentCount?: number;
  incidentTrend?: Array<{ day: string; count: number }>;
  reason?: 'db-not-found';
  error?: string;
};

function firstEvidenceSnippet(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    const first = typeof list[0] === 'string' ? list[0] : '';
    const idx = first.indexOf('|conv=');
    if (idx < 0) return first.slice(0, 96);
    const afterConv = first.indexOf('|', idx + 1);
    return (afterConv >= 0 ? first.slice(afterConv + 1) : first).trim().slice(0, 96);
  } catch {
    return '';
  }
}

/** 只读证据快照：本机 lessons/incidents 汇总，无写入、无外发、无观感代签徽标。 */
export function LessonEvidencePanel(): React.ReactElement | null {
  const [data, setData] = useState<Payload | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);

  const loadEvidence = useCallback((): Promise<void> | undefined => {
    const read = getBridge('data')?.lessonEvidence;
    if (!read || inFlightRef.current) return undefined;
    inFlightRef.current = true;
    return read().then(
      (result) => {
        if (mountedRef.current && result && typeof result === 'object') setData(result);
      },
      (err) => {
        if (mountedRef.current) setData({ ok: false, error: String(err) });
      }
    ).finally(() => {
      inFlightRef.current = false;
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadEvidence();
    const onFocus = () => { void loadEvidence(); };
    window.addEventListener('focus', onFocus);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [loadEvidence]);

  if (!getBridge('data')?.lessonEvidence) return null;

  const trend = data?.incidentTrend ?? [];
  const peak = Math.max(1, ...trend.map((p) => p.count));
  const lessons = data?.lessons ?? [];
  const needsHumanCount = lessons.filter((l) => l.status === 'needs_human').length;
  const incidentTotal = typeof data?.incidentCount === 'number'
    ? data.incidentCount
    : trend.reduce((sum, p) => sum + p.count, 0);

  return (
    <div className={styles.panel} data-testid="lesson-evidence-panel" role="note">
      <div className={styles.header}>
        <p className={styles.hint}>
          本机 lesson 证据快照 · 只读无外发
          {data?.ok && !data.reason && ` · ${incidentTotal} 条异常 / ${lessons.length} 条经验（${needsHumanCount} 待人工审）`}
        </p>
        <button
          type="button"
          className="petri-btn petri-btn--ghost petri-btn--sm"
          aria-label="刷新证据快照"
          disabled={refreshing}
          onClick={() => {
            const pending = loadEvidence();
            if (!pending) return;
            setRefreshing(true);
            void pending.finally(() => { if (mountedRef.current) setRefreshing(false); });
          }}
        >
          刷新
        </button>
      </div>

      {!data && <p className={styles.hint}>读取中…</p>}
      {data && !data.ok && <p className={styles.error}>读取失败：{data.error ?? '未知错误'}</p>}
      {data?.ok && data.reason === 'db-not-found' && (
        <p className={styles.hint}>本地数据库尚不存在，暂无证据曲线。</p>
      )}

      {trend.length > 0 && (
        <div className={styles.curve} data-testid="lesson-evidence-curve">
          {trend.map((p) => (
            <div
              key={p.day}
              className={styles.bar}
              title={`${p.day}: ${p.count}`}
              style={{ height: `${Math.max(6, Math.round((p.count / peak) * 100))}%` }}
            />
          ))}
        </div>
      )}

      {lessons.map((l) => {
        const snippet = firstEvidenceSnippet(l.evidence);
        return (
          <div key={l.id} className={styles.row}>
            <div className={styles.main}>
              <span className={styles.title} title={l.source_fingerprint}>{l.title}</span>
              {snippet && (
                <span className={styles.detail} title={snippet}>{snippet}</span>
              )}
            </div>
            <span className={styles.status} data-testid={`lesson-status-${l.id}`}>
              {l.status} · {l.occurrences_before}→{l.occurrences_after}
            </span>
          </div>
        );
      })}
      {data?.ok && lessons.length === 0 && trend.length === 0 && !data.reason && (
        <p className={styles.hint}>暂无 lesson / incident 记录。</p>
      )}
    </div>
  );
}
