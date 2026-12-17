import { useEffect, useMemo } from 'react';
import type { ToolJob } from '@/lib/project-types';
import type { JobStats } from '@/components/workspace-panels/ResultView';

/**
 * HOST-REFACTOR-F2 — 当前结果选择与派生统计簇（原 ProjectWorkspace 内联，纯搬运零行为变化）：
 * activeJob 匹配（含 BLOCK-127 会话归属约束）、结果统计、运行/等待预览、空选自动绑定首个会话结果。
 */
export function useWorkspaceJobSelection({
  activeJobId,
  activeConvId,
  conversationJobs,
  jobs,
  loading,
  bindActiveJob,
}: {
  activeJobId: string | null;
  activeConvId: string | null;
  conversationJobs: ToolJob[];
  jobs: ToolJob[];
  loading: boolean;
  bindActiveJob: (jobId: string | null) => void;
}): {
  activeJob: ToolJob | null;
  jobStats: JobStats;
  liveJobsPreview: ToolJob[];
} {
  const activeJob = useMemo(() => {
    if (!activeJobId) return null;
    const candidate = conversationJobs.find((job) => job.id === activeJobId)
      || jobs.find((job) => job.id === activeJobId)
      || null;
    if (!candidate) return null;
    // BLOCK-127：会话归属 job 必须匹配当前会话；无会话 job（HTTP/API 直跑）
    // 按项目结果查看放行（打开链不切会话，不存在混入）。
    return candidate.conversationId ? (candidate.conversationId === activeConvId ? candidate : null) : candidate;
  }, [activeConvId, activeJobId, conversationJobs, jobs]);
  const jobStats = useMemo(() => {
    let running = 0;
    let failed = 0;
    let done = 0;
    let pending = 0;
    conversationJobs.forEach((job) => {
      if (job.status === 'running') running += 1;
      else if (job.status === 'failed') failed += 1;
      else if (job.status === 'done') done += 1;
      else pending += 1;
    });
    return { running, failed, done, pending };
  }, [conversationJobs]);
  const liveJobsPreview = useMemo(
    () =>
      conversationJobs
        .filter((job) => job.status === 'running' || job.status === 'pending')
        .slice(0, 3),
    [conversationJobs]
  );
  useEffect(() => {
    if (loading) return;
    if (activeJobId || conversationJobs.length === 0) return;
    const firstJob = conversationJobs[0];
    if (!firstJob) return;
    bindActiveJob(firstJob.id);
  }, [activeJobId, bindActiveJob, conversationJobs, loading]);

  return { activeJob, jobStats, liveJobsPreview };
}
