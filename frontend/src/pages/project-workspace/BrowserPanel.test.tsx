import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

type InvalidationCallback = (info: { domain: string; payload?: unknown }) => void;
let invalidationListener: InvalidationCallback | null = null;

vi.mock('@/hooks/useInvalidationStream', () => ({
  useInvalidationStream: (_enabled: boolean, onEvent?: InvalidationCallback) => {
    invalidationListener = onEvent ?? null;
    return { phase: 'connected' };
  },
}));

vi.mock('@/components/_ProjectionStreamBanner', () => ({
  ProjectionStreamBanner: () => null,
}));

import { BrowserPanel } from './BrowserPanel';

beforeEach(() => {
  invalidationListener = null;
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ ok: true, control: null }),
  })));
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

  it('M2 (UI-847): 默认空闲态不渲染接管条；点击接管与完成交还正确切换并响应登录墙/注入告警推送', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes('/takeover/start')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            ok: true,
            control: {
              owner: 'human',
              active: true,
              reason: 'manual',
              message: '人工接管中',
              url: 'https://example.com',
              takenAt: Date.now(),
              lastActivityAt: Date.now(),
              idleTimeoutMs: 120_000,
              remainingMs: 118_000,
              lastOutcome: null,
              lastBarrier: null,
              lastSecurity: null,
              waitingActions: 0,
              historyCount: 1,
            },
          }),
        });
      }
      if (String(url).includes('/takeover/release')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            ok: true,
            control: {
              owner: 'agent',
              active: false,
              reason: null,
              message: '',
              url: 'https://example.com',
              takenAt: null,
              lastActivityAt: null,
              idleTimeoutMs: 120_000,
              remainingMs: 0,
              lastOutcome: 'completed',
              lastBarrier: null,
              lastSecurity: null,
              waitingActions: 0,
              historyCount: 2,
            },
          }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, control: null }) });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<BrowserPanel initialUrl="https://example.com" onUrlChange={vi.fn()} />);

    expect(screen.queryByTestId('browser-takeover-banner')).toBeNull();
    expect(screen.queryByTestId('browser-security-notice')).toBeNull();

    // 主动接管
    fireEvent.click(screen.getByTestId('browser-takeover-toggle'));
    const banner = await screen.findByTestId('browser-takeover-banner');
    expect(banner.textContent).toContain('人工接管中');
    expect(banner.textContent).toContain('其他任务继续');

    // 点击「完成并交还」
    fireEvent.click(screen.getByTestId('browser-takeover-release'));
    await waitFor(() => expect(screen.queryByTestId('browser-takeover-banner')).toBeNull());

    // 后端推送登录墙自动接管 + 网页注入消毒告警
    invalidationListener?.({
      domain: 'browser-connector',
      payload: {
        kind: 'browser-control',
        control: {
          owner: 'human',
          active: true,
          reason: 'auth_wall',
          message: '检测到登录墙',
          url: 'https://portal.example.org/login',
          takenAt: Date.now(),
          lastActivityAt: Date.now(),
          idleTimeoutMs: 120_000,
          remainingMs: 115_000,
          lastOutcome: null,
          lastBarrier: { detected: true, kind: 'auth_wall', requiresHumanTakeover: true },
          lastSecurity: { sanitized: true, injectionDetected: true, injectionSignals: ['instruction_override', 'hidden_unicode'] },
          waitingActions: 1,
          historyCount: 3,
        },
      },
    });

    const authBanner = await screen.findByTestId('browser-takeover-banner');
    expect(authBanner.getAttribute('data-reason')).toBe('auth_wall');
    expect(authBanner.textContent).toContain('登录墙需要你操作');

    const secNotice = await screen.findByTestId('browser-security-notice');
    expect(secNotice.textContent).toContain('已消毒疑似网页注入指令（2 类信号已隔离）');
    fireEvent.click(screen.getByRole('button', { name: '关闭安全提示' }));
    expect(screen.queryByTestId('browser-security-notice')).toBeNull();
  });
});
