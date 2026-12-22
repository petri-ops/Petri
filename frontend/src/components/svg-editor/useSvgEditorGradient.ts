/**
 * useSvgEditorGradient.ts — 切片4 渐变：文档渐变清单派生 + 新建/应用/编辑 stop。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import * as React from 'react';
import { elementPath, findByPath, type SvgOp } from './svgEditorModel';
import {
  applyGradientOps,
  gradientInsertOps,
  gradientRefOf,
  newGradientId,
  parseGradients,
  stopEditOps,
} from './svgEditorGradient';
import { decodePath } from './svgEditorViewerHelpers';

export function useSvgEditorGradient({
  markup,
  selected,
  selectedProps,
  rootEl,
  commit,
  currentMarkup,
  setSelectedProps,
  setNotice,
}: {
  markup: string;
  selected: Set<string>;
  selectedProps: Record<string, string>;
  rootEl: () => SVGSVGElement | null;
  commit: (ops: SvgOp[], nextMarkup: string) => void;
  currentMarkup: () => string;
  setSelectedProps: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setNotice: (message: string | null) => void;
}) {
  // —— 切片4 渐变：文档渐变清单（随 markup 纯计算）+ 新建表单态 ——
  const docGradients = React.useMemo(() => parseGradients(markup), [markup]);
  const selectedGradientId = gradientRefOf(selectedProps.fill || selectedProps.stroke);
  const selectedGradient = docGradients.find((g) => g.id === selectedGradientId) || null;
  const [gradKind, setGradKind] = React.useState<'linear' | 'radial'>('linear');
  const [gradDir, setGradDir] = React.useState<'h' | 'v' | 'd'>('h');
  const [gradFrom, setGradFrom] = React.useState('#4a7cba');
  const [gradTo, setGradTo] = React.useState('#ffffff');

  /** 创建渐变（无 defs 先建在根 end）并应用到选中（单 commit 单改动组）。 */
  const createGradient = React.useCallback(() => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    const gid = newGradientId(docGradients.map((g) => g.id));
    const defsEl = root.querySelector('defs');
    const ops = [
      ...gradientInsertOps({ id: gid, kind: gradKind, from: gradFrom, to: gradTo, direction: gradDir }, defsEl ? elementPath(root, defsEl) : null, root.children.length),
      ...applyGradientOps(Array.from(selected).map((key) => {
        const path = decodePath(key);
        const el = findByPath(root, path);
        return { id: el?.getAttribute('id') || undefined, path };
      }), gid),
    ];
    commit(ops, currentMarkup());
    setSelectedProps((prev) => ({ ...prev, fill: `url(#${gid})` }));
    setNotice(`已创建渐变 #${gid} 并应用到 ${selected.size} 个元素；⌘S 保存到文件`);
  }, [commit, currentMarkup, docGradients, gradDir, gradFrom, gradKind, gradTo, rootEl, selected, setNotice, setSelectedProps]);

  /** 应用文档内已有渐变到选中。 */
  const applyGradient = React.useCallback((gid: string) => {
    const root = rootEl();
    if (!root || selected.size === 0) return;
    commit(applyGradientOps(Array.from(selected).map((key) => {
      const path = decodePath(key);
      const el = findByPath(root, path);
      return { id: el?.getAttribute('id') || undefined, path };
    }), gid), currentMarkup());
    setSelectedProps((prev) => ({ ...prev, fill: `url(#${gid})` }));
    setNotice(`已把 #${gid} 应用到 ${selected.size} 个元素`);
  }, [commit, currentMarkup, rootEl, selected, setNotice, setSelectedProps]);

  /** 编辑 stop 颜色/偏移：自建 stop 有 id 走 id，外来 stop 走 live DOM path。 */
  const editGradientStop = React.useCallback((stopIndex: number, patch: { color?: string; offset?: number }) => {
    const root = rootEl();
    if (!root || !selectedGradientId) return;
    const gEl = Array.from(root.querySelectorAll('linearGradient, radialGradient'))
      .find((el) => el.getAttribute('id') === selectedGradientId);
    const stopEl = gEl?.querySelectorAll('stop')[stopIndex];
    if (!stopEl) return;
    const stopId = stopEl.getAttribute('id');
    const ops = stopEditOps(stopId ? { id: stopId } : { path: elementPath(root, stopEl) || [] }, patch);
    if (ops.length > 0) commit(ops, currentMarkup());
  }, [commit, currentMarkup, rootEl, selectedGradientId]);

  return {
    docGradients,
    selectedGradient,
    gradKind,
    setGradKind,
    gradDir,
    setGradDir,
    gradFrom,
    setGradFrom,
    gradTo,
    setGradTo,
    createGradient,
    applyGradient,
    editGradientStop,
  };
}
