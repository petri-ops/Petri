'use strict';

const HOST_POLICY_API_VERSION = 1;
const POLICY_DECISIONS = Object.freeze(['allow', 'approval', 'deny']);
const POLICY_RULE_ACTIONS = Object.freeze(['allow', 'ask', 'deny', 'observe']);
const APPROVAL_STATUSES = Object.freeze(['pending', 'approved', 'denied', 'expired', 'cancelled']);
const APPROVAL_SCOPES = Object.freeze(['once', 'task', 'always']);
const TRUST_LEVELS = Object.freeze(['inherit', 'trusted', 'untrusted']);
const ACCESS_MODES = Object.freeze(['read', 'plan', 'workspace-write', 'full']);
const TOOL_RISK_TIERS = Object.freeze(['R0', 'R1', 'R2', 'R3']);
const TOOL_SIDE_EFFECTS = Object.freeze(['none', 'state-write', 'workspace-write', 'execution', 'external-request']);

module.exports = {
  HOST_POLICY_API_VERSION,
  POLICY_DECISIONS,
  POLICY_RULE_ACTIONS,
  APPROVAL_STATUSES,
  APPROVAL_SCOPES,
  TRUST_LEVELS,
  ACCESS_MODES,
  TOOL_RISK_TIERS,
  TOOL_SIDE_EFFECTS,
};
