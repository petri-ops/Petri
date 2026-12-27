// ============================================================
// UserMessageInlineContent.tsx — UI-839 续：已发送用户消息的句内短链与缩略图芯片
//
// 按原始句内位置渲染 text + file/folder/image 芯片，保证芯片与编辑态一样
// 落在文字的左右原位；工作区路径点击打开右侧预览，`.chat-attachments/`
// 粘贴图点击弹出预览框（支持多图切换）。
// ============================================================
import { Fragment, useState, type ReactElement } from 'react';
import { Icon } from '@/components/icons/Icon';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import { workspaceFileUrl } from './attachmentInline';
import { ImagePreviewModal } from './ImagePreviewModal';
import { parseInlineSegments, tokenShortName } from './inlineTokens';
import { shouldOpenWithSystemApp } from './types';
import styles from './ComposerLinkChips.module.css';

export interface UserMessageInlineContentProps {
  text: string;
  projectId: string;
}

function guessImageMime(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase().replace(/^jpg$/, 'jpeg').replace(/^svg$/, 'svg+xml') || 'png';
  return `image/${ext}`;
}

export function UserMessageInlineContent({
  text,
  projectId,
}: UserMessageInlineContentProps): ReactElement {
  const [brokenPaths, setBrokenPaths] = useState<Set<string>>(() => new Set());
  const [previewId, setPreviewId] = useState<string | null>(null);

  const segments = parseInlineSegments(text);
  const previewItems = segments
    .map((seg, i) => ({ seg, i }))
    .filter(({ seg }) => seg.type === 'token' && seg.token.kind === 'image')
    .map(({ seg, i }) => {
      const value = seg.type === 'token' ? seg.token.value : '';
      const name = tokenShortName('image', value);
      return {
        id: `${i}:${value}`,
        name,
        size: 0,
        type: guessImageMime(name),
        previewUrl: workspaceFileUrl(projectId, value),
      };
    });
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
    <div className={styles.inlineMsgProse}>
      {segments.map((seg, index) => {
        if (seg.type === 'text') {
          return <Fragment key={`t-${index}`}>{seg.text}</Fragment>;
        }
        const { kind, value } = seg.token;
        if (kind === 'image') {
          const id = `${index}:${value}`;
          const name = tokenShortName('image', value);
          const broken = brokenPaths.has(value);
          const isWorkspaceDirect = Boolean(projectId) && !value.startsWith('.chat-attachments/');
          const title = broken
            ? `图片不可用 · ${value}`
            : (isWorkspaceDirect ? `打开 ${value}` : `预览 ${name}`);
          return (
            <button
              key={`i-${index}`}
              type="button"
              className={`${styles.inlineMsgChip} ${styles.inlineMsgChipImage}`}
              data-testid="user-msg-inline-image"
              title={title}
              aria-label={title}
              onClick={() => {
                if (isWorkspaceDirect) {
                  openWorkspaceFile(value, name);
                } else if (!broken) {
                  setPreviewId(id);
                }
              }}
            >
              {broken ? (
                <span className={styles.inlineIcon} aria-hidden="true">
                  <Icon name="image" size={14} />
                </span>
              ) : (
                <img
                  src={workspaceFileUrl(projectId, value)}
                  alt={name}
                  className={styles.inlineThumb}
                  loading="lazy"
                  decoding="async"
                  onError={() => {
                    setBrokenPaths((prev) => {
                      if (prev.has(value)) return prev;
                      const next = new Set(prev);
                      next.add(value);
                      return next;
                    });
                  }}
                />
              )}
              <span className={styles.inlineChipLabel}>{name}</span>
            </button>
          );
        }
        if (kind === 'file' || kind === 'folder') {
          const name = tokenShortName(kind, value);
          const clickable = kind === 'file' && Boolean(projectId);
          const title = clickable ? `打开 ${value}` : value;
          return (
            <button
              key={`f-${index}`}
              type="button"
              className={styles.inlineMsgChip}
              data-testid="user-msg-inline-file"
              title={title}
              aria-label={title}
              disabled={!clickable}
              onClick={() => openWorkspaceFile(value, name)}
            >
              <span className={styles.inlineIcon} aria-hidden="true">
                <WorkspaceFileIcon name={name} type={kind === 'folder' ? 'dir' : 'file'} />
              </span>
              <span className={styles.inlineChipLabel}>{name}</span>
            </button>
          );
        }
        return null;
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
