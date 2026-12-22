/**
 * Model3DComparePanel.tsx — SceneSpec 语义对比 + 几何差异面板（含对比错误条）。
 * 自 Model3DSurface.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取零视觉改动）。
 */

import button from '@/components/ui/controls/button.module.css';
import styles from './Model3DSurface.module.css';
import type { Scene3DView } from '@/lib/scene3d';
import type { GeometryCompareResult, SceneDiff } from '@/lib/sceneEditClient';

interface ComparePanelProps {
  compareError: string | null;
  compareScene: Scene3DView['scene'] | null;
  compareDiff: SceneDiff | null;
  geometryDiff: GeometryCompareResult | null;
  geometryError: string | null;
  onCompareGeometry: () => void;
  onClose: () => void;
}

export function Model3DComparePanel({
  compareError,
  compareScene,
  compareDiff,
  geometryDiff,
  geometryError,
  onCompareGeometry,
  onClose,
}: ComparePanelProps) {
  return (
    <>
      {compareError ? <div className={styles.error} role="alert">{compareError}</div> : null}
      {compareScene && compareDiff ? (
        <section className={styles.compare} data-testid="model3d-compare-panel">
          <header className={styles.compareHead}>
            <strong>SceneSpec 对比</strong>
            <span className={styles.meta}>{compareDiff.beforeHash.slice(0, 12)} → {compareDiff.afterHash.slice(0, 12)}</span>
            <button type="button" className={button.ghost} onClick={onCompareGeometry}>几何差异</button>
            <button type="button" className={button.ghost} onClick={onClose}>关闭</button>
          </header>
          {compareDiff.changed ? (
            <div className={styles.compareRows}>
              {compareDiff.parameters.map((item) => (
                <span key={`param-${item.name}`}>参数 {item.name}：{item.before ?? '∅'} → {item.after ?? '∅'}</span>
              ))}
              {compareDiff.nodes.map((item) => (
                <span key={`node-${item.id}`}>节点 {item.id}：{item.status}{item.fields.length ? `（${item.fields.join('、')}）` : ''}</span>
              ))}
              {compareDiff.constraints.added.length > 0 ? <span>新增约束 {compareDiff.constraints.added.length}</span> : null}
              {compareDiff.constraints.removed.length > 0 ? <span>移除约束 {compareDiff.constraints.removed.length}</span> : null}
            </div>
          ) : <p className={styles.meta}>两个 SceneSpec 的语义一致。</p>}
          {geometryError ? <p className={styles.error} role="alert">{geometryError}</p> : null}
          {geometryDiff ? (
            <div className={styles.compareRows} data-testid="model3d-geometry-diff">
              <span>对象 {geometryDiff.before.objects} → {geometryDiff.after.objects}（Δ {geometryDiff.deltas.objects ?? '—'}）</span>
              <span>三角面 {geometryDiff.before.triangles} → {geometryDiff.after.triangles}（Δ {geometryDiff.deltas.triangles ?? '—'}）</span>
              <span>体积 mm³ {geometryDiff.before.totalVolumeMm3 ?? '—'} → {geometryDiff.after.totalVolumeMm3 ?? '—'}（Δ {geometryDiff.deltas.totalVolumeMm3 ?? '—'}）</span>
              <span>包围盒 {geometryDiff.before.boundsMm ? `${geometryDiff.before.boundsMm.x}×${geometryDiff.before.boundsMm.y}×${geometryDiff.before.boundsMm.z}` : '—'} → {geometryDiff.after.boundsMm ? `${geometryDiff.after.boundsMm.x}×${geometryDiff.after.boundsMm.y}×${geometryDiff.after.boundsMm.z}` : '—'}（Δ {geometryDiff.deltas.boundsMm ? `${geometryDiff.deltas.boundsMm.x ?? '—'}×${geometryDiff.deltas.boundsMm.y ?? '—'}×${geometryDiff.deltas.boundsMm.z ?? '—'}` : '—'}）</span>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
