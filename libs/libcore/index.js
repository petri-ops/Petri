/**
 * host/server/libcore/index.js — barrel 导出 + 注入口（SHARED-BACKEND-REMOVE 后）
 *
 * 导出面收敛为宿主唯一消费面：`configure`（注入 getConfig/aiUsage/projectHarnessWorkflowJob）
 * + `initSharedBackend`（R/Python 执行器 + 本地存储注册）。其余模块一律按 zone 路径直引：
 *   libcore/ · domain/ · compat/ · governance/
 *
 * 历史：原 barrel 39 导出中 37 个外部零消费（W8-09 实测），收敛后仅保留真实消费面。
 */

const configHelper = require('./config-helper');
const aiUsageHelper = require('../../host/packages/kernel-adapters/lib/ai-usage-helper.js');
const init = require('./init');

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
  // A-003: inject projectHarnessWorkflowJob into agent-workflow (breaks libcore → petri-server reverse require)
  if (provider.projectHarnessWorkflowJob) {
    const agentWorkflow = require('../../host/server/domain/agent-workflow');
    if (agentWorkflow && typeof agentWorkflow.configure === 'function') {
      agentWorkflow.configure({ projectHarnessWorkflowJob: provider.projectHarnessWorkflowJob });
    }
  }
}

module.exports = {
  configure,
  initSharedBackend: init.initSharedBackend,
};
