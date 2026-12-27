// ============================================================
// InlineComposerInput.tsx — UI-839 续：支持光标内联短链与缩略图芯片的输入区
//
// 核心机制：
//   - 对外兼容 textarea ref 契约（value / selectionStart / selectionEnd /
//     setSelectionRange / focus / style.height / scrollHeight / offsetParent），
//     确保 SimpleChat.tsx 及所有既有 hook 零改动复用；
//   - 内部以 contentEditable 承载纯文本与不可拆分 `contenteditable="false"`
//     短链芯片（文件/目录/图片/暂存图/暂存文件），随光标和文字增删自然流动；
//   - 严守 IME 组合输入保护（composition 期间绝不重绘 DOM 或回车提交）。
// ============================================================
import {
  useCallback,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MutableRefObject,
  type MouseEvent,
  type ReactElement,
  type RefObject,
} from 'react';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import { workspaceFileUrl } from './attachmentInline';
import type { AttachmentFile } from './attachments';
import {
  extractPendingAttachmentIds,
  insertInlineTokensAtCaret,
  parseInlineSegments,
  tokenShortName,
  type InlineToken,
} from './inlineTokens';
import { shouldOpenWithSystemApp } from './types';
import styles from './ComposerLinkChips.module.css';

export interface InlineComposerInputProps {
  editorRef: RefObject<HTMLTextAreaElement>;
  value: string;
  placeholder: string;
  projectId: string;
  attachments: AttachmentFile[];
  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent) => void;
  onRemoveAttachment: (id: string) => void;
  onPreviewAttachment: (att: AttachmentFile) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(kind: 'file' | 'folder' | 'image'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  if (kind === 'folder') {
    path.setAttribute('d', 'M2 4.5a1 1 0 0 1 1-1h3l1.4 1.5H13a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z');
  } else if (kind === 'image') {
    path.setAttribute('d', 'M2.5 3.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm1 7 2.8-2.8 2.2 2.2 1.8-1.8 2.2 2.4');
  } else {
    path.setAttribute('d', 'M4 2.5h5l3 3v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1zm5 0v3h3');
  }
  svg.appendChild(path);
  return svg;
}

function serializeNode(node: Node, acc: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    acc.push(node.nodeValue || '');
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  if (el.dataset.inlineSentinel === 'true') return;
  const token = el.dataset.inlineToken;
  if (token) {
    acc.push(token);
    return;
  }
  if (el.tagName === 'BR') {
    acc.push('\n');
    return;
  }
  if ((el.tagName === 'DIV' || el.tagName === 'P') && acc.length > 0 && !acc[acc.length - 1].endsWith('\n')) {
    acc.push('\n');
  }
  el.childNodes.forEach((child) => serializeNode(child, acc));
}

function serializeDom(root: HTMLElement): string {
  const parts: string[] = [];
  root.childNodes.forEach((child) => serializeNode(child, parts));
  return parts.join('');
}

function lengthOfNode(node: Node): number {
  const parts: string[] = [];
  serializeNode(node, parts);
  return parts.join('').length;
}

function offsetFromDomPosition(root: HTMLElement, targetNode: Node, targetOffset: number): number {
  let total = 0;
  let found = false;

  const walk = (node: Node): void => {
    if (found) return;
    if (node === targetNode) {
      if (node.nodeType === Node.TEXT_NODE) {
        total += Math.min(targetOffset, (node.nodeValue || '').length);
      } else {
        const limit = Math.min(targetOffset, node.childNodes.length);
        for (let i = 0; i < limit; i += 1) {
          total += lengthOfNode(node.childNodes[i]);
        }
      }
      found = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      total += (node.nodeValue || '').length;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.dataset.inlineSentinel === 'true') return;
    if (el.dataset.inlineToken) {
      total += el.dataset.inlineToken.length;
      return;
    }
    if (el.tagName === 'BR') {
      total += 1;
      return;
    }
    for (let i = 0; i < el.childNodes.length; i += 1) {
      walk(el.childNodes[i]);
      if (found) return;
    }
  };

  walk(root);
  return total;
}

function getSerializedCaret(root: HTMLElement): number {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return serializeDom(root).length;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return serializeDom(root).length;
  return offsetFromDomPosition(root, range.startContainer, range.startOffset);
}

function getDropSerializedOffset(root: HTMLElement, clientX: number, clientY: number): number | null {
  if (typeof document === 'undefined') return null;
  const docWithCaret = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (typeof docWithCaret.caretRangeFromPoint !== 'function') return null;
  const range = docWithCaret.caretRangeFromPoint(clientX, clientY);
  if (!range || !root.contains(range.startContainer)) return null;
  return offsetFromDomPosition(root, range.startContainer, range.startOffset);
}

