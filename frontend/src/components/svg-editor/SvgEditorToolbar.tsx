/**
 * SvgEditorToolbar.tsx — 画布工具条（全屏/适应/导出/绘制工具/图片/引用/回验）+ 行内文字编辑框。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取零视觉改动）。
 */

import * as React from 'react';
import button from '../ui/controls/button.module.css';
import styles from './SvgEditorViewer.module.css';
import { DRAW_TOOLS, type DrawTool } from './svgEditorInspector';
import type { SvgTextEditState } from './svgEditorViewerHelpers';

interface ToolbarProps {
  expanded: boolean;
  onToggleExpanded: () => void;
  onFitToView: () => void;
  onDownloadSvg: () => void;
  onDownloadPng: () => void;
  tool: DrawTool;
  onToolChange: (tool: DrawTool) => void;
  fileInputRef: React.MutableRefObject<HTMLInputElement | null>;
  onEmbedImage: (file: File) => void;
  assetPathInput: string | null;
  onAssetPathInputChange: (value: string | null) => void;
  onInsertAssetRef: (relPath: string) => void;
  onRenderCheck: () => void;
}

export function SvgEditorToolbar({
  expanded,
  onToggleExpanded,
  onFitToView,
  onDownloadSvg,
  onDownloadPng,
  tool,
  onToolChange,
  fileInputRef,
  onEmbedImage,
  assetPathInput,
  onAssetPathInputChange,
  onInsertAssetRef,
  onRenderCheck,
}: ToolbarProps) {
  return (
    <div className={styles.toolbar} data-testid="svg-editor-toolbar">
      <span className={styles.toolGroup} data-testid="svg-editor-tool-group" data-open="1">
        <button
          type="button"
          className={styles.tool}
          data-action={expanded ? 'exit-expanded' : 'enter-expanded'}
          title={expanded ? '退出全屏编辑' : '全屏编辑'}
          onClick={onToggleExpanded}
        >
          {expanded ? '退出全屏' : '全屏编辑'}
        </button>
        <button type="button" className={styles.tool} onClick={onFitToView} data-action="fit">适应窗口</button>
        <button type="button" className={styles.tool} onClick={onDownloadSvg} data-action="export-svg" title="导出当前视图为 SVG 副本（不写回真值文件）">导出 SVG</button>
        <button type="button" className={styles.tool} onClick={onDownloadPng} data-action="export-png" title="导出当前视图为 PNG 位图（含外链资源可能被画布拒绝）">导出 PNG</button>
        {DRAW_TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-tool={item.id}
            title={item.hint}
            className={tool === item.id ? styles.toolActive : styles.tool}
            onClick={() => onToolChange(item.id)}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          className={styles.tool}
          data-action="embed-image"
          title="嵌入本地图片（PNG/JPEG/GIF/WebP ≤2MB，data: 内嵌；也可直接拖图进画布）"
          onClick={() => fileInputRef.current?.click()}
        >
          图片
        </button>
        <button
          type="button"
          className={styles.tool}
          data-action="asset-ref-toggle"
          title="引用项目内已有图片文件（相对路径，文件可替换不重新嵌入）"
          onClick={() => onAssetPathInputChange(assetPathInput === null ? '' : null)}
        >
          引用
        </button>
        <button
          type="button"
          className={styles.tool}
          data-action="render-check"
          title="渲染回验：当前视图渲染成 PNG 快照 + 判据注入会话"
          onClick={onRenderCheck}
        >
          回验
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          style={{ display: 'none' }}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onEmbedImage(file);
            event.target.value = '';
          }}
        />
        {assetPathInput !== null ? (
          <div className={styles.assetRefRow} data-testid="svg-editor-asset-ref">
            <input
              data-testid="svg-editor-asset-ref-input"
              value={assetPathInput}
              placeholder="项目内相对路径（如 assets/logo.png）"
              onChange={(event) => onAssetPathInputChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && assetPathInput.trim() !== '') { onInsertAssetRef(assetPathInput.trim()); onAssetPathInputChange(null); }
                if (event.key === 'Escape') onAssetPathInputChange(null);
              }}
            />
            <button type="button" className={button.ghost} data-action="asset-ref-create" onClick={() => { const v = assetPathInput.trim(); if (v !== '') { onInsertAssetRef(v); onAssetPathInputChange(null); } }}>引用</button>
          </div>
        ) : null}
      </span>
    </div>
  );
}

interface TextEditProps {
  textEdit: SvgTextEditState;
  onChange: (next: SvgTextEditState) => void;
  onApply: (path: number[], value: string) => void;
  onCancel: () => void;
}

export function SvgEditorTextEdit({ textEdit, onChange, onApply, onCancel }: TextEditProps) {
  return (
    <div className={styles.textEdit} data-testid="svg-editor-text-edit">
      <div className={styles.panelTitle}>{textEdit.label}</div>
      {textEdit.list.length > 1 ? (
        <select
          value={textEdit.path.join('.')}
          onChange={(event) => {
            const seg = textEdit.list.find((item) => item.path.join('.') === event.target.value);
            if (seg) onChange({ ...textEdit, path: seg.path, label: seg.label, value: seg.text });
          }}
        >
          {textEdit.list.map((seg) => (
            <option key={seg.path.join('.')} value={seg.path.join('.')}>{seg.label}</option>
          ))}
        </select>
      ) : null}
      <textarea
        rows={3}
        value={textEdit.value}
        onChange={(event) => onChange({ ...textEdit, value: event.target.value })}
        data-testid="svg-editor-text-input"
      />
      <div className={styles.rowActions}>
        <button
          type="button"
          className={button.primary}
          onClick={() => onApply(textEdit.path, textEdit.value)}
        >
          应用文字
        </button>
        <button type="button" className={button.ghost} onClick={onCancel}>取消</button>
      </div>
    </div>
  );
}
