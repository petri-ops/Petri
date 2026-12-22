/**
 * svgEditorViewerHelpers.ts — SvgEditorViewer 类型 + 模块级取数/渲染/DOM op 原语。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import { workspaceFileUrlFor } from '@/lib/previewFileUtils';
import { inspectSvgFile, type SvgInspectResult } from '@/lib/svgEditClient';
import { findByPath, sanitizeSvgForView, type SvgOp } from './svgEditorModel';
import { rewriteAssetHrefsForView } from './svgEditorImage';

export interface SvgEditorViewerProps {
  projectId: string;
  filePath: string;
  /** 宿主为全屏 modal 时初始即全宽（窄预览区放不下三卡+右栏）。 */
  defaultExpanded?: boolean;
  /** 宿主 modal 的「关闭编辑器」回调（工具条按钮与 Esc 都会触发）。 */
  onExitExpanded?: () => void;
  name?: string;
  active?: boolean;
}

export type LoadState =
  | { status: 'loading' }
  | { status: 'failed'; reason: string }
  | { status: 'ready'; inspect: SvgInspectResult; baseSha: string; removed: number };

export interface HistoryEntry {
  markup: string;
  opsLen: number;
}

/** 命令面板清单（模块级：不含闭包，渲染期零 ref 访问）。 */
export const COMMANDS = [
  { id: 'save', label: '保存修改（⌘S）' },
  { id: 'undo', label: '撤销未保存修改（⌘Z）' },
  { id: 'redo', label: '重做（⇧⌘Z）' },
  { id: 'delete', label: '删除选中元素（Delete）' },
  { id: 'duplicate', label: '复制选中元素（⌘D）' },
  { id: 'up', label: '上移一层' },
  { id: 'down', label: '下移一层' },
  { id: 'reload', label: '重新载入（丢弃未保存修改）' },
] as const;

export interface LoadedDocument {
  inspect: SvgInspectResult;
  markup: string;
  removed: number;
}

export interface SvgPreviewState {
  revision: string;
  at: string;
  markup: string;
  elements: Array<{ tag: string; path: number[]; id: string | null; attrCount: number; textPreview?: string }>;
}

export interface SvgCompareState {
  revision: string;
  at: string;
  markup: string;
  opacity: number;
}

export interface SvgProposalState {
  markup: string;
  ops: SvgOp[];
}

export interface SvgRenderCheckState {
  png: string;
  width: number;
  height: number;
}

export interface SvgTextEditState {
  path: number[];
  label: string;
  value: string;
  list: Array<{ path: number[]; label: string; text: string }>;
}

export interface SvgLayerRow {
  tag: string;
  path: number[];
  id?: string | null;
  attrCount: number;
  textPreview?: string;
}

/** 模块级取数（含视图脱敏）：供挂载 effect 与「重新载入」共用，不在组件作用域里同步 setState。 */
export async function fetchSvgDocument(projectId: string, filePath: string): Promise<LoadedDocument> {
  const inspect = await inspectSvgFile({ projectId, path: filePath });
  const response = await fetch(workspaceFileUrlFor(projectId, filePath));
  if (!response.ok) throw new Error(`读取 SVG 失败：HTTP ${response.status}`);
  const text = await response.text();
  const view = sanitizeSvgForView(text);
  if (!view.ok) throw new Error(`SVG 无法载入（${view.error || 'parse_error'}）`);
  // BLOCK-344 资产路径显示改写：href=项目内相对路径的 <image> 改写为 workspace 文件 URL
  // （真值不动——保存仍走磁盘原文 + span 引擎 op；此处只改视图显示，防相对路径裂图）
  const viewMarkup = rewriteAssetHrefsForView(view.markup || '', (relPath) =>
    workspaceFileUrlFor(projectId, relPath),
  );
  return { inspect, markup: viewMarkup, removed: view.removed };
}

