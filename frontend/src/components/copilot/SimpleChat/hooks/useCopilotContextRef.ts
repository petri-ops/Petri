// Plan 1.6 §4.2 — read Copilot context from React Context, not the
// module-scope singleton. Captured into a ref so the latest value is
// always reachable from the latest send callback without re-binding.
// The ref is shared with useChatStream (which calls `send` from a
// stable closure) so the activeArtifact / contextToken / etc. used
// at send time stay correct even when the React Context updates
// between send scheduling and execution.
// 自 SimpleChat.tsx 原样平移（调用点原位保持 hook 顺序，零行为变化）。
import { useEffect, useRef } from 'react';
import { useCopilotContext } from '@/lib/copilotContextProvider';

export function useCopilotContextRef() {
  const copilotCtx = useCopilotContext();
  const copilotCtxRef = useRef(copilotCtx);
  useEffect(() => {
    copilotCtxRef.current = copilotCtx;
  }, [copilotCtx]);
  return copilotCtxRef;
}
