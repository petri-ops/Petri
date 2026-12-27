import React, { useState } from 'react';
import { TraceSurface } from '@/components/work-surface/TraceSurface';
import { LlmTranscriptViewer } from '@/components/copilot/LlmTranscriptViewer';
import styles from './MergedSurfaceShell.module.css';

type AuditView = 'trace' | 'io';

/**
 * UI-838 — 合并「执行轨迹」与「模型 I/O」为单一「审计」工作面。
 * 按需挂载子视图（切换至模型 I/O 时卸载 TraceSurface，避免后台无效轨迹轮询）。
 */
export function AuditSurface({
  conversationId,
  active = true,
  initialView = 'trace',
}: {
  conversationId: string | null;
  active?: boolean;
  initialView?: AuditView;
}): React.ReactElement {
  const [view, setView] = useState<AuditView>(initialView);

  return (
    <div className={styles.shell} data-testid="audit-surface">
      <div className={styles.headerBar}>
        <div
          className={styles.segmented}
          role="tablist"
          aria-label="审计视图"
          data-testid="audit-surface-tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'trace'}
            className={`${styles.segmentTab} ${view === 'trace' ? styles.segmentTabActive : ''}`}
            data-testid="audit-tab-trace"
            onClick={() => setView('trace')}
          >
            执行轨迹
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'io'}
            className={`${styles.segmentTab} ${view === 'io' ? styles.segmentTabActive : ''}`}
            data-testid="audit-tab-io"
            onClick={() => setView('io')}
          >
            模型 I/O
          </button>
        </div>
      </div>
      <div className={styles.bodyFlush}>
        {view === 'trace' ? (
          <TraceSurface conversationId={conversationId} active={active} />
        ) : (
          <LlmTranscriptViewer conversationId={conversationId} />
        )}
      </div>
    </div>
  );
}
