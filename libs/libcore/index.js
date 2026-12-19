/**
 * libs/libcore/index.js — barrel 导出 + 注入口（SHARED-BACKEND-REMOVE 后）
 *
 * 导出面：`configure`（注入 getConfig / aiUsage）。
 *
 * S-06（2026-12-19）：libs 收敛为纯共享层（不得 require server/）——
 *   - `initSharedBackend` 迁 server/boot/init-shared-backend.js（libs 不再 require server/compat/executors）；
 *   - `projectHarnessWorkflowJob` 注入改由 server/agent-runner.js 直调 server/domain/agent-workflow。
 * 方向门禁：test/libs-shared-layer.test.mjs + test/cross-layer-stability-2026-12-19.test.mjs。
 */

const configHelper = require('./config-helper');
const aiUsageHelper = require('../../host/packages/kernel-adapters/lib/ai-usage-helper.js');

// configure 聚合：转发给 config-helper + ai-usage-helper
function configure(provider) {
  if (!provider) return;
  if (provider.getConfig) configHelper.configure({ getConfig: provider.getConfig });
  if (provider.recordAiUsage || provider.estimateCostCNY) {
    aiUsageHelper.configure({
      ...(provider.recordAiUsage ? { recordAiUsage: provider.recordAiUsage } : {}),
      ...(provider.estimateCostCNY ? { estimateCostCNY: provider.estimateCostCNY } : {}),
    });
  }
}

module.exports = {
  configure,
};
