/**
 * SvgEditorLayersPanel.tsx — 底排高度把手 + 图层栏 + 修订历史卡。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取零视觉改动）。
 */

import * as React from 'react';
import button from '../ui/controls/button.module.css';
import layout from './SvgEditorLayout.module.css';
import styles from './SvgEditorViewer.module.css';
import { findByPath, pathKey } from './svgEditorModel';
import { decodePath, type SvgLayerRow } from './svgEditorViewerHelpers';
import type { SvgRevisionEntry } from '@/lib/svgEditClient';

interface LayersPanelProps {
  layersOpen: boolean;
  onCollapseLayers: () => void;
  inspectTotal: number;
  layerRows: SvgLayerRow[];
  selected: Set<string>;
  syncSelection: (next: Set<string>) => void;
  onClearTextEdit: () => void;
  rootEl: () => SVGSVGElement | null;
  hiddenLayerKeys: Set<string>;
  toggleLayerVisibility: (key: string) => void;
  revisions: SvgRevisionEntry[];
  onOpenRevision: (item: { file: string; at: string }) => void;
  onOpenCompare: (item: { file: string; at: string }) => void;
  row2Height: number;
  onRow2HeightChange: (height: number) => void;
}

export function SvgEditorLayersPanel({
  layersOpen,
  onCollapseLayers,
  inspectTotal,
  layerRows,
  selected,
  syncSelection,
  onClearTextEdit,
  rootEl,
  hiddenLayerKeys,
  toggleLayerVisibility,
  revisions,
  onOpenRevision,
  onOpenCompare,
  row2Height,
  onRow2HeightChange,
}: LayersPanelProps) {
  const row2DragRef = React.useRef<{ startY: number; startH: number } | null>(null);
  return (
    <>
      {/* 图层栏常挂载：收起态靠 data-open + display:none 退场（layout 单一真源），不条件卸载——
         卸载会让 flow 契约（V2d 读 dataset.open）与收起列宽组合丢元素（实机抓真） */}
      <div
        className={layout.row2Resizer}
        data-testid="svg-row2-resizer"
        title="拖动调整底部卡片高度"
        onPointerDown={(event) => {
          row2DragRef.current = { startY: event.clientY, startH: row2Height };
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = row2DragRef.current;
          if (!drag) return;
          // UI-685 方向语义：把手在底排顶边——边缘跟随指针（向下拖=顶边下移=底排变矮）
          const next = Math.max(140, Math.min(420, drag.startH - (event.clientY - drag.startY)));
          onRow2HeightChange(next);
        }}
        onPointerUp={() => { row2DragRef.current = null; }}
        onPointerCancel={() => { row2DragRef.current = null; }}
      />
      <aside className={layout.layers} data-testid="svg-editor-layers" data-open={layersOpen ? '1' : '0'}>
        <div className={styles.layersHead}>
          {layersOpen ? (
            <>
              <span className={styles.panelTitle}>图层（{inspectTotal}）</span>
              <button
                type="button"
                className={button.ghost}
                data-action="collapse-layers"
                title="收起图层栏"
                onClick={onCollapseLayers}
              >
                «
              </button>
            </>
          ) : null}
        </div>
        <ul className={styles.layerList} data-open={layersOpen ? '1' : '0'}>
          {layerRows.map((el) => {
            const key = pathKey(el.path);
            return (
              <li key={key} style={{ paddingLeft: 6 + el.path.length * 12 }}>
                <button
                  type="button"
                  className={selected.has(key) ? styles.layerRowActive : styles.layerRow}
                  onClick={(event) => {
                    syncSelection(new Set([key]));
                    event.currentTarget.scrollIntoView({ block: 'nearest' });
                    const root = rootEl();
                    const target = root ? findByPath(root, decodePath(key)) : null;
                    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  }}
                  onDoubleClick={() => { syncSelection(new Set([key])); onClearTextEdit(); }}
                  title={`<${el.tag}> path=[${el.path.join(',')}]`}
                >
                  {el.id ? `#${el.id}` : `<${el.tag}>`}
                  {el.textPreview ? <span className={styles.layerText}>{el.textPreview.slice(0, 24)}</span> : null}
                </button>
                <button
                  type="button"
                  className={styles.layerVisibility}
                  data-action="layer-visibility"
                  data-hidden={hiddenLayerKeys.has(key) ? '1' : '0'}
                  title={hiddenLayerKeys.has(key) ? '显示此图层' : '隐藏此图层'}
                  onClick={() => toggleLayerVisibility(key)}
                >
                  {hiddenLayerKeys.has(key) ? '显' : '隐'}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className={layout.revisionCard} data-testid="svg-editor-revision-panel">
        <div className={styles.layersHead}>
          <span className={styles.panelTitle}>修订历史（{revisions.length}）</span>
        </div>
        {revisions.length === 0 ? (
          <div className={styles.note}>尚无修订快照（每次保存会在 .petri/svg-revisions/ 留一份）。</div>
        ) : (
          <ul className={styles.revisionList} data-testid="svg-editor-revision-list">
            {revisions.map((item) => (
              <li key={item.file} className={styles.changeRow} data-revision={item.file}>
                <div className={styles.revisionRow}>
                  <button
                    type="button"
                    className={styles.revisionItem}
                    data-action="preview-revision"
                    title="预览这一版（只读）"
                    onClick={() => onOpenRevision(item)}
                  >
                    <span className={styles.changeLabel}>{item.at.replace('T', ' ').slice(0, 19)}</span>
                    <span className={styles.changeKind}>{item.sha8} · {Math.round(item.sizeBytes / 1024)}KB</span>
                  </button>
                  <button
                    type="button"
                    className={button.ghost}
                    data-action={`compare-revision-${item.file.slice(-16)}`}
                    title="与当前视图洋葱皮对比"
                    onClick={() => onOpenCompare(item)}
                  >
                    对比
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
