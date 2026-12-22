/**
 * useSvgEditorExport.ts — 切片7 渲染回验 + P3 导出（SVG/PNG）+ 判据注入。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import * as React from 'react';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import { exportFileName, type SvgOp } from './svgEditorModel';
import { opLabel } from './svgChangeList';
import {
  renderMarkupToPng,
  triggerDownload,
  type SvgRenderCheckState,
} from './svgEditorViewerHelpers';

export function useSvgEditorExport({
  filePath,
  currentMarkup,
  pendingOps,
  setNotice,
}: {
  filePath: string;
  currentMarkup: () => string;
  pendingOps: SvgOp[];
  setNotice: (message: string | null) => void;
}) {
  // 切片7 渲染回验：当前视图 → PNG 自证 + 判据 prompt 注入会话
  const [renderCheck, setRenderCheck] = React.useState<SvgRenderCheckState | null>(null);

  /** 切片7 渲染回验：当前视图 → 离屏 canvas PNG（与 P3 导出共用渲染路径；失败如实报错）。 */
  const runRenderCheck = React.useCallback(() => {
    renderMarkupToPng(currentMarkup(), (result) => {
      if ('error' in result) { setNotice(`渲染回验失败：${result.error}（含外链资源时浏览器会污染画布）`); return; }
      setRenderCheck(result);
      setNotice(`渲染回验快照已生成（${result.width}×${result.height}）`);
    });
  }, [currentMarkup, setNotice]);

  /** P3 导出：SVG（视图 markup，非磁盘真值）→ 浏览器下载。 */
  const downloadSvg = React.useCallback(() => {
    const url = URL.createObjectURL(new Blob([currentMarkup()], { type: 'image/svg+xml;charset=utf-8' }));
    triggerDownload(url, exportFileName(filePath, 'svg'));
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNotice('已导出 SVG 副本');
  }, [currentMarkup, filePath, setNotice]);

  /** P3 导出：PNG 离屏渲染 → 浏览器下载；渲染失败不出假产物。 */
  const downloadPng = React.useCallback(() => {
    renderMarkupToPng(currentMarkup(), (result) => {
      if ('error' in result) { setNotice(`导出 PNG 失败：${result.error}`); return; }
      triggerDownload(result.png, exportFileName(filePath, 'png'));
      setNotice(`已导出 PNG（${result.width}×${result.height}）`);
    });
  }, [currentMarkup, filePath, setNotice]);

  /** 切片7 判据注入：copilotAsk 带路径 + 待保存 op 摘要 + 结构回验判据（指路 svg_inspect/svg_edit）。 */
  const askRenderCheck = React.useCallback(() => {
    if (!renderCheck) return;
    const summary = pendingOps.length > 0
      ? pendingOps.map((op) => opLabel(op)).join('；')
      : '（无待保存改动）';
    dispatchPetriEvent(petriEvents.composerAttachImage, { dataUrl: renderCheck.png, name: `render-check-${renderCheck.width}x${renderCheck.height}.png` });
    dispatchPetriEvent(petriEvents.copilotAsk, {
      prompt: [
        `渲染回验请求（${filePath}，快照 ${renderCheck.width}×${renderCheck.height}）：`,
        `当前待保存改动：${summary}。`,
        '请用 svg_inspect 读取该文件当前结构，对照以上渲染意图逐条核对是否落地且自洽（几何/属性引用/渐变与图片 id 存在等）；',
        '发现可疑处先用 svg_edit propose 说方案，我确认后再 apply。',
      ].join('\n'),
    });
    setNotice('已把渲染回验快照与判据放进会话输入框（图片附件 + 判据 prompt）');
  }, [filePath, pendingOps, renderCheck, setNotice]);

  return { renderCheck, setRenderCheck, runRenderCheck, downloadSvg, downloadPng, askRenderCheck };
}
