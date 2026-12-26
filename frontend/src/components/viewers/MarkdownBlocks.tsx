import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import styles from './MarkdownViewer.module.css';

function extractReactText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractReactText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractReactText(node.props.children);
  }
  return '';
}

function detectCodeLanguage(children: React.ReactNode): string {
  const arr = React.Children.toArray(children);
  for (const child of arr) {
    if (React.isValidElement<{ className?: string }>(child)) {
      const cls = child.props.className || '';
      const match = /language-([\w.+#-]+)/i.exec(cls);
      if (match?.[1]) return match[1].toLowerCase();
    }
  }
  return 'text';
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  return false;
}

export function MarkdownCodeBlock({
  children,
  node: _node,
  ...rest
}: React.HTMLAttributes<HTMLPreElement> & { node?: unknown }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lang = detectCodeLanguage(children);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const handleCopy = useCallback(() => {
    const raw = extractReactText(children).replace(/\n$/, '');
    void copyTextToClipboard(raw).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    });
  }, [children]);

  return (
    <div className={styles.codeCard} data-testid="md-code-card">
      <div className={styles.codeHeader}>
        <span className={styles.codeLang} data-testid="md-code-lang">{lang}</span>
        <button
          type="button"
          className={styles.codeCopyAction}
          data-testid="md-code-copy"
          aria-label={copied ? '已复制' : '复制代码'}
          title={copied ? '已复制' : '复制代码'}
          onClick={handleCopy}
        >
          <Icon name={copied ? 'check' : 'copy'} size={13} />
        </button>
      </div>
      <pre {...rest} className={styles.codePre}>
        {children}
      </pre>
    </div>
  );
}

function escapeMarkdownCell(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
}

function serializeTableToMarkdown(table: HTMLTableElement): string {
  const headRow = table.querySelector('thead tr');
  const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
  const allRows = headRow ? [headRow, ...bodyRows] : Array.from(table.querySelectorAll('tr'));
  if (allRows.length === 0) return '';

  const readCells = (row: Element): string[] =>
    Array.from(row.querySelectorAll('th, td')).map((cell) => escapeMarkdownCell(cell.textContent || ''));

  const headerCells = readCells(allRows[0]);
  if (headerCells.length === 0) return '';
  const colCount = headerCells.length;
  const lines: string[] = [
    `| ${headerCells.join(' | ')} |`,
    `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`,
  ];

  for (const row of allRows.slice(1)) {
    const cells = readCells(row);
    const padded = Array.from({ length: colCount }, (_, idx) => cells.at(idx) ?? '');
    lines.push(`| ${padded.join(' | ')} |`);
  }
  return lines.join('\n');
}

function VerticalDotsGlyph(): React.ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  );
}

function TableWidthGlyph({ compact }: { compact: boolean }): React.ReactElement {
  if (compact) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="15 3 21 3 21 9" />
        <polyline points="9 21 3 21 3 15" />
        <line x1="21" y1="3" x2="14" y2="10" />
        <line x1="3" y1="21" x2="10" y2="14" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="3" y1="12" x2="9" y2="12" />
      <polyline points="6 9 9 12 6 15" />
      <line x1="21" y1="12" x2="15" y2="12" />
      <polyline points="18 9 15 12 18 15" />
    </svg>
  );
}

export function MarkdownTableCard({
  children,
  node: _node,
  ...rest
}: React.TableHTMLAttributes<HTMLTableElement> & { node?: unknown }): React.ReactElement {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const [widthMode, setWidthMode] = useState<'full' | 'compact'>('full');
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const toggleWidth = useCallback(() => {
    setWidthMode((prev) => (prev === 'full' ? 'compact' : 'full'));
  }, []);

  const handleCopyMarkdown = useCallback(() => {
    if (!tableRef.current) return;
    const md = serializeTableToMarkdown(tableRef.current);
    if (!md) return;
    void copyTextToClipboard(md).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setMenuOpen(false);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    });
  }, []);

  const handleToggleWidthFromMenu = useCallback(() => {
    toggleWidth();
    setMenuOpen(false);
  }, [toggleWidth]);

  return (
    <div
      ref={cardRef}
      className={`${styles.tableCard}${widthMode === 'compact' ? ` ${styles.tableCardCompact}` : ''}`}
      data-testid="md-table-card"
      data-width-mode={widthMode}
    >
      <div className={`${styles.tableActions}${menuOpen ? ` ${styles.tableActionsVisible}` : ''}`}>
        <button
          type="button"
          className={styles.tableControl}
          data-testid="md-table-width-btn"
          aria-label={widthMode === 'compact' ? '展开宽度' : '最小化宽度'}
          title={widthMode === 'compact' ? '展开宽度' : '最小化宽度'}
          onClick={toggleWidth}
        >
          <TableWidthGlyph compact={widthMode === 'compact'} />
        </button>
        <button
          type="button"
          className={styles.tableControl}
          data-testid="md-table-more"
          aria-label="表格更多操作"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="表格操作"
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <VerticalDotsGlyph />
        </button>
        {menuOpen ? (
          <div className={styles.tableMenu} role="menu" data-testid="md-table-menu">
            <button
              type="button"
              role="menuitem"
              className={styles.tableMenuItem}
              data-testid="md-table-copy"
              onClick={handleCopyMarkdown}
            >
              <Icon name={copied ? 'check' : 'copy'} size={14} />
              <span>{copied ? '已复制 Markdown' : '复制为 Markdown'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.tableMenuItem}
              data-testid="md-table-toggle-width"
              onClick={handleToggleWidthFromMenu}
            >
              <TableWidthGlyph compact={widthMode === 'compact'} />
              <span>{widthMode === 'compact' ? '展开宽度' : '最小化宽度'}</span>
            </button>
          </div>
        ) : null}
      </div>
      <div className={styles.tableScroll}>
        <table ref={tableRef} {...rest}>
          {children}
        </table>
      </div>
    </div>
  );
}
