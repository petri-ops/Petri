import type * as React from 'react';
import type { Box, SvgOp } from './svgEditorModel';
import type { DrawTool } from './svgEditorInspector';

export interface CanvasProps {
  markup: string;
  scale: number;
  selected: Set<string>;
  /** 宿主共享的画布容器引用（宿主需要用同一 DOM 读回序列化视图 / 做结构命令）。 */
  hostRef: React.MutableRefObject<HTMLDivElement | null>;
  onSelectionChange: (next: Set<string>) => void;
  onOpsCommitted: (ops: SvgOp[], opts?: { keepSelection?: boolean }) => void;
  /** W3 绘制工具：非 select 时指针拖拽产生新元素（SVG 用户坐标）。 */
  tool: DrawTool;
  onDrawBox: (box: Box) => void;
  /** 切片2 基础钢笔：点列落定 → insert op（宿主负责 commit + 回选择工具）。 */
  onPenCommit: (op: SvgOp) => void;
  /** 诚实拒绝/提示通道（M 锚不可删、d 含不支持命令等）。 */
  onNotice?: (msg: string) => void;
  /** 切片3 图片嵌入：拖图进画布（宿主校验+嵌入）。 */
  onEmbedImage?: (file: File) => void;
  /** 切片6 提案幽灵：agent propose 的 previewMarkup（半透明叠加，与画布同 scale 对齐）。 */
  proposalMarkup?: string | null;
  /** P1.1 选区浮动工具条：选择工具且有选区时渲染；动作语义由宿主分发（与属性面板动作行同源）。 */
  onSelectionAction?: (action: 'delete' | 'duplicate' | 'ask' | 'text') => void;
  /** P2.1 版本对比：修订版 markup 洋葱皮叠加（透明度由宿主滑杆控制）。 */
  compareMarkup?: string | null;
  compareOpacity?: number;
}

export interface OverlayBox extends Box {
  key: string;
}

export const DRAG_THRESHOLD = 3;
