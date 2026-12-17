// ============================================================
// ProjectWorkspace — UI-REFACTOR Phase3
// Three-column layout: left=resources, center=results+agent, right=history+results
// Collapsible panels. Route: /project/:projectId
// ============================================================
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useBackendStatus } from '@/components/backend/BackendStatusProvider';
import { BottomTerminal } from '@/components/workspace-panels/BottomTerminal';
import { CenterPanel, type CenterPanelContext } from '@/components/workspace-panels/CenterPanel';
import { RightPanel, type RightPanelContext } from '@/components/workspace-panels/RightPanel';
import { ColumnHeader } from '@/components/desktop/titlebar/ColumnizedTitleBar';
import { TitleBar } from '@/components/desktop/TitleBar';
import type { Project } from '@/lib/project-types';
import { isConversationRunning } from '@/components/copilot/conversationRunStore';
import { useConversationJobs } from '@/hooks/useConversationJobs';
import { deriveSummaryVisibility, useWorkspaceLayout } from '@/hooks/useWorkspaceLayout';
import { useWorkspacePanelShortcuts } from '@/hooks/useWorkspacePanelShortcuts';
import { useWorkSurfaceTabs } from '@/hooks/useWorkSurfaceTabs'; import { useUiActionHost } from '@/hooks/useUiActionHost'; // BLOCK-217
import { segmentToMode } from '@/hooks/useWorkspaceRouting';
import { useHarnessWorkflowStatus } from '@/hooks/useHarnessWorkflowStatus';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
// UI-627（BLOCK-321）— 侧聊原生独立窗入口 helper
import { openSideChatWindow } from '@/lib/sideChatWindow';
import { sidebarResizeMax } from '@/hooks/useResponsivePanelCollapse';
import { usePendingScroll } from '@/lib/pendingScrollContext';
import { useWorkspacePanelsContext } from '@/components/desktop/WorkspacePanelsContext';
import { useAppRail } from '@/components/desktop/AppRailContext';
import styles from './project-workspace.module.css';
// Re-export for backward compatibility — consumers still import from the page.
export type { ActiveWorkspaceFile } from './project-workspace/types';
export type { ActiveArtifact, JobStats } from '@/components/workspace-panels/ResultView';
// BLOCK-92 Wave B-1 — 右栏 tab 词表/常量外迁 ./project-workspace/rightPanelTabs.ts（原路径 re-export 兼容）。
export type { RightPanelMode } from './project-workspace/rightPanelTabs';
// BLOCK-92 Wave B-1 — 状态/派生/事件簇外迁（纯搬运零行为变化）。
import { useWorkspaceFileTabs } from './project-workspace/useWorkspaceFileTabs';
import { useRuntimeDemandBanner } from './project-workspace/useRuntimeDemandBanner';
import { useWorkspaceTitleBar } from './project-workspace/useWorkspaceTitleBar';
import { ProjectionStreamBanner } from '@/components/_ProjectionStreamBanner';
import { useWorkspaceOpenEffects } from './project-workspace/useWorkspaceOpenEffects';
import { useWorkspaceCloseGuards } from './project-workspace/useWorkspaceCloseGuards';
import { useWorkspaceProjectData } from './project-workspace/useWorkspaceProjectData';
import { useWorkspaceHarnessIndex } from './project-workspace/useWorkspaceHarnessIndex';
import { useWorkspaceSurfaceEvents } from './project-workspace/useWorkspaceSurfaceEvents';
import { useWorkspaceConversationSeed } from './project-workspace/useWorkspaceConversationSeed';
import { useWorkspaceUrlActions } from './project-workspace/useWorkspaceUrlActions';
import { useWorkspaceOpenResult } from './project-workspace/useWorkspaceOpenResult';
import { useWorkspaceJobSelection } from './project-workspace/useWorkspaceJobSelection';
import { useWorkspaceCopilotContext } from './project-workspace/useWorkspaceCopilotContext';
import { WorkspaceLoadingState, WorkspaceFatalErrorState } from './project-workspace/WorkspaceEarlyStates';
import { WorkspaceBanners } from './project-workspace/WorkspaceBanners';
import { WorkspaceCloseDialogs } from './project-workspace/WorkspaceCloseDialogs';
export function ProjectWorkspace(): React.ReactElement {
  const shell = useWorkspacePanelsContext();
  const appRail = useAppRail();

  // UI-341 加映三（档 2）——左栏数据/动作已上提 AppRailContext（单一真相）。
  // 以下别名保持本文件既有引用点零改动。
  const handleSwitchConversation = appRail.switchConversation;
  const updateTitleBar = shell.updateTitleBar;
  const { projectId, '*': modeSplat } = useParams<{ projectId: string; '*'?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [workspaceNotice, setWorkspaceNotice] = useState('');
  // T85: mode is derived from the URL sub-path (`/project/:id/<mode>`), not the
  // `?mode=` query param. This makes views deep-linkable, refresh-stable and
  // breadcrumb-ready without touching the three-column render tree.
  const workspaceMode = segmentToMode(modeSplat || undefined);
  const requestedJobId = searchParams.get('job');
  const requestedArtifactName = searchParams.get('artifact');
  const requestedFilePath = searchParams.get('file');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const autoOpenedJobRef = useRef<string | null>(null);
  const openResultRequestSequenceRef = useRef(0);
  // BLOCK-92 Wave B-1 — 工作区文件 tab 状态簇外迁（./project-workspace/useWorkspaceFileTabs.ts）。
  const {
    openWorkspaceFiles,
    activeWorkspaceFile,
    setActiveWorkspaceFile,
    handleOpenWorkspaceFile,
    handleActivateWorkspaceFile,
    handleCloseWorkspaceFiles,
    handleReorderWorkspaceFiles,
    handleRenameWorkspaceFile,
    handleReopenClosedFile,
    hasReopenableClosedFile,
  } = useWorkspaceFileTabs(projectId, {
    // UI-451 加映 v3（P2-7）— 软上限淘汰环的脏位图（RightFileTree 上抛的同一真相）
    getDirtyPaths: () => workspaceFileDirtyMapRef.current,
  });
  const [browserCanGoBack, setBrowserCanGoBack] = useState(false);
  const [browserCanGoForward, setBrowserCanGoForward] = useState(false);
  const [workflowRefreshKey] = useState(0);
  // Pending artifact name captured from an external trigger (chat click,
  // cross-project navigation, etc.) — applied once the manifest is loaded
  // inside ResultArtifactShell via the imperative handle.
  const pendingArtifactNameRef = useRef<string | null>(null);
  const pendingArtifactJobIdRef = useRef<string | null>(null);
  const appliedRequestedArtifactKeyRef = useRef<string | null>(null);
  const [, setPendingArtifactName] = useState<string | null>(null);
  // Conversation state — current project's conversations + active conversation.
  // Plan 1.6 §4.3 — useConversations is the shared SWR hook (cache lives
  // in a module-level Map so SimpleChat and the sidebar read the same list).
  // UI-341 加映三（档 2）：会话/活跃会话上提到 AppRailContext（壳层左栏与工作区
  // 共用同一份状态），此处仅按原变量名取用，正文零改动。
  const {
    conversations,
    refreshConversations,
    activeConvId,
    setActiveConvId,
  } = {
    conversations: appRail.conversationsApi.list,
    refreshConversations: appRail.conversationsApi.refresh,
    activeConvId: appRail.activeConvId,
    setActiveConvId: appRail.setActiveConvId,
  };
  const {
    jobs: conversationJobs,
    error: conversationJobsError,
    refresh: refreshConversationJobs,
  } = useConversationJobs(projectId, activeConvId);
  useEffect(() => {
    if (!conversationJobsError) return;
    setWorkspaceNotice('当前会话的结果列表暂时无法刷新，已保留上一次可用结果。');
  }, [conversationJobsError]);
  useEffect(() => {
    if (!workspaceNotice) return undefined;
    const timer = window.setTimeout(() => setWorkspaceNotice(''), 4_500);
    return () => window.clearTimeout(timer);
  }, [workspaceNotice]);
  const bindActiveJob = useCallback((jobId: string | null) => {
    setActiveJobId(jobId);
  }, []);
  const backendStatus = useBackendStatus();
  // Resizable panel dimensions — Plan 1.6 §4.4 [HIGH]. State + drag
  // handlers now live in useResizableColumns (stable refs, no stale
  // closure on drag), so the splitter drags don't tear with re-renders.
  const {
    leftWidth,
    rightWidth,
    inputHeight,
    bottomTerminalHeight,
    startColumnResize,
    startBottomTerminalResize,
  } = appRail.resizable;
  const {
    leftOpen,
    setLeftOpen,
    rightOpen,
    setRightOpen,
    compactLayout,
    bottomTerminalOpen,
    setBottomTerminalOpen,
    summaryOpen,

    centerColRef,
    sessionFrameRef,
    sessionFrameWidth,
    viewportWidth,
  } = useWorkspaceLayout();
  useWorkspacePanelShortcuts();
  const workSurface = useWorkSurfaceTabs(projectId);
  const { rightTab, setRightTab, openRightTabs, tabs: surfaceTabs, surfaces: workSurfaces, uiActions: workSurfaceUiActions, rightToolMenuOpen, setRightToolMenuOpen, browserUrl, setBrowserUrl } = workSurface;
  const { closeRightPanelTab: closeRightPanelTabRaw, closeOtherTabs: closeOtherSurfaceTabs, closeTabsToRight: closeSurfaceTabsToRight, closeAllTabs: closeAllSurfaceTabs, openRightPanel: openSurface, descriptorFor: descriptorForSurface } = workSurface;
  // UI-451 加映 v2 (P1-2) / v3 (P2-7/P2-8) — 脏位图/文件面板关闭/整窗关闭守卫状态簇外迁
  // （./project-workspace/useWorkspaceCloseGuards.ts；调用点保持在组件级早退之前）。
  const {
    workspaceFileDirtyMapRef,
    workspaceFileDirtyCount,
    pendingFilesPanelClose,
    setPendingFilesPanelClose,
    handleWorkspaceFileDirtyMapChange,
    closeRightPanelTab,
    pendingAppClose,
    setPendingAppClose,
    appCloseBypassRef,
  } = useWorkspaceCloseGuards({ closeRightPanelTabRaw });

  // BLOCK-334 D2 — rightWidth 单一宽度偏好（Result Studio 已物理退役）。
  const effectiveRightWidth = rightWidth;
  // BLOCK-22 P4.5: Access PendingScrollContext so we can dispatch pending scroll
  // requests (line scroll + inline-diff) to WorkspaceFilePreviewBridge.
  const { setPendingRequest } = usePendingScroll();
  // HOST-REFACTOR-F2 — URL 归一化/模式切换/结果查询同步/打开右栏簇外迁
  // （./project-workspace/useWorkspaceUrlActions.ts）。
  const { updateWorkspaceMode, openRightPanel, openResultInRail } = useWorkspaceUrlActions({
    projectId,
    navigate,
    searchParams,
    workspaceMode,
    openSurface,
    setRightOpen,
    bindActiveJob,
    openResultRequestSequenceRef,
  });
  useUiActionHost({ uiActions: workSurfaceUiActions, openRightPanel, descriptorFor: descriptorForSurface });
  const {
    refreshOtherConversations,
    setCreateError,
  } = appRail;
  // HOST-REFACTOR-F2 — 项目数据/轮询/失效流/跨项目刷新簇外迁
  // （./project-workspace/useWorkspaceProjectData.ts）。
  const {
    project, setProject, jobs, setJobs, datasets, loading, error, invalidationPhase,
  } = useWorkspaceProjectData({
    projectId,
    refreshConversationJobs,
    refreshConversations,
    refreshOtherConversations,
    updateWorkspaceMode,
  });
  // Derived summary visibility (semantic + pixel dimensions).
  // UI-351 加映（用户裁决「有遮挡就应该悬浮 / 边界加宽」）：只有中栏宽裕
  // （≥1120px，卡片完全放得下）才钉住展开；一旦会话开始被挤/盖（<1120px）
  // 即转悬浮层——不再保留 780–1120 的「压缩钉住」中间带。
  // UI-448 加映 v18 — 派生收敛为 hook 导出的纯函数：内含视口钳制兜底
  // （视口 < 1120 恒悬浮，防长会话测量冻结卡死列区形态）。
  const summaryVisibility = useMemo(
    () => deriveSummaryVisibility(sessionFrameWidth, viewportWidth),
    [sessionFrameWidth, viewportWidth],
  );
  // Bottom-terminal drag comes from useResizableColumns above; we clamp
  // the height to the workspace viewport (140-520) inline so the
  // terminal never eats the entire screen.
  const handleBottomTerminalResize = useCallback(
    (event: React.MouseEvent) => {
      startBottomTerminalResize(event, { min: 140, max: 520 });
    },
    [startBottomTerminalResize]
  );
  // HOST-REFACTOR-F2 — 右栏/工作面事件订阅与菜单收起簇外迁
  // （./project-workspace/useWorkspaceSurfaceEvents.ts）。
  const { model3dOpenRequest, agentTabRunId, setAgentTabRunId } = useWorkspaceSurfaceEvents({
    rightOpen,
    rightTab,
    activeConvId,
    openRightPanel,
    setRightToolMenuOpen,
  });
  // HOST-REFACTOR-F2 — 当前结果选择/统计/空选自动绑定簇外迁
  // （./project-workspace/useWorkspaceJobSelection.ts）。
  const { activeJob, jobStats, liveJobsPreview } = useWorkspaceJobSelection({
    activeJobId,
    activeConvId,
    conversationJobs,
    jobs,
    loading,
    bindActiveJob,
  });
  // HOST-REFACTOR-F2 — copilot / 当前结果 harness 索引簇外迁
  // （./project-workspace/useWorkspaceHarnessIndex.ts）。
  const { copilotHarnessIndex, activeJobHarnessIndex } = useWorkspaceHarnessIndex({
    projectId,
    activeJobId: activeJob?.id,
    activeJobStatus: activeJob?.status,
  });
  // HOST-REFACTOR-F2 — copilot 上下文投影簇外迁（./project-workspace/useWorkspaceCopilotContext.ts）。
  useWorkspaceCopilotContext({
    project,
    projectId,
    datasets,
    jobs,
    copilotHarnessIndex,
    activeJobHarnessIndex,
    activeJobId,
  });
  const showPinnedSummary = workspaceMode === 'chat' || workspaceMode === 'scheduled';
  // UI-360 曾按 plugins/settings 模式隐藏右栏；UI-364/365 两个模式均已独立
  // 页化退役，工作区模式全部有右栏消费 → 右栏只由路由（UI-359）与用户偏好
  // （rightOpen）决定。
  const rightRailVisible = rightOpen;
  const summaryOpenWidth = sessionFrameWidth === 0
    ? 300
    : summaryVisibility === 'expanded'
      ? Math.min(312, Math.max(292, Math.round(sessionFrameWidth * 0.26)))
      : Math.min(292, Math.max(276, Math.round(sessionFrameWidth * 0.32)));
  const summaryCardOpen = summaryVisibility !== 'hidden' && summaryOpen;
  // UI-351 加映② — 摘要卡处于悬浮态（中栏过窄 + 卡片打开）
  const summaryFloatActive = summaryCardOpen && summaryVisibility === 'float';
  const { workflow: activeWorkflow } = useHarnessWorkflowStatus(
    activeJob?.id,
    !!activeJob && summaryCardOpen,
    workflowRefreshKey,
  );
  // UI-341 加映三（档 2）——壳层左栏动作的工作区副作用适配：切会话清 job/artifact、
  // 建会话/分支切回 chat、项目改名刷新本页 project 详情。工作区卸载后自动摘除，
  // 壳层动作退化为纯数据行为（单一真相在 AppRailContext）。
  const workspaceAdapter = useMemo(() => ({
    updateWorkspaceMode,
    clearConversationContext: () => {
      setActiveJobId(null);
    },
    onProjectRenamed: (next: Project) => setProject(next),
    notify: setWorkspaceNotice,
    reportCreateError: setCreateError,
  }), [updateWorkspaceMode, setActiveJobId, setProject, setWorkspaceNotice, setCreateError]);
  useEffect(() => {
    appRail.registerWorkspaceAdapter(workspaceAdapter);
    return () => appRail.registerWorkspaceAdapter(null);
  }, [workspaceAdapter, appRail.registerWorkspaceAdapter]);
  // HOST-REFACTOR-F2 — 会话种子/切换复位/欢迎页首问接力簇外迁
  // （./project-workspace/useWorkspaceConversationSeed.ts）。
  useWorkspaceConversationSeed({
    projectId,
    conversations,
    activeConvId,
    setActiveConvId,
  });

  const workspacePath = project?.workspacePath || '';
  // HOST-REFACTOR-F2 — 结果打开动作簇外迁（./project-workspace/useWorkspaceOpenResult.ts）：
  // 跨项目 navigate、冷启动 status 退避重试（BLOCK-185 Race B）、会话归属切换（BLOCK-127 BIO-3）。
  const { handleOpenResult } = useWorkspaceOpenResult({
    projectId,
    activeConvId,
    setActiveConvId,
    conversationJobs,
    jobs,
    setJobs,
    navigate,
    bindActiveJob,
    openResultInRail,
    setWorkspaceNotice,
    openResultRequestSequenceRef,
  });
  // BLOCK-92 Wave B-1 — 结果/文件打开事件 effects 簇外迁
  // （./project-workspace/useWorkspaceOpenEffects.ts：URL 请求参数自动打开、
  // projectOpenResult/projectOpenArtifact/独立窗 relay/projectOpenWorkspaceFile）。
  useWorkspaceOpenEffects({
    projectId,
    project,
    workspacePath,
    loading,
    workspaceMode,
    requestedJobId,
    requestedArtifactName,
    requestedFilePath,
    searchParams,
    activeJobId,
    jobs,
    activeWorkspaceFilePath: activeWorkspaceFile?.path,
    openResultRequestSequenceRef,
    autoOpenedJobRef,
    appliedRequestedArtifactKeyRef,
    pendingArtifactNameRef,
    pendingArtifactJobIdRef,
    setPendingArtifactName,
    handleOpenResult,
    handleOpenWorkspaceFile,
    openRightPanel,
    navigate,
    setPendingRequest,
  });
  /** Dispatch a copilot-ask event so the embedded SimpleChat picks it up */
  const handleAskAgent = useCallback((prompt: string, options?: { analysisMode?: boolean; compose?: boolean }) => {
    if (!options?.compose && activeConvId && isConversationRunning(activeConvId)) {
      setWorkspaceNotice('当前 Agent 仍在处理上一个请求；完成或停止后再开始新分析。');
      return false;
    }
    setWorkspaceNotice('');
    dispatchPetriEvent(petriEvents.copilotAsk, { prompt, analysisMode: options?.analysisMode, compose: options?.compose });
    return true;
  }, [activeConvId]);
  const openScheduledResults = useCallback(() => {
    const currentJob = conversationJobs.find((job) => job.id === activeJobId);
    const nextJobId = currentJob?.id || conversationJobs[0]?.id || null;
    if (nextJobId) {
      openResultInRail(nextJobId);
      return;
    }
    setRightOpen(true);
    openRightPanel('jobs');
  }, [activeJobId, conversationJobs, openResultInRail, openRightPanel, setRightOpen]);
  // BLOCK-92 Wave B-1 — 试别名残留已随外层清理（仅保留既有函数）。
  // Plan 1.6 §4.3 — single source for "other project" conversation lists.
  // UI-365 — 设置独立页化（/settings）：设备级能力不绑项目，不再切工作区模式。
  // UI-364 — 插件商店独立页化（/plugins）：运行时缺失横幅与左栏入口都
  // 跳独立页，不再切工作区模式（设备级能力不绑项目）。
  // BLOCK-156 — 运行时缺失横幅「去插件商店」→ 扩展中心领域插件货签（语义不变，路由收敛）
  const handleShowPlugins = useCallback(() => { void navigate('/extensions?tab=domain-plugins'); }, [navigate]);
  // BLOCK-72 / UI-320 — 全局工作台页入口（知识空间/后端迁出右栏）
  // UI-366 — handleNavigateToBackend 随 /backend 页退役移除（诊断并入设置）
  // UI-335/336 — 「新建任务」入口：/ 欢迎页（BLOCK-80）；携带当前项目 id 供
  // 欢迎页默认预选（用户裁决：默认工作区应是鼠标点击所在的工作区）
  // UI-348 — 右栏「后端」卡已删除（用户裁决）：后端管理面唯一入口 = 左栏工作台的
  // 全局 /backend 页；原 handleOpenRightTerminal（跳 /backend 的右栏快捷卡）随卡移除。
  const handleOpenRightBrowser = useCallback(() => {
    openRightPanel('browser');
  }, [openRightPanel]);
  const handleOpenRightFiles = useCallback(() => {
    setRightOpen(true);
    openRightPanel('files');
  }, [openRightPanel, setRightOpen]);
  // item 102 — 侧聊默认内嵌右栏 chat tab（与独立窗共用会话记忆）。
  const handleOpenRightChat = useCallback(() => {
    openRightPanel('chat');
  }, [openRightPanel]);
  const titleBarTitle = project?.name || '梳理开发进展';
  // BLOCK-253 回归修复：这两个回调是 useWorkspaceTitleBar 主注册 effect 的依赖，
  // 行内箭头每轮新引用会与 updateTitleBar setState 组成重渲染环（BLOCK-250 同款）。
  const handleToggleBottomTerminal = useCallback(
    () => setBottomTerminalOpen((value) => !value),
    [setBottomTerminalOpen],
  );
  // item 102 — 标题栏「侧聊」默认打开右栏内嵌 tab；弹出独立窗走拖拽/面板内按钮。
  const handleToggleSideChat = useCallback(() => {
    openRightPanel('chat');
  }, [openRightPanel]);
  const handlePopOutSideChat = useCallback(() => {
    void openSideChatWindow({ projectId: projectId ?? '', sourceConversationId: activeConvId });
  }, [projectId, activeConvId]);
  // TitleBar 注册 effect 簇已外迁 ./project-workspace/useWorkspaceTitleBar.ts
  // （BLOCK-92 Wave B-1，含 titleBarTabs/titleBarResultItems 派生；纯搬运零行为变化）。
  useWorkspaceTitleBar({
    updateTitleBar,
    projectName: project?.name,
    projectId: projectId ?? undefined,
    titleBarTitle,
    rightTab,
    rightToolMenuOpen,
    tabs: surfaceTabs, surfaces: workSurfaces,
    activeJobId,
    conversationJobs,
    browserCanGoBack,
    browserCanGoForward,
    conversations,
    activeConvId,
    handleSwitchConversation,
    openRightPanel,
    closeRightPanelTab,
    closeOtherTabs: closeOtherSurfaceTabs, closeTabsToRight: closeSurfaceTabsToRight, closeAllTabs: closeAllSurfaceTabs,
    setRightOpen, setRightTab, setRightToolMenuOpen,
    bottomTerminalOpen, onToggleBottomTerminal: handleToggleBottomTerminal, onToggleSideChat: handleToggleSideChat,
    onPopOutChat: handlePopOutSideChat,
  });
  // hooks 顺序纪律（P6 渲染层实机抓真）：本块曾排在下方 `if (loading)` /
  // `if (!project)` 早退之后——首渲染（项目加载中）早退只调到前面的 hook，
  // 项目加载完成后的下一渲染才第一次走到这里 → React 抛
  // 「Rendered more hooks than during the previous render」卸载整棵树（页面全白）。
  // useState/useEffect 必须先于一切组件级早退。
  // （BLOCK-89 P3 曾独立重发现同一回归并同法上移，分叉收编两修合一。）
  // BLOCK-92 Wave B-1 — 横幅状态簇外迁（./project-workspace/useRuntimeDemandBanner.ts，
  // 调用点保持先于一切组件级早退的纪律）。
  // backendStatus.rRuntime 可为 null（状态查询失败 = 未知）。用 `=== false`
  // 严格判定"确认缺失"，避免偶发 IPC 异常时误弹缺失横幅。
  // BLOCK-86 P2 — 领域感知：只有已装领域包声明运行时才提示（无包不提运行时），
  // 文案挂包名。
  const { showRuntimeBanner, runtimeBannerMessage } = useRuntimeDemandBanner(backendStatus);
  if (loading) {
    return <WorkspaceLoadingState />;
  }
  // 只有"尚未加载到项目"时错误才全屏；已加载项目的轮询瞬时错误走顶部横幅，不卸载整页
  if (error && !project) {
    return <WorkspaceFatalErrorState message={error} />;
  }
  if (!project) {
    return <WorkspaceFatalErrorState message="项目不存在" />;
  }
  // CenterPanel ctx — bundles every piece of state/handler the middle column
  // needs to render its 8 workspaceMode layouts. ProjectWorkspace remains the
  // single source of truth; CenterPanel is a pure renderer.
  // BLOCK-334 — 结果相关字段（activeArtifact/resultContext/Composer 草稿/pack 结果面/
  // 打开修订文件/查看报告）随结果宿主迁入 rightPanelCtx；中央只剩会话与摘要卡所需。
  const centerPanelCtx: CenterPanelContext = {
    columnHeader: compactLayout ? undefined : <ColumnHeader side="center" />,
    project: project,
    projectId,
    activeConvId,
    conversations,
    workspaceMode,
    showPinnedSummary,
    bottomTerminalOpen,
    bottomTerminalHeight,
    inputHeight,
    summaryCardOpen,
    summaryVisibility,
    summaryOpenWidth,
    activeJob,
    activeWorkflow,
    recentJobs: conversationJobs,
    liveJobsPreview,
    jobStats,
    backendStatus,
    datasets,
    updateWorkspaceMode,
    openRightPanel,
    handleSwitchConversation,
    setActiveConvId,
    setActiveJobId,
    openScheduledResults,
  };
  const rightPanelCtx: RightPanelContext = {
    width: effectiveRightWidth,
    columnHeader: compactLayout ? undefined : <ColumnHeader side="right" />,
    project: project,
    projectId,
    activeConvId,
    // UI-385 — 右栏「智能体」tab 数据源（agentOpenInRail 事件写入）
    agentRunId: agentTabRunId,
    onAgentRunSwitch: (runId: string) => { setAgentTabRunId(runId); openRightPanel('agent'); }, // BLOCK-249 团队 roster 点成员
    model3dOpenRequest,
    openRightTabs,
    rightTab,
    rightToolMenuOpen,
    setRightTab,
    setRightToolMenuOpen,
    openRightPanel,
    closeRightPanelTab,
    closeOtherTabs: closeOtherSurfaceTabs, closeTabsToRight: closeSurfaceTabsToRight, closeAllTabs: closeAllSurfaceTabs,
    descriptorForTab: (tabId: string) => descriptorForSurface(surfaceTabs.find((candidate) => candidate.id === tabId)?.surfaceId ?? tabId),
    uiActions: workSurfaceUiActions,
    openWorkspaceFiles,
    activeWorkspaceFile,
    setActiveWorkspaceFile,
    backendStatus,
    browserUrl,
    setBottomTerminalOpen,
    setRightOpen,
    setActiveConvId,
    handleAskAgent,
    handleOpenWorkspaceFile,
    handleActivateWorkspaceFile,
    handleCloseWorkspaceFiles,
    handleReorderWorkspaceFiles,
    handleRenameWorkspaceFile,
    handleReopenWorkspaceFile: handleReopenClosedFile,
    hasReopenableWorkspaceFile: hasReopenableClosedFile,
    handleWorkspaceFileDirtyMapChange,
    handleOpenRightBrowser,
    handleOpenRightFiles,
    handleOpenRightChat,
    onPopOutChat: handlePopOutSideChat,
    setBrowserUrl,
    setBrowserCanGoBack,
    setBrowserCanGoForward,
  };
  return (
    <div className={`${styles.workspaceRoot} ${compactLayout ? styles.workspaceRootCompact : ''}`}>
      <ProjectionStreamBanner phase={invalidationPhase} />
      {/* BLOCK-62 P1b — compact（≤960px）列变浮层、无「列宽」语义 → fixed 整条
          回归（ctx 注入的列内 header 已同步禁用）；regular 顶栏由三个列内
          ColumnHeader 承载（AppShell 在本路由不渲染全局条）。
          P2：浮层列打开时 fixed 条 grid span 与 aside 实际宽对齐 → 栏宽经 props
          同树直传（同一次 commit），不再走 updateTitleBar context 跨树推送。 */}
      {compactLayout && <TitleBar leftPanelWidth={leftWidth} rightPanelWidth={effectiveRightWidth} />}
      <WorkspaceBanners
        showRuntimeBanner={showRuntimeBanner}
        runtimeBannerMessage={runtimeBannerMessage}
        compactLayout={compactLayout}
        onShowPlugins={handleShowPlugins}
        workspaceNotice={workspaceNotice}
        error={error}
      />
      <div className={styles.workspaceBody}>
        {/* UI-351 加映② — 摘要卡悬浮时不再叠加 compact 侧栏遮罩：灰底托着悬浮卡
            视觉突兀（用户裁决「背景应该取消」）。悬浮卡自身可点、顶栏 toggle 可收起。 */}
        {compactLayout && (leftOpen || rightRailVisible) && !summaryFloatActive && (
          <button
            className={styles.panelBackdrop}
            onClick={() => {
              setLeftOpen(false);
              setRightOpen(false);
            }}
            aria-label="关闭侧栏"
          />
        )}
        {/* UI-341 加映三（档 2）——左栏上提为壳层 AppRail（常驻、跨页面），
            本组件不再渲染左栏；BottomTerminal 亦无需再避让左栏宽度。 */}
        {/* Center column — Simple chat (conversation-driven) */}
        <CenterPanel ctx={centerPanelCtx} refs={{ centerColRef: centerColRef as React.RefObject<HTMLElement>, sessionFrameRef }} />
        <RightPanel
          ctx={rightPanelCtx}
          visible={rightRailVisible}
          workspaceMode={workspaceMode}
          onResize={startColumnResize('right', { max: sidebarResizeMax(window.innerWidth, leftOpen ? leftWidth : 0) })}
        />
        <WorkspaceCloseDialogs
          pendingAppClose={pendingAppClose}
          pendingFilesPanelClose={pendingFilesPanelClose}
          workspaceFileDirtyCount={workspaceFileDirtyCount}
          onDismissAppClose={() => setPendingAppClose(false)}
          onConfirmAppClose={() => {
            setPendingAppClose(false);
            appCloseBypassRef.current = true;
            window.close();
          }}
          onDismissFilesPanelClose={() => setPendingFilesPanelClose(null)}
          onConfirmFilesPanelClose={() => {
            setPendingFilesPanelClose(null);
            closeRightPanelTabRaw('files');
          }}
        />
        <BottomTerminal
          open={bottomTerminalOpen}
          height={bottomTerminalHeight}
          leftOffset={0}
          rightOffset={rightRailVisible ? `var(--petri-live-right-span, ${effectiveRightWidth + 1}px)` : 0}
          workspacePath={project.workspacePath}
          ssh={project.workspaceKind === 'ssh' && project.sshHost && project.remotePath
            ? { alias: project.sshHost, remotePath: project.remotePath }
            : undefined}
          onResize={handleBottomTerminalResize}
          onClose={() => setBottomTerminalOpen(false)}
        />
      </div>
    </div>
  );
}
// ============================================================
// FileTreeList — recursive file tree rendering
// ============================================================
// ── UI-305 P1 — 尾部 11 个内联组件外迁 ./project-workspace/ 子目录（零行为变化）──
// FileTreeList / FileTreeItem / RightFileTree / WorkspaceFilePreview / BinaryPreviewCard /
// OfficePreviewPane / PreviewAssets / TextBlock / TerminalPanel / BrowserPanel / EmptyResult。
// 导出类组件按既有惯例在此再导出，'@/pages/project-workspace' 导入路径零破坏。
export { RightFileTree } from './project-workspace/RightFileTree';
export { TerminalPanel } from './project-workspace/TerminalPanel';
export { BrowserPanel } from './project-workspace/BrowserPanel';
export { EmptyResult, readLastPanel, writeLastPanel } from './project-workspace/EmptyResult';
