import { useEffect, useRef } from 'react';
import {
  resolveActiveConversationId,
  type ConversationProjectRef,
} from '@/lib/conversationSelection';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import { isConversationRunning } from '@/components/copilot/conversationRunStore';

/**
 * HOST-REFACTOR-F2 — 工作区会话种子/切换复位/欢迎页首问接力簇（原 ProjectWorkspace 内联，
 * 纯搬运零行为变化）。
 */
export function useWorkspaceConversationSeed({
  projectId,
  conversations,
  activeConvId,
  setActiveConvId,
}: {
  projectId: string | undefined;
  conversations: readonly ConversationProjectRef[];
  activeConvId: string | null;
  setActiveConvId: (id: string | null) => void;
}): void {
  // Plan 1.6 §4.3 — the SWR hook already handles initial load + cleanup on
  // projectId change (it seeds from the shared cache and resets state when
  // projectId is null). What it doesn't know about is the auto-select rule
  // "if no conversation is active, pick the most recent one for this project".
  useEffect(() => {
    if (!projectId || conversations.length === 0) return;
    // BLOCK-171 CP-3 / item89 — 命令面板「最近会话」预选交接（一次性；命中即消费）。
    let preselected: string | null = null;
    try {
      const raw = sessionStorage.getItem('petri.conversationPreselect');
      if (raw) {
        sessionStorage.removeItem('petri.conversationPreselect');
        preselected = (JSON.parse(raw) as { conversationId?: string }).conversationId || null;
      }
    } catch {
      /* 交接损坏即忽略 */
    }
    // item89：旧项目 id 若不在当前项目会话列表里，不得挡住新项目绑定。
    const resolved = resolveActiveConversationId({ projectId, conversations, activeConvId, preselectedConversationId: preselected });
    if (resolved.conversationId && resolved.conversationId !== activeConvId) {
      setActiveConvId(resolved.conversationId);
    }
  }, [projectId, conversations, activeConvId, setActiveConvId]);
  // Reset active conv when the project changes — hook re-seeds the list.
  // UI-341 实机抓真修：只在 projectId 真正「变化」时清，mount 不清——本组件
  // mount 上该 effect 在会话种子 effect（自动选 conversations[0]）之后执行，
  // 无条件清会把刚选中的种子当轮抹掉；暖缓存（欢迎页首问链路正是此形态：
  // SimpleChat 建会话即写入共享缓存再导航）下列表引用不再变化、种子 effect
  // 不会重跑 → 工作区永远空态而 run 在服务端照跑。冷启动行为不变：缓存空
  // → fetch 后 conversations 引用变化 → 种子 effect 重跑自行选中。
  const prevProjectIdRef = useRef(projectId);
  useEffect(() => {
    if (prevProjectIdRef.current === projectId) return;
    prevProjectIdRef.current = projectId;
    setActiveConvId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  // BLOCK-80 — 欢迎页首问接力：欢迎页创建会话后经 sessionStorage 交接
  // {conversationId, prompt}；本工作区会话种子完成（activeConvId 就位）即
  // 派发 copilotAsk 启动首个任务，然后清除交接（一次性）。
  useEffect(() => {
    if (!activeConvId) return;
    try {
      const raw = sessionStorage.getItem('petri.welcomeLaunch');
      if (!raw) return;
      const launch = JSON.parse(raw) as { conversationId?: string; prompt?: string };
      if (launch.conversationId !== activeConvId || !launch.prompt) return;
      sessionStorage.removeItem('petri.welcomeLaunch');
      if (isConversationRunning(activeConvId)) return;
      dispatchPetriEvent(petriEvents.copilotAsk, { prompt: String(launch.prompt) });
    } catch {
      /* 交接损坏即忽略——用户可在工作区手动发送 */
    }
  }, [activeConvId]);
}
