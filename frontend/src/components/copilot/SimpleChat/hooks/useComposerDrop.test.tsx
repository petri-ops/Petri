// BLOCK-255 C17 — composer drop：会话分支、当前会话拒自引用、文件分支回落。
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ComposerContextItem } from '../contextItems';
import { CONVERSATION_DRAG_MIME, loadConversationDragItem } from '../conversationDrag';
import { WORKSPACE_TREE_DRAG_MIME } from '../workspaceDrop';
import { useComposerDrop } from './useComposerDrop';

vi.mock('../conversationDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../conversationDrag')>();
  return { ...actual, loadConversationDragItem: vi.fn() };
});

const mockedLoad = vi.mocked(loadConversationDragItem);

const item: ComposerContextItem = {
  id: 'ctx-conversation-conv_1',
  kind: 'conversation',
  group: 'reference',
  label: '上轮会话',
  source: '会话',
  lines: ['【引用会话 上轮会话】', '> conversationId：conv_1'],
  dedupeKey: 'conversation|conv_1',
  payload: { id: 'conv_1' },
};

function payloadDataTransfer(id = 'conv_1'): DataTransfer {
  const data = new Map<string, string>([
    [CONVERSATION_DRAG_MIME, JSON.stringify({ id, title: '上轮会话', messageCount: 3, updatedAt: null })],
  ]);
  return {
    types: [...data.keys()],
    getData: (type: string) => data.get(type) ?? '',
    setData: (type: string, value: string) => { data.set(type, value); },
    effectAllowed: 'copy',
    files: [],
  } as unknown as DataTransfer;
}

function dropEvent(dataTransfer: DataTransfer): {
  event: React.DragEvent;
  preventDefault: ReturnType<typeof vi.fn>;
  stopPropagation: ReturnType<typeof vi.fn>;
} {
  const preventDefault = vi.fn();
  const stopPropagation = vi.fn();
  return {
    event: { dataTransfer, preventDefault, stopPropagation } as unknown as React.DragEvent,
    preventDefault,
    stopPropagation,
  };
}