function setSerializedCaret(root: HTMLElement, targetOffset: number): void {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel) return;
  const range = document.createRange();
  const safeTarget = Math.max(0, targetOffset);
  let acc = 0;
  let placed = false;

  const children = Array.from(root.childNodes);
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.nodeType === Node.TEXT_NODE) {
      const len = (child.nodeValue || '').length;
      if (safeTarget <= acc + len) {
        range.setStart(child, Math.max(0, safeTarget - acc));
        range.collapse(true);
        placed = true;
        break;
      }
      acc += len;
      continue;
    }
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      if (el.dataset.inlineSentinel === 'true') {
        range.setStart(root, i);
        range.collapse(true);
        placed = true;
        break;
      }
      const token = el.dataset.inlineToken;
      if (token) {
        if (safeTarget <= acc) {
          range.setStart(root, i);
          range.collapse(true);
          placed = true;
          break;
        }
        acc += token.length;
        if (safeTarget <= acc) {
          range.setStart(root, i + 1);
          range.collapse(true);
          placed = true;
          break;
        }
        continue;
      }
      if (el.tagName === 'BR') {
        if (safeTarget <= acc) {
          range.setStart(root, i);
          range.collapse(true);
          placed = true;
          break;
        }
        acc += 1;
        if (safeTarget === acc) {
          range.setStart(root, i + 1);
          range.collapse(true);
          placed = true;
          break;
        }
      }
    }
  }

  if (!placed) {
    const last = root.lastChild;
    const endOffset = last instanceof HTMLElement && last.dataset.inlineSentinel === 'true'
      ? Math.max(0, root.childNodes.length - 1)
      : root.childNodes.length;
    range.setStart(root, endOffset);
    range.collapse(true);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function buildChipElement(
  token: InlineToken,
  projectId: string,
  attById: ReadonlyMap<string, AttachmentFile>,
): HTMLSpanElement {
  const chip = document.createElement('span');
  chip.contentEditable = 'false';
  chip.dataset.inlineToken = token.raw;
  chip.dataset.inlineKind = token.kind;
  chip.dataset.inlineValue = token.value;
  chip.className = styles.inlineChip;
  chip.setAttribute('role', 'group');

  let labelText = tokenShortName(token.kind, token.value);
  let isImageChip = false;
  let thumbSrc = '';

  if (token.kind === 'pending-image') {
    const att = attById.get(token.value);
    labelText = att?.name || '图片';
    thumbSrc = att?.previewUrl || att?.dataUrl || '';
    isImageChip = true;
    chip.dataset.testid = 'composer-inline-image';
    chip.title = `预览 ${labelText}`;
  } else if (token.kind === 'pending-file') {
    const att = attById.get(token.value);
    labelText = att?.name || '文件';
    chip.dataset.testid = 'composer-inline-file';
    chip.title = att?.uploadedRef?.path || labelText;
  } else if (token.kind === 'image') {
    thumbSrc = projectId ? workspaceFileUrl(projectId, token.value) : '';
    isImageChip = true;
    chip.dataset.testid = 'composer-inline-image';
    chip.title = `打开 ${token.value}`;
  } else if (token.kind === 'folder') {
    chip.dataset.testid = 'composer-inline-folder';
    chip.title = token.value;
  } else {
    chip.dataset.testid = 'composer-inline-file';
    chip.title = `打开 ${token.value}`;
  }

  if (isImageChip) {
    chip.classList.add(styles.inlineChipImage);
    if (thumbSrc) {
      const img = document.createElement('img');
      img.src = thumbSrc;
      img.alt = labelText;
      img.className = styles.inlineThumb;
      img.draggable = false;
      chip.appendChild(img);
    } else {
      const iconWrap = document.createElement('span');
      iconWrap.className = styles.inlineIcon;
      iconWrap.appendChild(createSvgIcon('image'));
      chip.appendChild(iconWrap);
    }
  } else {
    const iconWrap = document.createElement('span');
    iconWrap.className = styles.inlineIcon;
    iconWrap.appendChild(createSvgIcon(token.kind === 'folder' ? 'folder' : 'file'));
    chip.appendChild(iconWrap);
  }

  const label = document.createElement('span');
  label.className = styles.inlineChipLabel;
  label.textContent = labelText;
  chip.appendChild(label);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = styles.inlineChipRemove;
  remove.dataset.inlineRemove = 'true';
  remove.setAttribute('aria-label', `移除 ${labelText}`);
  remove.title = `移除 ${labelText}`;
  remove.textContent = '×';
  chip.appendChild(remove);

  return chip;
}

function renderDomFromValue(
  root: HTMLElement,
  value: string,
  projectId: string,
  attachments: AttachmentFile[],
): void {
  const attById = new Map<string, AttachmentFile>();
  for (const att of attachments) attById.set(att.id, att);

  const frag = document.createDocumentFragment();
  const segments = parseInlineSegments(value);
  for (const seg of segments) {
    if (seg.type === 'token') {
      frag.appendChild(buildChipElement(seg.token, projectId, attById));
      continue;
    }
    const lines = seg.text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) frag.appendChild(document.createElement('br'));
      if (lines[i]) frag.appendChild(document.createTextNode(lines[i]));
    }
  }
  if (value.endsWith('\n')) {
    const sentinel = document.createElement('br');
    sentinel.dataset.inlineSentinel = 'true';
    frag.appendChild(sentinel);
  }
  root.replaceChildren(frag);
}

