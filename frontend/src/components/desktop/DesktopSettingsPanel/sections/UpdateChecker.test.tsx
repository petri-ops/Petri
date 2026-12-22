import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UpdateChecker } from './UpdateChecker';

const useAutoUpdateMock = vi.fn<() => ReturnType<typeof autoUpdateState>>();

vi.mock('@/hooks/useAutoUpdate', () => ({
  useAutoUpdate: () => useAutoUpdateMock(),
}));

type DesktopGlobal = { petriDesktop?: { updater?: unknown } };

function autoUpdateState(overrides: Record<string, unknown> = {}) {
  return {
    checking: false,
    available: false,
    availableVersion: '',
    releaseNotes: '',
    downloading: false,
    progress: null,
    downloaded: false,
    error: '',
    upToDate: false,
    installing: false,
    rollbackVersion: '',
    rollingBack: false,
    check: vi.fn(),
    download: vi.fn(),
    install: vi.fn(),
    rollback: vi.fn(),
    ...overrides,
  };
}

describe('UpdateChecker hooks order', () => {
  beforeEach(() => {
    useAutoUpdateMock.mockReset();
    useAutoUpdateMock.mockReturnValue(autoUpdateState());
    delete (window as unknown as DesktopGlobal).petriDesktop;
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as DesktopGlobal).petriDesktop;
  });

  // 回归门：useAutoUpdate() 必须无条件调用。修复前它排在 `if (!updater) return null`
  // 之后——桥在两次渲染间出现/消失时 hook 数量变化，React 卸载整棵树。
  it('桥缺失时仍调用 useAutoUpdate（hook 调用无条件）并渲染为空', () => {
    const { container } = render(<UpdateChecker />);
    expect(useAutoUpdateMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('');
  });

  it('桥在位时渲染更新区块', () => {
    (window as unknown as DesktopGlobal).petriDesktop = { updater: { check: vi.fn() } };
    const { container } = render(<UpdateChecker />);
    expect(useAutoUpdateMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.petri-update-section')).toBeTruthy();
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
  });

  it('显示更新说明与回滚入口，点击回滚调用 rollback', () => {
    (window as unknown as DesktopGlobal).petriDesktop = { updater: { check: vi.fn() } };
    const rollback = vi.fn();
    useAutoUpdateMock.mockReturnValue(autoUpdateState({
      available: true,
      availableVersion: '0.0.7',
      releaseNotes: '- 修复 A\n- 修复 B',
      rollbackVersion: '0.0.6',
      rollback,
    }));
    render(<UpdateChecker />);
    expect(screen.getByTestId('update-release-notes').textContent).toContain('修复 A');
    const btn = screen.getByRole('button', { name: '回滚到 v0.0.6' });
    btn.click();
    expect(rollback).toHaveBeenCalled();
  });
});
