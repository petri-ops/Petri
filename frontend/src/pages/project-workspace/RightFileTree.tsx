// ============================================================
// RightFileTree — UI-305 P1 从 project-workspace.tsx 尾部整簇平移（原 2119-2412 行），
// 零行为变化；主文件按既有惯例再导出保持 '@/pages/project-workspace' 导入路径兼容。
// LARGE-FILE-OPT W2C：数据/操作/tab 三面下沉 useRightFileTree* hooks，顶栏与关闭确认弹层抽子组件。
// ============================================================
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Icon } from '@/components/icons/Icon';
import { getApiPrefix } from '@/lib/authClient';
import { getBridge } from '@/lib/desktopBridge';
import { trackResizeGlow } from '@/lib/resize-glow';
import styles from '../project-workspace.module.css';
import type { ActiveWorkspaceFile } from './types';
import { FileTreeList } from './FileTreeList';
import { WorkspaceFilePreview } from './WorkspaceFilePreview';
import { FileTreeContextMenu, FileTreeDialogHost, type FileTreeOpResult } from './FileTreeOpsOverlay';
import { WorkspaceFileTabStrip } from './WorkspaceFileTabStrip';
import { fileTabPanelId } from './workspaceFileTabOps';
import type { Project } from '@/lib/project-types';
import { useRightFileTreeData } from './useRightFileTreeData';
import { useRightFileTreeOps } from './useRightFileTreeOps';
import { useRightFileTreeTabs } from './useRightFileTreeTabs';
import { RightFileTreeToolbar, type RightFileScope } from './RightFileTreeToolbar';
import { RightFileTreeCloseDialog } from './RightFileTreeCloseDialog';
import { GeneratedFilesSurface } from '@/components/work-surface/GeneratedFilesSurface';

