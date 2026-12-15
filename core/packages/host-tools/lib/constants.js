'use strict';

const HOST_TOOLS_API_VERSION = 1;
const HOST_TOOL_MANIFEST_VERSION = 1;
const TOOL_CONTRACT_VERSION = '2.0';
const TOOL_IDEMPOTENCY_MODES = Object.freeze({
  PURE: 'pure',
  KEYED: 'keyed',
  IDEMPOTENT: 'idempotent',
  NON_IDEMPOTENT: 'non-idempotent',
});
const TOOL_RISK_TIERS = Object.freeze(['R0', 'R1', 'R2', 'R3']);
const TOOL_SIDE_EFFECTS = Object.freeze(['none', 'state-write', 'workspace-write', 'execution', 'external-request']);
const TOOL_ERROR_CODES = Object.freeze([
  'invalid_arguments', 'unknown_tool', 'permission_denied', 'approval_required',
  'tool_cancelled', 'tool_failed', 'timeout', 'external_error',
]);
const TOOL_SOURCE_KINDS = Object.freeze(['host', 'mcp', 'skill', 'pack']);
const IDEMPOTENCY_KEY_STRATEGIES = Object.freeze(['none', 'hash(name+args)', 'state-based', 'explicit-confirmation']);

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
};
