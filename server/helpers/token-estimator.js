/**
 * Token counting utilities. W6-05（2026-12-07）口径修正：
 * tiktoken 是**未声明的幽灵依赖**（package.json 无此项，生产不安装）——实际
 * 计数路径=chars/4 粗估。本模块保留 tiktoken require 尝试（未来声明为
 * optionalDependency 后自动升级精度），但口径/文档/预算推导一律以粗估为准，
 * 不得标榜「精确 token 计数」。
 */
let _enc = null;
let _tiktokenUnavailable = false;
const CJK_RE = /[\u2E80-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF\u3000-\u303F\uFF00-\uFFEF]/g;
const IMAGE_PART_TOKENS = 850;

function getEncoder() {
  if (_tiktokenUnavailable) return null;
  if (!_enc) {
    try {
      const { encoding_for_model: encForModel } = require('tiktoken');
      // cl100k_base covers DeepSeek-V3 / GPT-4 / GPT-3.5-turbo tokenizers
      _enc = encForModel('gpt-4');
    } catch {
      _tiktokenUnavailable = true;
      return null;
    }
  }
  return _enc;
}

/** Whether tiktoken exact encoder is actually loadable in this environment. */
function isExactTokenizerAvailable() {
  return Boolean(getEncoder());
}

/**
 * Zero-dependency CJK-aware heuristic token estimate.
 * CJK/fullwidth/kana/hangul chars ≈ 1.0 tok/char; remaining ASCII/code ≈ 0.25 tok/char.
 * @param {string} text
 * @returns {number}
 */
function estimateHeuristicTokens(text) {
  if (!text || typeof text !== 'string') return 0;
  const cjkMatches = text.match(CJK_RE);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const restCount = Math.max(0, text.length - cjkCount);
  return Math.ceil(cjkCount + restCount / 4);
}

/**
 * Count tokens in a string or multimodal content-part array.
 * @param {string|Array} content
 * @returns {number}
 */
function countTokens(content) {
  if (!content) return 0;
  if (Array.isArray(content)) {
    let total = 0;
    for (const part of content) {
      if (!part) continue;
      if (typeof part === 'string') total += countTokens(part);
      else if (part.type === 'text' && typeof part.text === 'string') total += countTokens(part.text);
      else if (part.type === 'image_url' || part.type === 'image') total += IMAGE_PART_TOKENS;
    }
    return total;
  }
  if (typeof content !== 'string') return 0;
  const enc = getEncoder();
  if (enc) {
    try {
      return enc.encode(content).length;
    } catch {
      return estimateHeuristicTokens(content);
    }
  }
  return estimateHeuristicTokens(content);
}

/**
 * Count tokens for a single message object including role, tool_calls payload, and multimodal parts.
 * @param {{role?: string, content?: string|Array, name?: string, tool_calls?: Array}} m
 * @returns {number}
 */
function countMessageTokens(m) {
  if (!m || typeof m !== 'object') return 0;
  let total = 4; // role/framing overhead
  if (m.name) total += 4;
  if (Array.isArray(m.tool_calls)) {
    for (const tc of m.tool_calls) {
      total += 8;
      if (!tc || typeof tc !== 'object') continue;
      const fn = tc.function;
      if (fn && typeof fn === 'object') {
        if (fn.name) total += countTokens(String(fn.name));
        if (typeof fn.arguments === 'string') total += countTokens(fn.arguments);
        else if (fn.arguments != null) total += countTokens(JSON.stringify(fn.arguments));
      } else if (tc.name) {
        total += countTokens(String(tc.name));
        if (tc.arguments != null) {
          total += countTokens(typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments));
        }
      }
    }
  }
  total += countTokens(m.content || '');
  return total;
}

/**
 * Count tokens across an array of message objects.
 * @param {Array<{role?: string, content?: string|Array, name?: string, tool_calls?: Array}>} messages
 * @returns {number}
 */
function countMessages(messages) {
  if (!Array.isArray(messages)) return 0;
  let total = 0;
  for (const m of messages) total += countMessageTokens(m);
  return total;
}

/**
 * Estimate total tokens for a full API request payload.
 * @param {{ systemPrompt: string, messages: Array, maxTokens?: number }} opts
 * @returns {{ systemPromptTokens: number, messagesTokens: number, maxTokens: number, total: number }}
 */
