'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/agent/agent-resilience.js（注入 feature-flags/token-estimator/ai-usage/env）。
const { createAgentResilience } = require('../../host/packages/kernel-adapters/agent/agent-resilience.js');

module.exports = createAgentResilience({
  resolveFlag: (key, env) => require('./feature-flags').resolveFlag(key, env),
  tokenEstimator: {
    countMessages: (...args) => require('./token-estimator').countMessages(...args),
    countTokens: (...args) => require('./token-estimator').countTokens(...args),
  },
  aiUsage: {
    recordAiUsage: (...args) => require('./ai-usage').recordAiUsage(...args),
  },
  env: process.env,
});
