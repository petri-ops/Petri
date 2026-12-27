// 断点6：渲染层已收敛到 @petri/copilot-ui（真源 ../petri-copilot-ui），本文件 re-export 共享版。
// UI-818 / UI-826：宿主侧挂载文件引用图标链接、文件名简显（保留完整路径 title）、正文精修 CSS Module 与工作区内置浏览器外链路由，零改动跨仓冻结面。
import { useCallback, useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react';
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

function shortenMiddle(name: string, maxLen = 28): string {
  if (name.length <= maxLen) return name;
  return `${name.slice(0, 14)}…${name.slice(-10)}`;
}

function shortenTablePathLabel(raw: string): { full: string; short: string } | null {
  const full = raw.trim();
  if (full.length < 36) return null;
  if (!full.includes('/') && !full.includes('\\')) return null;
  if (/\s=\s|[(),;]/.test(full)) return null;
  const looksLikePath = /^(?:\/|~\/|\.\.?\/|[A-Za-z]:\\)/.test(full);
  if (!looksLikePath) return null;
  const parts = full.split(/[\\/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const base = parts.at(-1);
  if (!base || base.length >= full.length - 6) return null;
  return { full, short: shortenMiddle(base) };
}

function enhanceTableLongPaths(root: HTMLElement | null): void {
  if (!root) return;
  const codes = root.querySelectorAll<HTMLElement>('table.cp-table td code.cp-inline-code');
  for (const code of codes) {
    if (code.closest('a.cp-file-ref')) continue;
    const current = (code.textContent || '').trim();
    if (code.dataset.pathCapsule === 'true') {
      // 流式更新时若 React 重写了全新文本，则重新收敛
      if (current === code.dataset.pathLabel || current === code.dataset.fullPath) continue;
    }
    const parsed = shortenTablePathLabel(current);
    if (!parsed) continue;
    code.dataset.pathCapsule = 'true';
    code.dataset.fullPath = parsed.full;
    code.dataset.pathLabel = parsed.short;
    code.dataset.expanded = 'false';
    code.setAttribute('role', 'button');
    code.setAttribute('tabindex', '0');
    code.setAttribute('aria-expanded', 'false');
    code.setAttribute('title', `${parsed.full}\n点击展开或收起完整路径`);
    code.setAttribute('aria-label', `${parsed.short}（点击展开完整路径）`);
    code.textContent = parsed.short;
  }
}

function toggleTablePathCapsule(target: EventTarget | null): boolean {
  const code = (target as Element | null)?.closest('code[data-path-capsule="true"]') as HTMLElement | null;
  if (!code) return false;
  const full = code.dataset.fullPath;
  const short = code.dataset.pathLabel;
  if (!full || !short) return false;
  const nextExpanded = code.dataset.expanded !== 'true';
  code.dataset.expanded = nextExpanded ? 'true' : 'false';
  code.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
  code.setAttribute('aria-label', nextExpanded ? `${short}（已展开，点击收起）` : `${short}（点击展开完整路径）`);
  code.textContent = nextExpanded ? full : short;
  return true;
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
    enhanceTableLongPaths(root);
    const observer = new MutationObserver(() => {
      normalizeFileRefLabels(root);
      enhanceTableLongPaths(root);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [props.text, resolveContext, props.resolveNonce]);

  const handleContainerClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      if (toggleTablePathCapsule(event.target)) {
        event.preventDefault();
        return;
      }
    }
    if (onLinkClick) return;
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

  const handleContainerKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (toggleTablePathCapsule(event.target)) {
      event.preventDefault();
    }
  }, []);

  return (
    <div
      ref={containerRef}
      className={chatCraftStyles.craftLoaded}
      onClick={handleContainerClick}
      onKeyDown={handleContainerKeyDown}
    >
      <BaseCopilotMarkdown {...props} />
    </div>
  );
}

// 绑定 CSS Module 导出引用，防止 Rolldown 裁切仅含 :global() 的样式模块。
Object.defineProperty(CopilotMarkdown, 'displayName', {
  value: `CopilotMarkdown(${chatCraftStyles.craftLoaded ?? 'styled'})`,
});
