// BLOCK-264（C-39）— 待审批通知深定位：通知中心点击后滚动到待决审批卡
// （只在对应会话内生效；卡片锚 = GuardAckCard 的 data-testid=guard-ack-card）。
// 自 SimpleChat.tsx 原样平移（调用点原位保持 hook 顺序，零行为变化）。
import { useEffect } from 'react';
import { petriEvents, subscribePetriEvent } from '@/lib/events';

export function useApprovalCardFocus(conversationId: string | null): void {
  useEffect(() => {
    return subscribePetriEvent(petriEvents.approvalCardFocus, (detail) => {
      if (detail.conversationId && detail.conversationId !== conversationId) return;
      const card = document.querySelector('[data-testid="guard-ack-card"]');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [conversationId]);
}
