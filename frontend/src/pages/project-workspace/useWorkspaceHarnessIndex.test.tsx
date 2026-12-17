import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchHarnessIndex = vi.hoisted(() => vi.fn<(options: unknown) => Promise<{ index: unknown }>>());
vi.mock('@/lib/harness-client', () => ({
  fetchHarnessIndex: (options: unknown) => fetchHarnessIndex(options),
}));

import { useWorkspaceHarnessIndex } from './useWorkspaceHarnessIndex';

type HarnessIndexProps = {
  projectId: string | undefined;
  activeJobId: string | undefined;
  activeJobStatus: 'done' | 'pending' | 'running' | 'failed' | 'cancelled' | undefined;
};

afterEach(() => {
  cleanup();
  fetchHarnessIndex.mockReset();
});

describe('useWorkspaceHarnessIndex (HOST-REFACTOR-F2)', () => {
  it('项目范围索引加载与无项目时清空', async () => {
    fetchHarnessIndex.mockResolvedValue({ index: { files: 3 } });
    const initialProps: HarnessIndexProps = { projectId: 'p1', activeJobId: undefined, activeJobStatus: undefined };
    const { result, rerender } = renderHook((props: HarnessIndexProps) => useWorkspaceHarnessIndex(props), {
      initialProps,
    });
    await waitFor(() => expect(result.current.copilotHarnessIndex).toEqual({ files: 3 }));
    expect(fetchHarnessIndex).toHaveBeenCalledWith({ scope: 'project', projectId: 'p1', maxFiles: 80 });
    rerender({ projectId: undefined, activeJobId: undefined, activeJobStatus: undefined });
    await waitFor(() => expect(result.current.copilotHarnessIndex).toBeNull());
  });

  it('done 结果才拉 artifact 范围索引；非 done 清空', async () => {
    fetchHarnessIndex.mockResolvedValue({ index: { artifactFiles: 1 } });
    const initialProps: HarnessIndexProps = { projectId: undefined, activeJobId: 'j1', activeJobStatus: 'done' };
    const { result, rerender } = renderHook((props: HarnessIndexProps) => useWorkspaceHarnessIndex(props), {
      initialProps,
    });
    await waitFor(() => expect(result.current.activeJobHarnessIndex).toEqual({ artifactFiles: 1 }));
    expect(fetchHarnessIndex).toHaveBeenCalledWith({ scope: 'artifact', jobId: 'j1', maxFiles: 80 });
    rerender({ projectId: undefined, activeJobId: 'j1', activeJobStatus: 'running' });
    await waitFor(() => expect(result.current.activeJobHarnessIndex).toBeNull());
  });

  it('项目索引请求失败回落 null', async () => {
    fetchHarnessIndex.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useWorkspaceHarnessIndex({
      projectId: 'p1', activeJobId: undefined, activeJobStatus: undefined,
    }));
    await waitFor(() => expect(fetchHarnessIndex).toHaveBeenCalled());
    expect(result.current.copilotHarnessIndex).toBeNull();
  });
});
