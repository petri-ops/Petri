import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { getProject, listProjectJobs, listDatasetsByProject } from '@/lib/project-store';
import type { Project, ToolJob, Dataset } from '@/lib/project-types';
import { useInvalidationStream } from '@/hooks/useInvalidationStream';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import type { WorkspaceMode } from '@/hooks/useWorkspaceRouting';

/**
 * HOST-REFACTOR-F2 — 工作区项目数据簇（原 ProjectWorkspace 内联，纯搬运零行为变化）：
 * 项目/结果/数据集加载 + 切项目竞态守卫（BLOCK-102 P2）+ jobs 失效流驱动 +
 * 60s 兜底轮询 + softRefresh 刷新 + conversationForked 刷新/切 chat。
 */
interface UseWorkspaceProjectDataOptions {
  projectId: string | undefined;
  refreshConversationJobs: () => Promise<unknown>;
  refreshConversations: () => Promise<unknown>;
  refreshOtherConversations: () => Promise<void> | void;
  updateWorkspaceMode: (mode: WorkspaceMode) => void;
}

export function useWorkspaceProjectData({
  projectId,
  refreshConversationJobs,
  refreshConversations,
  refreshOtherConversations,
  updateWorkspaceMode,
}: UseWorkspaceProjectDataOptions): {
  project: Project | null;
  setProject: Dispatch<SetStateAction<Project | null>>;
  jobs: ToolJob[];
  setJobs: Dispatch<SetStateAction<ToolJob[]>>;
  datasets: Dataset[];
  loading: boolean;
  error: string;
  fetchData: () => Promise<void>;
  invalidationPhase: 'connected' | 'retrying' | 'failed';
} {
  const [project, setProject] = useState<Project | null>(null);
  const [jobs, setJobs] = useState<ToolJob[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // BLOCK-102 P2 — 切项目竞态守卫：组件跨 /project/:projectId 不重挂载，15s 轮询
  // 的在途旧响应会覆盖新项目数据。requestSequence 单调递增，只有最新一次请求
  // （且 projectId 未变）才允许写 state。
  const fetchSequenceRef = useRef(0);
  const fetchData = useCallback(async () => {
    if (!projectId) return;
    const seq = ++fetchSequenceRef.current;
    try {
      const p = await getProject(projectId);
      if (seq !== fetchSequenceRef.current) return;
      if (!p) {
        // 项目被删除/无权访问：清空 project，走全屏错误（致命，非瞬时）
        setProject(null);
        setError('项目不存在或无权访问');
        setLoading(false);
        return;
      }
      setProject(p);
      const [jobList, dsList] = await Promise.all([
        listProjectJobs(projectId),
        listDatasetsByProject(projectId),
      ]);
      if (seq !== fetchSequenceRef.current) return;
      setJobs(jobList);
      setDatasets(dsList);
      // 成功路径必须清除此前轮询留下的瞬时错误，否则错误屏永驻（P0-2）
      setError('');
    } catch (e) {
      if (seq !== fetchSequenceRef.current) return;
      // 轮询瞬时失败：保留已加载数据，错误以非阻塞横幅呈现，下一轮成功即自愈
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      if (seq === fetchSequenceRef.current) setLoading(false);
    }
  }, [projectId]);
  // CK-03 — jobs 域失效通知驱动刷新（SSE 秒级感知 + 60s 兜底轮询）
  const onInvalidate = useCallback<Parameters<typeof useInvalidationStream>[1]>(
    (info) => { if (info.domain === 'jobs') void fetchData(); },
    [fetchData],
  );
  const invalidationPhase = useInvalidationStream(Boolean(projectId), onInvalidate)?.phase ?? 'connected';
  useEffect(() => {
    void fetchData();
    const id = setInterval(() => { void fetchData(); }, 60_000); // CK-03：SSE 失效驱动为主，60s 兜底
    return () => clearInterval(id);
  }, [fetchData]);
  useEffect(() => {
    const handler = () => {
      void fetchData();
      void refreshConversationJobs();
      void refreshConversations();
      // 项目列表刷新由 AppRailProvider 的 softRefresh 订阅负责（单一职责）
    };
    const unsub = subscribePetriEvent(petriEvents.softRefresh, handler);
    return unsub;
  }, [fetchData, refreshConversationJobs, refreshConversations]);
  // Listen for conversation fork events from SimpleChat (RightPanel or CenterPanel)
  // to refresh the LeftPanel conversation list after a branch is created.
  useEffect(() => {
    const handler = (_detail: { newConversationId: string; projectId: string }) => {
      updateWorkspaceMode('chat');
      void Promise.all([refreshConversations(), refreshOtherConversations()]);
    };
    const unsub = subscribePetriEvent(petriEvents.conversationForked, handler);
    return unsub;
  }, [updateWorkspaceMode, refreshConversations, refreshOtherConversations]);

  return {
    project,
    setProject,
    jobs,
    setJobs,
    datasets,
    loading,
    error,
    fetchData,
    invalidationPhase,
  };
}
