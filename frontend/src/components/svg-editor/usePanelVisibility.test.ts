import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePanelVisibility } from './usePanelVisibility';

describe('W9-08 usePanelVisibility', () => {
  it('默认全收起（expanded 由参数决定）', () => {
    const { result } = renderHook(() => usePanelVisibility());
    expect(result.current.paletteOpen).toBe(false);
    expect(result.current.inspectorOpen).toBe(false);
    expect(result.current.layersOpen).toBe(false);
    expect(result.current.expanded).toBe(false);
    const expanded = renderHook(() => usePanelVisibility(true));
    expect(expanded.result.current.expanded).toBe(true);
  });

  it('toggleExpanded 翻转，setter 各自独立', () => {
    const { result } = renderHook(() => usePanelVisibility());
    act(() => result.current.setPaletteOpen(true));
    act(() => result.current.toggleExpanded());
    expect(result.current.paletteOpen).toBe(true);
    expect(result.current.inspectorOpen).toBe(false);
    expect(result.current.expanded).toBe(true);
    act(() => result.current.toggleExpanded());
    expect(result.current.expanded).toBe(false);
  });
});
