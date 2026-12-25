import { useEffect, useRef, useState } from 'react';
import type { UploadedAttachmentRef } from '../attachmentUpload';
import { attachmentContextItems, composeContextMessage } from '../contextItems';

/** BLOCK-102 P2 — 排队追问带会话归属：drain 只消费当前会话的条目，
 *  修复「流式期间切会话后 A 的追问注入 B 会话」竞态。 */
export interface QueuedPrompt {
  /** BLOCK-178 P1 — 稳定条目 ID（撤回/立即发送/排序的单一锚点）。 */
  id: string;
  conversationId: string | null;
  text: string;
  createdAt: number;
  /** 已上传到工作区 .chat-attachments/ 的附件引用（队列展示与发送拼装单源）。 */
  attachments?: UploadedAttachmentRef[];
}

export function composeQueuedPromptText(
  prompt: Pick<QueuedPrompt, 'text' | 'attachments'>,
): string {
  if (!prompt.attachments || prompt.attachments.length === 0) return prompt.text;
  return composeContextMessage(prompt.text, attachmentContextItems(prompt.attachments));
}

/** BLOCK-178 P1 — 队列上限（超限诚实提示，不再静默丢最旧）。 */
export const QUEUE_CAP = 20;

let _queueSeq = 0;

/** BLOCK-178 P1 — 入队纯函数（稳定 ID + 上限 + 诚实溢出；测试直打）。 */
export function enqueueQueuedPrompt(
  current: QueuedPrompt[],
  text: string,
  conversationId: string | null,
  attachments?: UploadedAttachmentRef[],
): { next: QueuedPrompt[]; ok: boolean; overflow: boolean } {
  const trimmed = text.trim();
  if (!trimmed) return { next: current, ok: false, overflow: false };
  if (current.length >= QUEUE_CAP) {
    return { next: current, ok: false, overflow: true };
  }
  _queueSeq += 1;
  const entry: QueuedPrompt = {
    id: `q_${Date.now().toString(36)}_${_queueSeq}`,
    conversationId,
    text: trimmed,
    createdAt: Date.now(),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
  };
  return { next: [...current, entry], ok: true, overflow: false };
}

const QUEUE_STORAGE_KEY = 'petri:chat-queue:v1';

/**
 * BLOCK-511 S1.4 — 排队消息队列的状态/水合/回写/清空单一源。
 *
 * 修复前：SimpleChat 挂载 effect 无守卫地 setQueuedPrompts([])，紧随水合把
 * localStorage 队列清空（刷新后排队追问丢失）。参照 project-workspace.tsx
 * 的 prevRef 守卫：只在 conversationId 或 projectId 真正「变化」时清空，
 * 挂载（首次 effect）不清空。newConversation 的显式清空仍由调用方触发。
 */
export function usePromptQueue(conversationId: string | null, projectId: string | null) {
  const [queuedPrompts, setQueuedPrompts] = useState<QueuedPrompt[]>(() => {
    try {
      const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as QueuedPrompt[]) : [];
    } catch {
      return [];
    }
  });

  // 回写：队列变化即持久化（归属标记由 BLOCK-102 语义维护）
  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queuedPrompts));
    } catch {
      /* 忽略：隐私模式/配额满时不影响交互 */
    }
  }, [queuedPrompts]);

  // 会话/项目切换才清空；挂载不清空（保住刷新后的排队追问）
  const prevScopeRef = useRef({ conversationId, projectId });
  useEffect(() => {
    const prev = prevScopeRef.current;
    if (prev.conversationId === conversationId && prev.projectId === projectId) return;
    prevScopeRef.current = { conversationId, projectId };
    setQueuedPrompts([]);
  }, [conversationId, projectId]);

  return { queuedPrompts, setQueuedPrompts };
}
