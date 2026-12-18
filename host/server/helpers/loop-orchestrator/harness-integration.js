'use strict';

// KERNEL-SDK-S7：实现已迁入 host/packages/kernel-adapters/loop/harness-integration.js（注入式宿主依赖）。
// 本文件为 Petri 宿主薄 binder（registry/agent-tool-policy/db/plans/loop-decision/schema-versions 注入）。
const { createHarnessIntegration } = require('../../../packages/kernel-adapters/loop/harness-integration.js');
const { TOOL_CONTRACT_VERSION } = require('../../../shared-backend/core/schema-versions');
const { MAX_VERIFY_RETRIES } = require('../decision/loop-decision');

module.exports = createHarnessIntegration({
  TOOL_CONTRACT_VERSION,
  MAX_VERIFY_RETRIES,
  getToolContract: (name) => require('../../agent-tools/registry').getToolContract(name),
  policy: {
    effectiveOperation: (...args) => require('../../agent-tools/agent-tool-policy').effectiveOperation(...args),
    evaluateDynamicGuards: (...args) => require('../../agent-tools/agent-tool-policy').evaluateDynamicGuards(...args),
    evaluateUserRules: (...args) => require('../../agent-tools/agent-tool-policy').evaluateUserRules(...args),
  },
  getProject: (id) => require('../../db').getProject(id),
  getLatestContextCheckpoint: (projectId, conversationId) => require('../../db').getLatestContextCheckpoint(projectId, conversationId),
  getActivePlanForUser: (userId, conversationId) => require('../plans').getActivePlanForUser(userId, conversationId),
});
