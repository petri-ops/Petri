import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceBanners } from './WorkspaceBanners';

afterEach(cleanup);

function baseProps() {
  return {
    showRuntimeBanner: false,
    runtimeBannerMessage: 'R 运行时未安装',
    compactLayout: false,
    onShowPlugins: vi.fn(),
    workspaceNotice: '',
    error: '',
  };
}

describe('WorkspaceBanners (HOST-REFACTOR-F2)', () => {
  it('无内容时不渲染任何横幅', () => {
    render(<WorkspaceBanners {...baseProps()} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('运行时缺失横幅点击走插件商店入口', () => {
    const props = { ...baseProps(), showRuntimeBanner: true };
    render(<WorkspaceBanners {...props} />);
    expect(screen.getByText('R 运行时未安装')).toBeTruthy();
    fireEvent.click(screen.getByText('去插件商店安装'));
    expect(props.onShowPlugins).toHaveBeenCalledTimes(1);
  });

  it('轻提示与瞬时错误各自呈现', () => {
    render(<WorkspaceBanners {...baseProps()} workspaceNotice="提示文案" error="timeout" />);
    expect(screen.getByRole('status').textContent).toBe('提示文案');
    expect(screen.getByRole('alert').textContent).toContain('数据刷新暂时失败：timeout');
  });
});
