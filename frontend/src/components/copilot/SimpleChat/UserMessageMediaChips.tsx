// ============================================================
// UserMessageMediaChips.tsx — UI-839 用户消息内的紧凑缩略图与文件短链芯片
//
// 行为：
//   - 图片（工作区引用图 & 粘贴/外部 `.chat-attachments/` 图）统一渲染为
//     紧凑「24×24 缩略图 + 短文件名」可点击芯片；
//   - 工作区图片/文件点击在右侧面板打开；`.chat-attachments/` 粘贴图点击弹出预览框；
//   - 目录芯片以目录图标 + 短名展示（只读，不发无意义文件打开事件）。
// ============================================================
import { useState, type ReactElement } from 'react';
import { Icon } from '@/components/icons/Icon';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import { workspaceFileUrl, type InlineAttachmentImage, type InlineFileLink } from './attachmentInline';
import { ImagePreviewModal } from './ImagePreviewModal';
import { shouldOpenWithSystemApp } from './types';
import styles from './ComposerLinkChips.module.css';

export interface UserMessageMediaChipsProps {
  images: InlineAttachmentImage[];
  files: InlineFileLink[];
  projectId: string;
  standalone?: boolean;
}

function guessImageMime(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase().replace(/^jpg$/, 'jpeg').replace(/^svg$/, 'svg+xml') || 'png';
  return `image/${ext}`;
}

export function UserMessageMediaChips({
  images,
  files,
  projectId,
  standalone = false,
}: UserMessageMediaChipsProps): ReactElement | null {
  const [brokenPaths, setBrokenPaths] = useState<Set<string>>(() => new Set());
  const [previewId, setPreviewId] = useState<string | null>(null);

  if (images.length === 0 && files.length === 0) return null;

  const previewItems = images.map((img, i) => ({
    id: `${i}:${img.path}`,
    name: img.name,
    size: 0,
    type: guessImageMime(img.name),
    previewUrl: workspaceFileUrl(projectId, img.path),
  }));
  const currentPreview = previewItems.find((item) => item.id === previewId);

  const openWorkspaceFile = (relativePath: string, name: string) => {
    if (!projectId || !relativePath) return;
    dispatchPetriEvent(petriEvents.projectOpenWorkspaceFile, {
      projectId,
      relativePath,
      name,
      openWithSystemApp: shouldOpenWithSystemApp(name || relativePath),
      line: 1,
      column: 0,
    });
  };

  return (
    <div className={`${styles.msgChipsRow}${standalone ? ` ${styles.msgChipsRowStandalone}` : ''}`}>
      {images.map((img, i) => {
        const id = `${i}:${img.path}`;
        const broken = brokenPaths.has(img.path);
        const isWorkspaceDirect = Boolean(projectId) && !img.path.startsWith('.chat-attachments/');
        const title = broken
          ? `图片不可用 · ${img.path}`
          : (isWorkspaceDirect ? `打开 ${img.path}` : `预览 ${img.name}`);
        return (
          <button
            key={`img-${id}`}
            type="button"
            className={styles.msgThumbChip}
            data-testid="user-msg-image-chip"
            title={title}
            aria-label={title}
            onClick={() => {
              if (isWorkspaceDirect) {
                openWorkspaceFile(img.path, img.name);
              } else if (!broken) {
                setPreviewId(id);
              }
            }}
          >
            {broken ? (
              <span className={styles.brokenThumb} aria-hidden="true">
                <Icon name="image" size={14} />
              </span>
            ) : (
              <img
                src={workspaceFileUrl(projectId, img.path)}
                alt={img.name}
                className={styles.thumbMini}
                loading="lazy"
                decoding="async"
                onError={() => {
                  setBrokenPaths((prev) => {
                    if (prev.has(img.path)) return prev;
                    const next = new Set(prev);
                    next.add(img.path);
                    return next;
                  });
                }}
              />
            )}
            <span className={styles.thumbLabel}>{img.name}</span>
          </button>
        );
      })}
      {files.map((file, i) => {
        const clickable = file.kind === 'file' && Boolean(projectId);
        const title = clickable ? `打开 ${file.path}` : file.path;
        return (
          <button
            key={`file-${i}:${file.path}`}
            type="button"
            className={styles.msgFileChip}
            data-testid="user-msg-file-chip"
            title={title}
            aria-label={title}
            disabled={!clickable}
            onClick={() => openWorkspaceFile(file.path, file.name)}
          >
            <WorkspaceFileIcon name={file.name} type={file.kind === 'folder' ? 'dir' : 'file'} />
            <span className={styles.thumbLabel}>{file.name}</span>
          </button>
        );
      })}
      {currentPreview && (
        <ImagePreviewModal
          attachment={currentPreview}
          items={previewItems}
          onClose={() => setPreviewId(null)}
        />
      )}
    </div>
  );
}
