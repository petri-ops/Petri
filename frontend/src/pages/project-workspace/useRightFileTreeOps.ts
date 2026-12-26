/**
 * useRightFileTreeOps.ts — 文件树操作面：右键菜单/对话框状态、拖拽落点、OS 拖入导入、tab 重命名同步。
 * 自 RightFileTree.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { getApiPrefix } from '@/lib/authClient';
import { getBridge } from '@/lib/desktopBridge';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import type { Project } from '@/lib/project-types';
import type { ActiveWorkspaceFile, FileEntry } from './types';
import type { FileTreeDialog, FileTreeMenuAction, FileTreeMenuTarget } from './FileTreeOpsOverlay';
import { fsCopy, fsImportFrom, fsMkdir, fsMove, joinPath, uniqueTargetName, type DraggedTreeItem } from './fileOps';
import { uploadFileToWorkspace } from '@/lib/workspaceFileUpload';
import { TREE_DRAG_MIME } from './FileTreeItem';

// BLOCK-90 — OS 拖入目录递归走树（ssh 分片上传用；本地项目走服务端 fs_cp 递归，不走这里）。
interface OsWalkItem { file: File; relPath: string; }

async function walkOsEntry(entry: FileSystemEntry, prefix: string): Promise<OsWalkItem[]> {
  if (entry.isFile) {
    return new Promise((resolve) => (entry as FileSystemFileEntry).file(
      (file) => resolve([{ file, relPath: `${prefix}${entry.name}` }]),
      () => resolve([]),
    ));
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const out: OsWalkItem[] = [];
  for (;;) {
    const batch: FileSystemEntry[] = await new Promise((resolve) => reader.readEntries(
      (items) => resolve(items),
      () => resolve([]),
    ));
    if (batch.length === 0) break;
    for (const child of batch) {
      for (const item of await walkOsEntry(child, `${prefix}${entry.name}/`)) out.push(item);
    }
  }
  return out;
}

export function useRightFileTreeOps({
  project,
  fetchDir,
  setPreviewVersions,
  setDirtyPaths,
  onRenameFile,
}: {
  project: Project;
  fetchDir: (prefix: string) => Promise<FileEntry[]>;
  setPreviewVersions: Dispatch<SetStateAction<Record<string, number>>>;
  setDirtyPaths: Dispatch<SetStateAction<Record<string, boolean>>>;
  onRenameFile: (oldPath: string, nextFile: ActiveWorkspaceFile) => void;
}) {
  // BLOCK-89 / UI-378 — 文件操作（右键菜单 + 拖拽）状态
  const [menuTarget, setMenuTarget] = useState<FileTreeMenuTarget | null>(null);
  const [dialog, setDialog] = useState<FileTreeDialog | null>(null);
  // UI-400-3 — 根目录落点：拖到树面板背景/文件行/非目录区 = 移动（Ctrl=复制）到根路径。
  // 此前只有目录行接受 drop（还需精准压在那一行上），没有「拖到根」的任何落点。
  const [rootDropActive, setRootDropActive] = useState(false);
  const rootDragDepthRef = useRef(0);
  const [opsError, setOpsError] = useState('');

  // ── BLOCK-89 / UI-378 文件操作（本地/ssh 双后端同构，前端零感知 workspaceKind）──
  const notifyTreeChanged = useCallback(() => {
    dispatchPetriEvent(petriEvents.projectWorkspaceChanged, { projectId: project.id, source: 'manual' });
  }, [project.id]);

  const closeOverlays = useCallback(() => {
    setMenuTarget(null);
    setDialog(null);
  }, []);

  const runTreeOp = useCallback(async (fn: () => Promise<unknown>) => {
    setOpsError('');
    try {
      await fn();
      notifyTreeChanged();
      return true;
    } catch (error) {
      setOpsError((error as Error).message || '文件操作失败');
      return false;
    }
  }, [notifyTreeChanged]);

  const handleRowContextMenu = useCallback((event: React.MouseEvent, entry: FileEntry, fullPath: string) => {
    setOpsError('');
    setMenuTarget({ x: event.clientX, y: event.clientY, entry, fullPath });
  }, []);

  const handleMenuAction = useCallback((action: FileTreeMenuAction) => {
    if (!menuTarget) return;
    const { entry, fullPath } = menuTarget;
    setMenuTarget(null);
    if (action === 'mkdir') {
      setDialog({ kind: 'mkdir', parent: entry?.type === 'dir' ? fullPath : '' });
      return;
    }
    if (!entry) return;
    if (action === 'rename') setDialog({ kind: 'rename', path: fullPath, name: entry.name });
    else if (action === 'move') setDialog({ kind: 'target', action: 'move', path: fullPath, name: entry.name });
    else if (action === 'copy') setDialog({ kind: 'target', action: 'copy', path: fullPath, name: entry.name });
    else if (action === 'delete') {
      setDialog({
        kind: 'delete',
        targets: [{ path: fullPath, name: entry.name, isDir: entry.type === 'dir' }],
      });
    }
  }, [menuTarget]);

  // ── UI-451 加映 v2 (P1-1) — rename/move 后的 tab 同步 ──
  const buildActiveFile = useCallback((path: string): ActiveWorkspaceFile => ({
    path,
    name: path.split('/').pop() || path,
    url: getApiPrefix() + `/workspaces/${encodeURIComponent(project.id)}/file?path=${encodeURIComponent(path)}`,
    workspaceDir: project.workspacePath,
    workspaceKind: project.workspaceKind,
  }), [project.id, project.workspacePath, project.workspaceKind]);

  // 旧 path 的脏点/刷新 token 一并清除（实例按 tabId 存活，内容按新 path 重载）
  const handleTabFileRenamed = useCallback((oldPath: string, nextPath: string) => {
    setPreviewVersions((prev) => {
      const next = { ...prev };
      delete next[oldPath];
      return next;
    });
    setDirtyPaths((prev) => {
      const next = { ...prev };
      delete next[oldPath];
      return next;
    });
    onRenameFile(oldPath, buildActiveFile(nextPath));
  }, [buildActiveFile, onRenameFile, setDirtyPaths, setPreviewVersions]);

  // 拖拽落点：目标目录预检唯一名（冲突自动 -2 后缀）后走 move/copy；
  // 移动成功后重定向已打开 tab（复制不影响原 tab）（UI-451 加映 v2 P1-1）
  const handleDropToDir = useCallback(async (item: DraggedTreeItem, targetDir: string, copy: boolean) => {
    setOpsError('');
    const entries = await fetchDir(targetDir);
    const toPath = joinPath(targetDir, uniqueTargetName(entries, item.name));
    const op = copy ? fsCopy : fsMove;
    const ok = await runTreeOp(() => op(project.id, item.path, toPath));
    if (ok && !copy) handleTabFileRenamed(item.path, toPath);
  }, [fetchDir, project.id, runTreeOp, handleTabFileRenamed]);

  // UI-400-3 — 根目录落点（树面板容器级）：目录行自身接受 drop 并 stopPropagation，
  // 冒泡到这里的只有背景空区/文件行/非目录行 → 语义=移动（Ctrl=复制）到根路径。
  const handleRootDragEnter = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(TREE_DRAG_MIME)) return;
    rootDragDepthRef.current += 1;
    setRootDropActive(true);
  }, []);
  const handleRootDragOver = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(TREE_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = event.ctrlKey ? 'copy' : 'move';
  }, []);
  const handleRootDragLeave = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(TREE_DRAG_MIME)) return;
    rootDragDepthRef.current = Math.max(0, rootDragDepthRef.current - 1);
    if (rootDragDepthRef.current === 0) setRootDropActive(false);
  }, []);
  const handleRootDrop = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(TREE_DRAG_MIME)) return;
    event.preventDefault();
    rootDragDepthRef.current = 0;
    setRootDropActive(false);
    const raw = event.dataTransfer.getData(TREE_DRAG_MIME);
    if (!raw) return;
    try {
      const item = JSON.parse(raw) as { path: string; name: string; type: 'file' | 'dir' };
      if (!item.path || !item.path.includes('/')) return; // 已在根目录
      void handleDropToDir(item, '', event.ctrlKey);
    } catch { /* 载荷损坏：忽略 */ }
  }, [handleDropToDir]);

  // ── BLOCK-90 — OS 拖入导入 ──────────────────────────────────────────
  // 工作区窗口级 drop 接管（home 页 BLOCK-53 的姊妹面：/ =拖目录建项目，/project =导入文件）。
  // 落点：文件树目录行（data-tree-dir）=该目录，其余=根目录；重名 uniqueTargetName 自动 -2。
  // 本地项目：pathForFile（webUtils）取绝对路径 → fs/import-from 服务端拷贝（文件/目录递归）。
  // ssh 项目：源在桌面机、工作区在远端 → renderer 64KB 分片读 + fs/upload 串行追加；
  // 目录经 webkitGetAsEntry 递归走树逐个 mkdir+upload。
  const pathForOf = useCallback((file: File): string | null => {
    const pathFor = getBridge('files')?.pathForFile;
    if (typeof pathFor === 'function') {
      try { const p = pathFor(file); if (p) return p; } catch { /* fall through */ }
    }
    return (file as File & { path?: string }).path || null;
  }, []);

  const uploadOsFile = useCallback(async (file: File, toPath: string) => {
    await uploadFileToWorkspace(project.id, toPath, file);
  }, [project.id]);

  const importFromOsDrop = useCallback(async (
    items: Array<{ file: File; entry: FileSystemEntry | null; sourcePath?: string | null }>,
    targetDir: string,
  ) => {
    for (const { file, entry, sourcePath } of items) {
      try {
        const dirEntries = await fetchDir(targetDir);
        const base = uniqueTargetName(dirEntries, entry?.isDirectory ? entry.name : file.name);
        const root = joinPath(targetDir, base);
        if (project.workspaceKind === 'ssh') {
          if (entry && entry.isDirectory) {
            await fsMkdir(project.id, root);
            for (const item of await walkOsEntry(entry, '')) {
              await uploadOsFile(item.file, `${root}/${item.relPath}`.replace(/\/{2,}/g, '/'));
            }
          } else {
            await uploadOsFile(file, root);
          }
        } else {
          // 测试缝：DataTransfer 显式携带源路径时优先（CDP 自动化用；真实拖入走
          // webUtils。该值与直调 fs/import-from REST 等权，无新增特权面）。
          const abs = sourcePath
            || (typeof pathForOf === 'function' ? pathForOf(file) : null)
            || (file as File & { path?: string }).path
            || null;
          if (!abs) throw new Error('无法解析拖入项的磁盘路径');
          await fsImportFrom(project.id, abs, root);
        }
      } catch (error) {
        setOpsError(`${file.name}: ${(error as Error).message || '导入失败'}`);
      }
    }
    notifyTreeChanged();
  }, [fetchDir, notifyTreeChanged, pathForOf, project.id, project.workspaceKind, uploadOsFile]);

  useEffect(() => {
    const hasExternalFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes('Files');
    const prevent = (event: DragEvent) => {
      if (!hasExternalFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (event: DragEvent) => {
      if (!hasExternalFiles(event)) return;
      event.preventDefault();
      // Chromium 默认行为是导航到拖入文件路径；上面 preventDefault 已接管。
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const dirRow = hit && (hit).closest('[data-tree-dir]');
      const targetDir = (dirRow && dirRow.getAttribute('data-tree-dir')) || '';
      const droppedFiles = Array.from(event.dataTransfer?.files || []);
      const droppedEntries = Array.from(event.dataTransfer?.items || []).map((item) => {
        const anyItem = item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null };
        return typeof anyItem.webkitGetAsEntry === 'function' ? anyItem.webkitGetAsEntry() : null;
      });
      const seamPath = event.dataTransfer?.getData('application/x-petri-source-path') || null;
      const paired = droppedFiles.map((file, index) => ({
        file,
        entry: droppedEntries[index] ?? null,
        sourcePath: seamPath && droppedFiles.length === 1 ? seamPath : null,
      }));
      if (paired.length > 0) void importFromOsDrop(paired, targetDir);
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', onDrop);
    };
  }, [importFromOsDrop]);

  return {
    opsError,
    setOpsError,
    menuTarget,
    setMenuTarget,
    dialog,
    setDialog,
    rootDropActive,
    notifyTreeChanged,
    closeOverlays,
    handleRowContextMenu,
    handleMenuAction,
    handleTabFileRenamed,
    handleDropToDir,
    handleRootDragEnter,
    handleRootDragOver,
    handleRootDragLeave,
    handleRootDrop,
  };
}
