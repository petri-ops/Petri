// 断点6：渲染层已收敛到 @petri/copilot-ui（真源 ../petri-copilot-ui），本文件 re-export 共享版。
// UI-818 / UI-826：宿主侧挂载文件引用图标链接、文件名简显（保留完整路径 title）、正文精修 CSS Module 与工作区内置浏览器外链路由，零改动跨仓冻结面。
import { useCallback, useEffect, useRef, type MouseEvent, type ReactElement } from 'react';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import chatCraftStyles from './ChatCraft.module.css';
import {
  CopilotMarkdown as BaseCopilotMarkdown,
  type CopilotMarkdownProps,
} from '../../../../vendor/copilot-ui/src/copilotMarkdown';

export type { CopilotMarkdownProps };

function shortenFileRefLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return label;
  if (!trimmed.includes('/') && !trimmed.includes('\\')) return label;
  if (/[\\/]$/.test(trimmed)) {
    const parts = trimmed.split(/[\\/]+/).filter(Boolean);
    const tail = parts.at(-1);
    return tail ? `${tail}/` : label;
  }
  const hashIdx = trimmed.indexOf('#');
  const pathPart = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
  const parts = pathPart.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 1) return label;
  const base = parts.at(-1);
  if (!base) return label;
  if (!/\.[A-Za-z0-9]+$/.test(base) && !trimmed.startsWith('./') && !trimmed.startsWith('../')) {
    return label;
  }
  return `${base}${hashPart}`;
}

function normalizeFileRefLabels(root: HTMLElement | null): void {
  if (!root) return;
  const links = root.querySelectorAll<HTMLAnchorElement>('a.cp-file-ref');
  for (const link of links) {
    if (link.children.length > 0) continue;
    const current = link.textContent || '';
    const shortened = shortenFileRefLabel(current);
    if (shortened !== current) {
      if (!link.getAttribute('title')) {
        link.setAttribute('title', current.trim());
      }
      link.textContent = shortened;
    }
  }
}

export function CopilotMarkdown(props: CopilotMarkdownProps): ReactElement {
  const { onLinkClick, resolveContext } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return undefined;
    normalizeFileRefLabels(root);
    const observer = new MutationObserver(() => {
      normalizeFileRefLabels(root);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [props.text, resolveContext, props.resolveNonce]);

  const handleExternalLinkClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || onLinkClick) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const anchor = (event.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor || anchor.classList.contains('cp-file-ref')) return;
    const href = (anchor.getAttribute('href') || '').trim();
    const inWorkspace = Boolean(resolveContext?.projectId)
      || (typeof window !== 'undefined' && /^\/project\//.test(window.location.pathname));
    if (!inWorkspace || !/^https?:\/\//i.test(href)) return;
    event.preventDefault();
    dispatchPetriEvent(petriEvents.browserOpen, { url: href });
  }, [onLinkClick, resolveContext]);

  return (
    <div ref={containerRef} className={chatCraftStyles.craftLoaded} onClick={handleExternalLinkClick}>
      <BaseCopilotMarkdown {...props} />
    </div>
  );
}

// 绑定 CSS Module 导出引用，防止 Rolldown 裁切仅含 :global() 的样式模块。
Object.defineProperty(CopilotMarkdown, 'displayName', {
  value: `CopilotMarkdown(${chatCraftStyles.craftLoaded ?? 'styled'})`,
});
