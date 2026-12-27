import { describe, expect, it } from 'vitest';
import type { UploadedAttachmentRef } from './attachmentUpload';
import {
  extractPendingAttachmentIds,
  formatInlineToken,
  hasInlineTokens,
  insertInlineTokensAtCaret,
  parseInlineSegments,
  resolvePendingTokensForSend,
  tokenShortName,
} from './inlineTokens';

describe('inlineTokens（UI-839 续）', () => {
  it('formatInlineToken 与 hasInlineTokens：全角【...】不以半角 [ 开头', () => {
    const fileTok = formatInlineToken('file', 'docs/README.md');
    const dirTok = formatInlineToken('folder', 'src/components');
    const imgTok = formatInlineToken('image', 'figures/umap.png');
    const pImgTok = formatInlineToken('pending-image', 'paste-1');
    const pFileTok = formatInlineToken('pending-file', 'att-1');

    expect(fileTok).toBe('【文件:docs/README.md】');
    expect(dirTok).toBe('【目录:src/components】');
    expect(imgTok).toBe('【图片:figures/umap.png】');
    expect(pImgTok).toBe('【暂存图:paste-1】');
    expect(pFileTok).toBe('【暂存文件:att-1】');
    expect(fileTok.startsWith('[')).toBe(false);
    expect(hasInlineTokens(`看看 ${fileTok}`)).toBe(true);
    expect(hasInlineTokens('纯文本')).toBe(false);
  });

  it('parseInlineSegments：保留文字与短链芯片原始顺序', () => {
    const input = '帮我看看 【文件:docs/README.md】 和 【图片:figures/umap.png】 的区别';
    expect(parseInlineSegments(input)).toEqual([
      { type: 'text', text: '帮我看看 ' },
      { type: 'token', token: { kind: 'file', value: 'docs/README.md', raw: '【文件:docs/README.md】' } },
      { type: 'text', text: ' 和 ' },
      { type: 'token', token: { kind: 'image', value: 'figures/umap.png', raw: '【图片:figures/umap.png】' } },
      { type: 'text', text: ' 的区别' },
    ]);
  });

  it('insertInlineTokensAtCaret：按光标位置精确插入并钳制边界', () => {
    const mid = insertInlineTokensAtCaret('看看的区别', 2, ['【文件:README.md】']);
    expect(mid.text).toBe('看看【文件:README.md】的区别');
    expect(mid.caret).toBe(2 + '【文件:README.md】'.length);

    const multi = insertInlineTokensAtCaret('对比', 99, ['【文件:a.md】', '【图片:b.png】']);
    expect(multi.text).toBe('对比【文件:a.md】 【图片:b.png】');
    expect(multi.caret).toBe(multi.text.length);
  });

  it('extractPendingAttachmentIds 与 resolvePendingTokensForSend：替换暂存 token 并剥离孤儿项', () => {
    const draft = '看 【暂存图:paste-1】 和 【暂存文件:att-1】 以及 【暂存图:orphan】 和 【文件:README.md】';
    expect([...extractPendingAttachmentIds(draft)]).toEqual(['paste-1', 'att-1', 'orphan']);

    const uploaded = new Map<string, UploadedAttachmentRef>([
      ['paste-1', { name: 'shot.png', path: '.chat-attachments/1-shot.png', size: 1200, type: 'image/png' }],
      ['att-1', { name: 'data.csv', path: '.chat-attachments/2-data.csv', size: 300, type: 'text/csv' }],
    ]);
    const resolved = resolvePendingTokensForSend(draft, uploaded);
    expect(resolved.text).toBe(
      '看 【图片:.chat-attachments/1-shot.png】 和 【文件:.chat-attachments/2-data.csv】 以及  和 【文件:README.md】',
    );
    expect([...resolved.inlinedPaths]).toEqual([
      '.chat-attachments/1-shot.png',
      '.chat-attachments/2-data.csv',
    ]);
  });

  it('tokenShortName：目录补尾斜杠，文件与图片取末段文件名', () => {
    expect(tokenShortName('file', 'docs/README.md')).toBe('README.md');
    expect(tokenShortName('image', 'figures/umap.png')).toBe('umap.png');
    expect(tokenShortName('folder', 'src/components/')).toBe('components/');
  });
});