function attachmentKeyOf(attachments: AttachmentFile[]): string {
  return attachments
    .map((a) => `${a.id}:${a.name}:${a.dataUrl ? `d${a.dataUrl.length}` : (a.previewUrl || '')}:${a.uploadedRef?.path || ''}`)
    .join('|');
}

export function InlineComposerInput({
  editorRef,
  value,
  placeholder,
  projectId,
  attachments,
  onChange,
  onKeyDown,
  onPaste,
  onRemoveAttachment,
  onPreviewAttachment,
}: InlineComposerInputProps): ReactElement {
  const divRef = useRef<HTMLDivElement | null>(null);
  const latestValueRef = useRef(value);
  const lastSerializedRef = useRef<string | null>(null);
  const lastAttachmentKeyRef = useRef<string | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const isComposingRef = useRef(false);
  const attachmentsRef = useRef(attachments);

  useLayoutEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useLayoutEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  const emitSerializedChange = useCallback((nextValue: string, nextCaret?: number) => {
    const el = divRef.current;
    if (!el) return;
    const prevValue = latestValueRef.current;
    if (prevValue !== nextValue) {
      const prevPending = extractPendingAttachmentIds(prevValue);
      const nextPending = extractPendingAttachmentIds(nextValue);
      for (const id of prevPending) {
        if (!nextPending.has(id)) onRemoveAttachment(id);
      }
    }
    latestValueRef.current = nextValue;
    lastSerializedRef.current = nextValue;
    if (typeof nextCaret === 'number') {
      pendingCaretRef.current = nextCaret;
    }
    onChange({
      target: el,
      currentTarget: el,
    } as unknown as ChangeEvent<HTMLTextAreaElement>);
  }, [onChange, onRemoveAttachment]);

  // 挂载 textarea 兼容适配器到宿主 taRef（零改动 SimpleChat.tsx 及所有既有 hook）。
  useLayoutEffect(() => {
    const el = divRef.current;
    if (!el) return undefined;
    Object.defineProperties(el, {
      value: {
        get: () => latestValueRef.current,
        configurable: true,
      },
      selectionStart: {
        get: () => getSerializedCaret(el),
        configurable: true,
      },
      selectionEnd: {
        get: () => getSerializedCaret(el),
        configurable: true,
      },
      setSelectionRange: {
        value: (start: number) => {
          pendingCaretRef.current = start;
          setSerializedCaret(el, start);
        },
        configurable: true,
      },
      __getDropOffset: {
        value: (ev: DragEvent) => getDropSerializedOffset(el, ev.clientX, ev.clientY),
        configurable: true,
      },
    });
    const mutableRef = editorRef as MutableRefObject<HTMLTextAreaElement | null>;
    mutableRef.current = el as unknown as HTMLTextAreaElement;
    return () => {
      if (mutableRef.current === (el as unknown as HTMLTextAreaElement)) {
        mutableRef.current = null;
      }
    };
  }, [editorRef]);

  const attKey = attachmentKeyOf(attachments);
  useLayoutEffect(() => {
    const el = divRef.current;
    if (!el || isComposingRef.current) return;
    if (value === lastSerializedRef.current && attKey === lastAttachmentKeyRef.current) {
      if (pendingCaretRef.current !== null) {
        const nextPos = pendingCaretRef.current;
        pendingCaretRef.current = null;
        if (document.activeElement === el) {
          setSerializedCaret(el, nextPos);
        }
      }
      return;
    }
    const hadFocus = document.activeElement === el;
    const savedCaret = pendingCaretRef.current ?? (hadFocus ? getSerializedCaret(el) : null);
    pendingCaretRef.current = null;
    renderDomFromValue(el, value, projectId, attachments);
    lastSerializedRef.current = value;
    lastAttachmentKeyRef.current = attKey;
    if (savedCaret !== null && (hadFocus || document.activeElement === el)) {
      setSerializedCaret(el, savedCaret);
    }
  }, [attKey, attachments, projectId, value]);

  const handleInput = useCallback(() => {
    if (isComposingRef.current) return;
    const el = divRef.current;
    if (!el) return;
    const serialized = serializeDom(el);
    emitSerializedChange(serialized);
  }, [emitSerializedChange]);

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || isComposingRef.current) return;
    const el = divRef.current;
    if (!el) return;
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      const caret = getSerializedCaret(el);
      const inserted = insertInlineTokensAtCaret(latestValueRef.current, caret, ['\n']);
      // Shift+Enter 只插入换行字符（不加多余空格）
      const nextText = `${latestValueRef.current.slice(0, caret)}\n${latestValueRef.current.slice(caret)}`;
      const nextPos = caret + 1;
      void inserted;
      renderDomFromValue(el, nextText, projectId, attachmentsRef.current);
      setSerializedCaret(el, nextPos);
      emitSerializedChange(nextText, nextPos);
      return;
    }
    onKeyDown(event as unknown as KeyboardEvent<HTMLTextAreaElement>);
  }, [emitSerializedChange, onKeyDown, projectId]);

  const handlePaste = useCallback((event: ClipboardEvent<HTMLDivElement>) => {
    const items = event.clipboardData?.items;
    const hasImage = items ? Array.from(items).some((item) => item.type.startsWith('image/')) : false;
    if (hasImage) {
      event.stopPropagation();
      onPaste(event);
      return;
    }
    const plain = event.clipboardData?.getData('text/plain');
    if (typeof plain !== 'string') return;
    event.preventDefault();
    event.stopPropagation();
    const el = divRef.current;
    if (!el) return;
    const caret = getSerializedCaret(el);
    const nextText = `${latestValueRef.current.slice(0, caret)}${plain}${latestValueRef.current.slice(caret)}`;
    const nextPos = caret + plain.length;
    renderDomFromValue(el, nextText, projectId, attachmentsRef.current);
    setSerializedCaret(el, nextPos);
    emitSerializedChange(nextText, nextPos);
  }, [emitSerializedChange, onPaste, projectId]);

  const handleMouseDown = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const removeEl = target?.closest<HTMLElement>('[data-inline-remove="true"]');
    if (!removeEl) return;
    event.preventDefault();
    event.stopPropagation();
    const chip = removeEl.closest<HTMLElement>('[data-inline-token]');
    const el = divRef.current;
    if (!chip || !el) return;
    const chipOffset = offsetFromDomPosition(el, el, Array.from(el.childNodes).indexOf(chip));
    chip.remove();
    const nextText = serializeDom(el);
    setSerializedCaret(el, chipOffset);
    emitSerializedChange(nextText, chipOffset);
  }, [emitSerializedChange]);

  const handleClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-inline-remove="true"]')) return;
    const chip = target?.closest<HTMLElement>('[data-inline-token]');
    if (!chip) return;
    const kind = chip.dataset.inlineKind;
    const tokenValue = chip.dataset.inlineValue || '';
    if (!kind || !tokenValue) return;

    const openFile = (relPath: string, name: string) => {
      if (!projectId || !relPath) return;
      dispatchPetriEvent(petriEvents.projectOpenWorkspaceFile, {
        projectId,
        relativePath: relPath,
        name,
        openWithSystemApp: shouldOpenWithSystemApp(name || relPath),
        line: 1,
        column: 0,
      });
    };

    if (kind === 'file') {
      openFile(tokenValue, tokenShortName('file', tokenValue));
      return;
    }
    if (kind === 'image') {
      const name = tokenShortName('image', tokenValue);
      if (projectId && !tokenValue.startsWith('.chat-attachments/')) {
        openFile(tokenValue, name);
      } else if (projectId) {
        onPreviewAttachment({
          id: `inline:${tokenValue}`,
          name,
          type: `image/${(name.split('.').pop()?.toLowerCase() || 'png').replace(/^jpg$/, 'jpeg')}`,
          size: 0,
          previewUrl: workspaceFileUrl(projectId, tokenValue),
        });
      }
      return;
    }
    if (kind === 'pending-image') {
      const att = attachmentsRef.current.find((a) => a.id === tokenValue);
      if (att) onPreviewAttachment(att);
      return;
    }
    if (kind === 'pending-file') {
      const att = attachmentsRef.current.find((a) => a.id === tokenValue);
      if (att?.uploadedRef?.path) openFile(att.uploadedRef.path, att.name);
    }
  }, [onPreviewAttachment, projectId]);

  return (
    <div className={styles.inlineEditorWrap}>
      <div
        ref={divRef}
        className={`sc-input ${styles.inlineEditor}`}
        data-testid="composer-input"
        data-empty={value.length === 0 ? 'true' : 'false'}
        data-placeholder={placeholder}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        spellCheck={false}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onMouseDown={handleMouseDown}
        onClick={handleClick}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          handleInput();
        }}
      />
    </div>
  );
}
