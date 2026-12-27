// ============================================================
// useComposerSend — composer 发送/排队/插话/GenUI 追问与队列动作簇。
//
// UPG-P0-04 SimpleChat 拆分：自 SimpleChat.tsx 原样平移 prompt 历史、
// sendWithRefs（附件上传 → 引用组装 → send → 成功清理）、GenUI follow-up、
// submitComposer、队列溢出/撤回/立即发送/排序/逐条插话。
// 回调依赖数组与原实现逐项保持一致（含既有 exhaustive-deps 告警形态），
// 避免改变闭包刷新时机；队列状态与提示语义不变。
// ============================================================
import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import { INITIAL_NAV_STATE, type HistoryNavState } from '../../chatHistoryNav';
import { clearConversationDraft, saveConversationDraft } from '../../conversationDraft';
import { composeQueuedPromptText, enqueueQueuedPrompt, QUEUE_CAP, type QueuedPrompt } from './useChatStream';
import type { UploadedAttachmentRef } from '../attachmentUpload';
import { resolvePendingTokensForSend } from '../inlineTokens';
import { resolveGenUiFollowUp, type GenUiFollowUpRequest, type GenUiFollowUpResult } from '../../gen-ui/followUp';
import type { ComposerAttachmentsApi } from './useComposerAttachments';
import type { ComposerContextApi } from './useComposerContext';

export interface ComposerSendApi {
  queueOverflow: boolean;
  visibleQueuedPrompts: QueuedPrompt[];
  steeringQueuedId: string | null;
  handleWithdrawQueued: (id: string) => void;
  handleSendNowQueued: (id: string) => void;
  handleMoveQueued: (id: string, dir: -1 | 1) => void;
  handleSteerQueued: (id: string) => Promise<void>;
  handleGenUiFollowUp: (request: GenUiFollowUpRequest) => Promise<GenUiFollowUpResult>;
  submitComposer: (rawText: string, opts?: { steer?: boolean; voiceReplyMode?: boolean }) => Promise<void>;
  loadPromptHistory: () => string[];
}

function resolveInlineForSend(
  text: string,
  uploaded: { refs: UploadedAttachmentRef[]; refsById?: Map<string, UploadedAttachmentRef> },
): { text: string; tailRefs: UploadedAttachmentRef[] } {
  const hasPending = text.includes('【暂存');
  if (!hasPending && (!uploaded.refsById || uploaded.refsById.size === 0)) {
    return { text, tailRefs: uploaded.refs };
  }
  const resolved = resolvePendingTokensForSend(text, uploaded.refsById ?? new Map());
  const tailRefs = uploaded.refs.filter((ref) => !resolved.inlinedPaths.has(ref.path));
  return { text: resolved.text, tailRefs };
}

