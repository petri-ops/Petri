/**
 * SvgCanvasSelectionActions.tsx — P1.1 选区浮动工具条（选择工具且有选区时渲染）。
 * 自 SvgEditorCanvas.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取零视觉改动）。
 */

import styles from './SvgEditorViewer.module.css';
import button from '../ui/controls/button.module.css';
import type { OverlayBox } from './svgEditorCanvasTypes';

interface SelectionActionsProps {
  boxes: OverlayBox[];
  onSelectionAction: (action: 'delete' | 'duplicate' | 'ask' | 'text') => void;
}

export function SvgCanvasSelectionActions({ boxes, onSelectionAction }: SelectionActionsProps) {
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const flip = top < 34; // 贴顶时翻到选区下方
  return (
    <div
      className={styles.selectionActions}
      data-testid="svg-editor-selection-actions"
      style={{ left: (left + right) / 2, top: flip ? bottom + 8 : top - 32 }}
    >
      <button type="button" className={button.ghost} data-action="sel-copy" onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelectionAction('duplicate')}>复制</button>
      <button type="button" className={button.ghost} data-action="sel-text" onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelectionAction('text')}>文字</button>
      <button type="button" className={button.ghost} data-action="sel-ask" onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelectionAction('ask')}>问 agent</button>
      <button type="button" className={button.ghost} data-action="sel-delete" onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelectionAction('delete')}>删除</button>
    </div>
  );
}
