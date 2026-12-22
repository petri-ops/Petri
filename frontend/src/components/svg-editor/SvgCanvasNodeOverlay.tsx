/**
 * SvgCanvasNodeOverlay.tsx — 切片2 路径节点编辑 overlay（锚点/手柄/动作条）。
 * 自 SvgEditorCanvas.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取零视觉改动）。
 */

import * as React from 'react';
import { anchorsOf, parsePathD, PathPoint, PathSeg } from './svgPathNodes';
import styles from './SvgEditorViewer.module.css';
import button from '../ui/controls/button.module.css';

interface NodeOverlayProps {
  nodeSegs: PathSeg[];
  nodePreviewD: string | null;
  activeAnchor: number | null;
  toHost: (p: PathPoint) => { x: number; y: number } | null;
  onNodeAction: (action: 'insert' | 'delete' | 'smooth') => void;
  onBeginNodeDrag: (
    event: React.PointerEvent<SVGCircleElement>,
    info: { kind: 'anchor' | 'handle'; anchorIndex?: number; segIndex?: number; which?: 1 | 2 },
  ) => void;
  onNodeDragMove: (event: React.PointerEvent<SVGCircleElement>) => void;
  onNodeDragEnd: () => void;
}

export function SvgCanvasNodeOverlay({
  nodeSegs,
  nodePreviewD,
  activeAnchor,
  toHost,
  onNodeAction,
  onBeginNodeDrag,
  onNodeDragMove,
  onNodeDragEnd,
}: NodeOverlayProps) {
  const anchors = anchorsOf(nodeSegs);
  const displaySegs = nodePreviewD ? (parsePathD(nodePreviewD) || nodeSegs) : nodeSegs;
  const actionsAnchor = anchors.find((a) => a.index === activeAnchor) || anchors[0] || null;
  const at = actionsAnchor ? toHost(actionsAnchor.pos) : null;
  return (
    <>
      <svg className={styles.nodeOverlaySvg} data-testid="svg-editor-node-overlay">
        {displaySegs.map((seg, i) => {
          if (seg.cmd !== 'C') return null;
          const p0 = i > 0 && displaySegs[i - 1].cmd !== 'Z'
            ? displaySegs[i - 1].pts[displaySegs[i - 1].pts.length - 1]
            : { x: 0, y: 0 };
          const h1 = toHost(seg.pts[0]); const h2 = toHost(seg.pts[1]);
          const e0 = toHost(p0); const e1 = toHost(seg.pts[2]);
          if (!h1 || !h2 || !e0 || !e1) return null;
          return (
            <g key={`h${i}`}>
              <line className={styles.handleLine} x1={e0.x} y1={e0.y} x2={h1.x} y2={h1.y} />
              <line className={styles.handleLine} x1={e1.x} y1={e1.y} x2={h2.x} y2={h2.y} />
              <circle
                className={styles.nodeHandle} data-testid="svg-editor-node-handle"
                cx={h1.x} cy={h1.y} r={4}
                onPointerDown={(e) => onBeginNodeDrag(e, { kind: 'handle', segIndex: i, which: 1 })}
                onPointerMove={onNodeDragMove}
                onPointerUp={onNodeDragEnd}
              />
              <circle
                className={styles.nodeHandle} data-testid="svg-editor-node-handle"
                cx={h2.x} cy={h2.y} r={4}
                onPointerDown={(e) => onBeginNodeDrag(e, { kind: 'handle', segIndex: i, which: 2 })}
                onPointerMove={onNodeDragMove}
                onPointerUp={onNodeDragEnd}
              />
            </g>
          );
        })}
        {anchors.map((a) => {
          const pos = toHost(a.pos);
          if (!pos) return null;
          return (
            <circle
              key={`a${a.index}`}
              className={a.index === activeAnchor ? styles.nodeAnchorActive : styles.nodeAnchor}
              data-testid="svg-editor-node-anchor"
              cx={pos.x} cy={pos.y} r={5}
              onPointerDown={(e) => onBeginNodeDrag(e, { kind: 'anchor', anchorIndex: a.index })}
              onPointerMove={onNodeDragMove}
              onPointerUp={onNodeDragEnd}
            />
          );
        })}
      </svg>
      <div
        className={styles.nodeActions}
        style={at ? { left: at.x + 12, top: at.y - 16 } : undefined}
      >
        <button type="button" className={button.ghost} data-action="node-insert" onPointerDown={(e) => e.stopPropagation()} onClick={() => onNodeAction('insert')}>加点</button>
        <button type="button" className={button.ghost} data-action="node-delete" onPointerDown={(e) => e.stopPropagation()} onClick={() => onNodeAction('delete')}>删点</button>
        <button type="button" className={button.ghost} data-action="node-smooth" onPointerDown={(e) => e.stopPropagation()} onClick={() => onNodeAction('smooth')}>平滑</button>
      </div>
    </>
  );
}
