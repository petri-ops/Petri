// ============================================================
// inlineTokens.ts — UI-839 输入框与用户消息内联短链 Token 模型（纯函数层）
//
// 使用全角【...】分隔符（绝不以半角 `[` 开头）：服务端 chat.js cleanContent
// 正则 /^\[[^\]]+\]\s*\n?/ 会剥除行首半角方括号前缀，全角【...】不会被误删。
// ============================================================
import type { UploadedAttachmentRef } from './attachmentUpload';

export type InlineTokenKind = 'file' | 'folder' | 'image' | 'pending-image' | 'pending-file';

export interface InlineToken {
  kind: InlineTokenKind;
  value: string;
  raw: string;
}

export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'token'; token: InlineToken };

const KIND_TO_TAG: Record<InlineTokenKind, string> = {
  file: '文件',
  folder: '目录',
  image: '图片',
  'pending-image': '暂存图',
  'pending-file': '暂存文件',
};

const TAG_TO_KIND = new Map<string, InlineTokenKind>([
  ['文件', 'file'],
  ['目录', 'folder'],
  ['图片', 'image'],
  ['暂存图', 'pending-image'],
  ['暂存文件', 'pending-file'],
]);

const INLINE_TOKEN_RE = /【(文件|目录|图片|暂存图|暂存文件):([^】\n]+)】/g;

export function formatInlineToken(kind: InlineTokenKind, value: string): string {
  const tag = KIND_TO_TAG[kind];
  return `【${tag}:${value}】`;
}

export function hasInlineTokens(text: string): boolean {
  if (!text || !text.includes('【')) return false;
  INLINE_TOKEN_RE.lastIndex = 0;
  return INLINE_TOKEN_RE.test(text);
}

export function parseInlineSegments(text: string): InlineSegment[] {
  if (!text) return [];
  if (!text.includes('【')) return [{ type: 'text', text }];

  const segments: InlineSegment[] = [];
  INLINE_TOKEN_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null = INLINE_TOKEN_RE.exec(text);
  while (match !== null) {
    const start = match.index;
    if (start > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, start) });
    }
    const kind = TAG_TO_KIND.get(match[1]);
    const value = match[2];
    if (kind && value) {
      segments.push({
        type: 'token',
        token: { kind, value, raw: match[0] },
      });
    } else {
      segments.push({ type: 'text', text: match[0] });
    }
    lastIndex = start + match[0].length;
    match = INLINE_TOKEN_RE.exec(text);
  }
  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }
  return segments;
}

export function extractPendingAttachmentIds(text: string): Set<string> {
  const ids = new Set<string>();
  if (!text || !text.includes('【暂存')) return ids;
  for (const seg of parseInlineSegments(text)) {
    if (seg.type === 'token' && (seg.token.kind === 'pending-image' || seg.token.kind === 'pending-file')) {
      ids.add(seg.token.value);
    }
  }
  return ids;
}

export function resolvePendingTokensForSend(
  text: string,
  uploadedById: ReadonlyMap<string, UploadedAttachmentRef>,
): { text: string; inlinedPaths: Set<string> } {
  const inlinedPaths = new Set<string>();
  if (!text || !text.includes('【暂存')) return { text, inlinedPaths };

  const out: string[] = [];
  for (const seg of parseInlineSegments(text)) {
    if (seg.type === 'text') {
      out.push(seg.text);
      continue;
    }
    const { kind, value, raw } = seg.token;
    if (kind === 'pending-image' || kind === 'pending-file') {
      const ref = uploadedById.get(value);
      if (ref && ref.path) {
        inlinedPaths.add(ref.path);
        const nextKind: InlineTokenKind = kind === 'pending-image' ? 'image' : 'file';
        out.push(formatInlineToken(nextKind, ref.path));
      }
      // 若 uploadedById 中无对应附件（已被删或失效），丢弃孤立暂存 token
      continue;
    }
    out.push(raw);
  }
  return { text: out.join(''), inlinedPaths };
}

export function insertInlineTokensAtCaret(
  current: string,
  caret: number,
  tokens: string[],
): { text: string; caret: number } {
  const validTokens = tokens.filter(Boolean);
  if (validTokens.length === 0) {
    const safeCaret = Math.max(0, Math.min(current.length, caret));
    return { text: current, caret: safeCaret };
  }
  const safeCaret = Math.max(0, Math.min(current.length, caret));
  const before = current.slice(0, safeCaret);
  const after = current.slice(safeCaret);
  const inserted = validTokens.join(' ');
  return {
    text: `${before}${inserted}${after}`,
    caret: before.length + inserted.length,
  };
}

export function tokenShortName(kind: InlineTokenKind, value: string): string {
  const trimmed = value.replace(/\/+$/, '');
  const base = trimmed.split('/').pop() || trimmed;
  if (kind === 'folder') return `${base}/`;
  return base;
}
