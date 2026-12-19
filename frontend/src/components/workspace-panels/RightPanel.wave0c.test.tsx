/**
 * item 99 / Wave 0C HK-01 — RightPanel 隐藏态轮询止血。
 *
 * 右栏同时挂载所有已开 tab（仅 CSS 切 active），隐藏 tab 内的轮询组件仍在
 * 打后端。契约：RightPanel 必须把 `active={ctx.rightTab === tab}` 透传给每个
 * 承载轮询的 tab 组件；Overview 内不再渲染第二份 TraceSurface（重复轮询）。
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RightPanel, type RightPanelContext } from './RightPanel';

// 捕获子组件收到的 props（含 active），用可识别的 data-testid 渲染。
type ProbeProps = Record<string, Record<string, unknown>>;
const seen = vi.hoisted<{ props: ProbeProps }>(() => ({ props: {} }));

vi.mock('@/components/copilot/SimpleChat', () => ({ SimpleChat: () => <div>chat</div> }));
vi.mock('@/pages/project-workspace/EmptyResult', () => ({
  EmptyResult: () => <div>empty</div>,
  readLastPanel: () => null,
  writeLastPanel: () => undefined,
}));
vi.mock('@/pages/project-workspace/RightFileTree', () => ({
  RightFileTree: (p: Record<string, unknown>) => {
    seen.props['files'] = p;
    return <div data-testid="probe-files">files</div>;
  },
}));
vi.mock('@/pages/project-workspace/BrowserPanel', () => ({
  BrowserPanel: (p: Record<string, unknown>) => {
    seen.props['browser'] = p;
    return <div data-testid="probe-browser">browser</div>;
  },
}));
vi.mock('@/components/desktop/WorkspacePanelsContext', () => ({
  useWorkspacePanelsContext: () => ({}),
}));
vi.mock('@/components/copilot/conversationChangesStore', () => ({
  useConversationUnreviewedCount: () => 0,
  useConversationShortstat: () => null,
}));
vi.mock('@/lib/tool-catalog', () => ({ useToolCatalog: () => ({ tools: [], loading: false }) }));
vi.mock('@/components/copilot/conversationRunStore/subAgentTasks', () => ({
  useSubAgentTasksForConversation: () => [],
}));
vi.mock('@/pages/window/CommandCenterJobsWall', () => ({
  CommandCenterJobsWall: (p: Record<string, unknown>) => {
    seen.props['jobs'] = p;
    return <div data-testid="probe-jobs">jobs</div>;
  },
}));
vi.mock('@/components/work-surface/WorkflowRunsPanel', () => ({
  WorkflowRunsPanel: (p: Record<string, unknown>) => {
    seen.props['workflow'] = p;
    return <div data-testid="probe-workflow">workflow</div>;
  },
}));
vi.mock('@/components/work-surface/Model3DSurface', () => ({
  Model3DSurface: (p: Record<string, unknown>) => {
    seen.props['model3d'] = p;
    return <div data-testid="probe-model3d">model3d</div>;
  },
}));
vi.mock('@/components/work-surface/TraceSurface', () => ({
  TraceSurface: (p: Record<string, unknown>) => {
    seen.props['trace'] = p;
    return <div data-testid="probe-trace">trace</div>;
  },
}));
vi.mock('@/components/work-surface/WorkbenchOverviewSurface', () => ({
  WorkbenchOverviewSurface: (p: Record<string, unknown>) => {
    seen.props['overview'] = p;
    return <div data-testid="probe-overview">overview</div>;
  },
}));
vi.mock('@/components/workspace-panels/AgentRunPanel', () => ({
  AgentRunPanel: (p: Record<string, unknown>) => {
    seen.props['agent'] = p;
    return <div data-testid="probe-agent">agent</div>;
  },
}));
vi.mock('@/components/desktop/WorkingTreeReview/ReviewMode', () => ({ ReviewMode: () => <div>review</div> }));
vi.mock('@/components/copilot/LlmTranscriptViewer', () => ({ LlmTranscriptViewer: () => <div>io</div> }));
vi.mock('@/components/work-surface/GeneratedFilesSurface', () => ({ GeneratedFilesSurface: () => <div>generated</div> }));
vi.mock('@/components/work-surface/PlanSurface', () => ({ PlanSurface: () => <div>plan</div> }));
vi.mock('@/components/work-surface/PackSurfaceFrame', () => ({ PackSurfaceFrame: () => <div>pack</div> }));
vi.mock('@/components/workspace-panels/AnalysisLaunchPanel', () => ({ AnalysisLaunchPanel: () => <div>analyze</div> }));

beforeEach(() => {
  seen.props = {};
});

afterEach(cleanup);

function makeCtx(overrides: Partial<RightPanelContext> = {}): RightPanelContext {
  return {
    width: 320,
    project: { id: 'project-1', name: 'Project' },
    projectId: 'project-1',
    activeConvId: 'conversation-1',
    agentRunId: null,
    openRightTabs: ['files'],
    rightTab: 'files',
    rightToolMenuOpen: false,
    openWorkspaceFiles: [],
    activeWorkspaceFile: null,
    backendStatus: {},
    browserUrl: 'about:blank',
    setRightTab: vi.fn(), setRightToolMenuOpen: vi.fn(), openRightPanel: vi.fn(), closeRightPanelTab: vi.fn(),
    setActiveWorkspaceFile: vi.fn(),
    setBottomTerminalOpen: vi.fn(), setRightOpen: vi.fn(),
    setActiveConvId: vi.fn(), handleAskAgent: vi.fn(), handleOpenWorkspaceFile: vi.fn(),
    handleActivateWorkspaceFile: vi.fn(), handleCloseWorkspaceFiles: vi.fn(),
    handleReorderWorkspaceFiles: vi.fn(), handleRenameWorkspaceFile: vi.fn(),
    handleReopenWorkspaceFile: vi.fn(), hasReopenableWorkspaceFile: false,
    handleWorkspaceFileDirtyMapChange: vi.fn(),
    handleOpenRightBrowser: vi.fn(), handleOpenRightFiles: vi.fn(),
    handleOpenRightChat: vi.fn(), setBrowserUrl: vi.fn(), setBrowserCanGoBack: vi.fn(),
    setBrowserCanGoForward: vi.fn(),
    ...overrides,
  } as unknown as RightPanelContext;
}

describe('item 99 / Wave 0C — RightPanel 隐藏态轮询止血', () => {
  it('HK-0C-RP-1：active tab 收到 active=true，隐藏 tab 收到 active=false', () => {
    const tabs = ['files', 'jobs', 'model3d', 'browser', 'trace', 'agent'];
    render(
      <RightPanel
        ctx={makeCtx({ openRightTabs: tabs, rightTab: 'trace', agentRunId: 'agent-run-1' })}
        visible
        workspaceMode="chat"
      />,
    );
    // files / browser / model3d 已有 active 门控
    expect(seen.props['files']?.active).toBe(false);
    expect(seen.props['model3d']?.active).toBe(false);
    expect(seen.props['browser']?.obscured).toBe(true);
    // 本轮新增：jobs / trace / agent 必须透传 active
    expect(seen.props['jobs']?.active).toBe(false);
    expect(seen.props['agent']?.active).toBe(false);
    expect(seen.props['trace']?.active).toBe(true);
  });

  it('HK-0C-RP-2：Overview tab 自身透传 active，且不再内嵌 TraceSurface', () => {
    render(
      <RightPanel
        ctx={makeCtx({ openRightTabs: ['overview', 'trace'], rightTab: 'overview' })}
        visible
        workspaceMode="chat"
      />,
    );
    expect(screen.getByTestId('probe-overview')).toBeTruthy();
    // Overview 作为 tab 必须收到 active 门控
    expect(seen.props['overview']?.active).toBe(true);
    // trace tab 隐藏 → active=false（唯一一份 TraceSurface；Overview 内不再内嵌）
    expect(seen.props['trace']?.active).toBe(false);
  });
});
