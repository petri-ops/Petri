import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@/lib/project-types';
import type { ActiveWorkspaceFile } from './types';

globalThis.fetch = vi.fn(() =>
  Promise.resolve(
    new Response(
      JSON.stringify({ ok: true, entries: [], total: 0, truncated: false }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  ),
);

vi.mock('@/lib/desktopBridge', () => ({ getBridge: () => null }));
vi.mock('./WorkspaceFilePreview', () => ({ WorkspaceFilePreview: () => <div>preview</div> }));
vi.mock('./FileTreeList', () => ({ FileTreeList: () => <div>tree-rows</div> }));
vi.mock('@/components/work-surface/GeneratedFilesSurface', () => ({
  GeneratedFilesSurface: ({
    conversationId,
    onOpenFile,
  }: {
    conversationId: string | null;
    onOpenFile: (file: ActiveWorkspaceFile) => void;
  }) => (
    <div data-testid="mock-generated-surface" data-conv={conversationId ?? ''}>
      <button
        type="button"
        onClick={() =>
          onOpenFile({
            name: 'report.md',
            path: 'out/report.md',
            url: 'http://mock/out/report.md',
          })
        }
      >
        打开生成文件
      </button>
    </div>
  ),
}));

import { RightFileTree } from './RightFileTree';

function makeProject(): Project {
  return {
    id: 'p_scope',
    name: '项目',
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
    workspaceKind: 'local',
    workspacePath: '/tmp/ws',
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('RightFileTree 全部 / 本次生成筛选切换', () => {
  it('默认「全部」不挂载 GeneratedFilesSurface；切到「本次生成」复用该面板，点开文件自动切回「全部」', () => {
    const onOpenFile = vi.fn();
    render(
      <RightFileTree
        project={makeProject()}
        active
        conversationId="conv-42"
        openFiles={[]}
        activeFile={null}
        onOpenFile={onOpenFile}
        onActivateFile={vi.fn()}
        onCloseFiles={vi.fn()}
        onReorderFiles={vi.fn()}
        onRenameFile={vi.fn()}
        onReopenFile={vi.fn()}
      />,
    );

    const allTab = screen.getByTestId('files-scope-all');
    const genTab = screen.getByTestId('files-scope-generated');
    expect(allTab.getAttribute('aria-selected')).toBe('true');
    expect(genTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.queryByTestId('mock-generated-surface')).toBeNull();
    expect(screen.getByTestId('file-tree-refresh')).toBeTruthy();

    fireEvent.click(genTab);
    expect(genTab.getAttribute('aria-selected')).toBe('true');
    expect(allTab.getAttribute('aria-selected')).toBe('false');
    const surface = screen.getByTestId('mock-generated-surface');
    expect(surface.getAttribute('data-conv')).toBe('conv-42');
    expect(screen.queryByTestId('file-tree-refresh')).toBeNull();

    // 点击「本次生成」里的文件打开：转发 onOpenFile 并切回「全部」展示文件预览
    fireEvent.click(screen.getByText('打开生成文件'));
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'out/report.md' }));
    expect(allTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('mock-generated-surface')).toBeNull();
  });
});
