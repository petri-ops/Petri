'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/agent/conversation-compaction.js（注入 memory-policy/feature-flags/token-estimator/resilience/model-tasks/outbound/ai-settings/task-store）。
const { createConversationCompaction } = require('../../../vendor/kernel-adapters/agent/conversation-compaction.js');

module.exports = /** @type {any} */ (createConversationCompaction)({
  memoryPolicy: require('../config/memory-policy'),
  resolveFlag: (key, env) => require('../config/feature-flags').resolveFlag(key, env),
  tokenEstimator: {
    countMessages: (...args) => require('../model/token-estimator').countMessages(.../** @type {[any, any?]} */ (args)),
    countTokens: (...args) => require('../model/token-estimator').countTokens(.../** @type {[any]} */ (args)),
  },
  agentResilience: require('../agent/agent-resilience'),
  getCallModelTask: () => require('../model/model-tasks').callModelTask,
  memoryOutbound: require('./memory-outbound'),
  getChatModelPreset: (presetId) => require('../model/ai-settings').getChatModelPreset(presetId),
  getAgentTaskStore: () => require('../../agent-task-store'),
  hostEnv: process.env,
});
