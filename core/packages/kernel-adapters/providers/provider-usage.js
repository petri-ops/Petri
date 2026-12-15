'use strict';

/** Provider usage 计量公共 helper（deepseek / responses 共享字段构造与记录语义）。 */
const aiUsageHelper = require('../lib/ai-usage-helper.js');
const { extractCacheFields: cacheFieldsOf } = require('../../kernel/model/protocol-usage.js');

function buildUsageArgs(telemetry, body, startedAt, usage, errorCode, defaultModel = 'deepseek-chat') {
  const t = telemetry || {};
  const u = usage || {};
  const model = (body && body.model) || defaultModel;
  const promptTokens = u.prompt_tokens || 0;
  const completionTokens = u.completion_tokens || 0;
  const cache = cacheFieldsOf(usage);
  const costCny = typeof aiUsageHelper.estimateCostCNY === 'function'
    ? aiUsageHelper.estimateCostCNY(model, promptTokens, completionTokens, cache.cacheReadTokens)
    : null;
  return {
    userId: t.userId,
    taskId: t.taskId || null,
    kind: t.kind || 'agent_iter',
    model,
    provider: t.provider || null,
    promptTokens,
    completionTokens,
    ...cache,
    latencyMs: Date.now() - startedAt,
    errorCode: errorCode || null,
    conversationId: t.conversationId,
    ...(costCny != null ? { costCny, costStatus: 'estimated' } : {}),
  };
}

function usageArgsFactory(defaultModel = 'deepseek-chat') {
  return (telemetry, body, startedAt, usage, errorCode) => (
    buildUsageArgs(telemetry, body, startedAt, usage, errorCode, defaultModel)
  );
}

function recordUsageArgsFactory(defaultModel = 'deepseek-chat') {
  return (telemetry, body, startedAt, usage, errorCode) => {
    if (!aiUsageHelper || typeof aiUsageHelper.recordAiUsage !== 'function') return;
    try {
      aiUsageHelper.recordAiUsage(buildUsageArgs(telemetry, body, startedAt, usage, errorCode, defaultModel));
    } catch {
      // 计量失败不影响调用主链路
    }
  };
}

module.exports = { buildUsageArgs, usageArgsFactory, recordUsageArgsFactory };
