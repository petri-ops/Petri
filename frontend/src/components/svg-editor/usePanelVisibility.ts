/**
 * W9-08 — SvgEditorViewer 面板可见性状态簇（4 个布尔 + toggle）下沉。
 * 纯状态封装，零渲染/副作用；原调用点持有的 state 形状逐字保留。
 */
import { useCallback, useState } from 'react';

export interface PanelVisibility {
  paletteOpen: boolean;
  inspectorOpen: boolean;
  layersOpen: boolean;
  expanded: boolean;
  setPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setInspectorOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setLayersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  toggleExpanded: () => void;
}

export function usePanelVisibility(defaultExpanded = false): PanelVisibility {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const toggleExpanded = useCallback(() => setExpanded((prev) => !prev), []);
  return {
    paletteOpen, inspectorOpen, layersOpen, expanded,
    setPaletteOpen, setInspectorOpen, setLayersOpen, setExpanded,
    toggleExpanded,
  };
}
