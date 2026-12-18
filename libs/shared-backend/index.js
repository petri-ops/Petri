/**
 * shared-backend/index.js — barrel 导出 + 注入口（RESULT-CORE-ORGANIZE 收敛后）
 *
 * 导出面收敛为宿主唯一消费面：`configure`（注入 getConfig/aiUsage/projectHarnessWorkflowJob）
 * + `initSharedBackend`（R/Python 执行器 + 本地存储注册）。其余模块一律按 zone 路径直引：
 *   core/ · domain/ · compat/ · governance/
 *
 * 历史：原 barrel 39 导出中 37 个外部零消费（W8-09 实测），收敛后仅保留真实消费面。
 * 斩断 shared-backend 对 petri-server 的反向 require（分仓前置；BLOCK-30 P1 起 py-server 已摘除）。
 */

const configHelper = require('./core/config-helper');
const aiUsageHelper = require('../packages/kernel-adapters/lib/ai-usage-helper.js');
const init = require('./core/init');

// configure 聚合：转发给 config-helper + ai-usage-helper + agent-workflow
function configure(provider) {
  if (!provider) return;
  if (provider.getConfig) configHelper.configure({ getConfig: provider.getConfig });
  if (provider.recordAiUsage || provider.estimateCostCNY) {
    aiUsageHelper.configure({
      ...(provider.recordAiUsage ? { recordAiUsage: provider.recordAiUsage } : {}),
      ...(provider.estimateCostCNY ? { estimateCostCNY: provider.estimateCostCNY } : {}),
    });
  }
  // A-003: inject projectHarnessWorkflowJob into agent-workflow (breaks shared-backend → petri-server reverse require)
  if (provider.projectHarnessWorkflowJob) {
    const agentWorkflow = require('./domain/agent-workflow');
    if (agentWorkflow && typeof agentWorkflow.configure === 'function') {
      agentWorkflow.configure({ projectHarnessWorkflowJob: provider.projectHarnessWorkflowJob });
    }
  }
}

module.exports = {
  configure,
  initSharedBackend: init.initSharedBackend,
};
