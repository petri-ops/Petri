import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Project } from '@/lib/project-types';
import { RightFileTreeToolbar } from './RightFileTreeToolbar';

afterEach(cleanup);

function makeProject(): Project {
  return {
    id: 'p_tb',
    name: 'Petri',
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
    workspaceKind: 'local',
    workspacePath: '/Users/dev/Petri',
  };
}

const activeFile = {
  path: 'docs/README.md',
  name: 'README.md',
  url: 'http://mock/docs/README.md',
};

function renderToolbar(overrides: Partial<Parameters<typeof RightFileTreeToolbar>[0]> = {}) {
  const callbacks = {
    onChangeFileScope: vi.fn(),
    onRevealBreadcrumbDirectory: vi.fn(),
    onRootClick: vi.fn(),
    onRefresh: vi.fn(),
    onToggleWordWrap: vi.fn(),
    onToggleTreeOpen: vi.fn(),
    onCopyContent: vi.fn(),
    onDownload: vi.fn(),
    onCopyPath: vi.fn(),
    onSearch: vi.fn(),
    onShowInFolder: vi.fn(),
  };
  render(
    <RightFileTreeToolbar
      project={makeProject()}
      activeFile={activeFile}
      fileScope="all"
      workspaceRootName="Petri"
      breadcrumbSegments={['docs', 'README.md']}
      wordWrap
      treeOpen
      canCopyContent
      noticeText=""
      {...callbacks}
      {...overrides}
    />,
  );
  return callbacks;
}

describe('RightFileTreeToolbar（UI-841）', () => {
  it('切换文案为 工作区 / 产物，保留全部既有用例 testid 与 4 枚图标控件', () => {
    renderToolbar();
    expect(screen.getByTestId('files-scope-all').textContent).toBe('工作区');
    expect(screen.getByTestId('files-scope-generated').textContent).toBe('产物');
    expect(screen.getByTestId('file-more-actions-trigger')).toBeTruthy();
    expect(screen.getByTestId('file-wrap-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('file-tree-refresh')).toBeTruthy();
    expect(screen.getByTestId('file-tree-toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('⋮ 菜单包含 5 项动作且可依次触发并自动关闭', () => {
    const cbs = renderToolbar();
    fireEvent.click(screen.getByTestId('file-more-actions-trigger'));
    expect(screen.getByTestId('file-more-actions-menu')).toBeTruthy();
    expect(screen.getByTestId('file-action-copy-content').textContent).toContain('复制内容');
    expect(screen.getByTestId('file-download').textContent).toContain('下载文件');
    expect(screen.getByTestId('file-action-copy-path').textContent).toContain('复制路径');
    expect(screen.getByTestId('file-action-search').textContent).toContain('搜索');
    expect(screen.getByTestId('file-show-in-folder')).toBeTruthy();

    fireEvent.click(screen.getByTestId('file-action-copy-content'));
    expect(cbs.onCopyContent).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('file-more-actions-menu')).toBeNull();

    fireEvent.click(screen.getByTestId('file-more-actions-trigger'));
    fireEvent.click(screen.getByTestId('file-action-search'));
    expect(cbs.onSearch).toHaveBeenCalledTimes(1);
  });

  it('非文本文件禁用 复制内容，并支持 Escape 关闭菜单', () => {
    renderToolbar({ canCopyContent: false });
    fireEvent.click(screen.getByTestId('file-more-actions-trigger'));
    const copyBtn = screen.getByTestId<HTMLButtonElement>('file-action-copy-content');
    expect(copyBtn.disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('file-more-actions-menu')).toBeNull();
  });
});
