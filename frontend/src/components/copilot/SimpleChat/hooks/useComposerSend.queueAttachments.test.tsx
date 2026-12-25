import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useComposerSend } from './useComposerSend';
import { INITIAL_NAV_STATE } from '../../chatHistoryNav';
import type { UploadedAttachmentRef } from '../attachmentUpload';
import type { QueuedPrompt } from './useChatStream';

const { saveDraftMock, clearDraftMock } = vi.hoisted(() => ({
  saveDraftMock: vi.fn(),
  clearDraftMock: vi.fn(),
}));

vi.mock('../../conversationDraft', () => ({
  saveConversationDraft: saveDraftMock,
  clearConversationDraft: clearDraftMock,
}));

const sampleAtt: UploadedAttachmentRef = {
  name: 'shot.png',
  path: '.chat-attachments/1-shot.png',
  size: 4096,
  type: 'image/png',
};

function makeTa(value = '') {
  const el = document.createElement('textarea');
  el.value = value;
  el.focus = vi.fn();
  el.setSelectionRange = vi.fn();
  return { current: el };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useComposerSend queue attachments and withdraw', () => {
  it('运行中提交带图片消息时上传附件入队并清空输入框附件', async () => {
    const uploadForSend = vi.fn().mockResolvedValue({ ok: true, refs: [sampleAtt] });
    const clearAfterSend = vi.fn();
    const restoreUploaded = vi.fn();
    const setQueuedPrompts = vi.fn();
    const setInput = vi.fn();
    const taRef = makeTa('解读内容');

    const { result } = renderHook(() => useComposerSend({
      projectId: 'p_test',
      conversationId: 'conv_1',
      attachments: {
        attachments: [],
        attachmentNotice: null,
        setAttachmentNotice: vi.fn(),
        isDraggingOver: false,
        previewImage: null,
        handleDragOver: vi.fn(),
        handleDragLeave: vi.fn(),
        handleDrop: vi.fn(),
        handlePaste: vi.fn(),
        removeAttachment: vi.fn(),
        openPreview: vi.fn(),
        closePreview: vi.fn(),
        uploadForSend,
        restoreUploaded,
        clearAfterSend,
      },
      composerContext: {
        items: [],
        selections: [],
        images: [],
        others: [],
        imageCount: 0,
        composeForSend: (text) => text,
        composeSelectionsOnly: (text) => text,
        hasImageItems: () => false,
        addItem: vi.fn(),
        notice: null,
        removeItem: vi.fn(),
        clearSelections: vi.fn(),
        clearAll: vi.fn(),
      },
      send: vi.fn().mockResolvedValue(true),
      streaming: true,
      steerText: vi.fn().mockResolvedValue({ ok: true }),
      queuedPrompts: [],
      setQueuedPrompts,
      setInput,
      taRef,
      historyNavRef: { current: INITIAL_NAV_STATE },
      atBottomRef: { current: true },
      setShowJumpToBottom: vi.fn(),
      setSteerNotice: vi.fn(),
      withdrawQueued: vi.fn(),
      sendNowQueued: vi.fn(),
      moveQueued: vi.fn(),
      steerQueuedPrompt: vi.fn(),
    }));

    await act(async () => {
      await result.current.submitComposer('解读内容');
    });

    expect(uploadForSend).toHaveBeenCalledTimes(1);
    expect(clearAfterSend).toHaveBeenCalledTimes(1);
    expect(setInput).toHaveBeenCalledWith('');
    expect(clearDraftMock).toHaveBeenCalledWith('p_test', 'conv_1');
    const nextQueue = setQueuedPrompts.mock.calls[0][0] as QueuedPrompt[];
    expect(nextQueue).toHaveLength(1);
    expect(nextQueue[0].text).toBe('解读内容');
    expect(nextQueue[0].attachments).toEqual([sampleAtt]);
  });

  it('撤回编辑时合并已有草稿、写回草稿持久化并恢复附件引用', () => {
    const restoreUploaded = vi.fn();
    const setInput = vi.fn();
    const taRef = makeTa('现有草稿');
    const withdrawQueued = vi.fn().mockReturnValue({
      ok: true,
      text: '解读内容',
      attachments: [sampleAtt],
    });

    const { result } = renderHook(() => useComposerSend({
      projectId: 'p_test',
      conversationId: 'conv_1',
      attachments: {
        attachments: [],
        attachmentNotice: null,
        setAttachmentNotice: vi.fn(),
        isDraggingOver: false,
        previewImage: null,
        handleDragOver: vi.fn(),
        handleDragLeave: vi.fn(),
        handleDrop: vi.fn(),
        handlePaste: vi.fn(),
        removeAttachment: vi.fn(),
        openPreview: vi.fn(),
        closePreview: vi.fn(),
        uploadForSend: vi.fn(),
        restoreUploaded,
        clearAfterSend: vi.fn(),
      },
      composerContext: {
        items: [],
        selections: [],
        images: [],
        others: [],
        imageCount: 0,
        composeForSend: (text) => text,
        composeSelectionsOnly: (text) => text,
        hasImageItems: () => false,
        addItem: vi.fn(),
        notice: null,
        removeItem: vi.fn(),
        clearSelections: vi.fn(),
        clearAll: vi.fn(),
      },
      send: vi.fn().mockResolvedValue(true),
      streaming: true,
      steerText: vi.fn().mockResolvedValue({ ok: true }),
      queuedPrompts: [],
      setQueuedPrompts: vi.fn(),
      setInput,
      taRef,
      historyNavRef: { current: INITIAL_NAV_STATE },
      atBottomRef: { current: true },
      setShowJumpToBottom: vi.fn(),
      setSteerNotice: vi.fn(),
      withdrawQueued,
      sendNowQueued: vi.fn(),
      moveQueued: vi.fn(),
      steerQueuedPrompt: vi.fn(),
    }));

    act(() => {
      result.current.handleWithdrawQueued('q1');
    });

    expect(setInput).toHaveBeenCalledWith('现有草稿\n解读内容');
    expect(saveDraftMock).toHaveBeenCalledWith('p_test', 'conv_1', '现有草稿\n解读内容');
    expect(restoreUploaded).toHaveBeenCalledWith([sampleAtt]);
  });
});
