import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { ToolJob } from '@/lib/project-types';
import { getApiPrefix, getToken } from '@/lib/authClient';
import { canCommitJobOpen } from '@/hooks/useConversationJobs';
import { retryOnThrow } from './coldStartRetry';

/**
 * HOST-REFACTOR-F2 — 结果打开动作簇（原 ProjectWorkspace 内联，纯搬运零行为变化）：
 * 跨项目 navigate、会话/项目 job 查找、冷启动 status 退避重试（BLOCK-185 Race B）、
 * 会话归属切换（BLOCK-127 BIO-3）与右栏打开。
 */
export function useWorkspaceOpenResult({
  projectId,
  activeConvId,
  setActiveConvId,
  conversationJobs,
  jobs,
  setJobs,
  navigate,
  bindActiveJob,
  openResultInRail,
  setWorkspaceNotice,
  openResultRequestSequenceRef,
}: {
  projectId: string | undefined;
  activeConvId: string | null;
  setActiveConvId: (id: string | null) => void;
  conversationJobs: ToolJob[];
  jobs: ToolJob[];
  setJobs: Dispatch<SetStateAction<ToolJob[]>>;
  navigate: NavigateFunction;
  bindActiveJob: (jobId: string | null) => void;
  openResultInRail: (jobId: string) => void;
  setWorkspaceNotice: (message: string) => void;
  openResultRequestSequenceRef: MutableRefObject<number>;
}): {
  handleOpenResult: (jobId: string, targetProjectId?: string | null) => Promise<boolean>;
} {
  const normalizeToolStatus = useCallback((status: unknown): ToolJob['status'] => {
    if (status === 'completed' || status === 'done') return 'done';
    if (status === 'failed') return 'failed';
    if (status === 'running') return 'running';
    return 'pending';
  }, []);
  // BLOCK-334 — 打开结果不再有 preserveWorkspaceMode / workspaceMode 选项：结果永远
  // 落右栏「结果」tab，中央保持会话；跨项目 navigate 只带 `?job=`。
  const handleOpenResult = useCallback(async (
    jobId: string,
    targetProjectId?: string | null,
  ): Promise<boolean> => {
    const openRequestId = ++openResultRequestSequenceRef.current;
    const currentProjectId = projectId || null;
    const resolvedTargetProjectId = targetProjectId ?? currentProjectId;
    if (resolvedTargetProjectId && currentProjectId && resolvedTargetProjectId !== currentProjectId) {
      void navigate(`/project/${resolvedTargetProjectId}?job=${encodeURIComponent(jobId)}`);
      return true;
    }
    let nextJob = conversationJobs.find((job) => job.id === jobId)
      || jobs.find((job) => job.id === jobId)
      || null;
    let nextProjectId = resolvedTargetProjectId;
    if (!nextJob) {
      // BLOCK-185（冷启动深链 Race B）：冷启动窗口先于后端就绪，单发 status 查询
      // 抛错曾致静默归零（nextJob 仍 null → 落 chat 模式）。改用退避重试原语：抛错
      // （网络/后端未就绪）续跑，取回但 ok=false（job 真不存在/无权）即刻停不误重试，
      // 请求序号被后续取代则中止。姿势复用 welcome.tsx:100-132（UI-373 同族复发类）。
      const outcome = await retryOnThrow<ToolJob>(async () => {
        const token = getToken();
        const resp = await fetch(getApiPrefix() + '/tools/status/' + encodeURIComponent(jobId), {
          headers: token ? { Authorization: 'Bearer ' + token } : {},
        });
        const data = (await resp.json()) as { ok?: unknown; id?: string; toolId?: string; status?: unknown; createdAt?: string | number; completedAt?: string | number; error?: string; projectId?: string; conversationId?: string | null };
        if (!(data && data.ok)) return { status: 'not-found' };
        return {
          status: 'resolved',
          value: {
            id: String(data.id || jobId),
            tool_id: String(data.toolId || ''),
            status: normalizeToolStatus(data.status),
            created_at: Number(data.createdAt || Date.now()),
            completed_at: data.completedAt ? Number(data.completedAt) : undefined,
            error: data.error ? String(data.error) : undefined,
            name: data.toolId ? `${data.toolId} via agent` : undefined,
            project_id: data.projectId ? String(data.projectId) : (resolvedTargetProjectId || null),
            conversationId: data.conversationId == null ? null : String(data.conversationId),
          },
        };
      }, {
        delaysMs: [0, 1000, 2000, 4000],
        shouldContinue: () => canCommitJobOpen(openRequestId, openResultRequestSequenceRef.current),
      });
      if (!canCommitJobOpen(openRequestId, openResultRequestSequenceRef.current)) return false;
      if (outcome.status === 'resolved') {
        nextJob = outcome.value;
        nextProjectId = nextJob.project_id || nextProjectId;
        if (nextProjectId && currentProjectId && nextProjectId !== currentProjectId) {
          void navigate(`/project/${nextProjectId}?job=${encodeURIComponent(nextJob.id)}`);
          return true;
        }
        setJobs((prev) => (prev.some((j) => j.id === nextJob!.id) ? prev : [nextJob!, ...prev]));
      }
    }
    if (!nextJob) {
      bindActiveJob(null);
      setWorkspaceNotice('找不到这个结果，或当前项目无权访问它。');
      return false;
    }
    // BLOCK-127（BIO-3）：无会话归属的 job（HTTP/API/联邦直跑）按「项目结果」放行
    // 查看——不切会话、不混入对话，仅绑定结果视图；有会话归属的才切会话。
    if (nextJob.conversationId && nextJob.conversationId !== activeConvId) {
      setActiveConvId(nextJob.conversationId);
    }
    openResultInRail(nextJob.id);
    return true;
  }, [activeConvId, bindActiveJob, conversationJobs, jobs, navigate, normalizeToolStatus, openResultInRail, openResultRequestSequenceRef, projectId, setActiveConvId, setJobs, setWorkspaceNotice]);

  return { handleOpenResult };
}
