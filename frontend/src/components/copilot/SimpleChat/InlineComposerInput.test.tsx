import React, { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { petriEvents } from '@/lib/events';
import type { AttachmentFile } from './attachments';
import { InlineComposerInput } from './InlineComposerInput';

afterEach(cleanup);

function Harness({
  initialValue,
  attachments = [],
  onRemoveAttachment = vi.fn(),
  onPreviewAttachment = vi.fn(),
  onValueChange,
}: {
  initialValue: string;
  attachments?: AttachmentFile[];
  onRemoveAttachment?: (id: string) => void;
  onPreviewAttachment?: (att: AttachmentFile) => void;
  onValueChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const taRef = useRef<HTMLTextAreaElement>(null!);
  return (
    <InlineComposerInput
      editorRef={taRef}
      value={value}
      placeholder="输入消息..."
      projectId="p_demo"
      attachments={attachments}
      onChange={(e) => {
        setValue(e.target.value);
        onValueChange?.(e.target.value);
      }}
      onKeyDown={vi.fn()}
      onPaste={vi.fn()}
      onRemoveAttachment={onRemoveAttachment}
      onPreviewAttachment={onPreviewAttachment}
    />
  );
}

describe('InlineComposerInput（UI-839 续）', () => {
  it('按句内原位渲染文件与图片短链芯片，文字前后顺序准确', () => {
    const att: AttachmentFile = {
      id: 'paste-1',
      name: 'shot.png',
      type: 'image/png',
      size: 512,
      previewUrl: 'data:image/png;base64,AAAA',
      dataUrl: 'data:image/png;base64,AAAA',
    };
    render(<Harness initialValue="帮我看看 【文件:docs/README.md】 和 【暂存图:paste-1】 的区别" attachments={[att]} />);
    const editor = screen.getByTestId('composer-input');
    const fileChip = screen.getByTestId('composer-inline-file');
    const imgChip = screen.getByTestId('composer-inline-image');

    expect(editor.contains(fileChip)).toBe(true);
    expect(editor.contains(imgChip)).toBe(true);
    expect(fileChip.textContent).toContain('README.md');
    expect(imgChip.textContent).toContain('shot.png');
    expect(editor.textContent).toMatch(/^帮我看看 .*README\.md.* 和 .*shot\.png.* 的区别$/);
  });

  it('点击内联文件芯片派发右侧打开事件；点击内联暂存图芯片打开预览', () => {
    const received: unknown[] = [];
    const listener = (event: Event) => received.push((event as CustomEvent).detail);
    window.addEventListener(petriEvents.projectOpenWorkspaceFile, listener);
    const onPreview = vi.fn();
    const att: AttachmentFile = {
      id: 'paste-2',
      name: 'demo.png',
      type: 'image/png',
      size: 256,
      previewUrl: 'data:image/png;base64,BBBB',
      dataUrl: 'data:image/png;base64,BBBB',
    };
    try {
      render(
        <Harness
          initialValue="看 【文件:README.md】 和 【暂存图:paste-2】"
          attachments={[att]}
          onPreviewAttachment={onPreview}
        />,
      );
      fireEvent.click(screen.getByTestId('composer-inline-file'));
      fireEvent.click(screen.getByTestId('composer-inline-image'));
      expect(received).toEqual([
        expect.objectContaining({ projectId: 'p_demo', relativePath: 'README.md', name: 'README.md' }),
      ]);
      expect(onPreview).toHaveBeenCalledWith(att);
    } finally {
      window.removeEventListener(petriEvents.projectOpenWorkspaceFile, listener);
    }
  });

  it('点击内联芯片移除按钮：删掉对应 token 并同步清理暂存附件', () => {
    const onRemoveAttachment = vi.fn();
    const onValueChange = vi.fn();
    const att: AttachmentFile = {
      id: 'paste-3',
      name: 'clip.png',
      type: 'image/png',
      size: 128,
      previewUrl: 'data:image/png;base64,CCCC',
      dataUrl: 'data:image/png;base64,CCCC',
    };
    render(
      <Harness
        initialValue="前 【暂存图:paste-3】 后"
        attachments={[att]}
        onRemoveAttachment={onRemoveAttachment}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('button', { name: '移除 clip.png' }));
    expect(onRemoveAttachment).toHaveBeenCalledWith('paste-3');
    expect(onValueChange).toHaveBeenCalledWith('前  后');
  });

  it('对外暴露 textarea ref 兼容属性（value / selectionStart / setSelectionRange）', () => {
    const taRef = React.createRef<HTMLTextAreaElement>();
    render(
      <InlineComposerInput
        editorRef={taRef}
        value="hello world"
        placeholder="输入消息..."
        projectId="p_demo"
        attachments={[]}
        onChange={vi.fn()}
        onKeyDown={vi.fn()}
        onPaste={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onPreviewAttachment={vi.fn()}
      />,
    );
    expect(taRef.current).toBeTruthy();
    expect(taRef.current?.value).toBe('hello world');
    expect(typeof taRef.current?.setSelectionRange).toBe('function');
  });
});
