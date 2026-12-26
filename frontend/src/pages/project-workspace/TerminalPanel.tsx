// ============================================================
// TerminalPanel — UI-305 P1 从 project-workspace.tsx 尾部整簇平移（原 3019-3122 行），
// 零行为变化；主文件按既有惯例再导出保持 '@/pages/project-workspace' 导入路径兼容。
// ============================================================
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { getBridge } from '@/lib/desktopBridge';
import type { Project } from '@/lib/project-types';
import type { BackendStatus } from '@/lib/electron';
import styles from '../project-workspace.module.css';

export function TerminalPanel({
  project,
  backendStatus,
  active = true,
}: {
  /** BLOCK-72：全局 /backend 页无项目上下文——project 仅影响 workspacePath 展示与 openShell cwd */
  project?: Project;
  backendStatus: BackendStatus;
  /** UI-774：嵌入折叠容器时仅在展开态按需拉取一次快照，不再后台每 5 秒轮询日志尾。 */
  active?: boolean;
}): React.ReactElement {
  const [snapshot, setSnapshot] = useState<{
    ok: boolean;
    logDir?: string;
    dataDir?: string;
    processes?: Array<{
      id: string;
      label: string;
      command: string;
      status: 'running' | 'stopped';
      pid?: number | null;
      logPath?: string;
      output: string;
    }>;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getBridge('terminal')?.snapshot?.();
      setSnapshot(result || null);
    } catch {
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    Promise.resolve(getBridge('terminal')?.snapshot?.())
      .then((result) => { if (!cancelled) setSnapshot(result || null); })
      .catch(() => { if (!cancelled) setSnapshot(null); });
    return () => { cancelled = true; };
  }, [active]);

  const visibleProcesses = useMemo(() => snapshot?.processes || [], [snapshot]);

  return (
    <div className={styles.terminalPanel}>
      <div className={styles.terminalPanelHead}>
          <div className={styles.terminalPanelTitleWrap}>
            {/* UI-366 / UI-774 — 通用桌面宿主只展示本地服务状态；R/Python 就绪态不再硬编码到全局诊断头 */}
            <div className={styles.terminalPanelTitle}>本地服务</div>
          <div className={styles.terminalPanelMeta}>
            {project?.workspacePath
              ? `${project.workspacePath} · R ${backendStatus.rRuntime ? '已就绪' : '未安装'} · Python ${backendStatus.pyRuntime ? '已就绪' : '未安装'}`
              : '全局 · 按需读取本地服务状态与日志'}
          </div>
        </div>
        <div className={styles.terminalPanelActions}>
          <button type="button" className={styles.terminalPanelActionBtn} onClick={() => void refresh()}>
            刷新
          </button>
          <button
            type="button"
            className={styles.terminalPanelActionBtn}
            onClick={() => void getBridge('terminal')?.openLogDir?.()}
          >
            打开日志
          </button>
          {project && (
            <button
              type="button"
              className={styles.terminalPanelActionBtn}
              onClick={() => void getBridge('terminal')?.openShell?.(project.workspacePath)}
            >
              系统终端
            </button>
          )}
        </div>
      </div>

      {backendStatus.downReason && (
        <div className={styles.terminalPanelHint}>{backendStatus.downReason}</div>
      )}

      <div className={styles.terminalPanelList}>
        {loading && !snapshot && <div className={styles.panelEmpty}>读取本地服务状态…</div>}
        {visibleProcesses.map((proc) => (
          <details key={proc.id} className={styles.terminalProcessCard} open>
            <summary className={styles.terminalProcessSummary}>
              <span className={styles.terminalProcessName}>
                <span className={styles.terminalProcessDot} data-status={proc.status} />
                {proc.label}
              </span>
              <span className={styles.terminalProcessMeta}>
                {proc.status === 'running' ? '运行中' : '未运行'}
                {proc.pid ? ` · PID ${proc.pid}` : ''}
              </span>
            </summary>
            <div className={styles.terminalProcessCommand}>{proc.command}</div>
            <pre className={styles.terminalProcessOutput}>
              {loading && !snapshot ? '读取本地服务状态…' : proc.output || '暂无日志输出'}
            </pre>
          </details>
        ))}
        {!loading && snapshot && visibleProcesses.length === 0 && (
          <div className={styles.panelEmpty}>暂无服务状态</div>
        )}
      </div>
    </div>
  );
}
