/**
 * useRightFileTreeTabs.ts — 多 tab 常驻：脏标记/关闭确认链/快捷键/系统打开与下载。
 * 自 RightFileTree.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { getBridge } from '@/lib/desktopBridge';
import type { Project } from '@/lib/project-types';
import type { ActiveWorkspaceFile } from './types';
import type { FileTabMenuAction as FileTabMenuActionKind } from './WorkspaceFileTabStrip';

export function useRightFileTreeTabs({
  project,
  active,
  activeFile,
  activeFileRef,
  openFiles,
  dirtyPaths,
  setDirtyPaths,
  previewVersions,
  onCloseFiles,
  onActivateFile,
  onReopenFile,
  revealPathInTree,
  setOpsError,
  setOpenError,
  setOpening,
}: {
  project: Project;
  active: boolean;
  activeFile: ActiveWorkspaceFile | null;
  activeFileRef: MutableRefObject<ActiveWorkspaceFile | null>;
  openFiles: ActiveWorkspaceFile[];
  dirtyPaths: Record<string, boolean>;
  setDirtyPaths: Dispatch<SetStateAction<Record<string, boolean>>>;
  previewVersions: Record<string, number>;
  onCloseFiles: (paths: string[]) => void;
  onActivateFile: (file: ActiveWorkspaceFile) => void;
  onReopenFile: () => void;
  revealPathInTree: (path: string) => void;
  setOpsError: (message: string) => void;
  setOpenError: (message: string) => void;
  setOpening: (opening: boolean) => void;
}) {
  // UI-451 — 关闭涉及脏 tab 时的确认弹层（复用 fileTreeDialog 样式族）。
  const [closeConfirm, setCloseConfirm] = useState<{ paths: string[]; dirtyNames: string[] } | null>(null);

  const activePreviewUrl = useMemo(() => {
    if (!activeFile?.url) return '';
    const separator = activeFile.url.includes('?') ? '&' : '?';
    const version = previewVersions[activeFile.path] ?? 0;
    return `${activeFile.url}${separator}workspaceRevision=${version}`;
  }, [activeFile?.path, activeFile?.url, previewVersions]);

  const openWithSystemApp = useCallback(async () => {
    if (!activeFile || !project.workspacePath) return;
    const filesBridge = getBridge('files');
    if (!filesBridge?.openWorkspaceFile) {
      setOpenError('桌面文件打开能力不可用');
      return;
    }
    setOpening(true);
    setOpenError('');
    try {
      const result = await filesBridge.openWorkspaceFile(project.workspacePath, activeFile.path);
      if (!result.ok) setOpenError(result.error || '系统应用无法打开该文件');
    } catch (error) {
      setOpenError((error as Error).message || '系统应用无法打开该文件');
    } finally {
      setOpening(false);
    }
  }, [activeFile, project.workspacePath, setOpenError, setOpening]);

  // UI-400-2 — 导出/下载到本地：优先走主进程 IPC（保存对话框 + 流式写盘，
  // Electron 对 blob 下载会以 GUID.tmp 落盘且无文件名）；桥能力缺失时兜底
  // fetch→blob objectURL（浏览器等非 Electron 场景）。
  const downloadActiveFile = useCallback(async () => {
    if (!activeFile || !activePreviewUrl) return;
    const filesBridge = getBridge('files');
    if (filesBridge?.downloadFromUrl) {
      setOpsError('');
      try {
        const result = await filesBridge.downloadFromUrl(activePreviewUrl, activeFile.name);
        if (result && result.ok === false && !result.canceled) {
          setOpsError(`下载失败：${result.error || '未知错误'}`);
        }
        return;
      } catch { /* 桥异常落兜底 */ }
    }
    try {
      const resp = await fetch(activePreviewUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = activeFile.name;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (error) {
      setOpsError(`下载失败：${(error as Error).message || '未知错误'}`);
    }
  }, [activeFile, activePreviewUrl, setOpsError]);

  // ── UI-451 — 多 tab 常驻：脏标记上抛、关闭确认链与 tab 右键批量动作 ──
  const handleDirtyChange = useCallback((path: string, dirty: boolean) => {
    setDirtyPaths((prev) => (prev[path] === dirty ? prev : { ...prev, [path]: dirty }));
  }, [setDirtyPaths]);

  const clearDirtyPaths = useCallback((paths: string[]) => {
    setDirtyPaths((prev) => {
      const next = { ...prev };
      for (const path of paths) delete next[path];
      return next;
    });
  }, [setDirtyPaths]);

  // 关闭入口统一走这里：涉及脏 tab 先确认（列出文件名），干净 tab 直接关。
  const requestCloseFiles = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const dirtyList = paths.filter((path) => dirtyPaths[path]);
    if (dirtyList.length > 0) {
      setCloseConfirm({
        paths,
        dirtyNames: dirtyList.map((path) => openFiles.find((item) => item.path === path)?.name || path),
      });
      return;
    }
    clearDirtyPaths(paths);
    onCloseFiles(paths);
  }, [clearDirtyPaths, dirtyPaths, onCloseFiles, openFiles]);

  const handleTabMenuAction = useCallback((action: FileTabMenuActionKind, path: string) => {
    const index = openFiles.findIndex((item) => item.path === path);
    if (action === 'close') {
      requestCloseFiles([path]);
    } else if (action === 'closeOthers') {
      requestCloseFiles(openFiles.filter((item) => item.path !== path).map((item) => item.path));
    } else if (action === 'closeLeft') {
      requestCloseFiles(index > 0 ? openFiles.slice(0, index).map((item) => item.path) : []);
    } else if (action === 'closeRight') {
      requestCloseFiles(openFiles.slice(index + 1).map((item) => item.path));
    } else if (action === 'reveal') {
      revealPathInTree(path);
    } else if (action === 'reopen') {
      onReopenFile();
    } else {
      requestCloseFiles(openFiles.map((item) => item.path));
    }
  }, [openFiles, requestCloseFiles, revealPathInTree, onReopenFile]);

  const confirmCloseDirty = useCallback(() => {
    if (!closeConfirm) return;
    const { paths } = closeConfirm;
    setCloseConfirm(null);
    clearDirtyPaths(paths);
    onCloseFiles(paths);
  }, [clearDirtyPaths, closeConfirm, onCloseFiles]);

  // 关闭确认弹层 Esc（backdrop 外点在 JSX 上处理，模式同 FileTreeDialogHost）
  useEffect(() => {
    if (!closeConfirm) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCloseConfirm(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeConfirm]);

  // UI-451 加映 v2 (P2-2) — 文件 tab 键盘快捷键（右栏「文件」tab 激活时）：
  // Ctrl/Cmd+W 关当前 tab（复用脏确认链）；Ctrl+Tab / Ctrl+Shift+Tab 循环切换。
  // 终端让位：焦点在 xterm 内时跳过（readline Ctrl+W=删词，终端语义优先）。
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const focusEl = document.activeElement as HTMLElement | null;
      if (focusEl && typeof focusEl.closest === 'function' && focusEl.closest('.xterm')) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
          && event.key.toLowerCase() === 'w') {
        event.preventDefault();
        if (event.repeat) return;
        const current = activeFileRef.current;
        if (current) requestCloseFiles([current.path]);
        return;
      }
      // UI-451 加映 v3（Minor）— Ctrl/Cmd+Shift+T 重开最近关闭的 tab
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
          && event.key.toLowerCase() === 't') {
        event.preventDefault();
        if (event.repeat) return;
        onReopenFile();
        return;
      }
      if (event.ctrlKey && !event.metaKey && event.key === 'Tab') {
        if (openFiles.length < 2) return;
        event.preventDefault();
        const currentIndex = openFiles.findIndex((item) => item.path === activeFileRef.current?.path);
        const step = event.shiftKey ? -1 : 1;
        const next = openFiles[(currentIndex + step + openFiles.length) % openFiles.length];
        if (next) onActivateFile(next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, activeFileRef, openFiles, onActivateFile, requestCloseFiles, onReopenFile]);

  return {
    closeConfirm,
    setCloseConfirm,
    activePreviewUrl,
    openWithSystemApp,
    downloadActiveFile,
    handleDirtyChange,
    clearDirtyPaths,
    requestCloseFiles,
    handleTabMenuAction,
    confirmCloseDirty,
  };
}
