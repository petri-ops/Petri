import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/components/desktop/DesktopSettingsPanel', () => ({
  DesktopSettingsPanel: ({ initialSection }: { initialSection?: string }) => (
    <div data-testid="mock-settings-panel" data-section={initialSection || ''} />
  ),
}));

vi.mock('@/components/backend/BackendStatusProvider', () => ({
  BackendStatusProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/window/WindowShell', () => ({
  WindowShell: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div data-testid="mock-window-shell" data-title={title}>{children}</div>
  ),
}));

import { SettingsWindowPage } from './SettingsWindowPage';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SettingsWindowPage（UI-848 设置独立窗）', () => {
  it('按 query ?section= 归一化并透传给 DesktopSettingsPanel', () => {
    render(
      <MemoryRouter initialEntries={['/window/settings?section=models']}>
        <SettingsWindowPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('mock-window-shell').getAttribute('data-title')).toBe('设置');
    expect(screen.getByTestId('mock-settings-panel').getAttribute('data-section')).toBe('models');
  });

  it('非法 section 归一到默认 appearance', () => {
    render(
      <MemoryRouter initialEntries={['/window/settings?section=nonexistent']}>
        <SettingsWindowPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('mock-settings-panel').getAttribute('data-section')).toBe('appearance');
  });
});
