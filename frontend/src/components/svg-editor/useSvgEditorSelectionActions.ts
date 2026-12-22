/**
 * useSvgEditorSelectionActions.ts — 选区/属性/样式/对齐/删除/复制/层级/文字编辑等动作回调。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import * as React from 'react';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import {
  alignOps,
  batchAttrOps,
  drawOp,
  layerVisibilityOps,
  pasteStyleOps,
  readAttrs,
  selectionContextPrompt,
  snapshotStyle,
  textSegmentsOf,
  parseStyleAttr,
  type AlignMode,
  type DrawTool,
  type StyleSnapshot,
} from './svgEditorInspector';
import {
  duplicateOp,
  findByPath,
  orderOp,
  translateOp,
  type SvgOp,
} from './svgEditorModel';
import { comparePathDesc, decodePath, type SvgTextEditState } from './svgEditorViewerHelpers';

export function useSvgEditorSelectionActions({
  filePath,
  rootEl,
  selected,
  setSelected,
  tool,
  setTool,
  selectedProps,
  setSelectedProps,
  styleClip,
  setStyleClip,
  styleRows,
  setStyleRows,
  setTextEdit,
  commit,
  currentMarkup,
  setNotice,
}: {
  filePath: string;
  rootEl: () => SVGSVGElement | null;
  selected: Set<string>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  tool: DrawTool;
  setTool: (tool: DrawTool) => void;
  selectedProps: Record<string, string>;
  setSelectedProps: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  styleClip: StyleSnapshot | null;
  setStyleClip: React.Dispatch<React.SetStateAction<StyleSnapshot | null>>;
  styleRows: Array<{ name: string; value: string }>;
  setStyleRows: React.Dispatch<React.SetStateAction<Array<{ name: string; value: string }>>>;
  setTextEdit: React.Dispatch<React.SetStateAction<SvgTextEditState | null>>;
  commit: (ops: SvgOp[], nextMarkup: string) => void;
  currentMarkup: () => string;
  setNotice: (message: string | null) => void;
}) {
  /** 属性改动：批量应用到当前选中（多选天然支持「批量套样式」）。 */
  const applyAttr = React.useCallback((name: string, value: string) => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    const targets = Array.from(selected).map((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      return { id: el?.getAttribute('id') || undefined, path };
    });
    const trimmed = value.trim();
    const ops = batchAttrOps(targets, name, trimmed === '' ? null : trimmed);
    if (ops.length === 0) return;
    commit(ops, currentMarkup());
    setSelectedProps((prev) => (trimmed === '' ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== name)) : { ...prev, [name]: trimmed }));
  }, [commit, currentMarkup, rootEl, selected, setSelectedProps]);

  /** W3 绘制：拖出的框 → 白名单 insert op。 */
  const handleDrawBox = React.useCallback((box: { x: number; y: number; width: number; height: number }) => {
    if (tool === 'select') return;
    const color = selectedProps.fill || '#4a7cba';
    const rxRaw = Number(selectedProps.rx);
    const op = drawOp(tool, box, {
      color,
      strokeWidth: Number(selectedProps['stroke-width']) || 2,
      ...(Number.isFinite(rxRaw) && rxRaw > 0 ? { rx: rxRaw } : {}),
    });
    if (!op) return;
    setTool('select');
    commit([op], currentMarkup());
    setNotice(`已插入 <${tool}>；⌘S 保存到文件`);
  }, [commit, currentMarkup, selectedProps, setNotice, setTool, tool]);

  /** W2 行内文字：双击 text/tspan 打开覆盖输入（多行 tspan 逐段编辑）。 */
  const openTextEditor = React.useCallback(() => {
    const root = rootEl();
    if (!root || selected.size !== 1) return;
    const el = findByPath(root, decodePath(Array.from(selected)[0]));
    const list = textSegmentsOf(root, el);
    if (list.length === 0) return;
    const first = list[0];
    setTextEdit({ path: first.path, label: first.label, value: first.text, list });
  }, [rootEl, selected, setTextEdit]);

  /** W4 选区 → 会话（单一 ContextItem 通道 copilotAsk，不建第二注入面）。 */
  const askAgent = React.useCallback(() => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    const elements = Array.from(selected).slice(0, 12).map((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      return {
        label: el?.getAttribute('id') ? `#${el.getAttribute('id')}` : `<${el?.tagName || '?'}>`,
        path,
        tag: (el?.tagName || '').toLowerCase(),
        attrs: readAttrs(el),
      };
    });
    dispatchPetriEvent(petriEvents.copilotAsk, { prompt: selectionContextPrompt({ filePath, elements }) });
    setNotice('已把选中元素与属性放进会话输入框');
  }, [filePath, rootEl, selected, setNotice]);

  /** W2 样式剪贴板：复制当前选中元素的样式（属性白名单内）。 */
  const copyStyle = React.useCallback(() => {
    const root = rootEl();
    if (!root || selected.size !== 1) return;
    const snapshot = snapshotStyle(findByPath(root, decodePath(Array.from(selected)[0])));
    if (!snapshot) { setNotice('该元素没有可复制的样式属性'); return; }
    setStyleClip(snapshot);
    setNotice(`已复制样式：${snapshot.label}（${Object.keys(snapshot.attrs).length} 项）`);
  }, [rootEl, selected, setNotice, setStyleClip]);

  /** W2 样式粘贴：应用到当前全部选中（多元素批量套样式）。 */
  const pasteStyle = React.useCallback(() => {
    const root = rootEl();
    if (!root || !styleClip || selected.size === 0) return;
    const targets = Array.from(selected).map((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      return { id: el?.getAttribute('id') || undefined, path };
    });
    const ops = pasteStyleOps(targets, styleClip);
    if (ops.length === 0) return;
    commit(ops, currentMarkup());
    setNotice(`已把 ${styleClip.label} 的样式套到 ${targets.length} 个元素`);
  }, [commit, currentMarkup, rootEl, selected, setNotice, styleClip]);

  /** 多选对齐：按整体包围盒平移（只改 transform，不动几何定义）。 */
  const applyAlign = React.useCallback((mode: AlignMode) => {
    const root = rootEl();
    if (!root || selected.size < 2) return;
    const entries = Array.from(selected).map((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      const box = el && typeof (el as SVGGraphicsElement).getBBox === 'function'
        ? (el as SVGGraphicsElement).getBBox()
        : { x: 0, y: 0, width: 0, height: 0 };
      return {
        key,
        id: el?.getAttribute('id') || undefined,
        path,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        transform: el?.getAttribute('transform') ?? null,
      };
    });
    const ops = alignOps(entries, mode);
    if (ops.length === 0) { setNotice('已对齐，无需移动'); return; }
    commit(ops, currentMarkup());
    setNotice(`已对齐 ${entries.length} 个元素`);
  }, [commit, currentMarkup, rootEl, selected, setNotice]);

  const targetFor = React.useCallback((el: Element): Record<string, unknown> => {
    const id = el.getAttribute('id');
    const root = rootEl();
    if (id) return { id };
    if (!root) return { path: [] };
    const path: number[] = [];
    let cur: Element | null = el;
    while (cur && cur !== root) {
      const parent: Element | null = cur.parentElement;
      if (!parent) break;
      path.unshift(Array.prototype.indexOf.call(parent.children, cur));
      cur = parent;
    }
    return { path };
  }, [rootEl]);

  const deleteSelected = React.useCallback(() => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    const targets = Array.from(selected)
      .map(decodePath)
      .sort(comparePathDesc)
      .map((path) => findByPath(root, path))
      .filter((el): el is Element => !!el && el !== root);
    if (targets.length === 0) return;
    const ops: SvgOp[] = targets.map((el) => {
      const target = targetFor(el);
      if (el.parentNode) el.parentNode.removeChild(el);
      return { op: 'remove', target };
    });
    commit(ops, currentMarkup());
    setSelected(new Set());
  }, [commit, currentMarkup, rootEl, selected, setSelected, targetFor]);

  const duplicateSelected = React.useCallback(() => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    const ops: SvgOp[] = [];
    Array.from(selected).forEach((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      if (!el || !el.parentElement) return;
      const clone = el.cloneNode(true) as Element;
      clone.removeAttribute('id');
      el.parentElement.insertBefore(clone, el.nextSibling);
      const duplicate = duplicateOp(path, clone.outerHTML);
      if (duplicate) ops.push(duplicate);
    });
    if (ops.length === 0) return;
    commit(ops, currentMarkup());
    setSelected(new Set());
  }, [commit, currentMarkup, rootEl, selected, setSelected]);

  const reorder = React.useCallback((direction: 'up' | 'down') => {
    const root = rootEl();
    if (!root || selected.size !== 1) return;
    const path = decodePath(Array.from(selected)[0]);
    const el = findByPath(root, path);
    if (!el || !el.parentElement) return;
    const op = orderOp(path, direction);
    if (!op) return;
    const siblings = el.parentElement.children;
    const currentIndex = Array.prototype.indexOf.call(siblings, el);
    const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= siblings.length) return;
    if (direction === 'up') el.parentElement.insertBefore(el, siblings[currentIndex - 1]);
    else el.parentElement.insertBefore(siblings[currentIndex + 1], el);
    commit([op], currentMarkup());
  }, [commit, currentMarkup, rootEl, selected]);

  /** P3 图层可见性：眼睛按钮折算 set_style/remove_attr op，真值仍走保存。 */
  const toggleLayerVisibility = React.useCallback((key: string) => {
    const root = rootEl();
    if (!root) return;
    const el = findByPath(root, decodePath(key));
    if (!el) return;
    const hidden = parseStyleAttr(el.getAttribute('style')).some((s) => s.name === 'display' && s.value.trim() === 'none')
      || el.getAttribute('display') === 'none';
    const ops = layerVisibilityOps(root, el, hidden);
    if (ops.length === 0) return;
    commit(ops, currentMarkup());
    setNotice(hidden ? '已显示图层；⌘S 保存到文件' : '已隐藏图层；⌘S 保存到文件');
  }, [commit, currentMarkup, rootEl, setNotice]);

  /** P1.1 选区浮动工具条：动作与属性面板动作行/快捷键同源（deleteSelected/duplicateSelected/askAgent/openTextEditor）。 */
  const handleSelectionAction = React.useCallback((action: 'delete' | 'duplicate' | 'ask' | 'text') => {
    if (action === 'delete') { deleteSelected(); return; }
    if (action === 'duplicate') { duplicateSelected(); return; }
    if (action === 'ask') { askAgent(); return; }
    openTextEditor();
  }, [askAgent, deleteSelected, duplicateSelected, openTextEditor]);

  /** P1.4 内联样式编辑：value 空=删键（set_style props null）；单选限定向。 */
  const commitStyleProp = React.useCallback((name: string, value: string) => {
    const root = rootEl();
    if (!root || selected.size !== 1) return;
    const path = decodePath(Array.from(selected)[0]);
    const el = findByPath(root, path);
    const target = el?.getAttribute('id') ? { id: el.getAttribute('id') as string } : { path };
    commit([{ op: 'set_style', target, props: { [name]: value === '' ? null : value } }], currentMarkup());
    setStyleRows((prev) => {
      if (value === '') return prev.filter((row) => row.name !== name);
      // upsert：新增行在空清单上也要追加（实机抓真：map 对空清单加不进）
      return prev.some((row) => row.name === name)
        ? prev.map((row) => (row.name === name ? { name, value } : row))
        : [...prev, { name, value }];
    });
  }, [commit, currentMarkup, rootEl, selected, setStyleRows]);

  /** P1.4 新增样式属性行。 */
  const [newStyleName, setNewStyleName] = React.useState('');
  const addStyleProp = React.useCallback(() => {
    const name = newStyleName.trim();
    if (name === '' || /[\s:;]/.test(name)) { setNotice('样式属性名非法（禁空白/冒号/分号）'); return; }
    if (styleRows.some((row) => row.name === name)) { setNotice(`样式属性 ${name} 已存在`); return; }
    commitStyleProp(name, 'initial');
    setNewStyleName('');
  }, [commitStyleProp, newStyleName, setNotice, styleRows]);

  const nudge = React.useCallback((dx: number, dy: number) => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    const ops: SvgOp[] = [];
    Array.from(selected).forEach((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      if (!el) return;
      const origin = el.getAttribute('transform');
      const value = translateOp(path, dx, dy, origin).value as string;
      el.setAttribute('transform', value);
      const target = targetFor(el);
      ops.push({ op: 'set_attr', target, name: 'transform', value });
    });
    if (ops.length === 0) return;
    commit(ops, currentMarkup());
  }, [commit, currentMarkup, rootEl, selected, targetFor]);

  return {
    newStyleName,
    setNewStyleName,
    applyAttr,
    handleDrawBox,
    openTextEditor,
    askAgent,
    copyStyle,
    pasteStyle,
    applyAlign,
    deleteSelected,
    duplicateSelected,
    reorder,
    toggleLayerVisibility,
    handleSelectionAction,
    commitStyleProp,
    addStyleProp,
    nudge,
  };
}
