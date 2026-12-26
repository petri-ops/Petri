/**
 * UI-825 — Shell（bash/sh/zsh）代码块的轻量 HAST 补全着色插件。
 *
 * 根因：highlight.js 原生 bash 词法器只对 shell 内置命令（cd/echo/export）、注释与引号字符串
 * 打标，导致 `npm install`、`npm run dev`、`&&` 等高频工程命令几乎全黑。
 * 本插件紧接 rehypeHighlight 之后、rehypeSanitize 之前运行，只补全未着色文本节点中的
 * 命令词、参数、标志与管道/逻辑操作符，零新增依赖，且所有产物类均经 sanitize 白名单校验。
 */

interface HastTextNode {
  type: 'text';
  value: string;
}

interface HastElementNode {
  type: 'element';
  tagName: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

interface HastRootNode {
  type: 'root';
  children?: HastNode[];
}

type HastNode = HastTextNode | HastElementNode | HastRootNode | { type: string; children?: HastNode[] };

const SHELL_LANG_RE = /^language-(?:bash|sh|zsh|shell)$/i;
const SHELL_TOKEN_RE = /(\r?\n|[ \t]+|&&|\|\||>>|[|;><]|[^\s&|;><]+)/g;
const SHELL_OP_RE = /^(?:&&|\|\||>>|[|;><])$/;
const SHELL_FLAG_RE = /^-{1,2}[A-Za-z0-9][\w-]*$/;

function getClassNames(node: HastElementNode): string[] {
  const raw = node.properties?.className;
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string');
  if (typeof raw === 'string') return raw.split(/\s+/).filter(Boolean);
  return [];
}

function makeSpan(className: string, value: string): HastElementNode {
  return {
    type: 'element',
    tagName: 'span',
    properties: { className: [className] },
    children: [{ type: 'text', value }],
  };
}

function tokenizeShellText(
  value: string,
  state: { atCommandStart: boolean },
): HastNode[] {
  const out: HastNode[] = [];
  let match: RegExpExecArray | null;
  SHELL_TOKEN_RE.lastIndex = 0;
  while ((match = SHELL_TOKEN_RE.exec(value)) !== null) {
    const token = match[0];
    if (token === '\n' || token === '\r\n') {
      state.atCommandStart = true;
      out.push({ type: 'text', value: token });
      continue;
    }
    if (/^[ \t]+$/.test(token)) {
      out.push({ type: 'text', value: token });
      continue;
    }
    if (SHELL_OP_RE.test(token)) {
      state.atCommandStart = true;
      out.push(makeSpan('hljs-keyword', token));
      continue;
    }
    if (SHELL_FLAG_RE.test(token)) {
      state.atCommandStart = false;
      out.push(makeSpan('hljs-attr', token));
      continue;
    }
    if (state.atCommandStart) {
      state.atCommandStart = false;
      out.push(makeSpan('hljs-built_in', token));
      continue;
    }
    out.push(makeSpan('hljs-string', token));
  }
  return out;
}

function enhanceShellCodeNode(codeNode: HastElementNode): void {
  if (!codeNode.children || codeNode.children.length === 0) return;
  const state = { atCommandStart: true };
  const nextChildren: HastNode[] = [];
  for (const child of codeNode.children) {
    if (child.type === 'text' && 'value' in child && typeof child.value === 'string') {
      nextChildren.push(...tokenizeShellText(child.value, state));
      continue;
    }
    if (child.type === 'element') {
      const classes = getClassNames(child as HastElementNode);
      if (classes.some((c) => c === 'hljs-built_in' || c === 'hljs-keyword')) {
        state.atCommandStart = false;
      }
    }
    nextChildren.push(child);
  }
  codeNode.children = nextChildren;
}

function walkHast(node: HastNode): void {
  if (node.type === 'element') {
    const el = node as HastElementNode;
    if (el.tagName === 'code') {
      const classes = getClassNames(el);
      if (classes.some((c) => SHELL_LANG_RE.test(c))) {
        enhanceShellCodeNode(el);
        return;
      }
    }
  }
  if ('children' in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      walkHast(child);
    }
  }
}

export function rehypeEnhanceShellHighlight() {
  return (tree: HastNode): void => {
    walkHast(tree);
  };
}
