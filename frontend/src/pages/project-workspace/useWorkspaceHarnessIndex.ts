import { useEffect, useState } from 'react';
import {
  fetchHarnessIndex,
  type HarnessIndexSummary,
} from '@/lib/harness-client';
import type { ToolJob } from '@/lib/project-types';

/**
 * HOST-REFACTOR-F2 — copilot / 当前结果 harness 索引状态簇（原 ProjectWorkspace 内联，
 * 纯搬运零行为变化）。
 */
export function useWorkspaceHarnessIndex({
  projectId,
  activeJobId,
  activeJobStatus,
}: {
  projectId: string | undefined;
  activeJobId: string | undefined;
  activeJobStatus: ToolJob['status'] | undefined;
}): {
  copilotHarnessIndex: HarnessIndexSummary | null;
  activeJobHarnessIndex: HarnessIndexSummary | null;
} {
  const [copilotHarnessIndex, setCopilotHarnessIndex] = useState<HarnessIndexSummary | null>(null);
  const [activeJobHarnessIndex, setActiveJobHarnessIndex] = useState<HarnessIndexSummary | null>(null);
  useEffect(() => {
    if (!projectId) {
      setCopilotHarnessIndex(null);
      return;
    }
    let cancelled = false;
    fetchHarnessIndex({ scope: 'project', projectId, maxFiles: 80 })
      .then((response) => {
        if (!cancelled) setCopilotHarnessIndex(response.index || null);
      })
      .catch(() => {
        if (!cancelled) setCopilotHarnessIndex(null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  useEffect(() => {
    if (!activeJobId || activeJobStatus !== 'done') {
      setActiveJobHarnessIndex(null);
      return;
    }
    let cancelled = false;
    fetchHarnessIndex({ scope: 'artifact', jobId: activeJobId, maxFiles: 80 })
      .then((response) => {
        if (!cancelled) setActiveJobHarnessIndex(response.index || null);
      })
      .catch(() => {
        if (!cancelled) setActiveJobHarnessIndex(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeJobId, activeJobStatus]);

  return { copilotHarnessIndex, activeJobHarnessIndex };
}
