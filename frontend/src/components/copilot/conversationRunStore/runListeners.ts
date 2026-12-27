/**
 * Per-conversation listener registry shared by the primary-run store
 * (conversationRunStore.ts) and the sub-agent store (subAgentTasks.ts).
 * One map keeps `emit` reachable from both sides without a circular module
 * import; subscribeConversationRun keeps its original export path.
 */
import type { ConversationRunSnapshot } from './types';

// 顶栏只消费步骤和状态。正文增量、推理片段和用量变化仍发给原会话，避免逐帧重算全部任务。
export function taskProgressChanged(prev: ConversationRunSnapshot, next: ConversationRunSnapshot): boolean {
  return prev.status !== next.status || prev.pendingApproval !== next.pendingApproval
    || prev.taskId !== next.taskId || prev.iteration !== next.iteration
    || prev.statusMessage !== next.statusMessage || prev.completedAt !== next.completedAt
    || prev.toolActivities !== next.toolActivities || prev.progressUpdates !== next.progressUpdates;
}

const listeners = new Map<string, Set<() => void>>();
const anyRunListeners = new Set<() => void>();

export function emitConversationRun(conversationId: string, progressChanged = true): void {
  // W9-01 — 帧耗时探针（默认关闭，零行为变化）：置 window.__PETRI_FRAME_PROBE__=true
  // 后用 performance.measure('petri:run-emit') 取派发耗时。真实提交帧耗时须由
  // CDP longtask/rAF 探针量取（见 w9-frame-probe 契约），此处只做 emit 归因。
  const probe = typeof window !== 'undefined'
    && (window as Window & { __PETRI_FRAME_PROBE__?: boolean }).__PETRI_FRAME_PROBE__ === true;
  if (probe) {
    performance.clearMarks('petri:run-emit:start');
    performance.mark('petri:run-emit:start');
  }
  listeners.get(conversationId)?.forEach((listener) => listener());
  if (progressChanged) anyRunListeners.forEach((listener) => listener());
  if (probe) {
    performance.clearMarks('petri:run-emit:end');
    performance.clearMeasures('petri:run-emit');
    performance.mark('petri:run-emit:end');
    performance.measure('petri:run-emit', 'petri:run-emit:start', 'petri:run-emit:end');
  }
}

export function subscribeConversationRun(
  conversationId: string | null | undefined,
  listener: () => void
): () => void {
  if (!conversationId) return () => {};
  const current = listeners.get(conversationId) || new Set<() => void>();
  current.add(listener);
  listeners.set(conversationId, current);
  return () => {
    const active = listeners.get(conversationId);
    active?.delete(listener);
    if (active?.size === 0) listeners.delete(conversationId);
  };
}

export function subscribeAnyConversationRun(listener: () => void): () => void {
  anyRunListeners.add(listener);
  return () => {
    anyRunListeners.delete(listener);
  };
}

export function clearConversationRunListeners(): void {
  listeners.clear();
  anyRunListeners.clear();
}
