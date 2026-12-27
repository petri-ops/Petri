import { describe, expect, it } from 'vitest';
import {
  WORKSPACE_TREE_DRAG_MIME,
  buildDroppedWorkspaceContextItem,
  readTreeDragItem,
  resolveWorkspaceRelativePath,
} from './workspaceDrop';

describe('workspaceDrop（UI-839）', () => {
  it('resolveWorkspaceRelativePath：POSIX 命中与严格边界校验', () => {
    expect(resolveWorkspaceRelativePath('/Users/a/proj/docs/README.md', '/Users/a/proj')).toBe('docs/README.md');
    expect(resolveWorkspaceRelativePath('/Users/a/proj/README.md', '/Users/a/proj/')).toBe('README.md');
    // 前缀相似但非子目录，不得误判
    expect(resolveWorkspaceRelativePath('/Users/a/proj2/README.md', '/Users/a/proj')).toBeNull();
    // 根目录自身或逃逸路径拒绝
    expect(resolveWorkspaceRelativePath('/Users/a/proj', '/Users/a/proj')).toBeNull();
    expect(resolveWorkspaceRelativePath('/Users/a/proj/../secret.txt', '/Users/a/proj')).toBeNull();
    expect(resolveWorkspaceRelativePath('/Users/a/proj/./a.txt', '/Users/a/proj')).toBeNull();
    expect(resolveWorkspaceRelativePath('/Users/a/proj/a\0.txt', '/Users/a/proj')).toBeNull();
  });

  it('resolveWorkspaceRelativePath：Windows 盘符大小写与反斜杠兼容', () => {
    expect(resolveWorkspaceRelativePath('c:\\Users\\dev\\Petri\\docs\\a.png', 'C:/Users/dev/Petri')).toBe('docs/a.png');
    expect(resolveWorkspaceRelativePath('D:\\Other\\a.png', 'C:\\Users\\dev\\Petri')).toBeNull();
  });

  it('readTreeDragItem：解析有效载荷并拒绝损坏或越界路径', () => {
    const valid = {
      types: [WORKSPACE_TREE_DRAG_MIME],
      getData: () => JSON.stringify({ path: 'docs/guide.md', name: 'guide.md', type: 'file' }),
    };
    expect(readTreeDragItem(valid)).toEqual({ path: 'docs/guide.md', name: 'guide.md', type: 'file' });

    const escape = {
      types: [WORKSPACE_TREE_DRAG_MIME],
      getData: () => JSON.stringify({ path: '../etc/passwd', name: 'passwd', type: 'file' }),
    };
    expect(readTreeDragItem(escape)).toBeNull();

    const wrongMime = { types: ['Files'], getData: () => '' };
    expect(readTreeDragItem(wrongMime)).toBeNull();
  });

  it('buildDroppedWorkspaceContextItem：文件→短链、目录→文件夹引用、图片→缩略图引用', () => {
    const fileItem = buildDroppedWorkspaceContextItem({
      projectId: 'p1',
      relativePath: 'docs/README.md',
    });
    expect(fileItem.kind).toBe('file');
    expect(fileItem.label).toBe('README.md');
    expect(fileItem.source).toBe('docs');
    expect(fileItem.lines).toEqual(['【引用文件】', '> path：docs/README.md']);

    const dirItem = buildDroppedWorkspaceContextItem({
      projectId: 'p1',
      relativePath: 'src/components',
      type: 'dir',
    });
    expect(dirItem.kind).toBe('folder');
    expect(dirItem.label).toBe('components/');
    expect(dirItem.lines).toEqual(['【引用文件夹 src/components/】']);

    const imgItem = buildDroppedWorkspaceContextItem({
      projectId: 'p1',
      relativePath: 'figures/umap.png',
    });
    expect(imgItem.kind).toBe('image');
    expect(imgItem.group).toBe('image');
    expect(imgItem.label).toBe('umap.png');
    expect(imgItem.lines[0]).toBe('【引用图片 umap.png】');
    expect(imgItem.lines[2]).toBe('> path: figures/umap.png');
  });
});
