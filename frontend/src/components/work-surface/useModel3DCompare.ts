/**
 * useModel3DCompare.ts — SceneSpec 对比状态与文件解析（对比模型 → 语义 diff → 几何差异）。
 * 自 Model3DSurface.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取行为不变）。
 */

import { useCallback, useState } from 'react';
import {
  compareSceneGeometry,
  diffSceneSpecs,
  type GeometryCompareResult,
  type SceneDiff,
} from '@/lib/sceneEditClient';
import { normalizeScene3DForView, type Scene3DView } from '@/lib/scene3d';

export function useModel3DCompare(view: Scene3DView | null) {
  const [compareScene, setCompareScene] = useState<Scene3DView['scene'] | null>(null);
  const [compareDiff, setCompareDiff] = useState<SceneDiff | null>(null);
  const [geometryDiff, setGeometryDiff] = useState<GeometryCompareResult | null>(null);
  const [geometryError, setGeometryError] = useState<string | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  const onCompareFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setCompareError(null);
    if (!view) {
      setCompareError('请先加载一个基准 SceneSpec，再选择对比模型。');
      return;
    }
    try {
      const normalized = normalizeScene3DForView(JSON.parse(await file.text()));
      if (!normalized.ok) {
        setCompareError(normalized.errors.join('；'));
        return;
      }
      setCompareScene(normalized.view.scene);
      setGeometryDiff(null);
      setGeometryError(null);
      setCompareDiff(await diffSceneSpecs(view.scene, normalized.view.scene));
    } catch (caught) {
      setCompareError(caught instanceof Error ? caught.message : 'compare_failed');
    }
  }, [view]);

  const compareGeometry = useCallback((projectId: string | null) => {
    if (!compareScene) return;
    void compareSceneGeometry({ projectId: projectId || '', before: view?.scene, after: compareScene })
      .then(setGeometryDiff)
      .catch((caught) => setGeometryError(caught instanceof Error ? caught.message : 'geometry_compare_failed'));
  }, [view, compareScene]);

  const closeCompare = useCallback(() => {
    setCompareScene(null);
    setCompareDiff(null);
    setGeometryDiff(null);
    setGeometryError(null);
  }, []);

  return {
    compareError,
    compareScene,
    compareDiff,
    geometryDiff,
    geometryError,
    onCompareFile,
    compareGeometry,
    closeCompare,
  };
}
