'use strict';

// KERNEL-SDK-S7：实现已迁入 host/packages/kernel-adapters/loop/harness-integration.js（注入式宿主依赖）。
// 本文件为 Petri 宿主薄 binder（db/plans 注入）。
// S-07（2026-12-19）：helpers 不再反向 require agent-tools——agent-tools 依赖（registry.getToolContract +
// agent-tool-policy）由 server/loop-orchestrator.js 经 createHarnessIntegrationWithAgentTools 注入；
// 本模块默认导出（base）供 post-turn.js 等纯消费面使用（不触发 agent-tools）。
const { createHarnessIntegration } = require('../../../host/packages/kernel-adapters/loop/harness-integration.js');
const { TOOL_CONTRACT_VERSION } = require('../../../libs/libcore/schema-versions');
const { MAX_VERIFY_RETRIES } = require('../decision/loop-decision');

function baseDeps() {
  return {
    TOOL_CONTRACT_VERSION,
    MAX_VERIFY_RETRIES,
    getProject: (id) => require('../../db').getProject(id),
    getLatestContextCheckpoint: (projectId, conversationId) => require('../../db').getLatestContextCheckpoint(projectId, conversationId),
    getActivePlanForUser: (userId, conversationId) => require('../plans').getActivePlanForUser(userId, conversationId),
  };
}

const base = createHarnessIntegration(baseDeps());

/** server/loop-orchestrator.js 注入 agent-tools 依赖（getToolContract / policy）。 */
function createHarnessIntegrationWithAgentTools(extra = {}) {
  return createHarnessIntegration({ ...baseDeps(), ...extra });
}

module.exports = { ...base, createHarnessIntegrationWithAgentTools };
