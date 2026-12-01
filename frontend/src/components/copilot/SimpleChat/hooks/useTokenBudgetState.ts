// BLOCK-92 Wave A-3 — token 预算事件状态（自主组件平移，零行为变化）：
// 订阅 petri token_budget 事件（BLOCK-20），驱动 ContextBudgetButton。
// item 99 / Wave 0C — 额外缓存「上次 active run 的上下文窗口」：ContextBudgetButton
// 的 activeContextWindow prop 语义即此缓存（待机时显示有意义的分母），旧实现
// SimpleChat 硬编码 undefined 让该通道从未接通。模块级缓存跨会话/换模型留存。
import { useEffect, useState } from 'react';
import { petriEvents } from '@/lib/events';
import type { TokenBudget } from '../../ContextBudgetBar';

/** 上次 active run 的上下文窗口（模块级缓存：换模型/换会话后仍可待机展示）。 */
let lastActiveContextWindow: number | undefined;

export interface TokenBudgetState {
  budget: TokenBudget | null;
  activeContextWindow: number | undefined;
}

export function useTokenBudgetState(): TokenBudgetState {
  const [tokenBudget, setTokenBudget] = useState<TokenBudget | null>(null);
  const [activeContextWindow, setActiveContextWindow] = useState<number | undefined>(lastActiveContextWindow);

  // BLOCK-20: token budget event listener — updates ContextBudgetButton state
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<import('@/lib/events').TokenBudgetDetail>).detail;
      setTokenBudget({
        contextWindow: detail.contextWindow,
        messagesTokensUsed: detail.messagesTokensUsed,
        messagesKept: 0,
        messagesDropped: 0,
        pct: detail.pct,
        trimmed: detail.trimmed,
        knowledgeTokens: detail.knowledgeTokens,
        breakdown: detail.breakdown,
      });
      // 只在拿到有效窗口时更新缓存（0/NaN 不覆盖上次有效值）
      if (Number.isFinite(detail.contextWindow) && detail.contextWindow > 0) {
        lastActiveContextWindow = detail.contextWindow;
        setActiveContextWindow(detail.contextWindow);
      }
    };
    window.addEventListener(petriEvents.tokenBudget, handler);
    return () => window.removeEventListener(petriEvents.tokenBudget, handler);
  }, []);

  return { budget: tokenBudget, activeContextWindow };
}