export function useComposerSend({
  projectId,
  conversationId,
  attachments,
  composerContext,
  send,
  streaming,
  steerText,
  queuedPrompts,
  setQueuedPrompts,
  setInput,
  taRef,
  historyNavRef,
  atBottomRef,
  setShowJumpToBottom,
  setSteerNotice,
  withdrawQueued,
  sendNowQueued,
  moveQueued,
  steerQueuedPrompt,
}: {
  projectId: string;
  conversationId: string | null;
  attachments: ComposerAttachmentsApi;
  composerContext: ComposerContextApi;
  send: (text: string, contextOverride?: Partial<import('@/lib/copilotContext').CopilotContext>, opts?: { freshTurn?: boolean }) => Promise<boolean>;
  streaming: boolean;
  steerText: (text: string) => Promise<{ ok: boolean; error?: string; depth?: number }>;
  queuedPrompts: QueuedPrompt[];
  setQueuedPrompts: Dispatch<SetStateAction<QueuedPrompt[]>>;
  setInput: Dispatch<SetStateAction<string>>;
  taRef: RefObject<HTMLTextAreaElement>;
  historyNavRef: MutableRefObject<HistoryNavState>;
  atBottomRef: MutableRefObject<boolean>;
  setShowJumpToBottom: Dispatch<SetStateAction<boolean>>;
  setSteerNotice: Dispatch<SetStateAction<string | null>>;
  withdrawQueued: (id: string) => { ok: boolean; text?: string; attachments?: UploadedAttachmentRef[] };
  sendNowQueued: (id: string) => boolean;
  moveQueued: (id: string, dir: -1 | 1) => void;
  steerQueuedPrompt: (id: string) => Promise<{ ok: boolean; error?: string; depth?: number }>;
}): ComposerSendApi {
  const { uploadForSend, restoreUploaded, clearAfterSend } = attachments;
  const [queueOverflow, setQueueOverflow] = useState(false);
  const queueOverflowTimerRef = useRef<number | null>(null);
  const showQueueOverflow = useCallback(() => {
    setQueueOverflow(true);
    if (queueOverflowTimerRef.current) window.clearTimeout(queueOverflowTimerRef.current);
    queueOverflowTimerRef.current = window.setTimeout(() => setQueueOverflow(false), 4000);
  }, []);

  // BLOCK-178 P2 — prompt 历史跨会话持久化（按项目隔离；去重连续项，上限 50）。
  const appendPromptHistory = useCallback((text: string) => {
    try {
      const key = `petri:prompt-history:v1:${projectId || 'global'}`;
      const raw = localStorage.getItem(key);
      const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
      if (list[list.length - 1] !== text) list.push(text);
      localStorage.setItem(key, JSON.stringify(list.slice(-50)));
    } catch { /* 存储不可用=会话内历史兜底 */ }
  }, [projectId]);
  const loadPromptHistory = useCallback((): string[] => {
    try {
      const key = `petri:prompt-history:v1:${projectId || 'global'}`;
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as string[]).slice().reverse() : [];
    } catch { return []; }
  }, [projectId]);

  const sendWithRefs = useCallback(async (text: string, opts?: { voiceReplyMode?: boolean }): Promise<boolean> => {
    // BLOCK-91 — 附件真实接入：发送前上传到工作区 .chat-attachments/，
    // 引用行由上下文单列表尾追（模型按路径读取）。无项目（欢迎页）
    // 诚实报错——不再静默丢弃附件。
    const uploaded = await uploadForSend();
    if (!uploaded.ok) return false;
    const { text: resolvedText, tailRefs } = resolveInlineForSend(text, uploaded);
    const composed = composerContext.composeForSend(resolvedText, tailRefs);
    // A3 — 用户主动发送 = 回到底部意图，恢复自动跟随。
    atBottomRef.current = true;
    setShowJumpToBottom(false);
    const ok = await send(composed, opts?.voiceReplyMode ? { voiceReplyMode: true } : undefined);
    if (ok) {
      appendPromptHistory(composed);
      composerContext.clearAll();
      clearAfterSend();
    }
    return ok;
  }, [send, uploadForSend, clearAfterSend, projectId, appendPromptHistory, composerContext.composeForSend, composerContext.clearAll, atBottomRef]);

  // BLOCK-166 P2 — Gen UI follow-up 追问（规格 §8）：判定走 followUp.ts 纯函数
  // （只读/过期/非当前会话明确拒绝），确认框标题=卡片给定的 title（≤250）；
  // 通过后写入现有输入绑定的发送路径——非流式直接发，流式走既有排队（BLOCK-52），
  // 与 Enter 路径完全同构；状态变化绝不自动开启新模型轮次，follow-up 是唯一显式入口。
  const handleGenUiFollowUp = useCallback((request: GenUiFollowUpRequest): Promise<GenUiFollowUpResult> => {
    const verdict = resolveGenUiFollowUp({
      request,
      currentConversationId: conversationId,
      inputAvailable: Boolean(taRef.current),
    });
    if (!verdict.ok) return Promise.resolve({ ok: false, reason: verdict.reason });
    const prompt = verdict.prompt ?? '';
    const confirmed = window.confirm(`${verdict.title}\n\n${prompt.length > 500 ? `${prompt.slice(0, 500)}…` : prompt}`);
    if (!confirmed) return Promise.resolve({ ok: false, reason: '已取消' });
    if (streaming) {
      if (queuedPrompts.length >= QUEUE_CAP) { showQueueOverflow(); return Promise.resolve({ ok: false, reason: '队列已满（上限 20）' }); }
      return (async () => {
        const uploaded = await uploadForSend();
        if (!uploaded.ok) return { ok: false, reason: '附件上传失败' };
        const { text: resolvedPrompt, tailRefs } = resolveInlineForSend(prompt, uploaded);
        const queuedWithRefs = composerContext.composeSelectionsOnly(resolvedPrompt);
        const enqueued = enqueueQueuedPrompt(queuedPrompts, queuedWithRefs, conversationId ?? '', tailRefs);
        if (!enqueued.ok) { showQueueOverflow(); return { ok: false, reason: '队列已满（上限 20）' }; }
        setQueuedPrompts(enqueued.next);
        setInput('');
        historyNavRef.current = INITIAL_NAV_STATE;
        clearConversationDraft(projectId, conversationId);
        if (taRef.current) taRef.current.style.height = 'auto';
        composerContext.clearSelections();
        clearAfterSend();
        return { ok: true };
      })();
    } else {
      void sendWithRefs(prompt);
    }
    return Promise.resolve({ ok: true });
  }, [conversationId, projectId, queuedPrompts, streaming, sendWithRefs, uploadForSend, clearAfterSend, showQueueOverflow, composerContext.composeSelectionsOnly, composerContext.clearSelections, historyNavRef, setInput, setQueuedPrompts, taRef]);

  // UI-620 — 统一提交路由：空闲直发；运行中默认进消息排队（Qoder chatQueue 形态），
  // Ctrl/Alt+Enter（或发送键带修饰键）= 直接插话：task/:id/steer 在下一个安全边界注入。
  // 插话被拒（非运行/网络）时回退为普通排队并诚实提示；入队前上传附件随队保存，避免图留输入框。
  const submitComposer = useCallback(async (rawText: string, opts?: { steer?: boolean; voiceReplyMode?: boolean }) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    if (!streaming) {
      await sendWithRefs(trimmed, opts?.voiceReplyMode ? { voiceReplyMode: true } : undefined);
      return;
    }
    if (!opts?.steer && queuedPrompts.length >= QUEUE_CAP) {
      showQueueOverflow();
      return;
    }
    const uploaded = await uploadForSend();
    if (!uploaded.ok) return;
    const { text: resolvedTrimmed, tailRefs } = resolveInlineForSend(trimmed, uploaded);
    const composed = composerContext.composeSelectionsOnly(resolvedTrimmed);
    if (opts?.steer) {
      const steered = composeQueuedPromptText({ text: composed, attachments: tailRefs });
      const result = await steerText(steered);
      if (result.ok) {
        setInput('');
        historyNavRef.current = INITIAL_NAV_STATE;
        clearConversationDraft(projectId, conversationId);
        if (taRef.current) taRef.current.style.height = 'auto';
        composerContext.clearSelections();
        clearAfterSend();
        return;
      }
      setSteerNotice('插话未受理，已转入消息排队（收尾后自动发送）');
    }
    const enqueued = enqueueQueuedPrompt(queuedPrompts, composed, conversationId, tailRefs);
    if (!enqueued.ok) { showQueueOverflow(); return; }
    setQueuedPrompts(enqueued.next);
    setInput('');
    historyNavRef.current = INITIAL_NAV_STATE;
    clearConversationDraft(projectId, conversationId);
    if (taRef.current) taRef.current.style.height = 'auto';
    composerContext.clearSelections();
    clearAfterSend();
  }, [
    conversationId,
    projectId,
    queuedPrompts,
    steerText,
    sendWithRefs,
    uploadForSend,
    clearAfterSend,
    showQueueOverflow,
    streaming,
    composerContext.composeSelectionsOnly,
    composerContext.clearSelections,
    historyNavRef,
    setInput,
    setQueuedPrompts,
    setSteerNotice,
    taRef,
  ]);

  // BLOCK-171 CP-4 — 排队追问可见可撤（当前会话的 queued 条目，带位次）。
  // BLOCK-178 P1 — 管理操作锚点改稳定 id；撤回=合并回填输入框 + 持久化草稿 + 恢复附件引用。
  const visibleQueuedPrompts = queuedPrompts.filter((q) => q.conversationId === conversationId);
  const handleWithdrawQueued = useCallback((id: string) => {
    const result = withdrawQueued(id);
    if (!result.ok || result.text === undefined) return;
    const existing = taRef.current?.value ?? '';
    const nextInput = existing.trim() ? `${existing}\n${result.text}` : result.text;
    setInput(nextInput);
    saveConversationDraft(projectId, conversationId, nextInput);
    if (result.attachments && result.attachments.length > 0) {
      restoreUploaded(result.attachments);
    }
    requestAnimationFrame(() => {
      if (!taRef.current) return;
      taRef.current.focus();
      const len = nextInput.length;
      taRef.current.setSelectionRange(len, len);
    });
  }, [withdrawQueued, setInput, taRef, projectId, conversationId, restoreUploaded]);
  const handleSendNowQueued = useCallback((id: string) => {
    sendNowQueued(id);
  }, [sendNowQueued]);
  const handleMoveQueued = useCallback((id: string, dir: -1 | 1) => {
    moveQueued(id, dir);
  }, [moveQueued]);
  // UI-620 — 逐条插话：运行中把该排队消息交给当前任务下一安全边界；
  // 失败保留在队列并诚实提示（不再有全局投递开关）。
  const [steeringQueuedId, setSteeringQueuedId] = useState<string | null>(null);
  const handleSteerQueued = useCallback(async (id: string) => {
    if (steeringQueuedId) return;
    setSteeringQueuedId(id);
    const result = await steerQueuedPrompt(id);
    setSteeringQueuedId(null);
    if (!result.ok) setSteerNotice('插话未受理：' + (result.error || '未知原因') + '（消息继续排队）');
  }, [steerQueuedPrompt, steeringQueuedId, setSteerNotice]);

  return {
    queueOverflow,
    visibleQueuedPrompts,
    steeringQueuedId,
    handleWithdrawQueued,
    handleSendNowQueued,
    handleMoveQueued,
    handleSteerQueued,
    handleGenUiFollowUp,
    submitComposer,
    loadPromptHistory,
  };
}
