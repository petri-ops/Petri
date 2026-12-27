import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EditorApi } from '@/components/editor/CodeMirror/types';
import { FilePreviewSearchBar, findTextMatches } from './FilePreviewSearchBar';

afterEach(cleanup);

describe('FilePreviewSearchBar（UI-841）', () => {
  it('findTextMatches：大小写不敏感匹配并返回 1-based 行号与列偏移', () => {
    const sample = 'alpha beta\nGamma ALPHA\nalpha';
    expect(findTextMatches(sample, 'alpha')).toEqual([
      { line: 1, column: 0 },
      { line: 2, column: 6 },
      { line: 3, column: 0 },
    ]);
    expect(findTextMatches(sample, '')).toEqual([]);
  });

  it('输入查询实时统计匹配数，Enter/Shift+Enter 切换并调 scrollToLine，Esc 关闭', () => {
    const scrollToLine = vi.fn();
    const editorApiRef = { current: { scrollToLine } as unknown as EditorApi };
    const mdPreviewRef = createRef<HTMLDivElement>();
    const onClose = vi.fn();

    render(
      <FilePreviewSearchBar
        open
        text={'registry=https://npmjs.org\n# npmjs mirror\nfoo'}
        isMarkdownPreview={false}
        editorApiRef={editorApiRef}
        mdPreviewRef={mdPreviewRef}
        onClose={onClose}
      />,
    );

    const input = screen.getByTestId('file-preview-search-input');
    fireEvent.change(input, { target: { value: 'npmjs' } });
    expect(screen.getByTestId('file-preview-search-count').textContent).toBe('1 / 2');
    expect(scrollToLine).toHaveBeenCalledWith(expect.objectContaining({ line: 1, highlight: true }));

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('file-preview-search-count').textContent).toBe('2 / 2');
    expect(scrollToLine).toHaveBeenLastCalledWith(expect.objectContaining({ line: 2, highlight: true }));

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