/** P3 导出：触发浏览器下载（文件名纯派生，不触碰磁盘真值）。 */
export function triggerDownload(href: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/** P3 导出：活文档 markup → 离屏 PNG data URL；渲染失败如实回传，不伪造产物。 */
export function renderMarkupToPng(
  markupText: string,
  done: (result: { png: string; width: number; height: number } | { error: string }) => void,
): void {
  const vb = /viewBox="([\d.\-+\s]+)"/.exec(markupText);
  let width = 800; let height = 480;
  if (vb) {
    const parts = vb[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      const cap = 1024;
      const scale = Math.min(1, cap / Math.max(parts[2], parts[3]));
      width = Math.max(1, Math.round(parts[2] * scale));
      height = Math.max(1, Math.round(parts[3] * scale));
    }
  }
  const url = URL.createObjectURL(new Blob([markupText], { type: 'image/svg+xml;charset=utf-8' }));
  const img = new Image();
  const cleanup = () => URL.revokeObjectURL(url);
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) { done({ error: 'canvas 2D 上下文不可用' }); cleanup(); return; }
      ctx.drawImage(img, 0, 0, width, height);
      done({ png: canvas.toDataURL('image/png'), width, height });
    } catch (drawError: unknown) {
      done({ error: drawError instanceof Error ? drawError.message : String(drawError) });
    } finally {
      cleanup();
    }
  };
  img.onerror = () => { done({ error: '视图无法解码为位图' }); cleanup(); };
  img.src = url;
}

/** 把白名单 op 落到活视图（即时反馈；真值仍以保存时的后端 span 改写为准）。 */
export function applyOpsToDom(root: SVGSVGElement, ops: ReadonlyArray<SvgOp>): void {
  const resolve = (target: unknown): Element | null => {
    if (!target || typeof target !== 'object') return null;
    const t = target as { id?: string; path?: number[] };
    if (t.id) return root.querySelector(`#${CSS.escape(t.id)}`);
    return Array.isArray(t.path) ? findByPath(root, t.path) : null;
  };
  const str = (value: unknown): string => (typeof value === 'string' ? value : '');
  for (const op of ops) {
    const o = op as Record<string, unknown>;
    const kind = str(o.op);
    const el = resolve(o.target);
    if (kind === 'set_attr') {
      if (el) el.setAttribute(str(o.name), str(o.value));
    } else if (kind === 'remove_attr') {
      if (el) el.removeAttribute(str(o.name));
    } else if (kind === 'set_style') {
      const props = (o.props && typeof o.props === 'object' ? o.props : {}) as Record<string, unknown>;
      if (el && el instanceof SVGElement) {
        for (const [name, value] of Object.entries(props)) {
          el.style.setProperty(name, typeof value === 'string' ? value : '');
        }
      }
    } else if (kind === 'set_text') {
      if (el) el.textContent = str(o.text);
    } else if (kind === 'remove') {
      if (el) el.remove();
    } else if (kind === 'insert') {
      const parent = resolve(o.parent) || root;
      const markup = str(o.markup);
      if (!parent || !markup) continue;
      const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml');
      const fragment = doc.documentElement.firstElementChild;
      if (!fragment) continue;
      const imported = root.ownerDocument.importNode(fragment, true);
      const index = o.index;
      if (index === 'end' || typeof index !== 'number') parent.appendChild(imported);
      else parent.insertBefore(imported, parent.children[index] || null);
    } else if (kind === 'move') {
      const parent = resolve(o.parent) || root;
      const index = o.index;
      if (el && parent) {
        if (index === 'end' || typeof index !== 'number') parent.appendChild(el);
        else parent.insertBefore(el, parent.children[index] || null);
      }
    }
  }
}

/** color input 只认 #rrggbb：非 hex 值（none/rgb()/渐变）给中性灰，避免受控值非法。 */
export function toHexColor(value: string | undefined): string {
  if (!value) return '#000000';
  const raw = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  return '#888888';
}

export function decodePath(key: string): number[] {
  return key === '' ? [] : key.split('.').map((part) => Number(part));
}

export function comparePathDesc(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = i < a.length ? a[i] : -1;
    const bv = i < b.length ? b[i] : -1;
    if (av !== bv) return bv - av;
  }
  return 0;
}
