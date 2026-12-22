'use strict';

/**
 * D3 分块：结构感知（标题/段落边界）+ 尺寸上限 + 少量重叠。
 * 由 knowledge-space.js re-export（原导出面不变）。
 */

const {
  CHUNK_MAX_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_MIN_CHARS,
} = require('./knowledge-space-constants');

const HEADING_RE = /^#{1,6}\s+\S|^=+\s\S.*=+\s*$/;

function chunkText(text) {
  const normalized = String(text || '').replace(/\r\n/g, '\n').replace(/\t/g, '  ');
  if (!normalized.trim()) return [];

  // 先按空行切段落，标题行独立成段；超限段落再按句子/行边界硬切
  const paragraphs = [];
  let current = [];
  for (const line of normalized.split('\n')) {
    if (HEADING_RE.test(line.trim()) && current.length) {
      paragraphs.push(current.join('\n'));
      current = line === '' ? [] : [line];
    } else {
      current.push(line);
    }
    if (line === '' && current.length && current[0] === '') {
      current = [];
    }
  }
  if (current.length) paragraphs.push(current.join('\n'));

  const units = [];
  for (const para of paragraphs) {
    if (!para.trim()) continue;
    if (para.length <= CHUNK_MAX_CHARS) {
      units.push(para);
      continue;
    }
    // 超限段落：优先句号/问叹号/换行切句，仍超限再按字符硬切
    const sentences = para.split(/(?<=[。！？!?\n])/);
    let buf = '';
    for (const sentence of sentences) {
      if (buf.length + sentence.length > CHUNK_MAX_CHARS && buf.trim()) {
        units.push(buf);
        buf = sentence;
      } else {
        buf += sentence;
      }
      while (buf.length > CHUNK_MAX_CHARS) {
        units.push(buf.slice(0, CHUNK_MAX_CHARS));
        buf = buf.slice(CHUNK_MAX_CHARS - CHUNK_OVERLAP_CHARS);
      }
    }
    if (buf.trim()) units.push(buf);
  }

  // 相邻小块合并到预算内（碎块 <MIN 并入前块）；标题起始的块永不并入前块，
  // 保证「节」边界在结构感知分块下不被打包步吞掉
  const packed = [];
  for (const unit of units) {
    const last = packed[packed.length - 1];
    const startsWithHeading = HEADING_RE.test(unit.split('\n', 1)[0].trim());
    if (
      last &&
      !startsWithHeading &&
      last.length + unit.length + 1 <= CHUNK_MAX_CHARS &&
      (unit.length < CHUNK_MIN_CHARS || last.length < CHUNK_MIN_CHARS)
    ) {
      packed[packed.length - 1] = `${last}\n${unit}`;
    } else {
      packed.push(unit);
    }
  }

  return packed
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text, seq) => ({ seq, text }));
}

module.exports = {
  chunkText,
};
