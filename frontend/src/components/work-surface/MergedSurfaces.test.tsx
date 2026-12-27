// UI-838 — AuditSurface 与 OverviewHubSurface 分段切换与 active 门控透传测试。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AuditSurface } from './AuditSurface';
import { OverviewHubSurface } from './OverviewHubSurface';

type ProbeProps = Record<string, Record<string, unknown>>;
const seen = vi.hoisted<{ props: ProbeProps }>(() => ({ props: {} }));

vi.mock('@/components/work-surface/TraceSurface', () => ({
  TraceSurface: (p: Record<string, unknown>) => {
    seen.props['trace'] = p;
    return <div data-testid="stub-trace">trace</div>;
  },
}));

vi.mock('@/components/copilot/LlmTranscriptViewer', () => ({
  LlmTranscriptViewer: (p: Record<string, unknown>) => {
    seen.props['io'] = p;
    return <div data-testid="stub-io">io</div>;
  },
}));

vi.mock('@/components/work-surface/WorkbenchOverviewSurface', () => ({
  WorkbenchOverviewSurface: (p: Record<string, unknown>) => {
    seen.props['overview'] = p;
    return <div data-testid="stub-overview">overview</div>;
  },
}));

vi.mock('@/pages/window/CommandCenterJobsWall', () => ({
  CommandCenterJobsWall: (p: Record<string, unknown>) => {
    seen.props['jobs'] = p;
    return <div data-testid="stub-jobs">jobs</div>;
  },
}));

vi.mock('@/components/work-surface/WorkflowRunsPanel', () => ({
  WorkflowRunsPanel: (p: Record<string, unknown>) => {
    seen.props['workflow'] = p;
    return <div data-testid="stub-workflow">workflow</div>;
  },
}));

beforeEach(() => {
  seen.props = {};
});

afterEach(cleanup);

describe('AuditSurface (UI-838)', () => {
  it('默认挂载执行轨迹，切换模型 I/O 后卸载轨迹并透传 conversationId', () => {
    render(<AuditSurface conversationId="conv-1" active={false} />);
    expect(screen.getByTestId('audit-tab-trace').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('stub-trace')).toBeTruthy();
    expect(screen.queryByTestId('stub-io')).toBeNull();
    expect(seen.props['trace']?.active).toBe(false);
    expect(seen.props['trace']?.conversationId).toBe('conv-1');

    fireEvent.click(screen.getByTestId('audit-tab-io'));
    expect(screen.getByTestId('audit-tab-io').getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('stub-trace')).toBeNull();
    expect(screen.getByTestId('stub-io')).toBeTruthy();
    expect(seen.props['io']?.conversationId).toBe('conv-1');
  });

  it('支持 initialView=io 直接打开模型 I/O', () => {
    render(<AuditSurface conversationId="conv-2" initialView="io" />);
    expect(screen.getByTestId('stub-io')).toBeTruthy();
    expect(screen.queryByTestId('stub-trace')).toBeNull();
  });
});

describe('OverviewHubSurface (UI-838)', () => {
  it('默认挂载目标总览，切换指挥中心后渲染作业墙与工作流并透传 active', () => {
    render(
      <OverviewHubSurface
        tasks={[]}
        rootTaskId="root-1"
        conversationId="conv-1"
        projectId="proj-1"
        active={false}
      />,
    );
    expect(screen.getByTestId('overview-tab-goals').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('stub-overview')).toBeTruthy();
    expect(screen.queryByTestId('stub-jobs')).toBeNull();
    expect(seen.props['overview']?.active).toBe(false);
    expect(seen.props['overview']?.projectId).toBe('proj-1');

    fireEvent.click(screen.getByTestId('overview-tab-jobs'));
    expect(screen.getByTestId('overview-tab-jobs').getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('stub-overview')).toBeNull();
    expect(screen.getByTestId('stub-jobs')).toBeTruthy();
    expect(screen.getByTestId('stub-workflow')).toBeTruthy();
    expect(seen.props['jobs']?.active).toBe(false);
    expect(seen.props['workflow']?.enabled).toBe(false);
  });

  it('无 projectId 时指挥中心仅挂载工作流面板', () => {
    render(
      <OverviewHubSurface
        tasks={[]}
        rootTaskId={null}
        conversationId={null}
        projectId={null}
        initialView="jobs"
      />,
    );
    expect(screen.queryByTestId('stub-jobs')).toBeNull();
    expect(screen.getByTestId('stub-workflow')).toBeTruthy();
  });
});
