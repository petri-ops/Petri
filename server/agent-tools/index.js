/**
/**
 * agent-tools/index.js — Entry point for AI agent tool system.
 *
 * Re-exports getToolDefs() and dispatchTool() which are the only public API
 * consumed by routes/ai-agent.js.
 *
 * Also exports ackActToken + pendingActAcks for server.js act-ack endpoint.
 */

// item 86 环解耦：getToolDefs（provider 投影）单一实现在 registry，兼容名从这里转出
const { getProviderToolDefs: getToolDefs } = require('./registry');
const { _ackActToken, _pendingActAcks } = require('./act-tools');
const { interceptAgentToolCall } = require('./agent-tool-interceptor');
const {
  createCallId,
  createTraceId,
  createModelResultState,
  createRejectedToolResult,
  executeToolCall,
  replaceToolResultData,
  serializeToolResultForModel,
} = require('./tool-execution');
const {
  MAX_AGENT_ITERS,
  MAX_AGENT_TOOL_ITERS,
  MAX_AGENT_TOOL_CALLS,
  MAX_IDENTICAL_TOOL_CALLS,
  MAX_FINALIZATION_ATTEMPTS,
  MAX_CONTINUATION_CHAINS,
  MAX_CONTINUATION_TOKENS,
  shouldFinalizeAgentIteration,
  assessFinalizationResult,
  buildFinalizationRetryRequest,
  buildFinalizationFallbackMessage,
  finalizationFallbackReason,
  CONTINUATION_PROMPT,
  mergeContinuationText,
  resolveTruncationTokens,
  resolveOutputBudget,
  DEFAULT_OUTPUT_BUDGET,
  OUTPUT_BUDGET_CEILING,
  createAgentProgressRecorder,
  createContinuationGuard,
  createResultEditCompletionGuard,
  createAgentToolCallController,
  runAgentToolCallBatch,
} = require('../helpers/agent/agent-loop-control');
const {
  buildToolCallEvent,
  buildToolOutputEvent,
  buildToolResultEvent,
  buildResultOutputText,
  emitReadOnlyResultOutput,
  createToolOutputStream,
  createToolActivityRecorder,
} = require('./tool-events');
const { inferExecutionPolicy } = require('../../host/packages/kernel/agent/agent-execution-policy.js');

async function dispatchTool(name, argsObj, ctx = {}) {
  return interceptAgentToolCall(name, argsObj, ctx);
}

module.exports = {
  getToolDefs,
  dispatchTool,
  inferExecutionPolicy,
  createCallId,
  createTraceId,
  createModelResultState,
  createRejectedToolResult,
  executeToolCall,
  replaceToolResultData,
  serializeToolResultForModel,
  buildToolCallEvent,
  buildToolOutputEvent,
  buildToolResultEvent,
  buildResultOutputText,
  emitReadOnlyResultOutput,
  createToolOutputStream,
  createToolActivityRecorder,
  MAX_AGENT_ITERS,
  MAX_AGENT_TOOL_ITERS,
  MAX_AGENT_TOOL_CALLS,
  MAX_IDENTICAL_TOOL_CALLS,
  MAX_FINALIZATION_ATTEMPTS,
  MAX_CONTINUATION_CHAINS,
  MAX_CONTINUATION_TOKENS,
  shouldFinalizeAgentIteration,
  assessFinalizationResult,
  buildFinalizationRetryRequest,
  buildFinalizationFallbackMessage,
  finalizationFallbackReason,
  CONTINUATION_PROMPT,
  mergeContinuationText,
  resolveTruncationTokens,
  resolveOutputBudget,
  DEFAULT_OUTPUT_BUDGET,
  OUTPUT_BUDGET_CEILING,
  createAgentProgressRecorder,
  createContinuationGuard,
  createResultEditCompletionGuard,
  createAgentToolCallController,
  runAgentToolCallBatch,
};
// BLOCK-109-CORE-ARCH P2 — 工具执行元数据注册表（调度分组地基）
// BLOCK-113 W1-3 — 域映射转发（index→tool-defs 边已在 arch-cycles 基线；避免 agent-runner 直连 tool-defs 生成新环）
// W10-01 — RS 领域模块迁 packs/result/ 后，内核消费面经本 barrel 单入口
// （R6：内核机器层禁直引 packs/ 具体模块）。导出新增留因：runner/loop 解直引所需。
const {
  projectResultStudioToolContext,
  createResultEditProgressRecorder,
  finalizeResultEditProgress,
} = require('../packs/result/result-context-binding');

module.exports.projectResultStudioToolContext = projectResultStudioToolContext;
module.exports.createResultEditProgressRecorder = createResultEditProgressRecorder;
module.exports.finalizeResultEditProgress = finalizeResultEditProgress;

module.exports.DOMAIN_TOOL_DEFS = require('./tool-defs').DOMAIN_TOOL_DEFS;
module.exports.TOOL_METADATA = require('../helpers/agent/tool-metadata').TOOL_METADATA;
module.exports.getToolMetadata = require('../helpers/agent/tool-metadata').getToolMetadata;
module.exports.getExecutionMetadataByName = require('../helpers/agent/tool-metadata').getToolMetadata;
module.exports.METADATA_KEYS = require('../helpers/agent/tool-metadata').METADATA_KEYS;
module.exports.ackActToken = _ackActToken;
module.exports.pendingActAcks = _pendingActAcks;
