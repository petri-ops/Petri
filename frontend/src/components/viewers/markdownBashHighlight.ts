/**
 * UI-825 — Shell（bash/sh/zsh）代码块的轻量 HAST 补全着色插件。
 *
 * 根因：highlight.js 原生 bash 词法器只对 shell 内置命令（cd/echo/export）、注释与引号字符串
 * 打标，导致 `npm install`、`npm run dev`、`&&` 等高频工程命令几乎全黑。
 * 本插件紧接 rehypeHighlight 之后、rehypeSanitize 之前运行，只补全未着色文本节点中的
 * 命令词、参数、标志与管道/逻辑操作符，零新增依赖，且所有产物类均经 sanitize 白名单校验。
 */

import { SHELL_LANG_RE, tokenizeShellText, type ShellTokenState } from '../ui/shellHighlight';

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

function enhanceShellCodeNode(codeNode: HastElementNode): void {
  if (!codeNode.children || codeNode.children.length === 0) return;
  const state: ShellTokenState = { atCommandStart: true };
  const nextChildren: HastNode[] = [];
  for (const child of codeNode.children) {
    if (child.type === 'text' && 'value' in child && typeof child.value === 'string') {
      for (const seg of tokenizeShellText(child.value, state)) {
        if (seg.kind === 'text') {
          nextChildren.push({ type: 'text', value: seg.value });
        } else {
          nextChildren.push(makeSpan(seg.kind, seg.value));
        }
      }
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
