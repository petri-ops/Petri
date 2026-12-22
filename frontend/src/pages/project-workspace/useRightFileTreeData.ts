/**
 * useRightFileTreeData.ts — 文件树数据面：分页拉取 / 活动文件签名对账 / 轮询刷新 / 目录展开与定位。
 * 自 RightFileTree.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { getApiPrefix } from '@/lib/authClient';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import type { Project } from '@/lib/project-types';
import type { ActiveWorkspaceFile, FileEntry } from './types';

// BLOCK-96 F2 — 树游标分页：每目录限量拉取，截断目录尾部出现「加载更多」。
// 文件操作/签名对账仍走全量 fetchDir（唯一名预检与 mtime 签名不能吃截断）。
const TREE_DIR_PAGE_LIMIT = 200;

type DirPage = { entries: FileEntry[]; total: number; truncated: boolean };

export function useRightFileTreeData({
  project,
  active,
  activeFile,
  showHidden,
  activeFileRef,
  openFilesRef,
  dirtyPathsRef,
}: {
  project: Project;
  active: boolean;
  activeFile: ActiveWorkspaceFile | null;
  showHidden: boolean;
  activeFileRef: MutableRefObject<ActiveWorkspaceFile | null>;
  openFilesRef: MutableRefObject<ActiveWorkspaceFile[]>;
  dirtyPathsRef: MutableRefObject<Record<string, boolean>>;
}) {
  const [tree, setTree] = useState<FileEntry[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [treeOpen, setTreeOpen] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  // UI-451 — 预览刷新 token 按 path 计：手动刷新 / agent 写档（projectWorkspaceChanged
  // forcePreview）/ 本地轮询签名变化只 bump 活动 tab 的 token，其余 tab 不重载（草稿保留）。
  const [previewVersions, setPreviewVersions] = useState<Record<string, number>>({});
  const activeFileSignatureRef = useRef<string | null>(null);

  const fetchDir = useCallback(async (prefix: string) => {
    try {
      // BLOCK-73 — showHidden=1 时服务端跳过点文件过滤（ssh 项目 no-op，见服务端分支）
      const resp = await fetch(
        getApiPrefix() + `/workspaces/${encodeURIComponent(project.id)}/tree?prefix=${encodeURIComponent(prefix)}${showHidden ? '&showHidden=1' : ''}`
      );
      const data = (await resp.json()) as { ok?: unknown; entries?: FileEntry[]; total?: number; truncated?: boolean };
      if (data.ok) return data.entries ?? [];
    } catch { /* ignore */ }
    return [];
  }, [project.id, showHidden]);

  // BLOCK-96 F2 — 分页拉取（服务端 limit+truncated；不传 limit 的全量走 fetchDir）
  const fetchDirPage = useCallback(async (prefix: string, offset: number): Promise<DirPage> => {
    try {
      const resp = await fetch(
        getApiPrefix() + `/workspaces/${encodeURIComponent(project.id)}/tree?prefix=${encodeURIComponent(prefix)}${showHidden ? '&showHidden=1' : ''}&limit=${TREE_DIR_PAGE_LIMIT}&offset=${offset}`
      );
      const data = (await resp.json()) as { ok?: unknown; entries?: FileEntry[]; total?: number; truncated?: boolean };
      if (data.ok) {
        return { entries: data.entries || [], total: Number(data.total || 0), truncated: data.truncated === true };
      }
    } catch { /* ignore */ }
    return { entries: [], total: 0, truncated: false };
  }, [project.id, showHidden]);

  // 根目录分页续拉（子目录的加载更多在 FileTreeItem 内）
  const [rootMore, setRootMore] = useState<{ total: number; done: number } | null>(null);
  const [rootLoadingMore, setRootLoadingMore] = useState(false);

  const loadMoreRoot = useCallback(async () => {
    if (!rootMore || rootLoadingMore) return;
    setRootLoadingMore(true);
    try {
      const page = await fetchDirPage('', rootMore.done);
      setTree((prev) => [...prev, ...page.entries]);
      setRootMore(page.truncated ? { total: page.total, done: rootMore.done + page.entries.length } : null);
    } finally {
      setRootLoadingMore(false);
    }
  }, [rootMore, rootLoadingMore, fetchDirPage]);

  // C-47 方向 A（BLOCK-502，用户 2026-11-19 发令）——活动文件签名读取核（读 ref 保身份稳定，
  // UI-399 教训）；返回「签名是否变化」。轮询路径与全量刷新共用。
  const readActiveSignature = useCallback(async (): Promise<boolean> => {
    const currentFile = activeFileRef.current;
    if (!currentFile?.path) return false;
    const segments = currentFile.path.split('/').filter(Boolean);
    const fileName = segments.pop() || currentFile.name;
    const parent = segments.join('/');
    // 签名对账走全量（活动文件可能位于分页尾部之外，截断会造成假 missing）
    const entries = await fetchDir(parent);
    const current = entries.find((entry) => entry.type === 'file' && entry.name === fileName);
    const signature = current
      ? `${current.size ?? -1}:${current.modifiedAt ?? -1}`
      : 'missing';
    const previous = activeFileSignatureRef.current;
    activeFileSignatureRef.current = signature;
    return previous !== null && previous !== signature;
  }, [activeFileRef, fetchDir]);

  /** C-47 方向 A — 轮询路径：只做活动文件签名对账与活动 tab bump，不重建树、不动 rootMore。 */
  const reconcileActiveFile = useCallback(async () => {
    const changed = await readActiveSignature();
    if (changed) {
      const activePath = activeFileRef.current?.path;
      if (activePath) {
        setPreviewVersions((prev) => ({ ...prev, [activePath]: (prev[activePath] ?? 0) + 1 }));
      }
    }
  }, [activeFileRef, readActiveSignature]);

  const refreshFiles = useCallback(async (forcePreview = false) => {
    const rootPage = await fetchDirPage('', 0);
    setTree(rootPage.entries);
    setRootMore(rootPage.truncated ? { total: rootPage.total, done: rootPage.entries.length } : null);
    setLoading(false);
    setRefreshVersion((value) => value + 1);

    const signatureChanged = await readActiveSignature();
    if (forcePreview || signatureChanged) {
      // UI-451 加映 v2 (P2-1) — forcePreview（手动刷新/agent 写档）除活动 tab 外连带刷新
      // 全部**非脏**后台 tab（无草稿可丢，消除切回时的陈旧内容）；本地 2s 轮询的签名
      // 变化只验证活动文件 → 维持只 bump 活动 tab（语义不变）。
      const activePath = activeFileRef.current?.path;
      setPreviewVersions((prev) => {
        const next = { ...prev };
        const bump = (p: string) => { next[p] = (next[p] ?? 0) + 1; };
        if (activePath) bump(activePath);
        if (forcePreview) {
          for (const file of openFilesRef.current) {
            if (file.path === activePath || dirtyPathsRef.current[file.path]) continue;
            bump(file.path);
          }
        }
        return next;
      });
    }
  }, [activeFileRef, dirtyPathsRef, fetchDirPage, openFilesRef, readActiveSignature]);

  useEffect(() => {
    activeFileSignatureRef.current = null;
    if (activeFile?.path) {
      const segments = activeFile.path.split('/').filter(Boolean);
      segments.pop();
      setExpandedDirs((current) => {
        const next = new Set(current);
        segments.forEach((_segment, index) => {
          next.add(segments.slice(0, index + 1).join('/'));
        });
        return next;
      });
    }
  }, [activeFile?.path]);

  // UI-399 — 仅初始加载/切换项目时整树重拉并置 loading；refreshFiles 身份稳定后
  // 此 effect 不再因切换文件重跑（此前每次点开文件都闪屏+整树重拉，ssh 下体验差）。
  useEffect(() => {
    setLoading(true);
    void refreshFiles();
  }, [project.id, refreshFiles]);

  useEffect(() => {
    if (!active) return;
    void refreshFiles();
    // UI-327 加映 — SSH 远程项目不做 2s 轮询（每次都是网络往返，持续刷新造成不稳定感）；
    // 刷新触发：面板激活 / projectWorkspaceChanged（agent 写档等）/ 手动刷新按钮。
    // 切换文件不触发树刷新（UI-399：树没变，只有预览内容请求）。
    // 本地项目保持 2s 轮询原样（本地 fs 轮询零成本）。
    const isSsh = project.workspaceKind === 'ssh';
    let timer: number | undefined;
    if (!isSsh) {
      timer = window.setInterval(() => {
        // C-47 方向 A — 轮询只做签名对账（此前走 refreshFiles 全量重建+offset=0
        // 根拉取，每 2s 收回用户已续拉的页；BLOCK-477 三重证据复现归因）。
        if (!document.hidden) void reconcileActiveFile();
      }, 2000);
    }
    const unsubscribe = subscribePetriEvent(petriEvents.projectWorkspaceChanged, (detail) => {
      if (detail.projectId === project.id) {
        void refreshFiles(true);
      }
    });
    return () => {
      if (timer) window.clearInterval(timer);
      unsubscribe();
    };
  }, [active, project.id, project.workspaceKind, refreshFiles, reconcileActiveFile]);

  const toggleDir = useCallback((dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  }, []);

  // UI-451 加映 v2 (P2-5) — 在树中定位 tab：展开祖先目录 + 行滚入视野（懒加载迟到带重试）
  const revealPathInTree = useCallback((path: string) => {
    setTreeOpen(true);
    const segments = path.split('/').filter(Boolean);
    segments.pop();
    setExpandedDirs((current) => {
      const next = new Set(current);
      segments.forEach((_segment, index) => {
        next.add(segments.slice(0, index + 1).join('/'));
      });
      return next;
    });
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(path) : path;
    const attemptScroll = (attempt: number) => {
      window.setTimeout(() => {
        const row = document.querySelector(`[data-file-path="${escaped}"]`);
        if (row) row.scrollIntoView?.({ block: 'nearest' });
        else if (attempt < 8) attemptScroll(attempt + 1);
      }, 220);
    };
    attemptScroll(0);
  }, []);

  return {
    tree,
    setTree,
    expandedDirs,
    setExpandedDirs,
    loading,
    treeOpen,
    setTreeOpen,
    refreshVersion,
    previewVersions,
    setPreviewVersions,
    rootMore,
    rootLoadingMore,
    fetchDir,
    fetchDirPage,
    loadMoreRoot,
    refreshFiles,
    toggleDir,
    revealPathInTree,
  };
}
