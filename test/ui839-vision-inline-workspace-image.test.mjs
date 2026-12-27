// UI-839 — 验证 vision-inline.js 同时支持 [附件: ...] 与工作区 【引用图片 ...】 > path: 单通道内联。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  inlineVisionImagesForRequest,
  lastUserAttachmentImagePaths,
} = require('../server/agent-tools/vision-inline.js');

test('UI-839-1：extract/lastUser 支持工作区引用图片块且去重，不误吞 artifact 块', () => {
  const content = [
    '【引用图片 umap.png】',
    '> 来源：figures/umap.png',
    '> path: figures/umap.png',
    '',
    '【引用图片 chart.png】',
    '> 来源：Result Studio 结果图 · rev #2',
    '> artifact: toolJobId=job-1 revisionOrdinal=2',
    '',
    '【引用图片 dup.png】',
    '> 来源：figures/umap.png',
    '> path: figures/umap.png',
    '',
    '帮我对比这几张图',
    '',
    '[附件: .chat-attachments/pasted.png（12.3KB）]',
    '[附件: figures/umap.svg（4.0KB）]',
  ].join('\n');

  const paths = lastUserAttachmentImagePaths([{ role: 'user', content }]);
  assert.deepEqual(paths, ['figures/umap.png', '.chat-attachments/pasted.png']);
});

test('UI-839-2：inlineVisionImagesForRequest 将工作区引用图片内联为 image_url（单通道直发）', async () => {
  const messages = [
    {
      role: 'user',
      content: '【引用图片 shot.jpg】\n> 来源：docs/shot.jpg\n> path: docs/shot.jpg\n\n看看布局',
    },
  ];
  const seen = [];
  const out = await inlineVisionImagesForRequest(messages, {
    readImageDataUrl: async (rel) => {
      seen.push(rel);
      return `data:image/jpeg;base64,AAAA_${rel}`;
    },
  });
  assert.deepEqual(seen, ['docs/shot.jpg']);
  assert.notEqual(out, messages);
  assert.ok(Array.isArray(out[0].content));
  assert.equal(out[0].content.length, 2);
  assert.equal(out[0].content[1].type, 'image_url');
  assert.equal(out[0].content[1].image_url.url, 'data:image/jpeg;base64,AAAA_docs/shot.jpg');
});

test('UI-839-3：支持句内 【图片:...】 短链 token 提取与去重（兼容 svg 过滤）', async () => {
  const content = '对比 【图片:figures/umap.png】 和 【图片:.chat-attachments/pasted.png】 以及 【图片:figures/umap.png】 与 【图片:icons/a.svg】';
  const paths = lastUserAttachmentImagePaths([{ role: 'user', content }]);
  assert.deepEqual(paths, ['figures/umap.png', '.chat-attachments/pasted.png']);
});
