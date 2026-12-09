import React from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Welcome from './welcome';
import { branchApi } from '@/lib/branchBridge';
import { listProjects } from '@/lib/project-store';
import { dispatchPetriEvent } from '@/lib/events';
import type { Project } from '@/lib/project-types';

vi.mock('@/components/backend/BackendStatusProvider', () => ({
  useBackendStatus: () => ({ serverUp: true, isReady: true, loaded: true }),
}));

// 内嵌聊天模块 mock：暴露 sendGuard 触发按钮（覆盖 Enter/copilotAsk 共用守卫链）
vi.mock('@/components/copilot/SimpleChat', () => ({
  SimpleChat: (props: { sendGuard?: () => string | null }) => (
    <div data-testid="simple-chat">
      <button type="button" data-testid="trigger-send" onClick={() => { props.sendGuard?.(); }}>
        模拟发送
      </button>
    </div>
  ),
}));

vi.mock('@/lib/branchBridge', () => ({ branchApi: { list: vi.fn() } }));

vi.mock('@/lib/project-store', () => ({
  listProjects: vi.fn(),
  createProject: vi.fn(),
  listSshTargetCandidates: vi.fn(),
  validateSshProject: vi.fn(),
  connectSshHost: vi.fn(),
  listSshRemoteDirs: vi.fn(),
}));

vi.mock('@/lib/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/events')>();
  return { ...actual, dispatchPetriEvent: vi.fn() };
});

vi.mock('@/components/desktop/FolderPicker', () => ({
  FolderPicker: () => <div data-testid="folder-picker-stub" />,
}));

const mockListProjects = vi.mocked(listProjects);
const mockBranchList = vi.mocked(branchApi.list);
const mockDispatchPetriEvent = vi.mocked(dispatchPetriEvent);

const projectA: Project = {
  id: 'p_a', name: '阿尔法项目', createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-09T00:00:00Z',
};

// W10-04 — 路由探针：断言 /projects 入口的导航侧效应（DOM data 属性=纯渲染，
// 不做外层变量赋值以满足 react-compiler 纯函数约束）
function PathProbe(): React.ReactElement {
  const loc = useLocation();
  return <div data-testid="path-probe" data-path={loc.pathname} />;
}

function renderWelcome() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <PathProbe />
      <Welcome />
    </MemoryRouter>
  );
}

function mockOnboardingStatus(modelConfigured: boolean, ok = true) {
  return vi.fn((url: string) => {
    if (url.includes('/app/onboarding-status')) {
      return {
        ok,
        json: () => Promise.resolve({
          ok,
          steps: { modelConfigured, hasProject: true, hasConversation: false },
          allDone: false,
        }),
      } as unknown as Response;
    }
    return Promise.reject(new Error('unexpected fetch: ' + url));
  });
}

describe('W10-04 首跑路径断点（welcome 模型拦截 + /projects 入口）', () => {
  beforeEach(() => {
    mockListProjects.mockResolvedValue([projectA]);
    mockBranchList.mockResolvedValue([{ id: 'br_main', name: 'main', isActive: true }] as never);
    mockDispatchPetriEvent.mockClear();
    
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('未配模型时发送被前置拦截：提示直达设置，不进入发送链', async () => {
    vi.stubGlobal('fetch', mockOnboardingStatus(false));
    renderWelcome();
    // 等状态探测完成（fail-open 默认放行 → 探测完成后才拦截）
    await waitFor(() => screen.getByTestId('simple-chat'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(screen.getByTestId('trigger-send'));
    // 拦截提示可见 + 打开设置入口存在
    const banner = await screen.findByTestId('no-model-block');
    expect(banner.textContent).toContain('设置');
    const openSettings = screen.getByTestId('open-settings');
    fireEvent.click(openSettings);
    await waitFor(() => expect(screen.getByTestId('path-probe').getAttribute('data-path')).toBe('/settings'));
    // 项目选择器不被展开（模型拦截优先于项目守卫）
    expect(screen.queryByPlaceholderText('搜索工作区')).toBeNull();
  });

  it('已配模型时发送仍走原项目守卫（未选项目 → 展开选择器）', async () => {
    vi.stubGlobal('fetch', mockOnboardingStatus(true));
    renderWelcome();
    await waitFor(() => screen.getByTestId('simple-chat'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(screen.getByTestId('trigger-send'));
    await screen.findByPlaceholderText('搜索工作区');
    expect(screen.queryByTestId('no-model-block')).toBeNull();
  });

  it('状态探测失败时 fail-open：不拦截发送（维持原项目守卫路径）', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('backend down'))));
    renderWelcome();
    await waitFor(() => screen.getByTestId('simple-chat'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(screen.getByTestId('trigger-send'));
    await screen.findByPlaceholderText('搜索工作区');
    expect(screen.queryByTestId('no-model-block')).toBeNull();
  });

  it('欢迎页给 /projects 一级入口（导航侧效应）', async () => {
    vi.stubGlobal('fetch', mockOnboardingStatus(true));
    renderWelcome();
    await waitFor(() => screen.getByTestId('simple-chat'));
    const entry = screen.getByTestId('projects-entry');
    expect(entry.textContent).toContain('项目管理');
    fireEvent.click(entry);
    await waitFor(() => expect(screen.getByTestId('path-probe').getAttribute('data-path')).toBe('/projects'));
  });
});
