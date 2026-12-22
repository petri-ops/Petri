'use strict';

/**
 * Agent 最终整理（finalization）判定与兜底文案。
 * 由 agent-loop-control.js re-export（原导出面不变）。
 */

const TRUNCATED_FINISH_REASONS = new Set(['length', 'max_tokens']);

function assessFinalizationResult(result, streamedText = '') {
  const choice = result && Array.isArray(result.choices) ? result.choices[0] : null;
  const message = choice && choice.message && typeof choice.message === 'object' ? choice.message : {};
  const content = String(streamedText || message.content || '').trim();
  
  // 方案 B：识别 finish_reason === 'length'（被 token 上限截断）
  // 虽然被截断，但内容仍可用；标记为 truncated 而不是 empty
  const finishReason = choice && choice.finish_reason;
  const truncatedByLimit = TRUNCATED_FINISH_REASONS.has(finishReason);
  const reasoning = String(message.reasoning_content || message.reasoning || '').trim();
  
  if (content) {
    return {
      usable: true,
      retryable: false,
      reason: truncatedByLimit ? 'truncated_at_limit' : null,
      content,
      truncated: truncatedByLimit,
    };
  }

  if (result && result.error) {
    const { isRetryableProviderError } = require('../../../vendor/kernel-adapters/providers/model-gateway.js');
    const error = typeof result.error === 'string'
      ? result.error
      : String(result.error.code || result.error.type || 'provider_failure');
    const status = Number(result.status || result.statusCode);
    return {
      usable: false,
      retryable: isRetryableProviderError(result),
      reason: Number.isFinite(status) ? `http_${status}` : error,
      content: '',
    };
  }
  if (!choice) {
    return { usable: false, retryable: true, reason: 'invalid_provider_response', content: '' };
  }
  if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
    return { usable: false, retryable: true, reason: 'unexpected_tool_calls_in_finalization', content: '' };
  }
  // 预算耗尽但正文一个字都没有：这不是「模型空答复」。重试必须带「直接给结论」提示，
  // 否则用户只会看到「上游返回了空正文」，而真因是输出预算被思考段吃光（2026-11-05 实测）。
  if (truncatedByLimit) {
    return { usable: false, retryable: true, reason: 'truncated_empty_content', content: '', truncated: true };
  }
  // 上游内容审核拦截：重试无意义，也不该混同空答复。
  if (finishReason === 'content_filter') {
    return { usable: false, retryable: false, reason: 'content_filtered', content: '' };
  }
  // 只有思考段、没有正文：原因在模型侧（思考耗尽/未收束），与「连续空答复」区分。
  if (reasoning) {
    return { usable: false, retryable: true, reason: 'reasoning_only_no_content', content: '' };
  }
  return { usable: false, retryable: true, reason: 'empty_final_response', content: '' };
}

function buildFinalizationFallbackMessage({
  attempts = 1,
  reason = 'empty_final_response',
  anomaly = null,
  lastStageConclusion = '',
} = {}) {
  const reasonLabels = {
    empty_final_response: '上游返回了空正文',
    truncated_empty_content: '输出预算被思考段耗尽，正文未产出',
    content_filtered: '上游内容审核拦截',
    reasoning_only_no_content: '上游只返回了思考过程，没有正文',
    invalid_provider_response: '上游返回格式异常',
    unexpected_tool_calls_in_finalization: '上游忽略了最终整理约束',
    timeout: '上游响应超时',
    network_error: '上游网络异常',
    http_401: '上游鉴权失败',
    http_403: '上游权限不足',
    http_429: '上游请求过于频繁',
    http_500: '上游服务异常',
    http_502: '上游网关异常',
    http_503: '上游服务暂不可用',
    http_504: '上游网关超时',
  };
  const label = reasonLabels[reason] || `上游异常：${reason}`;
  const attemptCount = Math.max(1, Number(attempts) || 1);
  const stage = compactPublicText(lastStageConclusion, 280);
  const cause = anomaly && anomaly.message
    ? `${anomaly.message}；随后${label}`
    : label;
  const actionLabels = {
    unexpected_tool_calls_in_finalization: '当前模型没有遵守“停止调用工具并给出结论”的协议。若已配置备用模型，系统也已自动尝试；仍失败时请在模型设置中选择工具协议更稳定的模型。',
    empty_final_response: '当前模型连续返回空答复。请稍后重试，或切换备用模型。',
    truncated_empty_content: '请调大输出上限或降低思考档位（思考 token 与正文共享输出预算）；已完成的工具结果与文件产物均已保留，不需要重跑已完成步骤。',
    content_filtered: '请调整请求内容后重试；已完成的工具结果与文件产物均已保留。',
    reasoning_only_no_content: '请重试，或切换到不会产生超长思考段的模型；已完成的工具结果与文件产物均已保留。',
    invalid_provider_response: '模型服务返回格式不完整。请检查该 Endpoint 的 OpenAI 兼容协议，或切换备用模型。',
    timeout: '请检查网络或 Endpoint 状态；任务结果已经保留，不需要重新运行已完成步骤。',
    network_error: '请检查网络或 Endpoint 状态；任务结果已经保留，不需要重新运行已完成步骤。',
    http_401: '请在模型设置中更新失效的 API Key。',
    http_403: '请确认当前 API Key 对所选模型和 Endpoint 具有访问权限。',
    http_429: '当前服务触发限流；请稍后重试或切换备用模型。',
    http_500: '上游服务异常；请稍后重试或切换备用模型。',
    http_502: '上游网关异常；请稍后重试或切换备用模型。',
    http_503: '上游服务暂不可用；请稍后重试或切换备用模型。',
    http_504: '上游网关超时；请稍后重试或切换备用模型。',
  };
  const action = actionLabels[reason] || '请展开上方处理详情查看最后一个异常；已完成的工具结果和文件均已保留。';
  const automaticActions = [
    anomaly ? '停止异常调用' : null,
    '保留已有工具结果',
    `自动尝试最终整理 ${attemptCount} 次`,
  ].filter(Boolean).join('、');
  return [
    '任务在自动恢复后仍未完成。',
    stage ? `停止位置：${stage}` : null,
    `原因：${cause}。`,
    `系统已处理：${automaticActions}。`,
    `需要处理：${action}`,
  ].filter(Boolean).join('\n\n');
}

function compactPublicText(value, maxLength = 280) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

function finalizationFallbackReason(result, streamedText = '') {
  const assessment = assessFinalizationResult(result, streamedText);
  return !assessment.usable && assessment.retryable
    ? { code: assessment.reason || 'invalid_final_response' }
    : null;
}

module.exports = {
  assessFinalizationResult,
  buildFinalizationFallbackMessage,
  finalizationFallbackReason,
};
