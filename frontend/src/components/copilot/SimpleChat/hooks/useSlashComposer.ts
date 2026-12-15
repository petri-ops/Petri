// ============================================================
// useSlashComposer — 斜杠命令面板状态、键盘导航与执行动作簇。
//
// UPG-P0-04 SimpleChat 拆分：自 SimpleChat.tsx 原样平移斜杠状态/动态条目/
// 过滤、输入检测、键盘处理、命令执行（含 skill/template 注入）与 outside-click。
// `@` mention 优先级与 Enter 提交仍留宿主组件（onKeyDown 调本 hook 的
// handleKeyDown，再走历史回溯/提交）。
// ============================================================
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import { SLASH_COMMANDS, type SimpleMessage } from '../types';
import {
  fetchSlashEntries,
  filterSlashEntries,
  slashIntentTemplate,
  type SlashEntry,
} from '../slashSources';
import { classifySlashCommand } from '../slashExecute';
import { buildSkillItem } from '../contextSources';
import { runCompactSlash } from '../compactSlash';
import { clearConversationDraft, saveConversationDraft } from '../../conversationDraft';
import { INITIAL_NAV_STATE, type HistoryNavState } from '../../chatHistoryNav';
import type { ComposerContextApi } from './useComposerContext';
import type { QueuedPrompt } from './useChatStream';

export interface SlashComposerApi {
  open: boolean;
  query: string;
  entries: SlashEntry[];
  focusedIndex: number;
  panelRef: RefObject<HTMLDivElement>;
  listRef: RefObject<HTMLDivElement>;
  setFocusedIndex: Dispatch<SetStateAction<number>>;
  execute: (commandId: string) => void;
  syncInput: (value: string) => void;
  handleKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
}

