// BLOCK-92 Wave A-3 / 95 A2 / 107 P1c / 154 波次3 — 消息列表展示派生链：
// baseDisplayMessages（run/loop 投影合并）→ displayMessages（会话级降级/子 agent
// 终态 notice 附着）→ timelineSegmentsByMessage（WeakMap 身份缓存）→
// standaloneDurableLoop。纯派生 + 本簇私有 WeakMap，自 SimpleChat.tsx 原样平移，
// 调用点原位保持 hook 顺序，零行为变化。
import { useMemo, useState } from 'react';
import type { ConversationRunSnapshot } from '../../conversationRunStore';
import { buildConversationSegments } from '../../conversationSegments';
import type { ConversationSegment } from '../../conversationSegments';
import { buildBaseDisplayMessages, applyConversationNotices } from '../displayMessages';
import type { SimpleMessage } from '../types';
import type { useRunUsageTotals } from './useRunUsageTotals';
import type { useDurableConversationLoop } from '@/hooks/useDurableConversationLoop';

export function useDisplayMessagesModel({
  activeRun,
  liveUsage,
  conversationId,
  messages,
  durableLoop,
}: {
  activeRun: ConversationRunSnapshot | null;
  liveUsage: ReturnType<typeof useRunUsageTotals>;
  conversationId: string | null;
  messages: SimpleMessage[];
  durableLoop: ReturnType<typeof useDurableConversationLoop>;
}): {
  displayMessages: SimpleMessage[];
  timelineSegmentsByMessage: Map<string, ConversationSegment[]>;
  standaloneDurableLoop: ReturnType<typeof useDurableConversationLoop>['loop'];
} {
  const displayRun = activeRun && liveUsage ? { ...activeRun, usage: liveUsage } : activeRun;
  const baseDisplayMessages = useMemo(
    () => buildBaseDisplayMessages({ activeRun: displayRun, conversationId, messages, durableLoop }),
    [displayRun, conversationId, messages, durableLoop]
  );
  const displayMessages = useMemo(
    () => applyConversationNotices({ base: baseDisplayMessages, activeRun, conversationId }),
    [baseDisplayMessages, activeRun, conversationId]
  );

  const [timelineSegmentsCache] = useState(() => new WeakMap<SimpleMessage, ConversationSegment[]>());
  const timelineSegmentsByMessage = useMemo(() => {
    const segmentsCache = timelineSegmentsCache;
    const map = new Map<string, ConversationSegment[]>();
    displayMessages.forEach((message, index) => {
      if (message.role !== 'assistant') return;
      let messageSegments = segmentsCache.get(message);
      if (!messageSegments) {
        messageSegments = buildConversationSegments({
          content: message.content,
          toolActivities: message.toolActivities,
          reasoningByIteration: message.reasoningByIteration,
          // D5（P2c）：阶段进度一并入模，由 ConversationTimeline 按 iteration 上轴。
          progressUpdates: message.progressUpdates,
        });
        segmentsCache.set(message, messageSegments);
      }
      map.set(message.id ?? `idx:${index}`, messageSegments);
    });
    return map;
  }, [displayMessages, timelineSegmentsCache]);
  const standaloneDurableLoop = durableLoop.loop && !displayMessages.some((message) => message.loop)
    ? durableLoop.loop
    : null;

  return { displayMessages, timelineSegmentsByMessage, standaloneDurableLoop };
}
