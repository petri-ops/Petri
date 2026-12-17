// BLOCK-60 — composer 工具栏容器查询窄态：ResizeObserver 只读宽度，不影响弹性宽度逻辑。
// 自 SimpleChat.tsx 原样平移（调用点原位保持 hook 顺序，零行为变化）。
import { useEffect, useRef, useState } from 'react';

export function useComposerNarrow() {
  const composerBarRef = useRef<HTMLDivElement | null>(null);
  const [composerNarrow, setComposerNarrow] = useState(false);
  useEffect(() => {
    const el = composerBarRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setComposerNarrow(entry.contentRect.width < 680);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { composerBarRef, composerNarrow };
}
