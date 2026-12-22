// Annotation overlay geometry helpers — extracted from AnnotationOverlay.tsx (2026-12-22 LARGE-FILE-OPT)
import React from 'react';
import { arrowHeadPoints, type AnnotationColor, type ArtifactAnnotation } from '@/lib/annotations';
import styles from './AnnotationOverlay.module.css';

function ArrowGlyph({ start, end, color }: {
  start: readonly number[];
  end: readonly number[];
  color: AnnotationColor;
}): React.ReactElement {
  const geo = arrowHeadPoints(start, end);
  return (
    <>
      <line
        x1={start[0] * 100}
        y1={start[1] * 100}
        x2={geo.lineEnd[0] * 100}
        y2={geo.lineEnd[1] * 100}
        className={styles.arrowLine}
        data-color={color}
      />
      <polygon
        points={[geo.head[0], geo.head[1], geo.head[2]]
          .map((point) => `${point[0] * 100},${point[1] * 100}`)
          .join(' ')}
        className={styles.arrowHead}
        data-color={color}
      />
    </>
  );
}

function samePage(annotation: ArtifactAnnotation, page: number | null): boolean {
  const annotationPage = typeof annotation.page === 'number' ? annotation.page : null;
  return annotationPage === page;
}

/** BLOCK-308 — 拖拽态只活在 ref 里（pointermove 不 setState）；位移直接写 DOM。 */
interface MoveDragState {
  id: string;
  isPath: boolean;
  origRect: [number, number, number, number] | null;
  origPath: [number, number][] | null;
  startClientX: number;
  startClientY: number;
  dx: number;
  dy: number;
  moved: boolean;
  pointerId: number;
  width: number;
  height: number;
  element: HTMLElement | SVGElement;
}

interface PendingMoveClear {
  id: string;
  element: HTMLElement | SVGElement;
  origRect: number[] | null;
  origPath: number[][] | null;
  settled: boolean;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function isSvgElement(element: Element): element is SVGElement {
  return element.namespaceURI === SVG_NAMESPACE;
}

function sameNumbers(
  a: readonly number[] | null | undefined,
  b: readonly number[] | null | undefined,
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((value, index) => value === b.at(index));
}

function samePath(
  a: readonly (readonly number[])[] | null | undefined,
  b: readonly (readonly number[])[] | null | undefined,
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((point, index) => sameNumbers(point, b.at(index)));
}

/** box 用像素位移（不触发重排），SVG 用 viewBox 单位位移。 */
function applyMoveOffset(
  element: HTMLElement | SVGElement,
  dx: number,
  dy: number,
  width: number,
  height: number,
): void {
  if (isSvgElement(element)) {
    element.setAttribute('transform', `translate(${dx * 100} ${dy * 100})`);
    return;
  }
  element.style.transform = `translate(${dx * width}px, ${dy * height}px)`;
}

function clearMoveOffset(element: HTMLElement | SVGElement): void {
  if (isSvgElement(element)) element.removeAttribute('transform');
  else element.style.transform = '';
  element.style.willChange = '';
}

export {
  ArrowGlyph,
  samePage,
  sameNumbers,
  samePath,
  applyMoveOffset,
  clearMoveOffset,
};
export type { MoveDragState, PendingMoveClear };
