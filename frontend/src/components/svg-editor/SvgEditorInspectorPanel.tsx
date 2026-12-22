/**
 * SvgEditorInspectorPanel.tsx — 属性栏宽度把手 + 图形属性/内联样式/渐变/Inkscape/未保存改动/文档色板。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取零视觉改动）。
 */

import * as React from 'react';
import button from '../ui/controls/button.module.css';
import layout from './SvgEditorLayout.module.css';
import styles from './SvgEditorViewer.module.css';
import {
  ALIGN_MODES,
  EDITABLE_ATTRS,
  type AlignMode,
  type StyleSnapshot,
} from './svgEditorInspector';
import { gradientPreviewCss, type GradientDef } from './svgEditorGradient';
import { toHexColor, type SvgPreviewState } from './svgEditorViewerHelpers';
import type { SvgOpGroup } from './svgChangeList';
import type { InkscapeStatus } from '@/lib/svgEditClient';

interface InspectorPanelProps {
  inspectorOpen: boolean;
  onCollapseInspector: () => void;
  inspectorWidth: number;
  onInspectorWidthChange: (width: number) => void;
  selected: Set<string>;
  selectedRows: Array<{ key: string; label: string; tag: string; attrCount: number; pathLabel: string }>;
  selectedProps: Record<string, string>;
  applyAttr: (name: string, value: string) => void;
  applyAlign: (mode: AlignMode) => void;
  openTextEditor: () => void;
  copyStyle: () => void;
  pasteStyle: () => void;
  styleClip: StyleSnapshot | null;
  askAgent: () => void;
  styleRows: Array<{ name: string; value: string }>;
  commitStyleProp: (name: string, value: string) => void;
  newStyleName: string;
  onNewStyleNameChange: (value: string) => void;
  addStyleProp: () => void;
  docGradients: GradientDef[];
  gradKind: 'linear' | 'radial';
  onGradKindChange: (kind: 'linear' | 'radial') => void;
  gradDir: 'h' | 'v' | 'd';
  onGradDirChange: (dir: 'h' | 'v' | 'd') => void;
  gradFrom: string;
  onGradFromChange: (value: string) => void;
  gradTo: string;
  onGradToChange: (value: string) => void;
  createGradient: () => void;
  applyGradient: (gid: string) => void;
  editGradientStop: (stopIndex: number, patch: { color?: string; offset?: number }) => void;
  selectedGradient: GradientDef | null;
  inkscape: InkscapeStatus | null;
  saving: boolean;
  runInkscape: (action: string) => void;
  changeGroups: SvgOpGroup[];
  revertGroups: (removeIndexes: ReadonlySet<number>) => Promise<void> | void;
  preview: SvgPreviewState | null;
  onExitPreview: () => void;
  docPalette: Array<{ color: string; count: number }>;
}

