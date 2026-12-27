import { useEffect, useMemo, useReducer, useState } from 'react';
import { useAppRailOptional } from '@/components/desktop/AppRailContext';
import { listBackgroundProcesses, type BackgroundProcessView } from '@/components/copilot/backgroundProcesses';
import { listConversationRuns } from '@/components/copilot/conversationRunStore';
import { getConversationTodoList, subscribeAnyConversationTodo } from '@/components/copilot/conversationRunStore/conversationTodos';
import { subscribeAnyConversationRun } from '@/components/copilot/conversationRunStore/runListeners';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import { listAllSubAgentTasks, subscribeAllSubAgentTasks } from '@/components/copilot/conversationRunStore/subAgentTasks';
import { useInvalidationStream } from '@/hooks/useInvalidationStream';
import { listAllJobs } from '@/lib/project-store';
import type { ToolJob } from '@/lib/project-types';
import {
  buildAsyncTaskBoardItems,
  summarizeAsyncTaskPill,
  type AsyncTaskBoardItem,
  type AsyncTaskPillSummary,
} from './asyncTaskBoardModel';

// 后端没有全局进程快照。结果只属于本次打开的会话，切换时立即失效。
const NO_JOBS: ToolJob[] = [];
const NO_PROCESSES: BackgroundProcessView[] = [];

function useBoardBackend(open: boolean, conversationId: string | null, projectId: string | null) {
  const scope = useMemo(() => open ? { conversationId, projectId } : null, [open, conversationId, projectId]);
  const [refreshId, refreshBackend] = useReducer((id: number) => id + 1, 0);
  const [result, setResult] = useState<{
    scope: typeof scope;
    refreshId: number;
    jobs: ToolJob[];
    processes: BackgroundProcessView[];
    error: string;
  }>();
  useInvalidationStream(open, ({ domain }) => {
    if (domain === 'jobs') refreshBackend();
  });

  useEffect(() => {
    if (!scope) return;
    return subscribePetriEvent(petriEvents.agentBackgroundProcess, (event) => {
      if (event.conversationId === scope.conversationId) refreshBackend();
    });
  }, [scope]);

  useEffect(() => {
    if (!scope) return;
    let disposed = false;
    const read = async () => {
      const [jobs, processes] = await Promise.allSettled([
        listAllJobs(),
        scope.conversationId ? listBackgroundProcesses(scope.conversationId, scope.projectId) : NO_PROCESSES,
      ]);
      if (disposed) return;
      const failures = [];
      if (jobs.status === 'rejected') failures.push('作业');
      if (processes.status === 'rejected') failures.push('进程');
      setResult({
        scope,
        refreshId,
        jobs: jobs.status === 'fulfilled' ? jobs.value : NO_JOBS,
        processes: processes.status === 'fulfilled' ? processes.value : NO_PROCESSES,
        error: failures.length ? failures.join('、') + '读取失败，请刷新重试' : '',
      });
      // 进程结束没有 jobs 失效事件。仅展开时兜底，上一轮结束后才计时。
      timer = window.setTimeout(refreshBackend, 10000);
    };
    let timer = window.setTimeout(() => { void read(); }, 0);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [scope, refreshId]);

  const visible = scope && result?.scope === scope ? result : null;
  return {
    jobs: visible?.jobs ?? NO_JOBS,
    processes: visible?.processes ?? NO_PROCESSES,
    backendError: visible?.error ?? '',
    loadingBackend: open && visible?.refreshId !== refreshId,
    refreshBackend,
  };
}

export function useAsyncTaskBoard(open: boolean): {
  items: AsyncTaskBoardItem[];
  summary: AsyncTaskPillSummary;
  loadingBackend: boolean;
  backendError: string;
  refreshBackend: () => void;
  now: number;
} {
  const appRail = useAppRailOptional();
  const activeConvId = appRail?.activeConvId ?? null;
  const activeProjectId = appRail?.currentProjectId ?? null;
  const conversations = appRail?.conversations;
  const projectConversations = appRail?.projectConversations;

  const [storeRev, setStoreRev] = useState(0);
  const { jobs, processes, loadingBackend, backendError, refreshBackend } = useBoardBackend(open, activeConvId, activeProjectId);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const bump = () => setStoreRev((value) => value + 1);
    const unsubRuns = subscribeAnyConversationRun(bump);
    const unsubTodos = subscribeAnyConversationTodo(bump);
    const unsubSubs = subscribeAllSubAgentTasks(bump);
    return () => {
      unsubRuns();
      unsubTodos();
      unsubSubs();
    };
  }, []);

  const conversationTitles = useMemo(() => {
    const map = new Map<string, string>();
    if (conversations) {
      for (const conv of conversations) {
        if (conv.id && conv.title) map.set(conv.id, conv.title);
      }
    }
    if (projectConversations) {
      for (const list of Object.values(projectConversations)) {
        for (const conv of list) {
          if (conv.id && conv.title && !map.has(conv.id)) map.set(conv.id, conv.title);
        }
      }
    }
    return map;
  }, [conversations, projectConversations]);

  const items = useMemo(() => {
    void storeRev;
    const primaryRuns = listConversationRuns();
    const subAgentRuns = listAllSubAgentTasks();
    const todosByConv = new Map(
      primaryRuns.map((run) => [run.conversationId, getConversationTodoList(run.conversationId)]),
    );
    return buildAsyncTaskBoardItems({
      primaryRuns,
      subAgentRuns,
      todosByConv,
      jobs,
      processes,
      conversationTitles,
      activeConvId,
      activeProjectId,
      now,
    });
  }, [activeConvId, activeProjectId, conversationTitles, jobs, now, processes, storeRev]);

  const summary = useMemo(() => summarizeAsyncTaskPill(items), [items]);

  useEffect(() => {
    if (!open) return undefined;
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [open]);

  return { items, summary, loadingBackend, backendError, refreshBackend, now };
}
