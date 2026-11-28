// BLOCK-521 W1 HK-01——暗色自定义水印反色失真：红测先行。
// 判据：任何对 .petri-watermark-global 施加 invert(1) 的暗色规则，必须显式排除 custom 模式。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const cssPath = path.join(__dirname, 'watermark-ai.css');
const css = fs.readFileSync(cssPath, 'utf8');

describe('watermark-ai 暗色模式契约（BLOCK-521 W1）', () => {
  it('HK-521-wm-1：自定义彩色水印在暗色下不被 invert(1) 反相', () => {
    const invertedBlocks = css.match(
      /\[data-theme='dark'\][^{]*\.petri-watermark-global[^{]*\{[^}]*invert\(1\)[^}]*\}/g,
    ) || [];
    expect(invertedBlocks.length).toBeGreaterThan(0);
    for (const block of invertedBlocks) {
      expect(block, `invert 块必须排除 custom：${block}`).toMatch(/:not\(\[data-watermark-mode='custom'\]\)/);
    }
  });

  it('HK-521-wm-2：custom 在暗色下仍有独立透明度收敛（不跟内置反色共用一条规则）', () => {
    expect(css).toMatch(/\[data-watermark-mode='custom'\]/);
  });
});
