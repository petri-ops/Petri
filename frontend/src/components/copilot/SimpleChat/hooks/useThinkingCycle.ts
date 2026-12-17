// 能力位门控 + 生效档解析 + Ctrl+T 循环档位（对齐 ZCode 习惯）。
// 自 SimpleChat.tsx 原样平移（调用点原位保持 hook 顺序，零行为变化）；
// BLOCK-456 — 生效档显示与发送档同源：会话显式覆写 > 模型级默认 > 会话值。
// BLOCK-200 P1 — 组合串读键位注册表（`thinking.cycle`），能力门与局部生效条件留在这里。
import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { matchesCombo } from '@/lib/appKeymap';
import { useKeymapSafe } from '@/lib/appKeymapContext';
import type { ThinkingLevel } from '../../thinkingLevel';
import {
  hasExplicitThinkingLevel,
  resolveEffectiveThinkingLevel,
  nextThinkingLevel,
  saveThinkingLevel,
} from '../../thinkingLevel';

export function useThinkingCycle({
  reasoningSupported,
  projectId,
  conversationId,
  modelDefaultThinkingLevel,
  thinkingLevel,
  setThinkingLevel,
}: {
  reasoningSupported: boolean;
  projectId: string;
  conversationId: string | null;
  modelDefaultThinkingLevel: ThinkingLevel | undefined;
  thinkingLevel: ThinkingLevel;
  setThinkingLevel: Dispatch<SetStateAction<ThinkingLevel>>;
}): ThinkingLevel {
  const effectiveThinkingLevel = resolveEffectiveThinkingLevel(
    hasExplicitThinkingLevel(projectId, conversationId),
    modelDefaultThinkingLevel,
    thinkingLevel,
  );
  const { bindings: keymapBindings } = useKeymapSafe();
  const thinkingCycleCombo = keymapBindings['thinking.cycle'];
  useEffect(() => {
    if (!reasoningSupported) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!matchesCombo(thinkingCycleCombo, e)) return;
      e.preventDefault();
      // BLOCK-456 — 从生效档起循环，落盘=会话显式覆写（此后不再跟模型默认走）。
      const next = nextThinkingLevel(effectiveThinkingLevel);
      setThinkingLevel(next);
      saveThinkingLevel(projectId, conversationId, next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reasoningSupported, projectId, conversationId, thinkingCycleCombo, effectiveThinkingLevel, setThinkingLevel]);

  return effectiveThinkingLevel;
}
