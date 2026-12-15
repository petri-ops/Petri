// ============================================================
// useMessageChrome — 消息区外围动作与派生簇。
//
// UPG-P0-04 SimpleChat 拆分：自 SimpleChat.tsx 原样平移
// 文件引用跳转 / 复制反馈 / 运行簇取消 / 时间线 rail 与话题分隔派生。
// 「liveTopicShift 切换清零」effect 承载 react-hooks/set-state-in-effect
// 抑制，仍留宿主组件；本 hook 只消费其结果。
// ============================================================
import { useCallback, useMemo, useState, type RefObject } from 'react';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import type { FileReferenceClickDetail } from '@/lib/chat-file-references';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { getConversationRunSnapshot } from '../../conversationRunStore';
import { buildRailItems } from '../displayMessages';
import { shouldOpenWithSystemApp, type SimpleMessage } from '../types';
import type { useConversations } from '@/hooks/useConversations';

type ConversationListItem = ReturnType<typeof useConversations>['list'][number];

export interface MessageChromeApi {
  copiedMessageKey: string | null;
  copyMessage: (messageKey: string, content: string) => Promise<void>;
  handleFileReferenceClick: (detail: FileReferenceClickDetail) => void;
  handleCancelTools: (callIds: string[]) => void;
  railItems: ReturnType<typeof buildRailItems>;
  handleRailJump: (index: number) => void;
  topicShiftIndex: number;
  topicShiftReason: string;
}

export function useMessageChrome({
  projectId,
  conversationId,
  conversationList,
  displayMessages,
  liveTopicShift,
  scrollRef,
}: {
  projectId: string;
  conversationId: string | null;
  conversationList: ConversationListItem[];
  displayMessages: SimpleMessage[];
  liveTopicShift: { at: string; reason: string } | null;
  scrollRef: RefObject<HTMLDivElement | null>;
}): MessageChromeApi {
  const [copiedMessageKey, setCopiedMessageKey] = useState<string | null>(null);

  // BLOCK-22 P4.5: line/column forwarding note.
  // FileReferenceClickDetail currently carries no line/column — we default to 1.
  // Future enhancement: extract from the raw URI if it contains a line anchor (e.g. /path#L10).
  const handleFileReferenceClick = useCallback((detail: FileReferenceClickDetail) => {
    const resolved = detail.resolved;
    if (!resolved || resolved.projectId !== projectId) return;
    if (resolved.kind === 'artifact') {
      dispatchPetriEvent(petriEvents.projectOpenArtifact, {
        jobId: resolved.jobId,
        artifactName: resolved.artifactName,
        projectId,
      });
      return;
    }
    dispatchPetriEvent(petriEvents.projectOpenWorkspaceFile, {
      projectId,
      relativePath: resolved.relativePath,
      name: resolved.name,
      openWithSystemApp: shouldOpenWithSystemApp(resolved.name || resolved.relativePath),
      // BLOCK-22 P4.5: default line/column — future: parse from raw URI anchor
      line: 1,
      column: 0,
    });
  }, [projectId]);

  const copyMessage = useCallback(async (messageKey: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessageKey(messageKey);
      window.setTimeout(() => {
        setCopiedMessageKey((current) => current === messageKey ? null : current);
      }, 1500);
    } catch {
      // Clipboard may be unavailable in an embedded or non-secure preview.
    }
  }, []);

  // BLOCK-171 CP-1 — 运行簇取消：POST tool-cancel（后端注册表精确 abort + tool_cancel
  // 事件留痕）。标识稳定（taskId 经 snapshot 读，不入依赖）→ 不破坏行级 memo。
  const handleCancelTools = useCallback((callIds: string[]) => {
    if (!conversationId || callIds.length === 0) return;
    const runTaskId = getConversationRunSnapshot(conversationId)?.taskId;
    if (!runTaskId) return;
    for (const callId of callIds) {
      void fetch(getPlatformApiPrefix() + '/ai/agent/task/' + encodeURIComponent(runTaskId) + '/tool-cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}),
        },
        body: JSON.stringify({ callId }),
      }).catch(() => {
        // 取消请求失败不阻塞界面（run 仍受 Stop/轮边界收尾兜底）
      });
    }
  }, [conversationId]);

  // UI-262 — 左缘用户消息导航条（构建逻辑外迁至 ./SimpleChat/displayMessages.ts）。
  const railItems = useMemo(() => buildRailItems(displayMessages), [displayMessages]);

  // BLOCK-95 A4 — 话题小节分隔位置：转移时刻之后的第一条 user 消息。仅持久化
  // 消息（有 id）参与判断——run 投影的临时 user 消息 ts 是发送时刻，晚于检测
  // 完成时刻，会被误标；index 以 displayMessages 计，与渲染 map 直接对齐。
  const activeConversationMeta = conversationList.find((c) => c.id === conversationId);
  const topicShiftAt = liveTopicShift?.at || activeConversationMeta?.last_topic_shift_at || null;
  const topicShiftReason = liveTopicShift?.reason || activeConversationMeta?.last_topic_shift_reason || '';
  const topicShiftIndex = useMemo(() => {
    if (!topicShiftAt) return -1;
    const atMs = Date.parse(topicShiftAt);
    if (Number.isNaN(atMs)) return -1;
    return displayMessages.findIndex(
      (m) => m.role === 'user' && m.id && m.ts && Date.parse(m.ts) >= atMs
    );
  }, [displayMessages, topicShiftAt]);

  const handleRailJump = useCallback((index: number) => {
    const container = scrollRef.current;
    if (!container) return;
    const nodes = container.querySelectorAll<HTMLElement>('.sc-msg-user');
    nodes[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollRef]);

  return {
    copiedMessageKey,
    copyMessage,
    handleFileReferenceClick,
    handleCancelTools,
    railItems,
    handleRailJump,
    topicShiftIndex,
    topicShiftReason,
  };
}
