import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const useSetCopilotContext = vi.hoisted(() => vi.fn<(context: unknown) => void>());
vi.mock('@/lib/copilotContextProvider', () => ({
  useSetCopilotContext: (context: unknown) => useSetCopilotContext(context),
}));

import { useWorkspaceCopilotContext } from './useWorkspaceCopilotContext';

afterEach(() => {
  cleanup();
  useSetCopilotContext.mockReset();
});

describe('useWorkspaceCopilotContext (HOST-REFACTOR-F2)', () => {
  it('有项目时投影数据集/任务/索引上下文', () => {
    renderHook(() => useWorkspaceCopilotContext({
      project: { id: 'p1', name: 'P1', createdAt: 'now', updatedAt: 'now', modality: 'cells' },
      projectId: 'p1',
      datasets: [{ id: 'd1', projectId: 'p1', name: 'D', ossUrl: '', size: 0, uploadedAt: 'now', nCells: 42 }],
      jobs: [{ id: 'j1', tool_id: 'tool', status: 'done', created_at: 10, name: 'Job' }],
      copilotHarnessIndex: null,
      activeJobHarnessIndex: null,
      activeJobId: 'j1',
    }));
    expect(useSetCopilotContext).toHaveBeenCalledWith(expect.objectContaining({
      page: 'desktop-project',
      pageTitle: 'P1',
      projectId: 'p1',
      projectModality: 'cells',
      projectDatasets: [{ id: 'd1', name: 'D', type: 'expression', rows: 42 }],
      projectJobs: [{ id: 'j1', toolId: 'tool', status: 'done', name: 'Job', createdAt: 10 }],
      activeJobId: 'j1',
    }));
  });

  it('无项目时传空对象', () => {
    renderHook(() => useWorkspaceCopilotContext({
      project: null,
      projectId: 'p1',
      datasets: [],
      jobs: [],
      copilotHarnessIndex: null,
      activeJobHarnessIndex: null,
      activeJobId: null,
    }));
    expect(useSetCopilotContext).toHaveBeenCalledWith({});
  });
});
