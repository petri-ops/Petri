import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import type { Project } from '@/lib/project-types';
import type { ActiveWorkspaceFile } from './types';

// UI-399 回归 — 切换文件不得触发整树重拉。
// 根因历史：refreshFiles 闭包捕获 activeFile?.path → 切文件改其身份 →
// 初始加载 effect 重跑（setLoading(true) 闪屏 + 整树重拉 + refreshVersion++
// 令所有已展开目录重新 loadDir）——ssh 项目下每次点开文件都是 N 个目录的网络往返。

const treeCalls: string[] = [];

globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/tree')) {
    treeCalls.push(url);
    return Promise.resolve(new Response(JSON.stringify({
      ok: true,
      entries: [
        { name: 'a.txt', type: 'file', path: 'a.txt', size: 10, modifiedAt: 1700000000000 },
        { name: 'src', type: 'dir', path: 'src' },
      ],
      total: 2,
      truncated: false,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  }
  return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
});

vi.mock('@/lib/desktopBridge', () => ({ getBridge: () => null }));
vi.mock('./WorkspaceFilePreview', () => ({ WorkspaceFilePreview: () => <div>preview</div> }));
vi.mock('./FileTreeList', () => ({ FileTreeList: () => <div>tree-rows</div> }));

import { RightFileTree } from './RightFileTree';

function makeProject(): Project {
  return {
    id: 'p_ssh1',
    name: 'ssh 项目',
    createdAt: '2026-09-17T00:00:00Z',
    updatedAt: '2026-09-17T00:00:00Z',
    workspaceKind: 'ssh',
    sshHost: 'wsl',
    workspacePath: '/home/devah/proj',
  };
}

function makeFile(name: string): ActiveWorkspaceFile {
  return {
    name,
    path: `src/${name}`,
    url: `http://mock/workspaces/p_ssh1/file?path=src/${name}`,
  };
}

function renderTree(activeFile: ActiveWorkspaceFile | null) {
  return render(
    <RightFileTree
      project={makeProject()}
      active
      openFiles={activeFile ? [activeFile] : []}
      activeFile={activeFile}
      onOpenFile={() => {}}
      onActivateFile={() => {}}
      onCloseFiles={() => {}}
      onReorderFiles={() => {}}
      onRenameFile={() => {}}
      onReopenFile={() => {}}
    />
  );
}

afterEach(() => {
  cleanup();
  treeCalls.length = 0;
  vi.clearAllMocks();
});

describe('RightFileTree 文件栏布局 (UI-820)', () => {
  it('未打开文件时文件树占满面板，打开后恢复可调整分栏', async () => {
    const empty = renderTree(null);
    await empty.findByText('tree-rows');
    expect(empty.getByRole('complementary').style.width).toBe('100%');
    expect(empty.queryByTitle('拖拽调整文件树宽度')).toBeNull();
    empty.unmount();

    const split = renderTree(makeFile('demo.md'));
    await split.findByText('tree-rows');
    expect(split.getByRole('complementary').style.width).not.toBe('100%');
    expect(split.getByTitle('拖拽调整文件树宽度')).toBeTruthy();
  });
});

describe('RightFileTree 刷新触发面 (UI-399)', () => {
  it('切换活动文件不触发树请求；projectWorkspaceChanged 才触发', async () => {
    // 挂载即两次根拉取（初始加载 effect + 面板激活 effect，既有行为，幂等无害）
    const view = renderTree(null);
    await waitFor(() => expect(treeCalls.length).toBe(2), { timeout: 2000 });

    // 点击文件 A：树请求计数不得增长（旧行为会 +2：根分页 + 签名目录）
    view.rerender(
      <RightFileTree
        project={makeProject()}
        active
        openFiles={[makeFile('a.txt')]}
        activeFile={makeFile('a.txt')}
        onOpenFile={() => {}}
        onActivateFile={() => {}}
        onCloseFiles={() => {}}
        onReorderFiles={() => {}}
        onRenameFile={() => {}}
        onReopenFile={() => {}}
      />
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(treeCalls.length).toBe(2);

    // 切到文件 B：同样不刷新
    view.rerender(
      <RightFileTree
        project={makeProject()}
        active
        openFiles={[makeFile('a.txt'), makeFile('b.txt')]}
        activeFile={makeFile('b.txt')}
        onOpenFile={() => {}}
        onActivateFile={() => {}}
        onCloseFiles={() => {}}
        onReorderFiles={() => {}}
        onRenameFile={() => {}}
        onReopenFile={() => {}}
      />
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(treeCalls.length).toBe(2);

    // agent 写档广播：树刷新恢复（根分页 + 活动文件签名目录 = 2 次）
    dispatchPetriEvent(petriEvents.projectWorkspaceChanged, { projectId: 'p_ssh1', source: 'agent' });
    await waitFor(() => expect(treeCalls.length).toBe(4), { timeout: 2000 });
    expect(treeCalls[2]).toContain('prefix=');
    expect(treeCalls[3]).toContain('prefix=src');
  });

  it('C-47 方向 A — 本地 2s 轮询只做签名对账，不重建树（根拉取数不增长）', async () => {
    vi.useFakeTimers();
    try {
      const localProject: Project = { ...makeProject(), id: 'p_local1', workspaceKind: 'local' };
      const view = render(
        <RightFileTree
          project={localProject}
          active
          openFiles={[makeFile('a.txt')]}
          activeFile={makeFile('a.txt')}
          onOpenFile={() => {}}
          onActivateFile={() => {}}
          onCloseFiles={() => {}}
          onReorderFiles={() => {}}
          onRenameFile={() => {}}
          onReopenFile={() => {}}
        />
      );
      await vi.advanceTimersByTimeAsync(1);
      const rootFetches = () => treeCalls.filter((u) => /prefix=(&|$)/.test(u)).length;
      const rootAfterMount = rootFetches();
      expect(rootAfterMount).toBeGreaterThan(0);

      // 两个轮询 tick（C-47 症状=每个 tick 一次 offset=0 根拉取重建树+重置续拉游标）
      await vi.advanceTimersByTimeAsync(2000);
      await vi.advanceTimersByTimeAsync(2000);
      expect(rootFetches(), '方向 A：轮询零根拉取（树不重建、游标不重置）').toBe(rootAfterMount);
      // 签名对账仍在跑（每 tick 一次活动文件目录请求）
      const sigFetches = treeCalls.filter((u) => u.includes('prefix=src')).length;
      expect(sigFetches).toBeGreaterThanOrEqual(2);

      // 结构事件仍全量重建（agent 写档）
      dispatchPetriEvent(petriEvents.projectWorkspaceChanged, { projectId: 'p_local1', source: 'agent' });
      await vi.advanceTimersByTimeAsync(1);
      expect(rootFetches(), '结构变更事件保留整树重拉语义').toBe(rootAfterMount + 1);
      void view;
    } finally {
      vi.useRealTimers();
      cleanup();
    }
  });
});
