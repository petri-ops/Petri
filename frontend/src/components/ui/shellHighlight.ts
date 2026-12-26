/**
 * UI-826 — Shell（bash/sh/zsh）代码高亮共享分词与 HTML 增强器。
 *
 * 复用自 UI-825 `markdownBashHighlight.ts`，为 `MarkdownViewer`（HAST）与
 * 主对话 `HighlightedCode`（highlight.js HTML 字符串）提供单一真源分词规则，
 * 零新增依赖、零重复逻辑。
 */

type ShellTokenKind = 'text' | 'hljs-keyword' | 'hljs-attr' | 'hljs-built_in' | 'hljs-string';

export interface ShellTokenSegment {
  kind: ShellTokenKind;
  value: string;
}

export interface ShellTokenState {
  atCommandStart: boolean;
}

export const SHELL_LANG_RE = /^language-(?:bash|sh|zsh|shell)$/i;

const SHELL_TOKEN_RE = /(\r?\n|[ \t]+|&&|\|\||>>|[|;><]|[^\s&|;><]+)/g;
const SHELL_HTML_TOKEN_RE = /(\r?\n|[ \t]+|&amp;&amp;|\|\||&gt;&gt;|&gt;|&lt;|[|;])/g;
const SHELL_OP_RE = /^(?:&&|\|\||>>|[|;><])$/;
const SHELL_FLAG_RE = /^-{1,2}[A-Za-z0-9][\w-]*$/;

function classifyShellToken(rawToken: string, state: ShellTokenState): ShellTokenKind {
  if (rawToken === '\n' || rawToken === '\r\n') {
    state.atCommandStart = true;
    return 'text';
  }
  if (/^[ \t]+$/.test(rawToken)) {
    return 'text';
  }
  if (SHELL_OP_RE.test(rawToken)) {
    state.atCommandStart = true;
    return 'hljs-keyword';
  }
  if (SHELL_FLAG_RE.test(rawToken)) {
    state.atCommandStart = false;
    return 'hljs-attr';
  }
  if (state.atCommandStart) {
    state.atCommandStart = false;
    return 'hljs-built_in';
  }
  return 'hljs-string';
}

function unescapeShellOp(token: string): string {
  switch (token) {
    case '&amp;&amp;':
      return '&&';
    case '&gt;&gt;':
      return '>>';
    case '&gt;':
      return '>';
    case '&lt;':
      return '<';
    default:
      return token;
  }
}

export function tokenizeShellText(value: string, state: ShellTokenState): ShellTokenSegment[] {
  const out: ShellTokenSegment[] = [];
  let match: RegExpExecArray | null;
  SHELL_TOKEN_RE.lastIndex = 0;
  while ((match = SHELL_TOKEN_RE.exec(value)) !== null) {
    const token = match[0];
    out.push({ kind: classifyShellToken(token, state), value: token });
  }
  return out;
}

function enhanceEscapedShellChunk(chunk: string, state: ShellTokenState): string {
  if (!chunk) return '';
  const parts = chunk.split(SHELL_HTML_TOKEN_RE);
  let out = '';
  for (const part of parts) {
    if (!part) continue;
    const kind = classifyShellToken(unescapeShellOp(part), state);
    if (kind === 'text') {
      out += part;
    } else {
      out += `<span class="${kind}">${part}</span>`;
    }
  }
  return out;
}

export function enhanceHighlightedShellHtml(hljsHtml: string): string {
  if (!hljsHtml) return '';
  const state: ShellTokenState = { atCommandStart: true };
  const parts = hljsHtml.split(/(<[^>]+>)/g);
  let spanDepth = 0;
  let out = '';

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('<')) {
      if (part.startsWith('</')) {
        spanDepth = Math.max(0, spanDepth - 1);
      } else if (!part.endsWith('/>')) {
        if (/\bclass="[^"]*\b(?:hljs-built_in|hljs-keyword)\b/.test(part)) {
          state.atCommandStart = false;
        }
        spanDepth += 1;
      }
      out += part;
      continue;
    }
    if (spanDepth > 0) {
      if (/\r?\n$/.test(part)) {
        state.atCommandStart = true;
      }
      out += part;
      continue;
    }
    out += enhanceEscapedShellChunk(part, state);
  }
  return out;
}
