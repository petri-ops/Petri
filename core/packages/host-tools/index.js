'use strict';

/**
 * @petri/host-tools — Host SDK 工具 manifest/registry/通用 workspace 工具包/协议 tool_call 分发器（0.1.0-preview.0）。
 * 不依赖 petri-server/Express/项目库/G0；不读取 PETRI_* env。
 */

const {
  HOST_TOOLS_API_VERSION,
  HOST_TOOL_MANIFEST_VERSION,
  TOOL_CONTRACT_VERSION,
  TOOL_IDEMPOTENCY_MODES,
  TOOL_RISK_TIERS,
  TOOL_SIDE_EFFECTS,
  TOOL_ERROR_CODES,
  TOOL_SOURCE_KINDS,
  IDEMPOTENCY_KEY_STRATEGIES,
} = require('./lib/constants.js');
const {
  defineTool,
  validateToolManifest,
  structuredToolError,
  normalizeToolResult,
  describeExternalToolContract,
} = require('./lib/manifest.js');
const { createToolRegistry, toKernelToolRegistry } = require('./lib/registry.js');
const { createWorkspaceToolPack } = require('./lib/workspace-pack.js');
const { createProtocolToolDispatcher } = require('./lib/dispatcher.js');

module.exports = {
  HOST_TOOLS_API_VERSION,
  HOST_TOOL_MANIFEST_VERSION,
  TOOL_CONTRACT_VERSION,
  TOOL_IDEMPOTENCY_MODES,
  TOOL_RISK_TIERS,
  TOOL_SIDE_EFFECTS,
  TOOL_ERROR_CODES,
  TOOL_SOURCE_KINDS,
  IDEMPOTENCY_KEY_STRATEGIES,
  defineTool,
  validateToolManifest,
  structuredToolError,
  normalizeToolResult,
  describeExternalToolContract,
  createToolRegistry,
  toKernelToolRegistry,
  createWorkspaceToolPack,
  createProtocolToolDispatcher,
};
