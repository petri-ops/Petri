// 会话挂载/切换时的后台 run 启动簇：崩溃残留恢复 + spawn 子 agent 自动唤起。
// 自 SimpleChat.tsx 原样平移（调用点原位保持 hook 顺序，零行为变化）。
import { useEffect } from 'react';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import { useSubAgentTasksForConversation, resumeOrphanAgentTasks } from '../../conversationRunStore';

// UI-386 — spawn 自动唤起去重表（模块级：跨 SimpleChat 实例/重挂载每 task 只切一次）
const autoOpenedSubAgents = new Set<string>();

/** AGENT-CONCURRENCY A-5: 会话挂载/切换时恢复崩溃或刷新前仍在跑的后台任务
 * （sub-agent 走后端 loop_runs，主 agent 走 localStorage resumable task）。
 * 幂等：已追踪的 sub-agent 会被跳过，已有活跃主 run 时不重复恢复。 */
export function useOrphanTaskResume(conversationId: string | null, projectId: string): void {
  useEffect(() => {
    if (!conversationId) return;
    void resumeOrphanAgentTasks(conversationId, projectId);
  }, [conversationId, projectId]);
}

/** UI-386 — spawn 自动唤起（自已退役的聊天区聚合条迁入）：
 * 新运行中子 agent → 派发 agentOpenInRail，右栏「智能体」tab 自动切过去。
 * 模块级 Set 保证每 task 只切一次（多 SimpleChat 实例/重挂载不重复）。 */
export function useSubAgentAutoOpen(conversationId: string | null): void {
  const subTasksForAutoOpen = useSubAgentTasksForConversation(conversationId);
  useEffect(() => {
    for (const t of subTasksForAutoOpen) {
      if (t.status !== 'running') continue;
      const id = t.taskId || '';
      if (!id || autoOpenedSubAgents.has(id)) continue;
      autoOpenedSubAgents.add(id);
      dispatchPetriEvent(petriEvents.agentOpenInRail, { runId: id });
    }
  }, [subTasksForAutoOpen]);
}
