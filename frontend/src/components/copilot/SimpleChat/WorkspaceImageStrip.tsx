import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { workspaceFileUrl, type InlineAttachmentImage } from './attachmentInline';
import { ImagePreviewModal } from './ImagePreviewModal';
import styles from './WorkspaceImageStrip.module.css';

const GAP = 6;

// 平衡每行的总宽度，避免窄栏刚好换行时末行只剩一张被放大。
export function imageStripLayout(ratios: number[], width: number, alignEnd = false) {
  const total = ratios.reduce((sum, r) => sum + r, 0);
  let rows = Math.min(ratios.length, Math.ceil((total * 78 + ratios.length * GAP) / (width + GAP)));
  let remaining = total;
  let start = 0;
  const lines = [];
  let lineWidth = width;
  const maxHeight = ratios.length < 4 ? 112 : 132;
  while (rows > 0) {
    const target = remaining / rows;
    let sum = ratios.at(start)!;
    let end = start + 1;
    while (end <= ratios.length - rows && (rows === 1 || sum + ratios.at(end)! / 2 <= target)) {
      sum += ratios.at(end++)!;
    }
    const gaps = (end - start - 1) * GAP;
    lineWidth = Math.min(lineWidth, Math.round(sum * maxHeight) + gaps);
    lines.push({ start, end, sum, gaps });
    remaining -= sum;
    start = end;
    rows--;
  }
  // 用最短一排的可用宽度对齐左右边缘。累计取整，避免像素误差叠加到最后一张。
  const sizes: { width: number; height: number; marginInlineEnd?: number; marginInlineStart?: number }[] = [];
  for (const line of lines) {
    const height = Math.max(1, (lineWidth - line.gaps) / line.sum);
    let edge = 0;
    for (const ratio of ratios.slice(line.start, line.end)) {
      const left = Math.round(edge);
      edge += ratio * height;
      sizes.push({ width: Math.round(edge) - left, height: Math.round(height) });
    }
    if (lines.length > 1 && lineWidth < width) {
      if (alignEnd) sizes[line.start].marginInlineStart = width - lineWidth;
      else sizes[line.end - 1].marginInlineEnd = width - lineWidth;
    }
  }
  return sizes;
}

export function WorkspaceImageStrip({ images, projectId, alignEnd = false }: {
  images: InlineAttachmentImage[];
  projectId: string;
  alignEnd?: boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [ratios, setRatios] = useState(new Map<string, number>());
  const [selected, setSelected] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const items = images.map(({ path, name }, i) => ({
    id: `${i}:${path}`, name, size: 0,
    type: 'image/' + name.split('.').pop()?.toLowerCase().replace(/^jpg$/, 'jpeg').replace(/^svg$/, 'svg+xml'),
    previewUrl: workspaceFileUrl(projectId, path),
  }));
  const naturalWidth = items.length * 210;
  const sizes = imageStripLayout(items.map(item => ratios.get(item.id) || 0.8), width || naturalWidth, alignEnd);
  const available = items.filter(item => ratios.get(item.id) !== 0);
  const current = available.find(item => item.id === selected);
  return (
    <div ref={strip} className={styles.strip} style={{ width: naturalWidth, gap: GAP }} data-align-end={alignEnd || undefined}>
      {items.map((item, index) => {
        const broken = ratios.get(item.id) === 0;
        const label = broken ? `图片不可用 · ${item.name}` : `放大查看 ${item.name}`;
        return (
          <button key={item.id} type="button" className={styles.tile} style={sizes.at(index)}
            disabled={broken} onClick={() => setSelected(item.id)} aria-label={label} title={label}>
            {broken ? <Icon name="image" size={18} /> : (
              <img src={item.previewUrl} alt={item.name} loading="lazy" decoding="async"
                onLoad={({ currentTarget: img }) => {
                  const ratio = Math.max(0.54, Math.min(1.9, img.naturalWidth / img.naturalHeight));
                  setRatios(prev => new Map(prev).set(item.id, ratio));
                }}
                onError={() => setRatios(prev => new Map(prev).set(item.id, 0))} />
            )}
          </button>
        );
      })}
      {current && <ImagePreviewModal attachment={current} items={available} onClose={() => setSelected(null)} />}
    </div>
  );
}
