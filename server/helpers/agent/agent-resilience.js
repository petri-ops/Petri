'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/agent/agent-resilience.js（注入 feature-flags/token-estimator/ai-usage/env）。
const { createAgentResilience } = require('../../../vendor/kernel-adapters/agent/agent-resilience.js');

module.exports = createAgentResilience({
  resolveFlag: (key, env) => require('../config/feature-flags').resolveFlag(key, env),
  tokenEstimator: {
    countMessages: (...args) => require('../model/token-estimator').countMessages(...args),
    countTokens: (...args) => require('../model/token-estimator').countTokens(...args),
  },
  aiUsage: {
    recordAiUsage: (...args) => require('../model/ai-usage').recordAiUsage(...args),
  },
  env: process.env,
});