export function RightFileTree({
  project,
  active,
  conversationId = null,
  openFiles,
  activeFile,
  onOpenFile,
  onAskAgent,
  onActivateFile,
  onCloseFiles,
  onReorderFiles,
  onRenameFile,
  onReopenFile,
  onDirtyMapChange,
  canReopen,
}: {
  project: Project;
  active: boolean;
  conversationId?: string | null;
  openFiles: ActiveWorkspaceFile[];
  activeFile: ActiveWorkspaceFile | null;
  onOpenFile: (file: ActiveWorkspaceFile) => void;
  onAskAgent?: (prompt: string) => void;
  onActivateFile: (file: ActiveWorkspaceFile) => void;
  onCloseFiles: (paths: string[]) => void;
  onReorderFiles: (fromPath: string, toIndex: number) => void;
  /** UI-451 加映 v2 (P1-1) — rename/move 成功后重定向 tab（宿主=hook 的 handleRenameWorkspaceFile） */
  onRenameFile: (oldPath: string, nextFile: ActiveWorkspaceFile) => void;
  /** UI-451 加映 v3（Minor）— 重开最近关闭的 tab（Ctrl+Shift+T / 菜单项共用） */
  onReopenFile: () => void;
  /** UI-451 加映 v3（P2-7）— 脏位图上抛（v2 的计数版升级）：宿主守卫/淘汰环共用同一真相 */
  onDirtyMapChange?: (dirtyMap: Record<string, boolean>) => void;
  /** UI-451 加映 v3（Minor）— 存在可重开的关闭历史（hook 派生，右键菜单项可见性） */
  canReopen?: boolean;
}): React.ReactElement {
  // BLOCK-73 / UI-322 — 「显示隐藏文件」开关（方案 A）：默认关维持现状体感；偏好持久化。
  const [showHidden, setShowHidden] = useState<boolean>(() => {
    try { return window.localStorage.getItem('petri.fileTree.showHidden') === '1'; } catch { return false; }
  });
  // UI-451 — 各 tab 未保存草稿标记（WorkspaceFilePreview.onDirtyChange 上报）：
  // 驱动 tab 圆点 + 关闭确认；单 state 源仍是组件内 text !== textSaved。
  const [dirtyPaths, setDirtyPaths] = useState<Record<string, boolean>>({});
  const [openError, setOpenError] = useState('');
  const [showInFolderNotice, setShowInFolderNotice] = useState('');
  const [opening, setOpening] = useState(false);
  const [treeWidth, setTreeWidth] = useState(220);
  // 右栏减负第一批：合并「生成文件」到「文件」面板顶部筛选（全部 / 本次生成）。
  const [fileScope, setFileScope] = useState<RightFileScope>('all');
  // UI-399 — 最新活动文件引用：refreshFiles 读 ref 而非闭包捕获，身份保持稳定。
  // 此前 refreshFiles 依赖 activeFile?.path，切换文件 → 身份变 → 初始加载 effect
  // 重跑（setLoading(true) 闪屏 + 整树重拉 + refreshVersion++ 令所有已展开目录
  // 重新 loadDir）——ssh 项目下每次点开文件都是 N 个目录的网络往返刷新。
  const activeFileRef = useRef<ActiveWorkspaceFile | null>(activeFile);
  useEffect(() => { activeFileRef.current = activeFile; }, [activeFile]);

  // UI-451 加映 v2 — refreshFiles 身份必须稳定（UI-399 教训），openFiles/dirtyPaths 经
  // ref 镜像读取（渲染期写 ref 违反 react-hooks/refs，同步走 effect）。
  const openFilesRef = useRef(openFiles);
  useEffect(() => { openFilesRef.current = openFiles; }, [openFiles]);
  const dirtyPathsRef = useRef(dirtyPaths);
  useEffect(() => { dirtyPathsRef.current = dirtyPaths; }, [dirtyPaths]);

  // UI-451 加映 v3 — 脏位图上抛宿主（v2 计数版升级：守卫/软上限淘汰环共用；卸载清空防陈旧）
  useEffect(() => {
    onDirtyMapChange?.(dirtyPaths);
    return () => onDirtyMapChange?.({});
  }, [dirtyPaths, onDirtyMapChange]);

  const {
    tree,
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
  } = useRightFileTreeData({
    project,
    active,
    activeFile,
    showHidden,
    activeFileRef,
    openFilesRef,
    dirtyPathsRef,
  });

  const {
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
  } = useRightFileTreeOps({
    project,
    fetchDir,
    setPreviewVersions,
    setDirtyPaths,
    onRenameFile,
  });

  const {
    closeConfirm,
    setCloseConfirm,
    openWithSystemApp,
    downloadActiveFile,
    handleDirtyChange,
    requestCloseFiles,
    handleTabMenuAction,
    confirmCloseDirty,
  } = useRightFileTreeTabs({
    project,
    active: active && fileScope === 'all',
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
  });

  useEffect(() => {
    setOpenError('');
    setOpening(false);
  }, [activeFile?.path]);

  // UI-451 — 换项目清 tab 周边映射：跨项目同名 path 的脏点/刷新 token 不得串扰。
  // 用 React 官方「props 变化即调整 state」渲染期模式（同步 setState 进 effect 违反
  // react-hooks/set-state-in-effect；也不并入 [project.id, refreshFiles] effect——
  // refreshFiles 身份随 showHidden 等依赖变化，误清 token 会令全部 tab 重载丢草稿）。
  const [tabMapsProjectId, setTabMapsProjectId] = useState(project.id);
  if (tabMapsProjectId !== project.id) {
    setTabMapsProjectId(project.id);
    setPreviewVersions({});
    setDirtyPaths({});
    setCloseConfirm(null);
    setFileScope('all');
  }

  // 在「本次生成」视图下若有外部事件新打开了文件，自动切回「全部」展示文件预览。
  const [trackedActivePath, setTrackedActivePath] = useState<string | null>(activeFile?.path ?? null);
  const currentActivePath = activeFile?.path ?? null;
  if (trackedActivePath !== currentActivePath) {
    setTrackedActivePath(currentActivePath);
    if (currentActivePath && fileScope === 'generated') {
      setFileScope('all');
    }
  }

  const handleOpenFile = useCallback((file: ActiveWorkspaceFile) => {
    onOpenFile(file);
  }, [onOpenFile]);

  const handleOpenGeneratedFile = useCallback((file: ActiveWorkspaceFile) => {
    onOpenFile(file);
    setFileScope('all');
  }, [onOpenFile]);

  const breadcrumbSegments = useMemo(
    () => activeFile?.path.split('/').filter(Boolean) || [],
    [activeFile?.path]
  );
  const workspaceRootName = useMemo(() => {
    const pathSegments = String(project.workspacePath || '').split(/[\\/]/).filter(Boolean);
    return pathSegments[pathSegments.length - 1] || project.name;
  }, [project.name, project.workspacePath]);

  const revealBreadcrumbDirectory = useCallback((index: number) => {
    setTreeOpen(true);
    setExpandedDirs((current) => {
      const next = new Set(current);
      for (let cursor = 0; cursor <= index; cursor += 1) {
        next.add(breadcrumbSegments.slice(0, cursor + 1).join('/'));
      }
      return next;
    });
  }, [breadcrumbSegments, setExpandedDirs, setTreeOpen]);

  const toggleShowHidden = useCallback(() => {
    const next = !showHidden;
    setShowHidden(next);
    try { window.localStorage.setItem('petri.fileTree.showHidden', next ? '1' : '0'); } catch { /* ignore */ }
  }, [showHidden]);

  const showActiveFileInFolder = useCallback(() => {
    if (!activeFile) return;
    if (!project.workspacePath) {
      setOpenError('当前项目没有本地工作区路径');
      return;
    }
    const filesBridge = getBridge('files');
    if (!filesBridge?.showInFolder) {
      setOpenError('桌面文件定位能力不可用');
      return;
    }
    setOpenError('');
    setShowInFolderNotice('');
    void filesBridge.showInFolder(project.workspacePath, activeFile.path).then((result) => {
      if (result.ok) {
        setShowInFolderNotice(result.testInstance ? '已在文件管理器中显示（测试实例干跑）' : '已在文件管理器中显示');
        return;
      }
      setOpenError(result.error || '无法在文件管理器中显示该文件');
    }).catch((error: Error) => {
      setOpenError(error.message || '无法在文件管理器中显示该文件');
    });
  }, [activeFile, project.workspacePath]);

  const startTreeResize = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = treeWidth;
    const onMove = (moveEvent: MouseEvent) => {
      // UI-400-4 — 放开 320px 上限：只保留 96px 最小值，上限交给容器 maxWidth:65%
      // （用户反馈：文件树宽度有最大限制，能否不限制）
      setTreeWidth(Math.max(96, startWidth - (moveEvent.clientX - startX)));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
  }, [treeWidth]);

  return (
    <div className={styles.workspaceFiles}>
      <RightFileTreeToolbar
        project={project}
        activeFile={activeFile}
        fileScope={fileScope}
        onChangeFileScope={setFileScope}
        workspaceRootName={workspaceRootName}
        breadcrumbSegments={breadcrumbSegments}
        onRevealBreadcrumbDirectory={revealBreadcrumbDirectory}
        onRootClick={() => setTreeOpen(true)}
        onRefresh={() => void refreshFiles(true)}
        showHidden={showHidden}
        onToggleShowHidden={toggleShowHidden}
        treeOpen={treeOpen}
        onToggleTreeOpen={() => setTreeOpen((value) => !value)}
        onDownload={() => void downloadActiveFile()}
        onShowInFolder={showActiveFileInFolder}
        onCloseActive={() => { if (activeFile) requestCloseFiles([activeFile.path]); }}
        showInFolderNotice={showInFolderNotice}
      />
      {fileScope === 'generated' ? (
        <div className={styles.workspaceFilesGeneratedPane} data-testid="files-generated-pane">
          <GeneratedFilesSurface
            project={project}
            conversationId={conversationId}
            onOpenFile={handleOpenGeneratedFile}
            onAskAgent={onAskAgent}
          />
        </div>
      ) : null}
      <div className={`${styles.workspaceFilesMain}${fileScope === 'generated' ? ` ${styles.workspaceFilesMainHidden}` : ''}`}>
        <div className={styles.workspaceFilePreviewPane}>
          {/* UI-451 — 多 tab 常驻：tab 条 + keep-alive 预览栈。每个打开文件一个常驻
              实例，非活动实例 visibility:hidden（保草稿/滚动/编辑器状态，模式同右栏
              tab 内容 rightPanelTabContent）；空态沿用 WorkspaceFilePreview 的
              file=null 空面。openError/opening 只挂活动实例（语义上只描述活动文件的
              系统打开动作）。 */}
          <div className={styles.workspaceFileTabbedPreview}>
            {openFiles.length > 0 && (
              <WorkspaceFileTabStrip
                files={openFiles}
                activePath={activeFile?.path || null}
                dirtyPaths={dirtyPaths}
                onActivate={onActivateFile}
                onRequestClose={(path) => requestCloseFiles([path])}
                onMenuAction={handleTabMenuAction}
                onReorder={onReorderFiles}
                canReopen={canReopen}
              />
            )}
            <div className={styles.workspaceFilePreviewStack} data-testid="file-preview-stack">
              {openFiles.length === 0 && (
                // BLOCK-216 Q5 — 非激活 tab 不得强制 visibility:visible（子级会覆盖
                // 父级 rightPanelTabContent 的 hidden，切走后空态仍盖在新 surface 上）。
                <div className={`${styles.workspaceFilePreviewKeepAlive} ${active ? styles.workspaceFilePreviewKeepAliveActive : ''}`}>
                  <WorkspaceFilePreview
                    file={null}
                    refreshVersion={0}
                    openError={openError}
                    opening={opening}
                    onOpen={openWithSystemApp}
                    onDownload={() => void downloadActiveFile()}
                    projectId={project.id}
                  />
                </div>
              )}
              {openFiles.map((file) => {
                const isActive = active && file.path === activeFile?.path;
                return (
                  <div
                    key={file.tabId ?? file.path}
                    id={fileTabPanelId(file)}
                    role="tabpanel"
                    aria-label={file.name}
                    data-file-preview-path={file.path}
                    className={`${styles.workspaceFilePreviewKeepAlive}${isActive ? ` ${styles.workspaceFilePreviewKeepAliveActive}` : ''}`}
                  >
                    <WorkspaceFilePreview
                      file={file}
                      refreshVersion={previewVersions[file.path] ?? 0}
                      openError={isActive ? openError : ''}
                      opening={isActive ? opening : false}
                      onOpen={openWithSystemApp}
                      onDownload={() => void downloadActiveFile()}
                      onOpenFile={handleOpenFile}
                      projectId={project.id}
                      onDirtyChange={(dirty) => handleDirtyChange(file.path, dirty)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {treeOpen && (
          <aside
            className={styles.workspaceFileTreePaneWrap}
            style={openFiles.length === 0 ? { width: '100%', maxWidth: '100%' } : { width: treeWidth, maxWidth: '65%' }}
          >
            {openFiles.length > 0 && (
              <div
                className={styles.workspaceFileTreeResize}
                onMouseDown={startTreeResize}
                onPointerMove={trackResizeGlow}
                title="拖拽调整文件树宽度"
              />
            )}
            <div
              className={`${styles.workspaceFileTreePane} ${rootDropActive ? styles.workspaceFileTreeRootDropActive : ''}`}
              onDragEnter={handleRootDragEnter}
              onDragOver={handleRootDragOver}
              onDragLeave={handleRootDragLeave}
              onDrop={handleRootDrop}
            >
              {loading ? (
                <p className={styles.panelEmpty}>加载文件树…</p>
              ) : tree.length === 0 ? (
                <p className={styles.panelEmpty}>当前工作区暂无文件</p>
              ) : (
                <FileTreeList
                  entries={tree}
                  prefix=""
                  expandedDirs={expandedDirs}
                  onToggleDir={toggleDir}
                  onFetchDir={fetchDir}
                  onFetchDirPage={fetchDirPage}
                  fileUrlFor={(path) =>
                    getApiPrefix() + `/workspaces/${encodeURIComponent(project.id)}/file?path=${encodeURIComponent(path)}`
                  }
                  onOpenFile={handleOpenFile}
                  activePath={activeFile?.path || null}
                  refreshVersion={refreshVersion}
                  depth={0}
                  workspaceDir={project.workspacePath}
                  workspaceKind={project.workspaceKind}
                  onRowContextMenu={handleRowContextMenu}
                  onDropToDir={(item, targetDir, copy) => { void handleDropToDir(item, targetDir, copy); }}
                />
              )}
              {treeOpen && rootMore && (
                <button
                  type="button"
                  className={styles.fileTreeLoadMore}
                  onClick={() => { void loadMoreRoot(); }}
                  disabled={rootLoadingMore}
                  data-testid="file-tree-load-more-root"
                >
                  {rootLoadingMore ? '加载中…' : `加载更多（剩余 ${rootMore.total - rootMore.done} 项）`}
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
      {opsError && (
        <p className={styles.fileTreeOpsError} role="alert" data-testid="file-tree-ops-error">
          <Icon name="alert-circle" size={12} />
          {opsError}
        </p>
      )}
      {menuTarget && (
        <FileTreeContextMenu
          target={menuTarget}
          onAction={handleMenuAction}
          onClose={() => setMenuTarget(null)}
        />
      )}
      {dialog && (
        <FileTreeDialogHost
          dialog={dialog}
          projectId={project.id}
          fetchDir={fetchDir}
          onDone={(result: FileTreeOpResult) => {
            closeOverlays();
            // UI-451 加映 v2 (P1-1) — 文件操作与 tab 同步：rename/move 重定向（保实例）；
            // delete 直接关闭已删文件的 tab（文件已不存在，无草稿可保，不走脏确认）。
            if (result.kind === 'delete') {
              const openDeleted = openFiles.filter((item) => result.paths.includes(item.path));
              if (openDeleted.length > 0) onCloseFiles(openDeleted.map((item) => item.path));
            } else if (result.kind === 'rename' || result.kind === 'move') {
              handleTabFileRenamed(result.fromPath, result.toPath);
            }
            notifyTreeChanged();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {/* UI-451 — 脏 tab 关闭确认（复用 fileTreeDialog 样式族，按钮用 danger 色表达「丢弃」） */}
      {closeConfirm && (
        <RightFileTreeCloseDialog
          closeConfirm={closeConfirm}
          onCancel={() => setCloseConfirm(null)}
          onConfirm={confirmCloseDirty}
        />
      )}
    </div>
  );
}