export function SvgEditorInspectorPanel({
  inspectorOpen,
  onCollapseInspector,
  inspectorWidth,
  onInspectorWidthChange,
  selected,
  selectedRows,
  selectedProps,
  applyAttr,
  applyAlign,
  openTextEditor,
  copyStyle,
  pasteStyle,
  styleClip,
  askAgent,
  styleRows,
  commitStyleProp,
  newStyleName,
  onNewStyleNameChange,
  addStyleProp,
  docGradients,
  gradKind,
  onGradKindChange,
  gradDir,
  onGradDirChange,
  gradFrom,
  onGradFromChange,
  gradTo,
  onGradToChange,
  createGradient,
  applyGradient,
  editGradientStop,
  selectedGradient,
  inkscape,
  saving,
  runInkscape,
  changeGroups,
  revertGroups,
  preview,
  onExitPreview,
  docPalette,
}: InspectorPanelProps) {
  const inspectorDragRef = React.useRef<{ startX: number; startW: number } | null>(null);
  return (
    <>
      {/* 属性栏常挂载：同图层栏——收起靠 data-open + display:none，选中时 setInspectorOpen(true) 展开 */}
      <div
        className={layout.inspectorResizer}
        data-testid="svg-inspector-resizer"
        title="拖动调整属性栏宽度"
        onPointerDown={(event) => {
          inspectorDragRef.current = { startX: event.clientX, startW: inspectorWidth };
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = inspectorDragRef.current;
          if (!drag) return;
          // 边缘跟随指针：把手左拖（clientX 减）= 属性栏变宽
          const next = Math.max(220, Math.min(420, drag.startW + (drag.startX - event.clientX)));
          onInspectorWidthChange(next);
        }}
        onPointerUp={() => { inspectorDragRef.current = null; }}
        onPointerCancel={() => { inspectorDragRef.current = null; }}
      />
      <aside className={layout.inspector} data-testid="svg-editor-inspector" data-open={inspectorOpen ? '1' : '0'}>
        <div className={styles.inspectorHead}>
          {inspectorOpen ? (
            <>
              <span className={styles.panelTitle}>图形属性</span>
              <button
                type="button"
                className={button.ghost}
                data-action="collapse-inspector"
                title="收起属性栏（画布变宽）"
                onClick={onCollapseInspector}
              >
                »
              </button>
            </>
          ) : null}
        </div>
        {selected.size === 0 ? <div className={styles.note}>未选中元素。点画布元素或用图层树选择。</div> : null}
        <SelectedSummary rows={selectedRows} />
        {selected.size > 0 ? (
          <div className={styles.props} data-testid="svg-editor-props">
            {EDITABLE_ATTRS.map((attr) => (
              <label key={attr.name} className={styles.field}>
                <span className={styles.fieldLabel}>{attr.label}</span>
                {attr.kind === 'select' ? (
                  <select
                    data-attr={attr.name}
                    value={selectedProps[attr.name] || ''}
                    onChange={(event) => applyAttr(attr.name, event.target.value)}
                  >
                    <option value="">—</option>
                    {(attr.options || []).map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                ) : (
                  <span className={styles.fieldRow}>
                    {attr.kind === 'color' ? (
                      <input
                        type="color"
                        aria-label={`${attr.label}取色`}
                        value={toHexColor(selectedProps[attr.name])}
                        onChange={(event) => applyAttr(attr.name, event.target.value)}
                      />
                    ) : null}
                    <input
                      type={attr.kind === 'number' ? 'number' : 'text'}
                      data-attr={attr.name}
                      value={selectedProps[attr.name] || ''}
                      placeholder={attr.placeholder || ''}
                      onChange={(event) => applyAttr(attr.name, event.target.value)}
                    />
                  </span>
                )}
              </label>
            ))}
            {selected.size > 1 ? (
              <div className={styles.rowActions} data-testid="svg-editor-align">
                {ALIGN_MODES.map((mode) => (
                  <button key={mode.id} type="button" className={button.ghost} onClick={() => applyAlign(mode.id)} data-align={mode.id}>
                    {mode.label}
                  </button>
                ))}
              </div>
            ) : null}
            <div className={styles.rowActions} data-testid="svg-editor-prop-actions">
              <button type="button" className={button.ghost} onClick={openTextEditor} data-action="text">编辑文字</button>
              <button type="button" className={button.ghost} onClick={copyStyle} data-action="copy-style">复制样式</button>
              <button type="button" className={button.ghost} onClick={pasteStyle} disabled={!styleClip} data-action="paste-style">粘贴样式</button>
              <button type="button" className={button.ghost} onClick={askAgent} data-action="ask-agent">问 agent</button>
            </div>
          </div>
        ) : null}
        {selected.size === 1 ? (
          <div data-testid="svg-editor-style-props">
            <div className={styles.inspectorHead}><span className={styles.panelTitle}>内联样式（style）</span></div>
            {styleRows.map((row) => (
              <div key={row.name} className={styles.field}>
                <span className={styles.fieldLabel} title={row.name}>{row.name}</span>
                <input
                  data-attr={`style:${row.name}`}
                  value={row.value}
                  placeholder="空=删除该条"
                  onChange={(event) => commitStyleProp(row.name, event.target.value)}
                />
              </div>
            ))}
            <div className={styles.fieldRow}>
              <input
                data-attr="style-new-name"
                value={newStyleName}
                placeholder="新属性名（如 fill-opacity）"
                onChange={(event) => onNewStyleNameChange(event.target.value)}
              />
              <button type="button" className={button.ghost} data-action="style-add" onClick={addStyleProp}>添加</button>
            </div>
          </div>
        ) : null}
        <details className={styles.paletteBlock} data-testid="svg-editor-gradient">
          <summary className={styles.sectionSummary}>渐变{docGradients.length > 0 ? `（文档 ${docGradients.length}）` : ''}</summary>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>新建</span>
            <select data-attr="gradient-kind" value={gradKind} onChange={(event) => onGradKindChange(event.target.value as 'linear' | 'radial')}>
              <option value="linear">线性</option>
              <option value="radial">径向</option>
            </select>
          </div>
          {gradKind === 'linear' ? (
            <div className={styles.field}>
              <span className={styles.fieldLabel}>方向</span>
              <select data-attr="gradient-dir" value={gradDir} onChange={(event) => onGradDirChange(event.target.value as 'h' | 'v' | 'd')}>
                <option value="h">横向</option>
                <option value="v">竖向</option>
                <option value="d">对角</option>
              </select>
            </div>
          ) : null}
          <div className={styles.fieldRow}>
            <input type="color" aria-label="渐变起色" data-attr="gradient-from" value={toHexColor(gradFrom)} onChange={(event) => onGradFromChange(event.target.value)} />
            <input type="color" aria-label="渐变止色" data-attr="gradient-to" value={toHexColor(gradTo)} onChange={(event) => onGradToChange(event.target.value)} />
            <button type="button" className={button.ghost} data-action="gradient-create" onClick={createGradient}>创建并应用</button>
          </div>
          {docGradients.map((g) => (
            <div key={g.id} className={styles.changeRow}>
              <span className={styles.gradientSwatch} style={{ background: gradientPreviewCss(g) }} title={`#${g.id}`} />
              <span className={styles.changeLabel}>#{g.id}（{g.kind === 'radial' ? '径向' : '线性'}·{g.stops.length} stop）</span>
              <button type="button" className={button.ghost} data-action={`gradient-apply-${g.id}`} onClick={() => applyGradient(g.id)}>应用</button>
            </div>
          ))}
          {selectedGradient ? (
            <div className={styles.rowActions} data-testid="svg-editor-gradient-stops">
              <span className={styles.fieldLabel}>#{selectedGradient.id} stops</span>
              {selectedGradient.stops.map((stop, i) => (
                <div key={i} className={styles.fieldRow}>
                  <input
                    type="color"
                    aria-label={`stop ${i} 颜色`}
                    data-attr={`gradient-stop-color-${i}`}
                    value={toHexColor(stop.color)}
                    onChange={(event) => editGradientStop(i, { color: event.target.value })}
                  />
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label={`stop ${i} 位置`}
                    data-attr={`gradient-stop-offset-${i}`}
                    value={stop.offset}
                    onChange={(event) => editGradientStop(i, { offset: Number(event.target.value) })}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </details>
        <details className={styles.paletteBlock} data-testid="svg-editor-inkscape">
          <summary className={styles.sectionSummary}>Inkscape 协处理{inkscape?.available ? '（可用）' : ''}</summary>
          {inkscape === null ? (
            <div className={styles.note}>探针中…</div>
          ) : inkscape.available === false ? (
            <div className={styles.note} data-testid="svg-editor-inkscape-unavailable">{inkscape.hint || '未检测到 Inkscape'}</div>
          ) : (
            <>
              <div className={styles.rowActions}>
                <button type="button" className={button.ghost} data-action="inkscape-union" disabled={saving || selected.size < 2} title="布尔联合：需选中 ≥2 个元素" onClick={() => runInkscape('union')}>联合</button>
                <button type="button" className={button.ghost} data-action="inkscape-difference" disabled={saving || selected.size < 2} title="布尔差集：需选中 ≥2 个元素" onClick={() => runInkscape('difference')}>差集</button>
                <button type="button" className={button.ghost} data-action="inkscape-intersection" disabled={saving || selected.size < 2} title="布尔交集：需选中 ≥2 个元素" onClick={() => runInkscape('intersection')}>交集</button>
              </div>
              <div className={styles.rowActions}>
                <button type="button" className={button.ghost} data-action="inkscape-text-to-path" disabled={saving} title="全档文字转路径（object-to-path）" onClick={() => runInkscape('text-to-path')}>文字转路径</button>
                <button type="button" className={button.ghost} data-action="inkscape-export-pdf" disabled={saving} title="导出 PDF（同目录同名 .pdf）" onClick={() => runInkscape('export-pdf')}>导出 PDF</button>
              </div>
            </>
          )}
        </details>
        <details className={styles.changeBlock} data-testid="svg-editor-changes">
          <summary className={styles.sectionSummary}>
            未保存改动（逐元素取舍）{changeGroups.length > 0 ? `（${changeGroups.length}）` : ''}
          </summary>
          {changeGroups.length === 0 ? (
            <div className={styles.note}>暂无未保存改动；每次操作会在这里分组列出，可单项撤销。</div>
          ) : (
            <>
              <ul className={styles.changeList}>
                {changeGroups.map((group) => (
                  <li key={group.index} className={styles.changeRow}>
                    <span className={styles.changeLabel} title={group.label}>{group.label}</span>
                    <button
                      type="button"
                      className={button.ghost}
                      data-action="revert-change"
                      onClick={() => { void revertGroups(new Set([group.index])); }}
                    >
                      撤销
                    </button>
                  </li>
                ))}
              </ul>
              <div className={styles.rowActions}>
                <button
                  type="button"
                  className={button.ghost}
                  data-action="revert-all"
                  onClick={() => { void revertGroups(new Set(changeGroups.map((group) => group.index))); }}
                >
                  全部撤销
                </button>
              </div>
            </>
          )}
        </details>
        {preview ? (
          <div className={styles.previewBar} data-testid="svg-editor-preview-bar">
            <span>只读预览：{preview.at.replace('T', ' ').slice(0, 19)}</span>
            <button type="button" className={button.ghost} data-action="exit-preview" onClick={onExitPreview}>退出预览</button>
          </div>
        ) : null}

        <details open className={styles.paletteBlock} data-testid="svg-editor-doc-palette">
          <summary className={styles.sectionSummary}>文档色板（点色块填入选中）</summary>
          {docPalette.length === 0 ? <div className={styles.note}>点一下画布或图层即可提取现有颜色</div> : null}
          <div className={styles.swatches}>
            {docPalette.map((item) => (
              <button
                key={item.color}
                type="button"
                className={styles.swatch}
                style={{ background: item.color }}
                title={`${item.color} ×${item.count}`}
                data-color={item.color}
                onClick={() => applyAttr('fill', item.color)}
              />
            ))}
          </div>
        </details>
        <div className={styles.hint}>
          ⌘S 保存 · ⌘Z 撤销 · ⌘K 命令
        </div>
      </aside>
    </>
  );
}

/** 选中元素摘要（属性只读展示：改属性走 svg_edit op，不在视图里假装可编辑）。 */
function SelectedSummary({
  rows,
}: {
  rows: Array<{ key: string; label: string; tag: string; attrCount: number; pathLabel: string }>;
}) {
  if (rows.length === 0) return null;
  return (
    <ul className={styles.propList}>
      {rows.map((row) => (
        <li key={row.key} className={styles.propRow}>
          <span className={styles.propLabel}>{row.label}</span>
          <span className={styles.propValue}>&lt;{row.tag}&gt; · {row.attrCount} 属性 · path {row.pathLabel}</span>
        </li>
      ))}
    </ul>
  );
}
