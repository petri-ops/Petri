// ============================================================
// useComposerAttachments — composer 附件状态/拖放/粘贴/预览/上传簇。
//
// UPG-P0-04 SimpleChat 拆分：自 SimpleChat.tsx 原样平移附件 state、
// drop/paste/preview/remove 回调、外部图片订阅与发送前上传/清理逻辑。
// 行为守约：发送失败保留附件与提示；发送成功才撤销 preview URL 并清空。
// ============================================================
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  addExternalImage,
  closeImagePreview,
  onPaste,
  openImagePreview,
  removeAttachmentById,
  type AttachmentFile,
} from '../attachments';
import { uploadAttachment, type UploadedAttachmentRef } from '../attachmentUpload';
import { workspaceFileUrl } from '../attachmentInline';
import { useComposerDrop, type ComposerDropHandlers } from './useComposerDrop';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import { useAppRailOptional } from '@/components/desktop/AppRailContext';
import type { ComposerContextApi } from './useComposerContext';

export interface ComposerAttachmentsApi {
  attachments: AttachmentFile[];
  attachmentNotice: string | null;
  setAttachmentNotice: Dispatch<SetStateAction<string | null>>;
  isDraggingOver: boolean;
  previewImage: AttachmentFile | null;
  handleDragOver: ComposerDropHandlers['handleDragOver'];
  handleDragLeave: ComposerDropHandlers['handleDragLeave'];
  handleDrop: ComposerDropHandlers['handleDrop'];
  handlePaste: (event: ClipboardEvent) => void;
  removeAttachment: (id: string) => void;
  openPreview: (attachment: AttachmentFile) => void;
  closePreview: () => void;
  uploadForSend: () => Promise<{ ok: boolean; refs: UploadedAttachmentRef[] }>;
  restoreUploaded: (refs: UploadedAttachmentRef[]) => void;
  clearAfterSend: () => void;
}

export function useComposerAttachments({
  projectId,
  conversationId,
  ownsCopilotAsk,
  composerContext,
}: {
  projectId: string;
  conversationId: string | null;
  ownsCopilotAsk: boolean;
  composerContext: Pick<ComposerContextApi, 'addItem'>;
}): ComposerAttachmentsApi {
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  // BLOCK-91 — 附件发送失败/守卫提示（诚实可见，不再静默丢弃）。
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [previewImage, setPreviewImage] = useState<AttachmentFile | null>(null);

  // BLOCK-343 P3 — 外部图片进附件区（渲染回验快照等；仅 copilotAsk 拥有者订阅，多实例不重复收）。
  const attachmentsCountRef = useRef(0);
  useEffect(() => { attachmentsCountRef.current = attachments.length; }, [attachments]);
  useEffect(() => {
    if (!ownsCopilotAsk) return undefined;
    return subscribePetriEvent(petriEvents.composerAttachImage, (detail) => {
      addExternalImage(setAttachments, detail, attachmentsCountRef.current);
    });
  }, [ownsCopilotAsk, setAttachments]);

  const appRail = useAppRailOptional();
  const workspacePath = appRail?.currentProject?.id === projectId
    ? appRail.currentProject.workspacePath
    : appRail?.allProjects?.find((p) => p.id === projectId)?.workspacePath ?? null;

  // Drag/drop handlers（附件 + BLOCK-255 会话引用 + UI-839 工作区短链；逻辑在 hooks/useComposerDrop）
  const { handleDragOver, handleDragLeave, handleDrop } = useComposerDrop({
    conversationId,
    projectId,
    workspacePath,
    addItem: composerContext.addItem,
    setAttachments,
    setIsDraggingOver,
    existingCount: attachments.length,
    onNotice: setAttachmentNotice,
  });

  const handlePaste = useCallback((e: ClipboardEvent) => {
    const notice = onPaste(e, setAttachments);
    if (notice) setAttachmentNotice(notice);
  }, []);

  const removeAttachment = useCallback((id: string) => {
    removeAttachmentById(id, setAttachments);
  }, []);

  const openPreview = useCallback((attachment: AttachmentFile) => {
    openImagePreview(attachment, setPreviewImage);
  }, []);

  const closePreview = useCallback(() => {
    closeImagePreview(setPreviewImage);
  }, []);

  // BLOCK-91 — 发送前上传到工作区 .chat-attachments/；无项目（欢迎页）诚实报错。
  // 已带 uploadedRef 的附件（如排队撤回编辑）直接复用，免重复上传。
  const uploadForSend = useCallback(async (): Promise<{ ok: boolean; refs: UploadedAttachmentRef[] }> => {
    const refs: UploadedAttachmentRef[] = [];
    if (attachments.length > 0) {
      const needsUpload = attachments.some((att) => !att.uploadedRef);
      if (needsUpload && !projectId) {
        setAttachmentNotice('附件需在项目工作区中使用；请先选择项目再发送附件');
        return { ok: false, refs };
      }
      try {
        for (const att of attachments) {
          refs.push(att.uploadedRef ? att.uploadedRef : await uploadAttachment(projectId, att));
        }
      } catch (error) {
        setAttachmentNotice((error as Error).message || '附件上传失败');
        return { ok: false, refs };
      }
    }
    return { ok: true, refs };
  }, [attachments, projectId]);

  const restoreUploaded = useCallback((refs: UploadedAttachmentRef[]) => {
    if (!refs || refs.length === 0) return;
    setAttachments((prev) => {
      const existingPaths = new Set(prev.map((att) => att.uploadedRef?.path).filter(Boolean));
      const restored: AttachmentFile[] = refs
        .filter((ref) => ref && ref.path && !existingPaths.has(ref.path))
        .map((ref, index) => ({
          id: `att-restored-${Date.now()}-${index}`,
          name: ref.name,
          type: ref.type,
          size: ref.size,
          previewUrl: ref.type.startsWith('image/') && projectId
            ? workspaceFileUrl(projectId, ref.path)
            : undefined,
          uploadedRef: ref,
        }));
      return restored.length > 0 ? [...prev, ...restored] : prev;
    });
  }, [projectId]);

  const clearAfterSend = useCallback(() => {
    if (attachments.length > 0) {
      for (const att of attachments) {
        if (att.previewUrl && !att.dataUrl && !att.uploadedRef) URL.revokeObjectURL(att.previewUrl);
      }
      setAttachments([]);
      setAttachmentNotice(null);
    }
  }, [attachments]);

  return {
    attachments,
    attachmentNotice,
    setAttachmentNotice,
    isDraggingOver,
    previewImage,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handlePaste,
    removeAttachment,
    openPreview,
    closePreview,
    uploadForSend,
    restoreUploaded,
    clearAfterSend,
  };
}
