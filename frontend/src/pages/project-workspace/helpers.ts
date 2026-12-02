// ============================================================
// Pure helper functions for file-type detection and
// formatting used by the project-workspace page.
//
// All helpers are deliberately framework-agnostic: no React, no
// DOM access. This keeps them easy to unit-test in isolation and
// avoids accidental coupling to the project-workspace component.
//
// Originally embedded inside the 3222-line project-workspace.tsx;
// extracted by BLOCK-9 PHASE 3 senior-engineer-review split.
// ============================================================

// BLOCK-334 P2 — isCsvFile/isPdfFile/isHtmlFile/isJsonFile 四个判定随 viewerRegistry 唯一分派退役。
import type { OfficePreviewKind } from '@/lib/office-file-preview';

export function withReportTheme(url: string, theme: 'light' | 'dark'): string {
  if (!url) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}theme=${theme}`;
}


export function detectOfficeKind(name?: string): OfficePreviewKind | null {
  if (!name) return null;
  const ext = name.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'docx':
    case 'docm':
    case 'dotx':
      return 'docx';
    case 'xlsx':
    case 'xlsm':
    case 'xltx':
    case 'xlsb':
      return 'xlsx';
    case 'pptx':
    case 'pptm':
    case 'ppsx':
    case 'potx':
      return 'pptx';
    case 'odt':
      return 'odt';
    case 'ods':
      return 'ods';
    case 'odp':
      return 'odp';
    case 'pages':
      return 'pages';
    case 'numbers':
      return 'numbers';
    case 'keynote':
      return 'keynote';
    default:
      return null;
  }
}

export function fallbackKindForExtension(ext: string): OfficePreviewKind {
  const normalized = ext.toLowerCase();
  if (normalized.startsWith('h5') || normalized === 'hdf5') return 'h5';
  switch (normalized) {
    case 'rdata':
      return 'rdata';
    case 'rds':
      return 'rds';
    case 'loom':
      return 'loom';
    case 'mtx':
      return 'mtx';
    case 'rtf':
      return 'rtf';
    case 'epub':
      return 'epub';
    default:
      return 'binary';
  }
}

/** Human-readable byte size: B / KB / MB / GB. */
export function formatSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

/** UI-400-6 — Parse level 1-3 ATX headings for Markdown TOC, skipping fenced code blocks. */
export function parseMdHeadings(text: string): Array<{ level: 1 | 2 | 3; text: string }> {
  const items: Array<{ level: 1 | 2 | 3; text: string }> = [];
  let inFence = false;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    items.push({ level: m[1].length as 1 | 2 | 3, text: m[2].replace(/`/g, '').trim() });
  }
  return items;
}
