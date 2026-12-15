/**
 * shared-backend/ai-usage-helper.js — AI 用量记录的注入式入口（自洽版）
 *
 * 断点1（分仓前置）：斩断 llm-providers 对 petri-server/helpers/ai-usage 的反向 require。
 * 调用方（petri-server）启动时调 configure({recordAiUsage, estimateCostCNY}) 注入自己的实现；
 * 未注入时 no-op（不阻塞 LLM 调用，计费降级但不报错）。
 *
 * 历史上 deepseek/dashscope/dashscope-vision 各自懒 require petri-server/helpers/ai-usage，
 * 分仓后 ../../petri-server/helpers/ai-usage 路径会断。依赖反转后，shared-backend 真自洽。
 */

let _recordAiUsage = null;
let _estimateCostCNY = null;

/**
 * 注入 recordAiUsage / estimateCostCNY 实现。调用方启动时调一次。
 * @param {{recordAiUsage: Function, estimateCostCNY?: Function}} provider
 */
function configure(provider) {
  if (provider && typeof provider.recordAiUsage === 'function') {
    _recordAiUsage = provider.recordAiUsage;
  }
  if (provider && typeof provider.estimateCostCNY === 'function') {
    _estimateCostCNY = provider.estimateCostCNY;
  }
}

/**
 * 记录 AI 用量。未注入时 no-op（计费降级，不阻塞 LLM 调用）。
 */
function recordAiUsage(args) {
  if (_recordAiUsage) return _recordAiUsage(args);
  // 未注入：no-op
}

/**
 * 估算单次调用费用（CNY）。未注入或异常时返回 null（诚实未知，不伪造 0）。
 * @param {string} model
 * @param {number} promptTokens
 * @param {number} completionTokens
 * @param {number} [cacheReadTokens]
 * @returns {number|null}
 */
function estimateCostCNY(model, promptTokens, completionTokens, cacheReadTokens) {
  if (!_estimateCostCNY) return null;
  try {
    const value = _estimateCostCNY(model, promptTokens, completionTokens, cacheReadTokens);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function getRecordAiUsage() {
  return recordAiUsage;
}

module.exports = { configure, recordAiUsage, getRecordAiUsage, estimateCostCNY };
