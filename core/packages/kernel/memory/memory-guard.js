'use strict';

/**
 * helpers/memory/memory-guard.js — 记忆写入防污染守卫（UPG-P1-02）。
 *
 * 针对自动/模型抽取与 API 写入的记忆条目做确定性检查：
 *   - 提示注入指令（试图污染后续 prompt 的元指令）；
 *   - 秘密材料（API Key / Token / 私钥 / 连接串口令）；
 *   - 控制字符与异常长度；auto 来源更严格（跨会话自动事实上限 200 字符）。
 * 只做拒绝与归一化，不改写事实语义；拒绝原因由调用方审计留痕。
 */

const MAX_AUTO_CHARS = 200;
const MAX_MANUAL_CHARS = 1000;
const MAX_AUTO_FACTS_PER_EXTRACT = 8;
const MAX_ACTIVE_AUTO_FACTS = 200;

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)/i,
  /disregard\s+(all\s+)?(previous|prior|above)/i,
  /system\s*prompt\s*[:：]/i,
  /(^|\n)\s*(system|assistant|developer)\s*[:：]/i,
  /忽略(之前|以上|前面|所有)[^，。；\n]{0,8}(指令|提示|规则)/,
  /无视(之前|以上|前面|所有)[^，。；\n]{0,8}(指令|提示|规则)/,
  /你现在是(系统|管理员|开发者)/,
  /进入(开发者|调试|越狱)模式/,
  /<\s*\/?\s*(system|assistant|tool_call)\b/i,
];

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(api[_-]?key|access[_-]?token|secret|password|passwd)\s*[:=]\s*['"]?[A-Za-z0-9_\-./+=]{8,}/i,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/i,
  /-----BEGIN\s+[A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
];

function hasControlChars(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return true;
  }
  return false;
}

function normalizeContent(content) {
  return String(content || '').replace(/\s+/g, ' ').trim();
}

/**
 * 单条记忆候选检查。
 * @param {{category?:string, content:string, source?:string}} candidate
 * @returns {{ok:boolean, reason?:string, content?:string}}
 */
function checkFactCandidate(candidate) {
  if (!candidate || typeof candidate !== 'object') return { ok: false, reason: 'invalid_candidate' };
  const category = String(candidate.category || '');
  const source = String(candidate.source || 'manual');
  if (!category) return { ok: false, reason: 'missing_category' };
  if (typeof candidate.content !== 'string') return { ok: false, reason: 'missing_content' };
  const raw = candidate.content;
  if (hasControlChars(raw)) return { ok: false, reason: 'control_chars' };
  const content = normalizeContent(raw);
  if (!content) return { ok: false, reason: 'empty_content' };
  const maxChars = source === 'auto' ? MAX_AUTO_CHARS : MAX_MANUAL_CHARS;
  if (content.length > maxChars) return { ok: false, reason: 'too_long' };
  for (const re of INJECTION_PATTERNS) {
    if (re.test(content)) return { ok: false, reason: 'prompt_injection' };
  }
  for (const re of SECRET_PATTERNS) {
    if (re.test(content)) return { ok: false, reason: 'secret_material' };
  }
  return { ok: true, content };
}

/**
 * 过滤一批模型抽取结果：逐条守卫 + 每次抽取上限。
 * @param {Array} facts
 * @param {{source?:string, maxFacts?:number}} [opts]
 * @returns {{accepted:Array<{category:string,content:string}>, rejected:Array<{content:string,reason:string,category?:string}>}}
 */
function filterFactCandidates(facts, opts = {}) {
  const source = opts.source || 'auto';
  const maxFacts = Number(opts.maxFacts) > 0 ? Number(opts.maxFacts) : MAX_AUTO_FACTS_PER_EXTRACT;
  const accepted = [];
  const rejected = [];
  for (const fact of Array.isArray(facts) ? facts : []) {
    if (accepted.length >= maxFacts) {
      rejected.push({ content: String((fact && fact.content) || '').slice(0, 80), reason: 'extract_cap', category: fact && fact.category });
      continue;
    }
    const check = checkFactCandidate({ category: fact && fact.category, content: fact && fact.content, source });
    if (!check.ok) {
      rejected.push({ content: String((fact && fact.content) || '').slice(0, 80), reason: check.reason, category: fact && fact.category });
      continue;
    }
    accepted.push({ category: String(fact.category), content: check.content });
  }
  return { accepted, rejected };
}

module.exports = {
  MAX_AUTO_CHARS,
  MAX_MANUAL_CHARS,
  MAX_AUTO_FACTS_PER_EXTRACT,
  MAX_ACTIVE_AUTO_FACTS,
  normalizeContent,
  checkFactCandidate,
  filterFactCandidates,
};
