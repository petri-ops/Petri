// ============================================================
// FilePreviewSearchBar.tsx — UI-841 文件内轻量搜索条 + 自动换行扩展常量
//
// 零新依赖：不引入 @codemirror/search；代码/文本走 EditorApi.scrollToLine，
// Markdown 渲染态走 TreeWalker 定位文本并选中/滚入视野。
// ============================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { Icon } from '@/components/icons/Icon';
import type { EditorApi } from '@/components/editor/CodeMirror/types';
import styles from './RightFileTreeToolbar.module.css';

export const LINE_WRAPPING_EXTENSIONS: Extension[] = [EditorView.lineWrapping];
export const EMPTY_EDITOR_EXTENSIONS: Extension[] = [];

export interface TextMatchPos {
  line: number;
  column: number;
}

const MAX_MATCHES = 500;

export function findTextMatches(text: string, query: string): TextMatchPos[] {
  const needle = query.trim().toLowerCase();
  if (!text || !needle) return [];
  const matches: TextMatchPos[] = [];
  const lines = text.split('\n');
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const lineText = lines[lineIdx].toLowerCase();
    let from = 0;
    while (from <= lineText.length - needle.length) {
      const col = lineText.indexOf(needle, from);
      if (col < 0) break;
      matches.push({ line: lineIdx + 1, column: col });
      if (matches.length >= MAX_MATCHES) return matches;
      from = col + Math.max(1, needle.length);
    }
  }
  return matches;
}

function focusMarkdownMatch(container: HTMLElement | null, query: string, targetIndex: number): boolean {
  if (!container || !query.trim() || typeof document === 'undefined') return false;
  const needle = query.trim().toLowerCase();
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let node = walker.nextNode();
  while (node) {
    const raw = (node.nodeValue || '').toLowerCase();
    let from = 0;
    while (from <= raw.length - needle.length) {
      const col = raw.indexOf(needle, from);
      if (col < 0) break;
      if (seen === targetIndex) {
        const range = document.createRange();
        range.setStart(node, col);
        range.setEnd(node, col + needle.length);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        const parent = node.parentElement;
        parent?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
        return true;
      }
      seen += 1;
      from = col + Math.max(1, needle.length);
    }
    node = walker.nextNode();
  }
  return false;
}

export function FilePreviewSearchBar({
  open,
  text,
  isMarkdownPreview,
  editorApiRef,
  mdPreviewRef,
  onClose,
}: {
  open: boolean;
  text: string;
  isMarkdownPreview: boolean;
  editorApiRef: React.MutableRefObject<EditorApi | null>;
  mdPreviewRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
}): React.ReactElement | null {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matches = useMemo(() => findTextMatches(text, query), [text, query]);
  const safeIndex = matches.length === 0 ? 0 : Math.min(activeIndex, matches.length - 1);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const jumpTo = useCallback((index: number) => {
    if (matches.length === 0) return;
    const wrapped = (index + matches.length) % matches.length;
    setActiveIndex(wrapped);
    const hit = matches[wrapped];
    if (isMarkdownPreview) {
      focusMarkdownMatch(mdPreviewRef.current, query, wrapped);
      return;
    }
    if (hit) {
      editorApiRef.current?.scrollToLine({
        line: hit.line,
        column: hit.column,
        highlight: true,
        y: 'center',
      });
    }
  }, [editorApiRef, isMarkdownPreview, matches, mdPreviewRef, query]);

  useEffect(() => {
    if (!open || !query.trim() || matches.length === 0) return;
    const hit = matches[safeIndex];
    if (isMarkdownPreview) {
      focusMarkdownMatch(mdPreviewRef.current, query, safeIndex);
    } else if (hit) {
      editorApiRef.current?.scrollToLine({
        line: hit.line,
        column: hit.column,
        highlight: true,
        y: 'center',
      });
    }
  }, [editorApiRef, isMarkdownPreview, matches, mdPreviewRef, open, query, safeIndex]);

  if (!open) return null;

  return (
    <div className={styles.searchBar} role="search" data-testid="file-preview-search-bar">
      <Icon name="search" size={13} />
      <input
        ref={inputRef}
        type="text"
        className={styles.searchInput}
        data-testid="file-preview-search-input"
        placeholder="在当前文件中搜索…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          } else if (event.key === 'Enter') {
            event.preventDefault();
            jumpTo(safeIndex + (event.shiftKey ? -1 : 1));
          }
        }}
      />
      <span className={styles.searchCount} data-testid="file-preview-search-count">
        {query.trim() ? (matches.length > 0 ? `${safeIndex + 1} / ${matches.length}` : '无匹配') : ''}
      </span>
      <button
        type="button"
        className={styles.searchNav}
        disabled={matches.length === 0}
        onClick={() => jumpTo(safeIndex - 1)}
        title="上一个匹配 (Shift+Enter)"
        aria-label="上一个匹配"
      >
        <Icon name="chevron-up" size={13} />
      </button>
      <button
        type="button"
        className={styles.searchNav}
        disabled={matches.length === 0}
        onClick={() => jumpTo(safeIndex + 1)}
        title="下一个匹配 (Enter)"
        aria-label="下一个匹配"
      >
        <Icon name="chevron-down" size={13} />
      </button>
      <button
        type="button"
        className={styles.searchNav}
        onClick={onClose}
        title="关闭搜索 (Esc)"
        aria-label="关闭搜索"
      >
        <Icon name="x" size={13} />
      </button>
    </div>
  );
}
