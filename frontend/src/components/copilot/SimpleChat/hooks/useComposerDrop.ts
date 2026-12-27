// BLOCK-255 C17 — composer drop 统一入口：先识别会话拖拽，再回落文件附件。
//
// 抽成 hook 是为了守住 SimpleChat.tsx 的 code-size 棘轮（原 handleDrop 整体外移），
// 同时保证会话引用仍只走 composerContext.addItem 这条唯一通道。
import { useCallback } from 'react';
import type * as React from 'react';
import { getBridge } from '@/lib/desktopBridge';
import { onDragLeave, onDragOver, onDrop, type AttachmentFile } from '../attachments';
import { isImagePath } from '../attachmentInline';
import { loadConversationDragItem, readConversationDragData } from '../conversationDrag';
import type { ComposerContextItem } from '../contextItems';
import { formatInlineToken } from '../inlineTokens';
import {
  buildDroppedWorkspaceContextItem,
  readTreeDragItem,
  resolveWorkspaceRelativePath,
} from '../workspaceDrop';

export interface UseComposerDropOptions {
  conversationId: string | null;
  /** UI-839 — 用于将工作区文件/目录拖拽转为短链引用而非上传重复副本。 */
  projectId?: string;
  workspacePath?: string | null;
  addItem: (item: ComposerContextItem) => void;
  setAttachments: React.Dispatch<React.SetStateAction<AttachmentFile[]>>;
  setIsDraggingOver: (value: boolean) => void;
  existingCount: number;
  /** 复用既有可见提示条（当前会话自引用/读取失败/附件提示）。 */
  onNotice?: (message: string | null) => void;
  /** UI-839 续 — 内联短链插入回调（存在时优先插入光标位置，不再落入顶部托盘）。 */
  onInsertInlineTokens?: (tokens: string[], dropOffset?: number | null) => void;
  getDropCaretOffset?: (event: React.DragEvent) => number | null;
}

export interface ComposerDropHandlers {
  handleDragOver: (event: React.DragEvent) => void;
  handleDragLeave: (event: React.DragEvent) => void;
  handleDrop: (event: React.DragEvent) => void;
}

function tokenForWorkspaceEntry(relativePath: string, type: 'file' | 'dir'): string {
  if (type === 'dir') return formatInlineToken('folder', relativePath);
  if (isImagePath(relativePath)) return formatInlineToken('image', relativePath);
  return formatInlineToken('file', relativePath);
}

function tokenForPendingAttachment(att: AttachmentFile): string {
  return formatInlineToken(att.type.startsWith('image/') ? 'pending-image' : 'pending-file', att.id);
}

export function useComposerDrop(options: UseComposerDropOptions): ComposerDropHandlers {
  const {
    conversationId,
    projectId,
    workspacePath,
    addItem,
    setAttachments,
    setIsDraggingOver,
    existingCount,
    onNotice,
    onInsertInlineTokens,
    getDropCaretOffset,
  } = options;

  const handleDrop = useCallback((event: React.DragEvent) => {
    const payload = readConversationDragData(event.dataTransfer);
    if (payload) {
      event.preventDefault();
      event.stopPropagation();
      setIsDraggingOver(false);
      if (payload.id === conversationId) {
        onNotice?.('当前会话无需引用自己');
        return;
      }
      void loadConversationDragItem(payload, conversationId)
        .then(({ item }) => {
          if (item) {
            addItem(item);
            onNotice?.(null);
          } else {
            onNotice?.('未能引用会话：可改用 @ 选择会话');
          }
        })
        .catch(() => onNotice?.('未能引用会话：可改用 @ 选择会话'));
      return;
    }

    const dropOffset = getDropCaretOffset?.(event) ?? null;

    // UI-839 — 优先识别右侧文件树内部拖拽（若 HTML5 MIME 仍在）。
    const treeItem = readTreeDragItem(event.dataTransfer);
    if (treeItem) {
      event.preventDefault();
      event.stopPropagation();
      setIsDraggingOver(false);
      if (onInsertInlineTokens) {
        onInsertInlineTokens([tokenForWorkspaceEntry(treeItem.path, treeItem.type)], dropOffset);
      } else {
        addItem(buildDroppedWorkspaceContextItem({
          projectId: projectId || '',
          relativePath: treeItem.path,
          name: treeItem.name,
          type: treeItem.type,
        }));
      }
      onNotice?.(null);
      return;
    }

    // UI-839 — OS / webContents.startDrag 回落时，通过 pathForFile 识别工作区内文件：
    // 命中工作区直接生成短链（不上传 .chat-attachments/ 副本）；外部文件走附件分支。
    const droppedFiles = Array.from(event.dataTransfer.files ?? []);
    const pathForFile = getBridge('files')?.pathForFile;
    if (projectId && workspacePath && pathForFile && droppedFiles.length > 0) {
      const workspaceHits: Array<{ file: File; relativePath: string }> = [];
      const externalFiles: File[] = [];
      for (const file of droppedFiles) {
        let absPath = '';
        try {
          absPath = pathForFile(file) || '';
        } catch {
          absPath = '';
        }
        const rel = resolveWorkspaceRelativePath(absPath, workspacePath);
        if (rel) {
          workspaceHits.push({ file, relativePath: rel });
        } else {
          externalFiles.push(file);
        }
      }
      if (workspaceHits.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        setIsDraggingOver(false);
        if (onInsertInlineTokens) {
          const wsTokens = workspaceHits.map((hit) => tokenForWorkspaceEntry(hit.relativePath, 'file'));
          onInsertInlineTokens(wsTokens, dropOffset);
        } else {
          for (const hit of workspaceHits) {
            addItem(buildDroppedWorkspaceContextItem({
              projectId,
              relativePath: hit.relativePath,
              name: hit.file.name,
              type: 'file',
            }));
          }
        }
        if (externalFiles.length > 0) {
          const notice = onDrop(
            event,
            setAttachments,
            setIsDraggingOver,
            existingCount,
            externalFiles,
            onInsertInlineTokens
              ? (added) => onInsertInlineTokens(added.map(tokenForPendingAttachment), dropOffset)
              : undefined,
          );
          onNotice?.(notice ?? null);
        } else {
          onNotice?.(null);
        }
        return;
      }
    }

    // BLOCK-518 声明面退役 — 图片/视频门参数随 attachments.ts 双位门一并移除。
    const notice = onDrop(
      event,
      setAttachments,
      setIsDraggingOver,
      existingCount,
      undefined,
      onInsertInlineTokens
        ? (added) => onInsertInlineTokens(added.map(tokenForPendingAttachment), dropOffset)
        : undefined,
    );
    if (notice) onNotice?.(notice);
  }, [
    addItem,
    conversationId,
    existingCount,
    getDropCaretOffset,
    onInsertInlineTokens,
    onNotice,
    projectId,
    setAttachments,
    setIsDraggingOver,
    workspacePath,
  ]);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    onDragOver(event, setIsDraggingOver);
  }, [setIsDraggingOver]);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    onDragLeave(event, setIsDraggingOver);
  }, [setIsDraggingOver]);

  return { handleDragOver, handleDragLeave, handleDrop };
}