function estimateRequestTokens({ systemPrompt, messages, maxTokens = 8192 }) {
  const systemPromptTokens = countTokens(systemPrompt);
  const messagesTokens = countMessages(messages);
  const total = systemPromptTokens + messagesTokens + maxTokens;
  return {
    systemPromptTokens,
    messagesTokens,
    maxTokens,
    total,
  };
}

/**
 * Get the model's context window.
 * Priority order:
 *   1. presetContextWindow — user-configured value in ChatModelPreset (stable, authoritative)
 *   2. Hard-coded known list
 *   3. OpenRouter in-memory cache (may return 0 on first call for new models)
 *   4. Unknown → 0
 * @param {string} modelName
 * @param {string} [providerName]
 * @param {string} [baseUrl]
 * @param {string} [apiKey]
 * @param {number} [presetContextWindow] — from ChatModelPreset.contextWindow
 * @returns {Promise<number>} context window in tokens (0 = unknown)
 */
async function getContextWindow(modelName, providerName, baseUrl, apiKey, presetContextWindow) {
  // 1. Preset configuration (authoritative)
  if (presetContextWindow && presetContextWindow > 0) return presetContextWindow;

  const { getContextWindow: resolve } = require('./model/model-context-windows');
  return resolve(modelName, providerName, baseUrl, apiKey);
}

/**
 * BLOCK-163 W3 P4（MDL-1）— 预算专用窗口解析（去盲区）。
 * 与 getContextWindow 的区别：未知模型不再返回 0（预算侧静默跳过=盲区），
 * 改为保守缺省 32768 + resolved:false 标注（token_budget 事件透出，前端 additive）。
 * 展示面（ContextBudgetBar 的「—」）继续消费 getContextWindow 的 0 语义不动。
 * @returns {Promise<{window: number, resolved: boolean}>}
 */
async function getContextWindowForBudget(modelName, providerName, baseUrl, apiKey, presetContextWindow) {
  const window = await getContextWindow(modelName, providerName, baseUrl, apiKey, presetContextWindow);
  if (window > 0) return { window, resolved: true };
  return { window: 32768, resolved: false };
}

/**
 * UI-622 — 上下文构成分类（全部来自真实请求载荷，可逐项对账）：
 * 系统提示词（含知识空间注入，knowledge 为其子集）/ 工具定义 / 对话消息 /
 * 工具结果 / 其他系统内容（压缩摘要等）/ 输出预留（max_tokens）。
 * @param {{ systemPrompt?: string, messages?: Array, toolDefinitionsTokens?: number, maxTokens?: number, knowledgeTokens?: number }} opts
 */
function computeContextBreakdown({
  systemPrompt = '',
  messages = [],
  toolDefinitionsTokens = 0,
  maxTokens = 0,
  knowledgeTokens = 0,
}) {
  const systemPromptTokens = countTokens(systemPrompt);
  let messagesTokens = 0;
  let toolResults = 0;
  let otherSystem = 0;
  for (const msg of Array.isArray(messages) ? messages : []) {
    const tokens = countMessages([msg]);
    if (msg && msg.role === 'tool') toolResults += tokens;
    else if (msg && msg.role === 'system') otherSystem += tokens;
    else messagesTokens += tokens;
  }
  const toolDefinitions = Math.max(0, toolDefinitionsTokens || 0);
  const outputReserve = Math.max(0, maxTokens || 0);
  const knowledge = Math.min(Math.max(0, knowledgeTokens || 0), systemPromptTokens);
  return {
    systemPrompt: systemPromptTokens,
    knowledge,
    toolDefinitions,
    messages: messagesTokens,
    toolResults,
    otherSystem,
    outputReserve,
    total: systemPromptTokens + toolDefinitions + messagesTokens + toolResults + otherSystem + outputReserve,
  };
}

module.exports = {
  countTokens,
  countMessageTokens,
  countMessages,
  estimateHeuristicTokens,
  isExactTokenizerAvailable,
  estimateRequestTokens,
  computeContextBreakdown,
  getContextWindow,
  getContextWindowForBudget,
};
