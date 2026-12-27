import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/hooks/useInvalidationStream', () => ({
  useInvalidationStream: () => ({ phase: 'connected' }),
}));

vi.mock('@/components/_ProjectionStreamBanner', () => ({
  ProjectionStreamBanner: () => null,
}));

import { BrowserPanel } from './BrowserPanel';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('BrowserPanel（UI-827 单行地址栏与动作契约）', () => {
  it('单行工具栏含对称导航、复制链接、系统浏览器打开与加载细条，不再渲染常驻标题条', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const onUrlChange = vi.fn();

    const { container } = render(
      <BrowserPanel initialUrl="https://example.com/docs" onUrlChange={onUrlChange} />,
    );

    expect(screen.getByRole('button', { name: '后退' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '前进' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '刷新' })).toBeTruthy();
    expect(screen.getByTestId('browser-loading-bar')).toBeTruthy();
    expect(container.querySelector('[class*="browserMetaRow"]')).toBeNull();
    expect(container.textContent).not.toContain('加载中…');

    const copyBtn = screen.getByRole('button', { name: '复制链接' });
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://example.com/docs'));
    expect(await screen.findByRole('button', { name: '已复制链接' })).toBeTruthy();

    const extBtn = screen.getByRole('button', { name: '在系统浏览器打开' });
    fireEvent.click(extBtn);
    expect(openSpy).toHaveBeenCalledWith('https://example.com/docs', '_blank', 'noopener,noreferrer');
  });

  it('拦截非法协议或回环地址并展示友好错误提示', () => {
    const onUrlChange = vi.fn();
    render(<BrowserPanel initialUrl="https://example.com" onUrlChange={onUrlChange} />);

    const input = screen.getByPlaceholderText('输入网址或搜索词');
    fireEvent.change(input, { target: { value: 'javascript:alert(1)' } });
    fireEvent.submit(input.closest('form')!);

    const err = screen.getByTestId('browser-error');
    expect(err.getAttribute('data-error-code')).toBe('blocked_scheme_or_host');
    expect(err.textContent).toContain('仅支持打开 http/https 外部网页或本机报告');
  });

  it('提交合法 https 网址时更新输入框并通知宿主 onUrlChange', () => {
    const onUrlChange = vi.fn();
    render(<BrowserPanel initialUrl="https://example.com" onUrlChange={onUrlChange} />);

    const input = screen.getByPlaceholderText<HTMLInputElement>('输入网址或搜索词');
    fireEvent.change(input, { target: { value: 'https://github.com/petri-ops/petri' } });
    fireEvent.submit(input.closest('form')!);

    expect(onUrlChange).toHaveBeenCalledWith('https://github.com/petri-ops/petri');
    expect(input.value).toBe('https://github.com/petri-ops/petri');
  });
});
