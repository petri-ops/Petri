// ============================================================
// ComposerContextChips.tsx — BLOCK-245 P2：composer 上下文引用条渲染面
// （原 SimpleChat.tsx 的 selectionRefs / imageRefs 两段内联 JSX 原样平移，
//  零行为变化；class 名与 CSS 归属不变，simple-chat.css 不动。）
// ============================================================
import { Icon } from '@/components/icons/Icon';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import {
  imageReferenceSourceLine,
  type ImageReference,
} from './imageReferences';
import {
  selectionReferenceChipLabel,
  selectionReferenceLocation,
  type SelectionReference,
} from './selectionReferences';
import type { ComposerContextItem } from './contextItems';
import { shouldOpenWithSystemApp } from './types';
import linkStyles from './ComposerLinkChips.module.css';

export interface ComposerContextChipsProps {
  selections: SelectionReference[];
  images: ImageReference[];
  /** BLOCK-245 P4 — `@` 菜单产出的其余引用（文件/技能/连接器/智能体/结果/知识空间/会话）。 */
  others?: ComposerContextItem[];
  onRemove: (id: string) => void;
  /** BLOCK-245 P5 — 上限/去重提示（文案单源 = contextLimits；null = 无异常）。 */
  notice?: string | null;
  /** UI-839 — 点击文件/图片短链芯片打开右侧工作区预览。 */
  projectId?: string;
  onPreviewImage?: (ref: ImageReference) => void;
}

function readContextPath(item: ComposerContextItem): string | null {
  const payload = item.payload as { path?: unknown } | null | undefined;
  if (typeof payload?.path === 'string' && payload.path.trim()) return payload.path.trim();
  return null;
}

function openWorkspaceFile(
  projectId: string | undefined,
  relativePath: string,
  name: string,
  line = 1,
): void {
  if (!projectId || !relativePath) return;
  dispatchPetriEvent(petriEvents.projectOpenWorkspaceFile, {
    projectId,
    relativePath,
    name,
    openWithSystemApp: shouldOpenWithSystemApp(name || relativePath),
    line,
    column: 0,
  });
}

export function ComposerContextChips({
  selections,
  images,
  others = [],
  onRemove,
  notice,
  projectId,
  onPreviewImage,
}: ComposerContextChipsProps) {
  return (
    <>
      {notice ? <div className="sc-attachment-notice" role="status">{notice}</div> : null}
      {selections.length > 0 && (
        <div className="sc-selection-refs">
          {selections.map((ref) => {
            const canOpen = Boolean(projectId && ref.path);
            return (
              <div
                key={ref.id}
                className="sc-selection-ref"
                title={`${selectionReferenceLocation(ref)}\n${ref.text}`}
              >
                <button
                  type="button"
                  className={linkStyles.chipLink}
                  disabled={!canOpen}
                  title={canOpen ? `打开 ${ref.path}` : selectionReferenceLocation(ref)}
                  onClick={() => openWorkspaceFile(projectId, ref.path, ref.name || ref.path, ref.startLine ?? 1)}
                >
                  <Icon name="file" size={12} />
                  <span className="sc-selection-ref-loc">{selectionReferenceLocation(ref)}</span>
                </button>
                <span className="sc-selection-ref-text">{selectionReferenceChipLabel(ref)}</span>
                <button
                  type="button"
                  className="sc-selection-ref-remove"
                  onClick={() => onRemove(ref.id)}
                  title="移除引用"
                  aria-label="移除引用"
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {others.length > 0 && (
        <div className="sc-selection-refs">
          {others.map((item) => {
            const isFileLike = item.kind === 'file' || item.kind === 'folder';
            const relPath = isFileLike ? (readContextPath(item) || item.label) : null;
            const canOpenFile = Boolean(projectId && item.kind === 'file' && relPath);
            return (
              <div
                key={item.id}
                className={`sc-selection-ref${isFileLike ? ` ${linkStyles.fileChip}` : ''}`}
                data-context-kind={item.kind}
                title={item.lines.join('\n')}
              >
                {isFileLike ? (
                  <WorkspaceFileIcon name={item.label} type={item.kind === 'folder' ? 'dir' : 'file'} />
                ) : (
                  <Icon name="file" size={12} />
                )}
                {canOpenFile && relPath ? (
                  <button
                    type="button"
                    className={`${linkStyles.chipLink} sc-selection-ref-loc`}
                    data-testid="composer-file-link"
                    title={`打开 ${relPath}`}
                    onClick={() => openWorkspaceFile(projectId, relPath, item.label)}
                  >
                    <span className={linkStyles.thumbLabel}>{item.label}</span>
                  </button>
                ) : (
                  <span className="sc-selection-ref-loc">{item.label}</span>
                )}
                <span className="sc-selection-ref-text">{item.source}</span>
                <button
                  type="button"
                  className="sc-selection-ref-remove"
                  onClick={() => onRemove(item.id)}
                  title="移除引用"
                  aria-label="移除上下文引用"
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {images.length > 0 && (
        <div className="sc-image-refs">
          {images.map((ref: ImageReference) => {
            const canOpenFile = Boolean(projectId && ref.kind === 'workspace-file' && ref.path);
            const canInteract = canOpenFile || Boolean(onPreviewImage);
            const sourceLine = imageReferenceSourceLine(ref);
            return (
              <div
                key={ref.id}
                className={`sc-image-ref ${linkStyles.thumbChip}`}
                title={sourceLine}
              >
                <button
                  type="button"
                  className={linkStyles.chipLink}
                  data-testid="composer-image-link"
                  disabled={!canInteract}
                  title={canOpenFile && ref.path ? `打开 ${ref.path}` : `预览 ${ref.name}`}
                  onClick={() => {
                    if (canOpenFile && ref.path) {
                      openWorkspaceFile(projectId, ref.path, ref.name);
                    } else {
                      onPreviewImage?.(ref);
                    }
                  }}
                >
                  <img
                    src={ref.url}
                    alt={ref.name}
                    className={`sc-image-ref-thumb ${linkStyles.thumbMini}`}
                    draggable={false}
                  />
                  <span className={`sc-image-ref-name ${linkStyles.thumbLabel}`} title={ref.name}>{ref.name}</span>
                </button>
                <span className={`sc-image-ref-source ${linkStyles.thumbMeta}`} title={sourceLine}>{sourceLine}</span>
                <button
                  type="button"
                  className={`sc-image-ref-remove ${linkStyles.thumbRemove}`}
                  onClick={() => onRemove(ref.id)}
                  title="移除图片引用"
                  aria-label="移除图片引用"
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
