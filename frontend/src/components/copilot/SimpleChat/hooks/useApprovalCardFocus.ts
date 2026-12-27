// 审批与子任务深定位。跨项目切换会卸载顶栏，等目标聊天挂载后再投递一次。
import { useEffect, type RefObject } from 'react';
import { dispatchPetriEvent, petriEvents, subscribePetriEvent } from '@/lib/events';

type FocusRequest = { conversationId: string; ackToken?: string; runId?: string };
let pending: FocusRequest | undefined;
let expiry: number | undefined;

function deliver(request: FocusRequest): void {
  if (request.runId) {
    dispatchPetriEvent(petriEvents.agentOpenInRail, { runId: request.runId });
  } else if (request.ackToken) {
    dispatchPetriEvent(petriEvents.approvalCardFocus, {
      conversationId: request.conversationId, ackToken: request.ackToken,
    });
  }
}

export function focusChatTask(request: FocusRequest, waitForChat: boolean): void {
  window.clearTimeout(expiry);
  pending = undefined;
  if (!request.runId && !request.ackToken) return;
  if (!waitForChat) return deliver(request);
  pending = request;
  expiry = window.setTimeout(() => { pending = undefined; }, 10000);
}

export function useApprovalCardFocus(
  conversationId: string | null,
  messages: RefObject<HTMLDivElement>,
  approvalToken?: string,
): void {
  useEffect(() => {
    const unsubscribe = subscribePetriEvent(petriEvents.approvalCardFocus, (detail) => {
      if (detail.conversationId && detail.conversationId !== conversationId) return;
      if (detail.ackToken && approvalToken && detail.ackToken !== approvalToken) return;
      const root = messages.current;
      const card = (approvalToken && root?.querySelector('.sc-approval-card'))
        || root?.closest('.sc-outer')?.querySelector('[data-testid="guard-ack-card"]');
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    // 子组件 effect 先于工作区注册右栏事件，等同一轮父组件订阅就绪。
    const request = pending;
    let mounted = true;
    if (request && request.conversationId === conversationId) {
      queueMicrotask(() => {
        if (!mounted || pending !== request) return;
        pending = undefined;
        window.clearTimeout(expiry);
        deliver(request);
      });
    }
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [conversationId, messages, approvalToken]);
}
