import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * HOST-REFACTOR-BF F — 工作区关闭守卫状态簇（从 project-workspace.tsx 抽出）。
 * 行为不变：脏位图单一真相（右栏 files tab 关门 / 软上限淘汰 / 整窗关闭共用）+
 * 文件面板关闭确认 + beforeunload 整窗脏守卫。所有 hook 必须在组件级早退之前调用。
 */
export function useWorkspaceCloseGuards({
  closeRightPanelTabRaw,
}: {
  closeRightPanelTabRaw: (tab: string) => void;
}) {
  const workspaceFileDirtyMapRef = React.useRef<Record<string, boolean>>({});
  const workspaceFileDirtyCount = useCallback(
    () => Object.values(workspaceFileDirtyMapRef.current).filter(Boolean).length,
    [],
  );
  // 弹层存「打开时的脏计数快照」（number|null）：渲染期不读 ref（react-hooks/refs）
  const [pendingFilesPanelClose, setPendingFilesPanelClose] = useState<number | null>(null);
  const handleWorkspaceFileDirtyMapChange = useCallback((dirtyMap: Record<string, boolean>) => {
    workspaceFileDirtyMapRef.current = dirtyMap;
  }, []);
  const closeRightPanelTab = useCallback((tab: string) => {
    if (tab === 'files') {
      const dirtyCount = workspaceFileDirtyCount();
      if (dirtyCount > 0) {
        setPendingFilesPanelClose(dirtyCount);
        return;
      }
    }
    closeRightPanelTabRaw(tab);
  }, [closeRightPanelTabRaw, workspaceFileDirtyCount]);
  useEffect(() => {
    if (pendingFilesPanelClose === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPendingFilesPanelClose(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingFilesPanelClose]);
  // UI-451 加映 v3 (P2-8) — 整窗关闭脏守卫：Electron 里 beforeunload preventDefault 可取消
  // 关闭（含 app.quit 链）；确认后置 bypass 旗标再关避免死循环。浏览器态触发原生确认条。
  const [pendingAppClose, setPendingAppClose] = useState(false);
  const appCloseBypassRef = useRef(false);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (appCloseBypassRef.current) return;
      if (workspaceFileDirtyCount() === 0) return;
      event.preventDefault();
      event.returnValue = '';
      setPendingAppClose(true);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [workspaceFileDirtyCount]);
  useEffect(() => {
    if (!pendingAppClose) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPendingAppClose(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingAppClose]);

  return {
    workspaceFileDirtyMapRef,
    workspaceFileDirtyCount,
    pendingFilesPanelClose,
    setPendingFilesPanelClose,
    handleWorkspaceFileDirtyMapChange,
    closeRightPanelTab,
    pendingAppClose,
    setPendingAppClose,
    appCloseBypassRef,
  };
}
