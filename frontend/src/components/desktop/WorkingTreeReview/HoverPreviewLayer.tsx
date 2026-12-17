// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 文件行悬停浮动预览只读层
// 原样外迁；DOM/文案/样式/交互逐字不变。
import { type DiffFile, type UseWorkingTreeReviewReturn } from './useWorkingTreeReview';
import { computeFileDiffStats } from './reviewModeHelpers';
import { HoverPreviewPopover } from './HoverPreviewPopover';
import { CodeMirrorDiffView } from './CodeMirrorDiffView';
import { UntrackedFilePreview } from './UntrackedFilePreview';

export interface HoverPreviewLayerProps {
  hoverPreview: { path: string; anchor: DOMRect };
  diffForStatusFile: (f: { path: string; staged: boolean }) => DiffFile | undefined;
  review: UseWorkingTreeReviewReturn;
  cancelHoverTimers: () => void;
  scheduleHoverClose: () => void;
}

export function HoverPreviewLayer({
  hoverPreview,
  diffForStatusFile,
  review,
  cancelHoverTimers,
  scheduleHoverClose,
}: HoverPreviewLayerProps) {
  // BLOCK-41 — staged 文件预览走 staged diff（HEAD→index）
  const previewDiff = diffForStatusFile({
    path: hoverPreview.path,
    staged: review.status?.files.some((f) => f.path === hoverPreview.path && f.staged) ?? false,
  });
  const previewStatus = review.status?.files.find((f) => f.path === hoverPreview.path);
  const previewStats = computeFileDiffStats(previewDiff);
  return (
    <HoverPreviewPopover
      anchor={hoverPreview.anchor}
      testid="rvw-hover-preview"
      className="rvw-hover-preview"
      onMouseEnter={cancelHoverTimers}
      onMouseLeave={scheduleHoverClose}
    >
      <div className="rvw-hover-preview-head">
        <span className={`wt-file-status wt-file-status-${previewStatus?.status ?? '?'}`}>
          {previewStatus?.status ?? '?'}
        </span>
        <span className="rvw-hover-preview-path" title={hoverPreview.path}>{hoverPreview.path}</span>
        <span className="rvw-file-stats">
          <span className="rvw-stat-add">+{previewStats.added}</span>
          <span className="rvw-stat-del">−{previewStats.removed}</span>
        </span>
      </div>
      <div className="rvw-hover-preview-body">
        {previewDiff && !previewDiff.binary ? (
          <CodeMirrorDiffView
            filePath={hoverPreview.path}
            isBinary={false}
            hunks={previewDiff.hunks}
          />
        ) : previewDiff?.binary ? (
          <div className="wt-empty">二进制文件，无文本差异可预览。</div>
        ) : (
          <UntrackedFilePreview path={hoverPreview.path} />
        )}
      </div>
    </HoverPreviewPopover>
  );
}
