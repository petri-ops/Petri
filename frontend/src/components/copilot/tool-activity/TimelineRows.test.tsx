import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TimelineRows } from './TimelineRows';
import { imageStripLayout } from '../SimpleChat/WorkspaceImageStrip';
import type { ToolActivityItem } from '../toolActivity';
import { ConversationTimeline } from '../ConversationTimeline';

afterEach(cleanup);

function read(key: string, path = `图表/${key}.png`): ToolActivityItem {
  return { key, name: 'read_image', status: 'success', actionLabel: '已读取', actionDetail: path };
}

describe('会话过程布局', () => {
  it('同一组竖图宽栏等高，窄栏均分为三排，取整不累积误差', () => {
    const ratios = Array.from({ length: 12 }, (_, i) => i % 2 ? 0.68 : 0.54);
    for (const [width, count] of [[835, 12], [295, 4]]) {
      const sizes = imageStripLayout(ratios, width);
      for (let i = 0; i < sizes.length; i += count) {
        const row = sizes.slice(i, i + count);
        expect(new Set(row.map(x => x.height)).size).toBe(1);
        expect(row.reduce((n, x) => n + x.width, 0) + (count - 1) * 6).toBe(width);
      }
    }
  });

  it('中栏切换侧栏时，即使两排比例不同也对齐边缘', () => {
    const ratios = [0.54, 0.54, 0.68, 0.54, 0.54, 0.68, 0.68, 0.54, 0.57, 0.57, 0.68, 0.68];
    const sizes = imageStripLayout(ratios, 539);
    const lineWidth = (start: number) => sizes.slice(start, start + 6).reduce((n, x) => n + x.width, 0);
    expect(lineWidth(0)).toBe(lineWidth(6));
    expect(sizes.every(size => size.height <= 132)).toBe(true);
  });

  it('图片、明细独立开合，原图可翻页并还原键盘焦点', () => {
    const items = Array.from({ length: 12 }, (_, i) => read(String(i)));
    render(<TimelineRows items={items} projectId="p1" />);
    expect(screen.getAllByRole('img')).toHaveLength(12);
    const trigger = screen.getByRole('button', { name: '放大查看 2.png' });
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    expect(screen.getByTestId('sc-preview-counter').textContent).toContain('3/12');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByTestId('sc-preview-counter').textContent).toContain('4/12');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(screen.getByLabelText('显示读图记录'));
    expect(screen.getAllByTestId('qoder-row-head')).toHaveLength(12);
    fireEvent.click(screen.getByText('已查看 12 张图像'));
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('失效缩略图不进入翻页，重复路径保留各自的位置', () => {
    render(<TimelineRows items={[read('a'), read('b'), read('c', '图表/a.png')]} projectId="p1" />);
    fireEvent.error(screen.getByAltText('b.png'));
    expect(screen.getByLabelText('图片不可用 · b.png').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getAllByLabelText('放大查看 a.png')[1]);
    expect(screen.getByTestId('sc-preview-counter').textContent).toContain('2/2');
  });

  it('只合并连续成功的读取，失败、命令和非工作区地址保留原位', () => {
    const files = ['a', 'b', 'c'].map(k => ({ ...read(k), name: 'workspace_read', actionDetail: `src/${k}.ts` }));
    const rows = [...files, { ...read('bad'), status: 'error' as const }, { ...read('exec'), name: 'workspace_exec' },
      read('remote', 'https://example.org/x.png'), read('job', 'job-1'), read('traversal', '../x.png')];
    render(<TimelineRows items={rows} projectId="p1" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getAllByTestId('qoder-row-head')).toHaveLength(5);
    fireEvent.click(screen.getByText('已读取文件 3 次'));
    expect(screen.getAllByTestId('qoder-row-head')).toHaveLength(8);
    expect(screen.getByTitle('src/a.ts').textContent).toBe('src/a.ts');
  });

  it('折叠摘要提示异常，展开前不加载缩略图', () => {
    render(<ConversationTimeline projectId="p1" segments={[{ kind: 'tools', iteration: 1,
      activities: [read('a'), { ...read('b'), status: 'denied' }], state: 'settled',
      groups: [], totalCount: 2, failedCount: 0, runningCount: 0, durationMs: 98,
    }]} />);
    const button = screen.getByLabelText('展开执行过程');
    expect(button.getAttribute('aria-description')).toBe('部分操作未完成');
    expect(screen.queryByAltText('a.png')).toBeNull();
    fireEvent.click(button);
    expect(screen.getByAltText('a.png')).toBeTruthy();
    expect(screen.queryByAltText('b.png')).toBeNull();
  });
});
