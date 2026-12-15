'use strict';

/**
 * @petri/host-policy — Host SDK 宿主策略/审批/一次性执行准入（0.1.0-preview.0）。
 * 不依赖 petri-server/Express/用户/项目库/UI；不读取 PETRI_* env。
 */

const {
  HOST_POLICY_API_VERSION,
  POLICY_DECISIONS,
  POLICY_RULE_ACTIONS,
  APPROVAL_STATUSES,
  APPROVAL_SCOPES,
  TRUST_LEVELS,
  ACCESS_MODES,
} = require('./lib/constants.js');
const { applyTrustCeiling, createPolicyEngine } = require('./lib/policy.js');
const { createApprovalService } = require('./lib/approval.js');
const { createExecutionAdmissionService } = require('./lib/admission.js');

module.exports = {
  HOST_POLICY_API_VERSION,
  POLICY_DECISIONS,
  POLICY_RULE_ACTIONS,
  APPROVAL_STATUSES,
  APPROVAL_SCOPES,
  TRUST_LEVELS,
  ACCESS_MODES,
  applyTrustCeiling,
  createPolicyEngine,
  createApprovalService,
  createExecutionAdmissionService,
};