function options(over: Partial<Parameters<typeof useComposerDrop>[0]> = {}) {
  return {
    conversationId: 'conv_current',
    addItem: vi.fn(),
    setAttachments: vi.fn(),
    setIsDraggingOver: vi.fn(),
    existingCount: 0,
    onNotice: vi.fn(),
    ...over,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useComposerDrop', () => {
  it('会话拖入：拉摘要并 addItem；成功后清提示', async () => {
    mockedLoad.mockResolvedValue({ item, digestUnavailable: false });
    const opts = options();
    const { result } = renderHook(() => useComposerDrop(opts));
    const { event, preventDefault, stopPropagation } = dropEvent(payloadDataTransfer());
    act(() => result.current.handleDrop(event));
    await vi.waitFor(() => expect(opts.addItem).toHaveBeenCalledWith(item));
    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();
    expect(opts.setIsDraggingOver).toHaveBeenCalledWith(false);
    expect(opts.onNotice).toHaveBeenCalledWith(null);
  });

  it('当前会话拒自引用：不请求摘要、不进 composer', () => {
    const opts = options({ conversationId: 'conv_1' });
    const { result } = renderHook(() => useComposerDrop(opts));
    act(() => result.current.handleDrop(dropEvent(payloadDataTransfer('conv_1')).event));
    expect(mockedLoad).not.toHaveBeenCalled();
    expect(opts.addItem).not.toHaveBeenCalled();
    expect(opts.onNotice).toHaveBeenCalledWith('当前会话无需引用自己');
  });

  it('摘要装载失败：给可见提示，不静默', async () => {
    mockedLoad.mockResolvedValue({ item: null, digestUnavailable: true });
    const opts = options();
    const { result } = renderHook(() => useComposerDrop(opts));
    act(() => result.current.handleDrop(dropEvent(payloadDataTransfer()).event));
    await vi.waitFor(() => expect(opts.onNotice).toHaveBeenCalledWith('未能引用会话：可改用 @ 选择会话'));
  });

  it('无会话 MIME 时回落文件附件分支', () => {
    const opts = options();
    const { result } = renderHook(() => useComposerDrop(opts));
    const dataTransfer = {
      types: ['Files'],
      getData: () => '',
      files: [new File(['hello'], 'note.txt', { type: 'text/plain' })],
      items: [],
    } as unknown as DataTransfer;
    act(() => result.current.handleDrop(dropEvent(dataTransfer).event));
    expect(mockedLoad).not.toHaveBeenCalled();
    expect(opts.setAttachments).toHaveBeenCalledTimes(1);
  });

  it('handleDragOver 接受会话 MIME（composer 拖拽态可见）', () => {
    const opts = options();
    const { result } = renderHook(() => useComposerDrop(opts));
    const event = {
      dataTransfer: { types: [CONVERSATION_DRAG_MIME] },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.DragEvent;
    act(() => result.current.handleDragOver(event));
    expect(opts.setIsDraggingOver).toHaveBeenCalledWith(true);
  });

  it('UI-839 — 文件树 MIME 拖入转短链引用，不上传附件', () => {
    const opts = options({ projectId: 'p1', workspacePath: '/ws/demo' });
    const { result } = renderHook(() => useComposerDrop(opts));
    const data = new Map<string, string>([
      [WORKSPACE_TREE_DRAG_MIME, JSON.stringify({ path: 'docs/README.md', name: 'README.md', type: 'file' })],
    ]);
    const dt = {
      types: [...data.keys()],
      getData: (type: string) => data.get(type) ?? '',
      files: [],
    } as unknown as DataTransfer;
    act(() => result.current.handleDrop(dropEvent(dt).event));
    expect(opts.setAttachments).not.toHaveBeenCalled();
    expect(opts.addItem).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'file',
      label: 'README.md',
      source: 'docs',
      lines: ['【引用文件】', '> path：docs/README.md'],
    }));
  });

  it('UI-839 — OS 拖入工作区内文件与图片转短链/缩略图，外部文件继续走附件分支', () => {
    const wsDoc = new File(['doc'], 'README.md', { type: 'text/markdown' });
    const wsImg = new File(['img'], 'shot.png', { type: 'image/png' });
    const extFile = new File(['ext'], 'outside.txt', { type: 'text/plain' });
    const pathMap = new Map<File, string>([
      [wsDoc, '/ws/demo/README.md'],
      [wsImg, '/ws/demo/assets/shot.png'],
      [extFile, '/tmp/outside.txt'],
    ]);
    const prevPetri = (window as unknown as Record<string, unknown>).petri;
    Object.defineProperty(window, 'petri', {
      configurable: true,
      value: { files: { pathForFile: (file: File) => pathMap.get(file) ?? '' } },
    });
    try {
      const opts = options({ projectId: 'p1', workspacePath: '/ws/demo' });
      const { result } = renderHook(() => useComposerDrop(opts));
      const dt = {
        types: ['Files'],
        getData: () => '',
        files: [wsDoc, wsImg, extFile],
        items: [],
      } as unknown as DataTransfer;
      act(() => result.current.handleDrop(dropEvent(dt).event));
      expect(opts.addItem).toHaveBeenCalledTimes(2);
      expect(opts.addItem).toHaveBeenNthCalledWith(1, expect.objectContaining({
        kind: 'file',
        label: 'README.md',
      }));
      expect(opts.addItem).toHaveBeenNthCalledWith(2, expect.objectContaining({
        kind: 'image',
        label: 'shot.png',
      }));
      expect(opts.setAttachments).toHaveBeenCalledTimes(1);
      const updater = (opts.setAttachments as ReturnType<typeof vi.fn>).mock.calls[0][0] as (prev: unknown[]) => Array<{ name: string }>;
      expect(updater([]).map((a) => a.name)).toEqual(['outside.txt']);
    } finally {
      Object.defineProperty(window, 'petri', { configurable: true, value: prevPetri });
    }
  });

  it('UI-839 续 — 存在 onInsertInlineTokens 时：树拖拽与 OS 工作区/外部文件均插入光标内联 token', () => {
    const onInsertInlineTokens = vi.fn();
    const getDropCaretOffset = vi.fn(() => 4);

    // 1) 文件树 MIME 拖入
    const treeOpts = options({
      projectId: 'p1',
      workspacePath: '/ws/demo',
      onInsertInlineTokens,
      getDropCaretOffset,
    });
    const { result: treeRes, unmount } = renderHook(() => useComposerDrop(treeOpts));
    const treeData = new Map<string, string>([
      ['application/x-petri-tree-item', JSON.stringify({ path: 'docs/README.md', name: 'README.md', type: 'file' })],
    ]);
    act(() => treeRes.current.handleDrop(dropEvent({
      types: [...treeData.keys()],
      getData: (type: string) => treeData.get(type) ?? '',
      files: [],
    } as unknown as DataTransfer).event));
    expect(treeOpts.addItem).not.toHaveBeenCalled();
    expect(onInsertInlineTokens).toHaveBeenCalledWith(['【文件:docs/README.md】'], 4);
    unmount();

    // 2) OS 拖入工作区图片 + 外部文件
    onInsertInlineTokens.mockClear();
    const wsImg = new File(['img'], 'shot.png', { type: 'image/png' });
    const extFile = new File(['ext'], 'outside.txt', { type: 'text/plain' });
    const pathMap = new Map<File, string>([
      [wsImg, '/ws/demo/assets/shot.png'],
      [extFile, '/tmp/outside.txt'],
    ]);
    const prevPetri = (window as unknown as Record<string, unknown>).petri;
    Object.defineProperty(window, 'petri', {
      configurable: true,
      value: { files: { pathForFile: (file: File) => pathMap.get(file) ?? '' } },
    });
    try {
      const osOpts = options({
        projectId: 'p1',
        workspacePath: '/ws/demo',
        onInsertInlineTokens,
        getDropCaretOffset,
      });
      const { result: osRes } = renderHook(() => useComposerDrop(osOpts));
      act(() => osRes.current.handleDrop(dropEvent({
        types: ['Files'],
        getData: () => '',
        files: [wsImg, extFile],
        items: [],
      } as unknown as DataTransfer).event));
      expect(osOpts.addItem).not.toHaveBeenCalled();
      expect(onInsertInlineTokens).toHaveBeenNthCalledWith(1, ['【图片:assets/shot.png】'], 4);
      expect(onInsertInlineTokens).toHaveBeenNthCalledWith(
        2,
        [expect.stringMatching(/^【暂存文件:att-/)],
        4,
      );
      expect(osOpts.setAttachments).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'petri', { configurable: true, value: prevPetri });
    }
  });
});
