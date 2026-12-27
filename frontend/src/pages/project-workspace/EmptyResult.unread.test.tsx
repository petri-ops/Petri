// UI-446 v4 — 工作台空态「审阅」磁贴计数徽章（红绿先行：与 v3 圆点同位，升格为计数）。
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmptyResult } from './EmptyResult';

vi.mock('@/components/icons/Icon', () => ({
  Icon: ({ name }: { name: string }) => <i data-testid={`icon-${name}`} />,
}));

afterEach(cleanup);

describe('EmptyResult 审阅磁贴计数徽章（UI-446 v4）', () => {
  it('reviewCount>0 → 审阅磁贴渲染计数徽章', () => {
    render(<EmptyResult reviewCount={2} onOpenReview={() => {}} />);
    expect(screen.getByTestId('review-tile-count').textContent).toBe('2');
  });

  it('reviewCount 缺省/0 → 不渲染', () => {
    render(<EmptyResult onOpenReview={() => {}} />);
    expect(screen.queryByTestId('review-tile-count')).toBeNull();
    render(<EmptyResult reviewCount={0} onOpenReview={() => {}} />);
    expect(screen.queryByTestId('review-tile-count')).toBeNull();
  });

  it('其余磁贴不受影响（不误挂徽章）', () => {
    render(<EmptyResult reviewCount={2} onOpenReview={() => {}} onOpenFiles={() => {}} />);
    expect(screen.queryByTestId('files-tile-count')).toBeNull();
    expect(screen.getByText('文件')).toBeTruthy();
  });

  it('空态仅保留 4 张高频卡（文件/审阅/浏览器/侧边聊天）且保留 recentPanel 与 reviewStat 徽章', () => {
    render(
      <EmptyResult
        onOpenFiles={() => {}}
        onOpenReview={() => {}}
        onOpenBrowser={() => {}}
        onOpenChat={() => {}}
        recentPanel="files"
        reviewCount={3}
        reviewStat={{ added: 12, removed: 4 }}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(4);
    expect(screen.getByText('文件')).toBeTruthy();
    expect(screen.getByText('审阅')).toBeTruthy();
    expect(screen.getByText('浏览器')).toBeTruthy();
    expect(screen.getByText('侧边聊天')).toBeTruthy();
    expect(screen.queryByText('工作流')).toBeNull();
    expect(screen.queryByText('3D 模型')).toBeNull();
    expect(screen.queryByText('指挥中心')).toBeNull();
    expect(screen.getByTestId('recent-files').textContent).toBe('上次使用');
    expect(screen.getByTestId('review-tile-count').textContent).toContain('+12');
  });
});
