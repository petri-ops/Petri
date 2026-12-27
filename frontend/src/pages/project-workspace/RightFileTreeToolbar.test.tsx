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
    onToggleWordWrap: vi.fn(),
    onToggleTreeOpen: vi.fn(),
    onCopyContent: vi.fn(),
    onDownload: vi.fn(),
    onCopyPath: vi.fn(),
    onSearch: vi.fn(),
    onShowInFolder: vi.fn(),
    onToggleMdToc: vi.fn(),
    onToggleMdView: vi.fn(),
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

describe('RightFileTreeToolbar（UI-841 / UI-842）', () => {
  it('面包屑仅展示根目录与父目录不重复文件名，且顶栏不再渲染刷新钮', () => {
    renderToolbar();
    expect(screen.getByTestId('files-scope-all').textContent).toBe('工作区');
    expect(screen.getByTestId('files-scope-generated').textContent).toBe('产物');
    expect(screen.getByText('Petri')).toBeTruthy();
    expect(screen.getByText('docs')).toBeTruthy();
    expect(screen.queryByText('README.md')).toBeNull();
    expect(screen.getByTestId('file-more-actions-trigger')).toBeTruthy();
    expect(screen.getByTestId('file-wrap-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByTestId('file-tree-refresh')).toBeNull();
    expect(screen.getByTestId('file-tree-toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('UI-842 Markdown 预览态托管目录与编辑钮并隐藏软换行，编辑态恢复软换行', () => {
    const cbs = renderToolbar({
      previewControls: {
        supportsWordWrap: false,
        isMarkdownReady: true,
        mdView: 'preview',
        hasMdToc: true,
        mdTocOpen: true,
      },
    });
    expect(screen.getByTestId('md-toc-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('md-view-toggle').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('file-wrap-toggle')).toBeNull();
    fireEvent.click(screen.getByTestId('md-toc-toggle'));
    fireEvent.click(screen.getByTestId('md-view-toggle'));
    expect(cbs.onToggleMdToc).toHaveBeenCalledTimes(1);
    expect(cbs.onToggleMdView).toHaveBeenCalledTimes(1);

    cleanup();
    renderToolbar({
      previewControls: {
        supportsWordWrap: true,
        isMarkdownReady: true,
        mdView: 'edit',
        hasMdToc: false,
        mdTocOpen: false,
      },
    });
    expect(screen.queryByTestId('md-toc-toggle')).toBeNull();
    expect(screen.getByTestId('md-view-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('file-wrap-toggle')).toBeTruthy();
  });

  it('UI-842 代码态仅显示软换行，不显示目录与编辑钮', () => {
    renderToolbar({
      previewControls: {
        supportsWordWrap: true,
        isMarkdownReady: false,
        mdView: 'preview',
        hasMdToc: false,
        mdTocOpen: false,
      },
    });
    expect(screen.queryByTestId('md-toc-toggle')).toBeNull();
    expect(screen.queryByTestId('md-view-toggle')).toBeNull();
    expect(screen.getByTestId('file-wrap-toggle')).toBeTruthy();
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
