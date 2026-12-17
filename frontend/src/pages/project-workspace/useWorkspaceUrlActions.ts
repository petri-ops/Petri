import { useCallback, useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { segmentToMode, modeToSegment, type WorkspaceMode } from '@/hooks/useWorkspaceRouting';

/**
 * HOST-REFACTOR-F2 — 工作区 URL/右栏动作簇（原 ProjectWorkspace 内联，纯搬运零行为变化）：
 * 旧 `?mode=` 深链归一化、模式切换、结果查询同步、打开右栏 tab、结果进右栏。
 */
export function useWorkspaceUrlActions({
  projectId,
  navigate,
  searchParams,
  workspaceMode,
  openSurface,
  setRightOpen,
  bindActiveJob,
  openResultRequestSequenceRef,
}: {
  projectId: string | undefined;
  navigate: NavigateFunction;
  searchParams: URLSearchParams;
  workspaceMode: WorkspaceMode;
  openSurface: (tab: string) => void;
  setRightOpen: Dispatch<SetStateAction<boolean>>;
  bindActiveJob: (jobId: string | null) => void;
  openResultRequestSequenceRef: MutableRefObject<number>;
}): {
  updateWorkspaceMode: (nextMode: WorkspaceMode, replace?: boolean) => void;
  syncResultQuery: (jobId: string | null) => void;
  openRightPanel: (tab: string) => void;
  openResultInRail: (jobId: string) => void;
} {
  // T85: legacy `?mode=` deep links (and the 5 direct navigations that still
  // build `?mode=`) are normalized to the URL sub-path form on arrival. Runs
  // whenever `?mode=` is present, so in-place navigations are covered too.
  useEffect(() => {
    const legacyMode = searchParams.get('mode');
    if (!legacyMode) return;
    const target = segmentToMode(legacyMode);
    const seg = modeToSegment(target);
    const base = seg ? `/project/${projectId}/${seg}` : `/project/${projectId}`;
    const next = new URLSearchParams(searchParams);
    next.delete('mode');
    const query = next.toString();
    void navigate(query ? `${base}?${query}` : base, { replace: true });
  }, [searchParams, projectId, navigate]);
  // T85: mode 进 URL 子路径（`/project/:id/<mode>`）；`?job=`/`?artifact=`/`?file=` 深链保留。
  // 旧 `?mode=` 仍由上面的归一化 effect 迁到子路径。
  // BLOCK-334 — 中央只剩 chat / scheduled 两态；`?job=&artifact=` 不再随中央模式增删，
  // 它们描述的是右栏结果（见 syncResultQuery），切模式只改路径段。
  const updateWorkspaceMode = useCallback((nextMode: WorkspaceMode, replace = true) => {
    const seg = modeToSegment(nextMode);
    const base = seg ? `/project/${projectId}/${seg}` : `/project/${projectId}`;
    // 读当前 URL（不是 useSearchParams 对象）：后者每轮新实例会让回调逐轮换引用（BLOCK-250 环）。
    const nextParams = new URLSearchParams(window.location.search);
    // mode now lives in the path segment, not the query string.
    nextParams.delete('mode');
    const query = nextParams.toString();
    void navigate(query ? `${base}?${query}` : base, { replace });
  }, [navigate, projectId]);
  // BLOCK-334 D1 — URL 上的 `?job=&artifact=` 跟右栏结果同步：打开/切换任务写入，
  // 清空删除；换任务时顺带清 artifact（旧产物名对新任务无意义）并推进打开序号，
  // 让仍在飞的旧打开请求作废（与原 updateWorkspaceMode 的 job 分支语义一致）。
  const syncResultQuery = useCallback((jobId: string | null) => {
    const nextParams = new URLSearchParams(window.location.search);
    if (nextParams.get('job') !== jobId) {
      openResultRequestSequenceRef.current += 1;
      nextParams.delete('artifact');
    }
    if (jobId) nextParams.set('job', jobId);
    else nextParams.delete('job');
    nextParams.delete('mode');
    const seg = modeToSegment(workspaceMode);
    const base = seg ? `/project/${projectId}/${seg}` : `/project/${projectId}`;
    const query = nextParams.toString();
    void navigate(query ? `${base}?${query}` : base, { replace: true });
  }, [navigate, openResultRequestSequenceRef, projectId, workspaceMode]);
  // openRightPanel: 打开右栏 tab。UI-341 加映二（用户裁决）——不再因 compact
  // 顺手收起左栏：侧栏只由用户主动点击改变。
  const openRightPanel = useCallback((tab: string) => {
    openSurface(tab);
    setRightOpen(true);
  }, [openSurface, setRightOpen]);
  const openResultInRail = useCallback((jobId: string) => {
    bindActiveJob(jobId);
    setRightOpen(true);
    openRightPanel('jobs');
    syncResultQuery(jobId);
  }, [bindActiveJob, openRightPanel, setRightOpen, syncResultQuery]);

  return { updateWorkspaceMode, syncResultQuery, openRightPanel, openResultInRail };
}
