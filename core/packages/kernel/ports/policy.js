'use strict';

const { portError } = require('./errors');

const POLICY_PORT_NAME = 'Policy';
const POLICY_PORT_VERSION = 1;
const POLICY_DECISIONS = Object.freeze(['allow', 'approval', 'deny']);

function assertPolicy(policy) {
  if (!policy || typeof policy !== 'object' || typeof policy.evaluate !== 'function') {
    throw portError('invalid_port', 'Policy.evaluate must be a function', { port: POLICY_PORT_NAME });
  }
  return true;
}

function evaluatePolicy(policy, input = {}) {
  assertPolicy(policy);
  const result = policy.evaluate(input);
  if (!result || typeof result !== 'object' || !POLICY_DECISIONS.includes(result.decision)) {
    throw portError('invalid_policy_decision', 'Policy.evaluate must return allow|approval|deny', { port: POLICY_PORT_NAME });
  }
  return {
    decision: result.decision,
    reason: typeof result.reason === 'string' ? result.reason : '',
  };
}

function assertApprovalHandler(handler) {
  if (!handler || typeof handler !== 'object' || typeof handler.requestApproval !== 'function') {
    throw portError('invalid_port', 'ApprovalHandler.requestApproval must be a function', { port: 'Approval' });
  }
  return true;
}

async function requestApprovalDecision(handler, input = {}) {
  assertApprovalHandler(handler);
  const result = await handler.requestApproval(input);
  if (!result || typeof result !== 'object') {
    throw portError('invalid_approval_result', 'requestApproval must return an object', { port: 'Approval' });
  }
  return {
    approved: result.approved === true,
    reason: typeof result.reason === 'string' ? result.reason : '',
  };
}

function assertChildPermission(childPermissions, parentPermissions) {
  if (!Array.isArray(parentPermissions)) {
    throw portError('invalid_permissions', 'parentPermissions must be an array');
  }
  const parent = new Set(parentPermissions.map(String));
  const child = Array.isArray(childPermissions) ? childPermissions.map(String) : [];
  if (parent.has('*')) return true;
  const escalated = child.filter((permission) => !parent.has(permission));
  if (escalated.length) {
    throw portError('permission_escalation', `Child permissions exceed parent: ${escalated.join(', ')}`, { escalated });
  }
  return true;
}

module.exports = {
  POLICY_PORT_NAME,
  POLICY_PORT_VERSION,
  POLICY_DECISIONS,
  assertPolicy,
  evaluatePolicy,
  assertApprovalHandler,
  requestApprovalDecision,
  assertChildPermission,
};
