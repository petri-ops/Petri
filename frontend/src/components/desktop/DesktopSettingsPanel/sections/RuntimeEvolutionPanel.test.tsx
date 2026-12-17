import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RuntimeEvolutionPanel } from './RuntimeEvolutionPanel';

afterEach(() => {
  cleanup();
  delete (window as { petri?: unknown }).petri;
  delete (window as { petriDesktop?: unknown }).petriDesktop;
});

function installBridge(overrides: Record<string, unknown> = {}) {
  const listeners: Array<(evt: Record<string, unknown>) => void> = [];
  const switchSpy = vi.fn(() => Promise.resolve({ ok: true, version: '1.1.0' }));
  const rollbackSpy = vi.fn(() => Promise.resolve({ ok: true, version: '1.0.0' }));
  const statusSpy = vi.fn(() =>
    Promise.resolve({
    ok: true,
    current: { version: '1.0.0', previous: '0.9.0' },
    activeSlot: { version: '1.0.0', digest: 'd'.repeat(64) },
    slots: [
      { version: '1.0.0', verified: true },
      { version: '1.1.0', verified: true },
    ],
    switching: false,
    lastSwitch: { version: '1.0.0', mode: 'dual-port', at: '2026-12-17T00:00:00.000Z' },
    dualPort: { activePort: 3001, switching: false, lastSwitch: null },
    }),
  );
  const evolveStatusSpy = vi.fn(() =>
    Promise.resolve({
    ok: true,
    running: false,
    lastRun: null,
    history: [{ version: '1.1.0', ok: false, code: 'canary_failed', rolledBack: true, at: '2026-12-17T01:00:00.000Z', evidencePath: '/tmp/ev.json' }],
    evidenceDir: '/tmp/evidence',
    }),
  );
  const hotswap = {
    status: statusSpy,
    switch: switchSpy,
    rollback: rollbackSpy,
    evolveStatus: evolveStatusSpy,
    evolveRun: vi.fn(() => Promise.resolve({ ok: true })),
    onEvent: (cb: (evt: Record<string, unknown>) => void) => {
      listeners.push(cb);
      return () => {
        const idx = listeners.indexOf(cb);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    },
    ...overrides,
  };
  (window as { petri?: unknown }).petri = { hotswap };
  return { switchSpy, rollbackSpy, statusSpy, evolveStatusSpy, listeners };
}

describe('RuntimeEvolutionPanel', () => {
  it('无桌面桥时诚实提示不可用', () => {
    render(<RuntimeEvolutionPanel />);
    expect(screen.getByTestId('runtime-evolution-unavailable')).toBeTruthy();
  });

  it('展示当前槽/候选/端口/自进化记录，并支持双端口切换与回滚', async () => {
    const { switchSpy, rollbackSpy, listeners } = installBridge();
    render(<RuntimeEvolutionPanel />);
    await waitFor(() => expect(screen.getByTestId('runtime-active-version').textContent).toContain('v1.0.0'));
    expect(screen.getByTestId('runtime-active-port').textContent).toContain(':3001');
    await waitFor(() => expect(screen.getByTestId('runtime-evolve-list').textContent).toContain('canary_failed'));
    expect(screen.getByTestId('runtime-evolve-dir').textContent).toContain('/tmp/evidence');

    const select = screen.getByTestId<HTMLSelectElement>('runtime-candidate-select');
    await waitFor(() => expect(select.value).toBe('1.1.0'));
    fireEvent.click(screen.getByTestId('runtime-switch-button'));
    await waitFor(() => expect(switchSpy).toHaveBeenCalledWith('1.1.0', { mode: 'dual-port', reason: 'settings-ui' }));
    await waitFor(() => expect(screen.getByTestId('runtime-action-message').textContent).toContain('已切换到 v1.1.0'));

    fireEvent.click(screen.getByTestId('runtime-rollback-button'));
    await waitFor(() => expect(rollbackSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('runtime-action-message').textContent).toContain('已回滚到 v1.0.0'));

    // 进度事件推送
    listeners.forEach((cb) => cb({ type: 'dual_active', version: '1.1.0', fromPort: 3001, toPort: 3002 }));
    await waitFor(() => expect(screen.getByTestId('runtime-events-list').textContent).toContain('dual_active'));
  });

  it('无候选与无 previous 时操作按钮禁用', async () => {
    installBridge({
      status: vi.fn(() =>
        Promise.resolve({
          ok: true,
          current: { version: '1.0.0', previous: null },
          activeSlot: { version: '1.0.0', digest: 'd'.repeat(64) },
          slots: [{ version: '1.0.0', verified: true }],
          switching: false,
          dualPort: { activePort: 3001 },
        }),
      ),
    });
    render(<RuntimeEvolutionPanel />);
    await waitFor(() => expect(screen.getByTestId('runtime-active-version').textContent).toContain('v1.0.0'));
    expect(screen.getByTestId<HTMLButtonElement>('runtime-switch-button').disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>('runtime-rollback-button').disabled).toBe(true);
  });
});
