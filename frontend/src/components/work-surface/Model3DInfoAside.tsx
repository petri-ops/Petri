/**
 * Model3DInfoAside.tsx — 3D 工作面右侧信息栏（错误/告警/场景统计/节点/约束/视角书签）。
 * 自 Model3DSurface.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取零视觉改动）。
 */

import React from 'react';
import button from '@/components/ui/controls/button.module.css';
import styles from './Model3DSurface.module.css';
import type { Scene3DView } from '@/lib/scene3d';
import type { CadDrawingResult } from '@/lib/sceneEditClient';
import type { Model3DCameraApi } from './Model3DScene';
import { SceneConstraintEditor } from './SceneConstraintEditor';
import { CONSTRAINT_KIND_LABEL } from './model3DSurfaceStorage';

interface InfoAsideProps {
  error: string | null;
  warnings: string[];
  assetNotice: string | null;
  cadSource: { path: string; format: 'step' | 'iges'; name: string } | null;
  drawingBusy: boolean;
  onGenerateDrawing: () => void;
  drawingResult: CadDrawingResult | null;
  meshSourcePath: string | null;
  drawingError: string | null;
  view: Scene3DView | null;
  canvasInfo: { objects: number; bounds: number[] } | null;
  sceneSourcePath: string | null;
  selectedNodeId: string | null;
  onSelectNodeId: (id: string | null) => void;
  projectId: string | null;
  snapshotSourceReadOnly: boolean;
  loadStructured: (raw: unknown) => void;
  bookmarks: Array<{ id: string; position: number[]; target: number[] }>;
  cameraApiRef: React.MutableRefObject<Model3DCameraApi | null>;
  persistBookmarks: (next: Array<{ id: string; position: number[]; target: number[] }>) => void;
}