export function useSlashComposer({
  projectId,
  conversationId,
  input,
  setInput,
  taRef,
  historyNavRef,
  resizeTextarea,
  displayMessages,
  setMessages,
  setQueuedPrompts,
  onConversationChange,
  setModelMenuOpen,
  scheduleComposerOpen,
  composerContext,
  setSteerNotice,
}: {
  projectId: string;
  conversationId: string | null;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  taRef: RefObject<HTMLTextAreaElement>;
  historyNavRef: MutableRefObject<HistoryNavState>;
  resizeTextarea: (ta: HTMLTextAreaElement | null) => void;
  displayMessages: SimpleMessage[];
  setMessages: Dispatch<SetStateAction<SimpleMessage[]>>;
  setQueuedPrompts: Dispatch<SetStateAction<QueuedPrompt[]>>;
  onConversationChange: (id: string | null) => void;
  setModelMenuOpen: Dispatch<SetStateAction<'supplier' | 'model' | 'all' | null>>;
  scheduleComposerOpen: (prompt: string) => void;
  composerContext: Pick<ComposerContextApi, 'addItem'>;
  setSteerNotice: Dispatch<SetStateAction<string | null>>;
}): SlashComposerApi {
  // Slash command state
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  // BLOCK-160 W2 P3（KNW-3）— 斜杠动态条目（Skills+模板；面板打开时拉取，模块级 60s 缓存）
  const [dynamicSlashEntries, setDynamicSlashEntries] = useState<SlashEntry[]>([]);
  const [slashFocusedIndex, setSlashFocusedIndex] = useState(0);
  const slashPanelRef = useRef<HTMLDivElement>(null);
  const slashListRef = useRef<HTMLDivElement>(null);

  // Filtered commands based on query
  const combinedSlashEntries = useMemo(
    () => [
      ...SLASH_COMMANDS.map((cmd) => ({ kind: 'action' as const, id: cmd.id, label: cmd.label, description: cmd.description })),
      ...dynamicSlashEntries,
    ],
    [dynamicSlashEntries]
  );
  const filteredCommands = useMemo(() => filterSlashEntries(combinedSlashEntries, slashQuery), [combinedSlashEntries, slashQuery]);

  const syncInput = useCallback((value: string) => {
    // Slash command detection
    if (value.startsWith('/')) {
      const query = value.slice(1);
      setSlashQuery(query);
      setSlashOpen(true);
      setSlashFocusedIndex(0);
      void fetchSlashEntries().then((entries) => setDynamicSlashEntries(entries));
    } else {
      setSlashOpen(false);
      setSlashQuery('');
    }
  }, []);

  // Create new conversation
  const newConversation = useCallback(() => {
    onConversationChange(null);
    setMessages([]);
    setQueuedPrompts([]);
  }, [onConversationChange, setMessages, setQueuedPrompts]);

  const executeSlashCommand = useCallback((commandId: string) => {
    switch (classifySlashCommand(commandId)) {
      case 'new-conversation':
        void newConversation();
        break;
      case 'clear-conversation':
        setMessages([]);
        clearConversationDraft(projectId, conversationId);
        break;
      case 'toggle-model-menu':
        setModelMenuOpen((current) => current ? null : 'model');
        break;
      case 'export-markdown': {
        const markdown = displayMessages
          .map((m) => `### ${m.role === 'user' ? '用户' : 'AI'}\n\n${m.content}\n`)
          .join('\n---\n\n');
        const blob = new Blob([`# 对话导出\n\n> 导出时间: ${new Date().toLocaleString()}\n\n---\n\n${markdown}`], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `conversation-${Date.now()}.md`;
        a.click();
        URL.revokeObjectURL(url);
        break;
      }
      case 'compact-context':
        if (!conversationId) {
          setSteerNotice('压缩上下文：当前无会话');
          break;
        }
        setSteerNotice('正在压缩上下文（生成摘要中）…');
        void runCompactSlash(conversationId).then(setSteerNotice);
        break;
      case 'schedule-task':
        scheduleComposerOpen(input);
        break;
      case 'dismiss-slash':
        setSlashQuery('');
        break;
    }
    // BLOCK-160 W2 P3（KNW-3）— 执行意图条目。BLOCK-284（C-29 chip v2）：skill 条目
    // 走结构化 chip（buildSkillItem → composerContext，与 @ 菜单同源同形）；template
    // 条目保持文本模板注入（v1 预裁决不变）。
    if (commandId.startsWith('skill:')) {
      const id = commandId.slice('skill:'.length);
      const entry = combinedSlashEntries.find((e) => e.id === commandId);
      composerContext.addItem(buildSkillItem({ id, label: entry?.label, description: entry?.description }));
      setSlashOpen(false);
      setSlashQuery('');
      historyNavRef.current = INITIAL_NAV_STATE;
      return;
    }
    if (commandId.startsWith('template:')) {
      const id = commandId.slice('template:'.length);
      const template = slashIntentTemplate({ kind: 'template', id, label: '', description: '' });
      setInput(template);
      saveConversationDraft(projectId, conversationId, template);
      setSlashOpen(false);
      setSlashQuery('');
      historyNavRef.current = INITIAL_NAV_STATE;
      requestAnimationFrame(() => {
        if (taRef.current) {
          taRef.current.focus();
          taRef.current.setSelectionRange(template.length, template.length);
          resizeTextarea(taRef.current);
        }
      });
      return;
    }
    // Close panel and clear input
    setSlashOpen(false);
    setSlashQuery('');
    setInput('');
    historyNavRef.current = INITIAL_NAV_STATE;
    clearConversationDraft(projectId, conversationId);
    if (taRef.current) taRef.current.style.height = 'auto';
  }, [newConversation, projectId, conversationId, displayMessages, resizeTextarea, scheduleComposerOpen, setInput, setMessages, setModelMenuOpen, setSteerNotice, taRef, historyNavRef]);

  // BLOCK-245 P4 — `@` 菜单优先消费方向键/回车/Esc；斜杠面板展开时消费方向键/Enter/Esc/空格。
  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!slashOpen) return false;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSlashFocusedIndex((prev) => Math.max(0, prev - 1));
      return true;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSlashFocusedIndex((prev) => Math.min(filteredCommands.length - 1, prev + 1));
      return true;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = filteredCommands[slashFocusedIndex];
      if (cmd) executeSlashCommand(cmd.id);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setSlashOpen(false);
      setSlashQuery('');
      return true;
    }
    // If user types something other than part of query (like space after /), close panel
    if (e.key === ' ' && input === '/') {
      e.preventDefault();
      setSlashOpen(false);
      setSlashQuery('');
      return true;
    }
    return false;
  };

  // Close slash panel on outside click
  useEffect(() => {
    if (!slashOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (slashPanelRef.current && !slashPanelRef.current.contains(e.target as Node)) {
        setSlashOpen(false);
        setSlashQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [slashOpen]);

  return {
    open: slashOpen,
    query: slashQuery,
    entries: filteredCommands,
    focusedIndex: slashFocusedIndex,
    panelRef: slashPanelRef,
    listRef: slashListRef,
    setFocusedIndex: setSlashFocusedIndex,
    execute: executeSlashCommand,
    syncInput,
    handleKeyDown,
  };
}
