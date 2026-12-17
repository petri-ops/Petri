// composer 输入事件工厂（onInputChange / onKeyDown），自 SimpleChat.tsx 原样平移。
// 渲染期调用的 use* 工厂：不持有状态、不建第二真相；ref/设值器由宿主注入，行为逐行等价。
import type React from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { saveConversationDraft } from '../conversationDraft';
import { INITIAL_NAV_STATE, stepHistoryNavigation } from '../chatHistoryNav';
import type { HistoryNavState } from '../chatHistoryNav';
import type { SimpleMessage } from './types';
import type { useContextMention } from './hooks/useContextMention';
import type { useSlashComposer } from './hooks/useSlashComposer';
import type { useComposerSend } from './hooks/useComposerSend';

export function useOnInputChange({
  projectId,
  conversationId,
  setInput,
  historyNavRef,
  resizeTextarea,
  mention,
  slash,
}: {
  projectId: string;
  conversationId: string | null;
  setInput: Dispatch<SetStateAction<string>>;
  historyNavRef: MutableRefObject<HistoryNavState>;
  resizeTextarea: (ta: HTMLTextAreaElement | null) => void;
  mention: ReturnType<typeof useContextMention>;
  slash: ReturnType<typeof useSlashComposer>;
}): (e: React.ChangeEvent<HTMLTextAreaElement>) => void {
  return (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setInput(value);
    saveConversationDraft(projectId, conversationId, value);
    historyNavRef.current = INITIAL_NAV_STATE;
    resizeTextarea(e.target);
    // BLOCK-245 P4 — 光标处 `@` 触发（只在 token 边界触发，邮箱/路径不弹）
    mention.syncInput(value, e.target.selectionStart ?? value.length);
    slash.syncInput(value);
  };
}

export function useComposerKeyDown({
  mention,
  slash,
  messages,
  sendApi,
  historyNavRef,
  input,
  setInput,
}: {
  mention: ReturnType<typeof useContextMention>;
  slash: ReturnType<typeof useSlashComposer>;
  messages: SimpleMessage[];
  sendApi: ReturnType<typeof useComposerSend>;
  historyNavRef: MutableRefObject<HistoryNavState>;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
}): (e: React.KeyboardEvent<HTMLTextAreaElement>) => void {
  return (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // BLOCK-245 P4 — `@` 菜单优先消费方向键/回车/Esc（展开时正文不接收这些键）
    if (mention.handleKeyDown(e)) return;
    // Slash command navigation (state/key handling lives in useSlashComposer)
    if (slash.handleKeyDown(e)) return;

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const direction = e.key === 'ArrowUp' ? 'up' : 'down';
      // 历史源：本会话已发送的用户消息，最新在前（反序）。
      // BLOCK-178 P2 — 并入跨会话持久历史（会话内消息优先，去重补位）。
      const inConversation = messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content ?? '')
        .filter((c) => c.trim() !== '')
        .reverse();
      const seen = new Set(inConversation);
      const history = [...inConversation, ...sendApi.loadPromptHistory().filter((h) => !seen.has(h))];
      const { state, value } = stepHistoryNavigation(
        history,
        historyNavRef.current,
        direction,
        input,
      );
      historyNavRef.current = state;
      const changed = value !== input;
      if (changed) setInput(value);
      // 仅在真正切换了历史时才拦截默认行为，避免空历史/最旧处打断多行光标移动。
      if (changed) e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const trimmed = input.trim();
      if (!trimmed) return;
      // UI-620 — 运行中 Enter=进消息排队；Ctrl/Alt+Enter=直接插话（Qoder chatQueue 同义）。
      void sendApi.submitComposer(trimmed, { steer: e.ctrlKey || e.altKey });
    }
  };
}