export function Model3DInfoAside({
  error,
  warnings,
  assetNotice,
  cadSource,
  drawingBusy,
  onGenerateDrawing,
  drawingResult,
  meshSourcePath,
  drawingError,
  view,
  canvasInfo,
  sceneSourcePath,
  selectedNodeId,
  onSelectNodeId,
  projectId,
  snapshotSourceReadOnly,
  loadStructured,
  bookmarks,
  cameraApiRef,
  persistBookmarks,
}: InfoAsideProps) {
  return (
    <aside className={styles.info}>
      {error ? <div className={styles.error} role="alert">{error}</div> : null}
      {warnings.map((warning) => <div key={warning} className={styles.warning}>{warning}</div>)}
      {assetNotice ? (
        <div className={styles.notice}>
          <span>{assetNotice}</span>
          {cadSource ? (
            <button type="button" className={button.ghost} disabled={drawingBusy} onClick={() => { onGenerateDrawing(); }}>
              {drawingBusy ? '生成中…' : '生成工程图'}
            </button>
          ) : null}
          {drawingResult?.svgUrl ? (
            <a className={styles.meta} href={drawingResult.svgUrl} target="_blank" rel="noreferrer">打开工程图</a>
          ) : null}
        </div>
      ) : null}
      {/* UI-654 — 网格预览没有 SceneSpec 视图，来源独立于场景字段显示 */}
      {meshSourcePath ? (
        <p className={styles.meta} data-testid="model3d-mesh-source">
          {meshSourcePath}（工作区网格 · 仅几何预览）
        </p>
      ) : null}
      {drawingError ? <div className={styles.error} role="alert">{drawingError}</div> : null}
      {drawingResult ? (
        <p className={styles.meta}>
          线框工程图：{drawingResult.svgPath}（{drawingResult.bytes} 字节 · sha256 {drawingResult.svgSha256.slice(0, 12)}…）· 隐藏线已画 / 尺寸链与 GD&T 未包含
        </p>
      ) : null}
      {view ? (
        <>
          <section>
            <h4>场景</h4>
            <dl className={styles.fields}>
              <dt>节点</dt><dd>{view.stats.nodes}</dd>
              <dt>参数</dt><dd>{view.stats.parameters}</dd>
              <dt>约束</dt><dd>{view.stats.constraints}</dd>
              <dt>渲染对象</dt><dd>{canvasInfo?.objects ?? '—'}</dd>
              <dt>包围盒 mm</dt><dd>{canvasInfo ? canvasInfo.bounds.map((value) => Math.round(value)).join(' × ') : '—'}</dd>
              {/* UI-653 — 从聊天产物卡载入时标出来源：编辑写回的是这份导出快照 */}
              {sceneSourcePath ? (
                <>
                  <dt>场景源</dt>
                  <dd data-testid="model3d-scene-source">
                    {sceneSourcePath}
                    {sceneSourcePath.toLowerCase().endsWith('.scene3d.json')
                      ? '（项目场景）'
                      : '（本次导出快照 · 只读；参数/约束编辑写入项目 SceneSpec）'}
                  </dd>
                </>
              ) : null}
            </dl>
          </section>
          <section>
            <h4>节点</h4>
            <div className={styles.nodeList}>
              {view.nodes.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  className={`${styles.nodeRow}${selectedNodeId === node.id ? ` ${styles.nodeRowSelected}` : ''}`}
                  aria-pressed={selectedNodeId === node.id}
                  onClick={() => onSelectNodeId(selectedNodeId === node.id ? null : node.id)}
                >
                  <span className={styles.nodeName}>{node.id}</span>
                  <span className={styles.meta}>{node.type}</span>
                  <span className={styles.nodeDims}>
                    {node.dimensions
                      ? Object.entries(node.dimensions).map(([key, value]) => `${key} ${value}`).join(' · ')
                      : node.source?.path || '—'}
                  </span>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h4>约束</h4>
            {view.scene.constraints && view.scene.constraints.length > 0 ? (
              <p className={styles.meta}>
                {view.scene.constraints.map((constraint) => (constraint.kind === 'mate'
                  ? `贴合 ${constraint.a}${constraint.aFace || '?'} → ${constraint.b}${constraint.bFace || '?'}${constraint.offset === undefined ? '' : `（offset ${constraint.offset}mm）`}`
                  : `${CONSTRAINT_KIND_LABEL[constraint.kind]} ${constraint.a}→${constraint.b}（${constraint.axis || '?'}${constraint.value === undefined ? '' : ` ${constraint.value}${constraint.kind === 'angle' ? '°' : 'mm'}`}）`)).join('；')}
              </p>
            ) : (
              <p className={styles.meta}>暂无约束。</p>
            )}
            {/* P3-03 v2b 第二票 — 约束编辑器：feature 下拉引用特征表，add/remove_constraint 走 scene/apply */}
            {projectId && (
              <SceneConstraintEditor
                projectId={projectId}
                scene={view.scene}
                scenePath={(!snapshotSourceReadOnly && sceneSourcePath)
                  || view.scene.nodes.find((n) => n.source?.path)?.source?.path
                  || 'model3d/scene.scene3d.json'}
                expectedHash={null}
                onSceneUpdated={(updated) => { if (updated) loadStructured(updated); }}
              />
            )}
          </section>
          <section>
            <h4>视角书签</h4>
            {bookmarks.length === 0 ? <p className={styles.meta}>保存当前相机视角后，可一键恢复。</p> : (
              <div className={styles.bookmarks}>
                {bookmarks.map((bookmark, index) => (
                  <button
                    key={bookmark.id}
                    type="button"
                    className={button.ghost}
                    onClick={() => cameraApiRef.current?.setView(bookmark.position, bookmark.target)}
                  >
                    视角 {index + 1}
                  </button>
                ))}
                <button type="button" className={button.ghost} onClick={() => persistBookmarks([])}>清除书签</button>
              </div>
            )}
          </section>
        </>
      ) : (
        <p className={styles.meta}>导入外部 GLB/GLTF/STL/OBJ 后仅显示几何预览（STL/OBJ 单位按文件原值）；STEP/IGES 经 CAD 内核转换为派生网格资产；参数与约束以 SceneSpec 为准。</p>
      )}
    </aside>
  );
}
