'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/agent/conversation-compaction.js（注入 memory-policy/feature-flags/token-estimator/resilience/model-tasks/outbound/ai-settings/task-store）。
const { createConversationCompaction } = require('../../host/packages/kernel-adapters/agent/conversation-compaction.js');

module.exports = createConversationCompaction({
  memoryPolicy: require('./config/memory-policy'),
  resolveFlag: (key, env) => require('./feature-flags').resolveFlag(key, env),
  tokenEstimator: {
    countMessages: (...args) => require('./token-estimator').countMessages(...args),
    countTokens: (...args) => require('./token-estimator').countTokens(...args),
  },
  agentResilience: require('./agent-resilience'),
  getCallModelTask: () => require('./model/model-tasks').callModelTask,
  memoryOutbound: require('./memory/memory-outbound'),
  getChatModelPreset: (presetId) => require('./ai-settings').getChatModelPreset(presetId),
  getAgentTaskStore: () => require('../agent-task-store'),
  hostEnv: process.env,
});
