// UPG-P1-04 — 任务级成本账本渲染锚（用量与成本面板）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { UsageCostPanel } from './UsageCostPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 400, json: () => Promise.resolve(body) } as unknown as Response;
}

const USAGE = {
  status: 'ok',
  days: 30,
  calls: 3,
  prompt_tokens: 1200,
  completion_tokens: 600,
  cache_read_tokens: 400,
  estimated_cost_cny: 0.0103,
  cache_hit_rate: 0.33,
  cost_status: 'estimated',
  avg_latency: 400,
  models: [{ model: 'deepseek-chat', calls: 3, prompt_tokens: 1200, completion_tokens: 600, estimated_cost_cny: 0.0103 }],
  tasks: [
    { taskId: 'task_abcd1234efgh', calls: 2, inputTokens: 1200, outputTokens: 600, totalTokens: 1800, estimatedCostCny: 0.0003, costStatus: 'estimated', status: 'completed', lastAt: '2026-12-15T03:00:00Z' },
  ],
};

describe('UsageCostPanel — 任务级成本账本（UPG-P1-04）', () => {
  it('渲染最近任务账本：taskId 短标识 / 次数 / 成本 / tokens', async () => {
    const fetchMock = vi.fn((url: string): Promise<Response> => {
      if (url.includes('/ai/agent/cost-cap')) return Promise.resolve(jsonResponse({ ok: true, capCny: 0 }));
      return Promise.resolve(jsonResponse(USAGE));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<UsageCostPanel />);
    await waitFor(() => expect(screen.getByTestId('usage-task-ledger')).toBeTruthy());
    const text = screen.getByTestId('usage-task-ledger').textContent ?? '';
    expect(text).toContain('任务级成本账本（最近 1 个任务）');
    expect(text).toContain('task_abc');
    expect(text).toContain('2 次');
    expect(text).toContain('completed');
    expect(text).toContain('¥0.0003');
    expect(text).toContain('1.8k tok');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/ai/usage-mine?days=30'))).toBe(true);
  });

  it('无任务账本时不渲染该区（不占位）', async () => {
    const fetchMock = vi.fn((url: string): Promise<Response> => {
      if (url.includes('/ai/agent/cost-cap')) return Promise.resolve(jsonResponse({ ok: true, capCny: 0 }));
      return Promise.resolve(jsonResponse({ ...USAGE, tasks: [] }));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<UsageCostPanel />);
    await waitFor(() => expect(screen.getByText(/模型用量与成本/)).toBeTruthy());
    expect(screen.queryByTestId('usage-task-ledger')).toBeNull();
  });
});
