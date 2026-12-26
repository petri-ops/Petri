/**
 * speechSentenceQueue.ts — 实时语音第 2A 步：回复流按句切分与口语化清洗（零依赖）。
 *
 * 目标：跳过代码块、未闭合代码围栏、Markdown 表格、URL、长本地路径与装饰符，
 * 只朗读清晰可读的中文/英文句子；按句末标点逐步产出，绝不重复朗读已消费片段。
 */

const SENTENCE_END_RE = /[。！？；\n]|[.!?](?:\s+|$)/gu;
const EARLY_CLAUSE_END_RE = /[，、：,]/gu;
const EARLY_FIRST_CLAUSE_MIN_CHARS = 10;
const FENCED_CODE_RE = /```[\s\S]*?```/gu;
const TABLE_LINE_RE = /^\s*\|.*\|\s*$/gmu;
const URL_RE = /https?:\/\/\S+/gu;
const LONG_PATH_RE = /(?:\/[A-Za-z0-9._-]+){3,}/gu;
const INLINE_LINK_RE = /\[([^\]]+)\]\([^)]+\)/gu;
const MD_MARK_RE = /[`*_>#~]+/gu;

export function cleanTextForSpeech(raw: string): string {
  return String(raw || '')
    .replace(FENCED_CODE_RE, ' ')
    .replace(TABLE_LINE_RE, ' ')
    .replace(INLINE_LINK_RE, '$1')
    .replace(URL_RE, ' ')
    .replace(LONG_PATH_RE, ' ')
    .replace(MD_MARK_RE, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export interface ExtractSentencesResult {
  sentences: string[];
  nextOffset: number;
}

export interface ExtractSentencesOptions {
  earlyFirstClause?: boolean;
}

/**
 * 从流式原文 rawText 中取出 [alreadyOffset, 完整句尾] 范围内可朗读的新句子。
 * 若末尾出现未闭合的 ``` 代码围栏，则停在围栏起点等待闭合，绝不把半截代码念出来。
 * UI-807：options.earlyFirstClause=true 时，首句尚无句末标点但已有 >=10 字逗号分句，
 * 立即切出首分句送往 TTS，压缩首字等待。
 */
export function extractSpeakableSentences(
  rawText: string,
  alreadyOffset: number,
  isFinal: boolean,
  options?: ExtractSentencesOptions,
): ExtractSentencesResult {
  const src = String(rawText || '');
  const start = Math.max(0, Math.min(alreadyOffset, src.length));
  const tail = src.slice(start);
  if (!tail) return { sentences: [], nextOffset: start };

  // 未闭合代码围栏：在流式期间停在围栏起点，避免念出半截代码。
  let safeEnd = src.length;
  if (!isFinal) {
    const fenceMatches = src.match(/```/gu);
    if (fenceMatches && fenceMatches.length % 2 === 1) {
      const lastFence = src.lastIndexOf('```');
      if (lastFence >= start) safeEnd = lastFence;
    }
  }

  const slice = src.slice(start, safeEnd);
  if (!slice) return { sentences: [], nextOffset: start };

  // 等长空格遮罩已闭合代码块：保留偏移 1:1 对齐，同时防止代码块内的 `;`/`.`/`\n` 误切句。
  const masked = slice.replace(FENCED_CODE_RE, (block) => ' '.repeat(block.length));

  const sentences: string[] = [];
  let consumed = 0;
  SENTENCE_END_RE.lastIndex = 0;
  let match = SENTENCE_END_RE.exec(masked);
  while (match !== null) {
    const endIdx = match.index + match[0].length;
    const cleaned = cleanTextForSpeech(slice.slice(consumed, endIdx));
    if (cleaned.length >= 2) {
      sentences.push(cleaned);
    }
    consumed = endIdx;
    match = SENTENCE_END_RE.exec(masked);
  }

  if (sentences.length === 0 && !isFinal && options?.earlyFirstClause) {
    EARLY_CLAUSE_END_RE.lastIndex = 0;
    let clauseMatch = EARLY_CLAUSE_END_RE.exec(masked);
    while (clauseMatch !== null) {
      const endIdx = clauseMatch.index + clauseMatch[0].length;
      const cleaned = cleanTextForSpeech(slice.slice(0, endIdx));
      if (cleaned.length >= EARLY_FIRST_CLAUSE_MIN_CHARS) {
        sentences.push(cleaned);
        consumed = endIdx;
        break;
      }
      clauseMatch = EARLY_CLAUSE_END_RE.exec(masked);
    }
  }

  if (isFinal && consumed < slice.length) {
    const rest = cleanTextForSpeech(slice.slice(consumed));
    if (rest.length >= 1) sentences.push(rest);
    consumed = slice.length;
  }

  return {
    sentences,
    nextOffset: start + consumed,
  };
}
