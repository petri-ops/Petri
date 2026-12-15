// ============================================================
// useComposerDraft — composer 输入框草稿/尺寸/历史导航引用簇。
//
// UPG-P0-04 SimpleChat 拆分：自 SimpleChat.tsx 原样平移输入状态、
// textarea ref、历史回溯导航 ref、自动高度与示例/转写文本回填。
// 原「切会话载入草稿」effect 因承载 react-hooks/set-state-in-effect
// 抑制（L0-6 台账）留在宿主组件，经返回的 setInput/historyNavRef 驱动。
// ============================================================
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import { INITIAL_NAV_STATE, type HistoryNavState } from '../../chatHistoryNav';
import { saveConversationDraft } from '../../conversationDraft';

export interface ComposerDraftApi {
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  taRef: RefObject<HTMLTextAreaElement>;
  historyNavRef: MutableRefObject<HistoryNavState>;
  resizeTextarea: (ta: HTMLTextAreaElement | null) => void;
  composerWidth: number;
  handleInsertComposerText: (prompt: string) => void;
}

export function useComposerDraft({
  projectId,
  conversationId,
}: {
  projectId: string;
  conversationId: string | null;
}): ComposerDraftApi {
  const [input, setInput] = useState('');
  // BLOCK-511 S1.4 — 输入框 ↑/↓ 历史回溯的导航态（null = 未进入导航，输入框即实时草稿）。
  const historyNavRef = useRef<HistoryNavState>(INITIAL_NAV_STATE);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const inputLength = input.trim().length;
  const composerWidth = Math.min(980, Math.max(720, 720 + Math.sqrt(inputLength) * 42));

  // Auto-resize textarea height. Width is handled by the composer CSS var.
  const resizeTextarea = useCallback((ta: HTMLTextAreaElement | null) => {
    if (!ta) return;
    ta.style.height = 'auto';
    const nextHeight = Math.min(Math.max(ta.scrollHeight, 52), 220);
    ta.style.height = `${nextHeight}px`;
  }, []);

  useEffect(() => {
    resizeTextarea(taRef.current);
  }, [input, resizeTextarea]);

  // Handle example prompt selection / mic transcript insertion.
  const handleInsertComposerText = useCallback((prompt: string) => {
    setInput(prompt);
    saveConversationDraft(projectId, conversationId, prompt);
    taRef.current?.focus();
  }, [projectId, conversationId]);

  return {
    input,
    setInput,
    taRef,
    historyNavRef,
    resizeTextarea,
    composerWidth,
    handleInsertComposerText,
  };
}
