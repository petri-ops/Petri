/**
 * Model3DSurfaceControls.tsx — 3D 视口工具条 / 视角切换 / 单位读数 + 隐藏文件输入。
 * 自 Model3DSurface.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取零视觉改动）。
 */

import React from 'react';
import button from '@/components/ui/controls/button.module.css';
import styles from './Model3DSurface.module.css';
import type { Scene3DView } from '@/lib/scene3d';
import { CAD_INPUT_ACCEPT_ATTR, MESH_INPUT_ACCEPT_ATTR } from '@/lib/meshAssets';
import type { Model3DPoint } from './Model3DScene';
import { DECLARED_CAMERA_VIEW, VIEWS, type ViewAngle } from './model3DSurfaceStorage';

interface ControlsProps {
  view: Scene3DView | null;
  modelUrl: string | null;
  viewAngle: ViewAngle;
  onViewAngleChange: (angle: ViewAngle) => void;
  measureMode: boolean;
  measurePoints: Model3DPoint[];
  distance: number | null;
  selectedNodeId: string | null;
  onRenderCheck: () => void;
  onToggleMeasure: () => void;
  onClearMeasure: () => void;
  onSaveBookmark: () => void;
  onCaptureScreenshot: () => void;
}

export function Model3DSurfaceControls({
  view,
  modelUrl,
  viewAngle,
  onViewAngleChange,
  measureMode,
  measurePoints,
  distance,
  selectedNodeId,
  onRenderCheck,
  onToggleMeasure,
  onClearMeasure,
  onSaveBookmark,
  onCaptureScreenshot,
}: ControlsProps) {
  return (
    <>
      <div className={styles.tools} role="group" aria-label="3D 测量与视角">
        <button
          type="button"
          className={button.ghost}
          data-action="model3d-render-check"
          disabled={!view}
          title="渲染回验：当前视口渲染成 PNG 快照 + 判据放进会话（图片附件 + prompt）"
          onClick={onRenderCheck}
        >
          回验
        </button>
        <button
          type="button"
          className={`${button.ghost}${measureMode ? ` ${styles.viewActive}` : ''}`}
          aria-pressed={measureMode}
          disabled={!view && !modelUrl}
          onClick={onToggleMeasure}
        >
          测量
        </button>
        {measurePoints.length > 0 ? (
          <button type="button" className={button.ghost} onClick={onClearMeasure}>清除测量</button>
        ) : null}
        <button type="button" className={button.ghost} disabled={!view && !modelUrl} onClick={onSaveBookmark}>保存视角</button>
        <button type="button" className={button.ghost} disabled={!view && !modelUrl} onClick={onCaptureScreenshot}>截图</button>
      </div>
      <div className={styles.viewSwitch} role="group" aria-label="3D 视角">
        {(view?.scene.camera ? [...VIEWS, DECLARED_CAMERA_VIEW] : VIEWS).map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`${button.ghost}${viewAngle === entry.id ? ` ${styles.viewActive}` : ''}`}
            aria-pressed={viewAngle === entry.id}
            disabled={!view && !modelUrl}
            onClick={() => onViewAngleChange(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <span className={styles.unit}>
        单位 mm · Z-up
        {measureMode ? ' · 依次点选两个表面点' : ''}
        {distance !== null ? ` · 测量 ${distance.toFixed(2)} mm` : ''}
        {selectedNodeId ? ` · 已选 ${selectedNodeId}` : ' · 点选模型选择节点'}
      </span>
    </>
  );
}

interface FileInputsProps {
  compareFileRef: React.MutableRefObject<HTMLInputElement | null>;
  fileRef: React.MutableRefObject<HTMLInputElement | null>;
  assetFileRef: React.MutableRefObject<HTMLInputElement | null>;
  onCompareFile: (file: File | undefined) => void | Promise<void>;
  onFile: (file: File | undefined) => void | Promise<void>;
  onAssetFile: (file: File | undefined) => void | Promise<void>;
}

export function Model3DSurfaceFileInputs({
  compareFileRef,
  fileRef,
  assetFileRef,
  onCompareFile,
  onFile,
  onAssetFile,
}: FileInputsProps) {
  return (
    <>
      <input
        ref={compareFileRef}
        type="file"
        accept=".json,.scene3d.json"
        hidden
        onChange={(event) => { void onCompareFile(event.target.files?.[0]); event.target.value = ''; }}
      />
      <input
        ref={fileRef}
        type="file"
        data-testid="model3d-file-input"
        accept={`.json,.scene3d.json,${MESH_INPUT_ACCEPT_ATTR}`}
        hidden
        onChange={(event) => { void onFile(event.target.files?.[0]); event.target.value = ''; }}
      />
      <input
        ref={assetFileRef}
        type="file"
        data-testid="model3d-asset-input"
        accept={`${MESH_INPUT_ACCEPT_ATTR},${CAD_INPUT_ACCEPT_ATTR}`}
        hidden
        onChange={(event) => { void onAssetFile(event.target.files?.[0]); event.target.value = ''; }}
      />
    </>
  );
}
