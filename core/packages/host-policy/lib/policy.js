'use strict';

const {
  POLICY_DECISIONS, POLICY_RULE_ACTIONS, APPROVAL_SCOPES, TRUST_LEVELS,
  ACCESS_MODES, TOOL_RISK_TIERS, TOOL_SIDE_EFFECTS,
} = require('./constants.js');
const { policyError, nowMs, toIso } = require('./common.js');
const { createExecutionAdmissionService } = require('./admission.js');

const MUTATING_MODES = new Set(['workspace-write', 'full']);

function applyTrustCeiling(accessMode, level) {
  const mode = typeof accessMode === 'string' ? accessMode : String(accessMode || '');
  if (level !== 'untrusted') return mode;
  return MUTATING_MODES.has(mode) ? 'read' : mode;
}

function isStringArrayOrString(value) {
  if (typeof value === 'string') return true;
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function validateRule(rule, index) {
  const prefix = `rules[${index}]`;
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw policyError('policy_rule_invalid', `${prefix} must be an object`);
  if (typeof rule.id !== 'string' || !rule.id.trim()) throw policyError('policy_rule_invalid', `${prefix}.id must be a non-empty string`);
  if (!POLICY_RULE_ACTIONS.includes(rule.action)) throw policyError('policy_rule_invalid', `${prefix}.action is invalid: ${String(rule.action)}`);
  if (rule.priority !== undefined && (typeof rule.priority !== 'number' || !Number.isFinite(rule.priority))) {
    throw policyError('policy_rule_invalid', `${prefix}.priority must be a finite number`);
  }
  const match = rule.match;
  if (!match || typeof match !== 'object' || Array.isArray(match)) throw policyError('policy_rule_invalid', `${prefix}.match must be an object`);
  if (match.toolName !== undefined && !isStringArrayOrString(match.toolName)) throw policyError('policy_rule_invalid', `${prefix}.match.toolName must be string|string[]`);
  if (match.capability !== undefined && !isStringArrayOrString(match.capability)) throw policyError('policy_rule_invalid', `${prefix}.match.capability must be string|string[]`);
  if (match.riskTier !== undefined) {
    if (!Array.isArray(match.riskTier) || !match.riskTier.every((item) => TOOL_RISK_TIERS.includes(item))) {
      throw policyError('policy_rule_invalid', `${prefix}.match.riskTier must be an array of known values`);
    }
  }
  if (match.sideEffect !== undefined) {
    if (!Array.isArray(match.sideEffect) || !match.sideEffect.every((item) => TOOL_SIDE_EFFECTS.includes(item))) {
      throw policyError('policy_rule_invalid', `${prefix}.match.sideEffect must be an array of known values`);
    }
  }
  if (match.readOnly !== undefined && typeof match.readOnly !== 'boolean') throw policyError('policy_rule_invalid', `${prefix}.match.readOnly must be boolean`);
  if (rule.requireApprovalScope !== undefined && !APPROVAL_SCOPES.includes(rule.requireApprovalScope)) {
    throw policyError('policy_rule_invalid', `${prefix}.requireApprovalScope is invalid`);
  }
}

function matchesText(condition, actual) {
  if (condition === undefined) return true;
  if (Array.isArray(condition)) return condition.includes(actual);
  return condition === actual;
}

function ruleMatches(rule, info) {
  const match = rule.match;
  if (!matchesText(match.toolName, info.toolName)) return false;
  if (!matchesText(match.capability, info.capability)) return false;
  if (match.riskTier !== undefined && !match.riskTier.includes(info.riskTier)) return false;
  if (match.sideEffect !== undefined && !match.sideEffect.includes(info.sideEffect)) return false;
  if (match.readOnly !== undefined && match.readOnly !== info.readOnly) return false;
  return true;
}

function normalizeRisk(input) {
  const tool = input.tool && typeof input.tool === 'object' ? input.tool : {};
  const manifest = tool.manifest && typeof tool.manifest === 'object' ? tool.manifest : {};
  const permission = manifest.permission && typeof manifest.permission === 'object' ? manifest.permission : {};
  const contract = tool.contract && typeof tool.contract === 'object' ? tool.contract : {};
  const capability = String(permission.capability || contract.capability || 'read');
  const readOnly = typeof permission.readOnly === 'boolean'
    ? permission.readOnly
    : (typeof contract.readOnly === 'boolean' ? contract.readOnly : true);
  const destructive = permission.destructive === true || contract.destructive === true;
  const riskTierRaw = permission.riskTier || contract.riskTier || 'R2';
  const riskTier = TOOL_RISK_TIERS.includes(riskTierRaw) ? riskTierRaw : 'R2';
  const sideEffectRaw = permission.sideEffect || contract.sideEffect || (readOnly ? 'none' : 'state-write');
  const sideEffect = TOOL_SIDE_EFFECTS.includes(sideEffectRaw) ? sideEffectRaw : (readOnly ? 'none' : 'state-write');
  const needsApproval = permission.needsApproval === true || contract.needsApproval === true;
  return {
    toolName: String(tool.name || manifest.name || ''),
    risk: { capability, readOnly, destructive, riskTier, sideEffect },
    needsApproval,
  };
}

function createPolicyEngine(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw policyError('invalid_policy_input', 'Policy engine options must be an object');
  }
  const rules = Array.isArray(options.rules) ? options.rules.map((rule, index) => {
    validateRule(rule, index);
    return { rule, index };
  }) : [];
  if (options.defaultDecision !== undefined && !['allow', 'approval', 'deny'].includes(options.defaultDecision)) {
    throw policyError('policy_rule_invalid', `defaultDecision is invalid: ${String(options.defaultDecision)}`);
  }
  const defaultTtlMs = Number.isInteger(options.defaultApprovalTtlMs) && options.defaultApprovalTtlMs > 0 ? options.defaultApprovalTtlMs : 10 * 60 * 1000;
  const clock = typeof options.clock === 'function' ? options.clock : () => new Date();
  const onDecision = typeof options.onDecision === 'function' ? options.onDecision : null;
  const admission = createExecutionAdmissionService(options.admission || {});
  const orderedRules = rules.slice().sort((a, b) => {
    const pa = typeof a.rule.priority === 'number' ? a.rule.priority : 0;
    const pb = typeof b.rule.priority === 'number' ? b.rule.priority : 0;
    return pb - pa || a.index - b.index;
  });

  function approvalFields(scope, editable, reason) {
    return {
      required: true,
      scope: scope || 'once',
      ttlMs: defaultTtlMs,
      editable: editable === true,
      guardKey: null,
      reason,
    };
  }

  function decide(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || !input.tool || typeof input.tool !== 'object') {
      throw policyError('invalid_policy_input', 'Policy input requires tool object');
    }
    const normalized = normalizeRisk(input);
    const risk = normalized.risk;
    const toolName = normalized.toolName;
    const context = input.context && typeof input.context === 'object' ? input.context : {};
    const accessMode = context.accessMode || 'full';
    const trustLevel = context.trustLevel || 'inherit';
    const effectiveMode = applyTrustCeiling(accessMode, trustLevel);
    const trustCeilingApplied = effectiveMode !== accessMode;
    const mutating = !risk.readOnly || risk.sideEffect !== 'none';
    const make = (decision, code, reason, extra = {}) => {
      const result = {
        decision,
        reason,
        code,
        risk: { ...risk },
        ...extra,
      };
      if (result.approval) {
        result.approval = {
          ...result.approval,
          guardKey: result.approval.guardKey || `tool:${toolName}`,
          ttlMs: result.approval.ttlMs || defaultTtlMs,
        };
      }
      const record = { at: toIso(clock ? nowMs(clock) : Date.now()), input, decision: result };
      if (onDecision) {
        try {
          const maybe = onDecision(record);
          if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
        } catch { /* audit callbacks must not break policy decisions */ }
      }
      return result;
    };

    if (Array.isArray(context.grantedPermissions)) {
      const granted = context.grantedPermissions.map(String);
      if (!granted.includes('*') && !granted.includes(risk.capability)) {
        return make('deny', 'capability_not_granted', `capability_not_granted:${risk.capability}`);
      }
    }
    if (trustCeilingApplied && mutating) {
      return make('deny', 'trust_ceiling_read_only', 'trust_ceiling_read_only');
    }
    if ((effectiveMode === 'read' || effectiveMode === 'plan') && mutating) {
      return make('deny', trustCeilingApplied ? 'trust_ceiling_read_only' : 'access_mode_read_only', trustCeilingApplied ? 'trust_ceiling_read_only' : 'access_mode_read_only');
    }

    const matchInfo = { toolName, capability: risk.capability, riskTier: risk.riskTier, sideEffect: risk.sideEffect, readOnly: risk.readOnly };
    for (const item of orderedRules) {
      if (!ruleMatches(item.rule, matchInfo)) continue;
      const rule = item.rule;
      if (rule.action === 'allow') {
        return make('allow', 'policy_allow', rule.reason || 'policy_allowed', { matchedRuleId: rule.id });
      }
      if (rule.action === 'deny') {
        return make('deny', 'policy_rule_denied', rule.reason || 'policy_rule_denied', { matchedRuleId: rule.id });
      }
      if (rule.action === 'observe') {
        return make('allow', 'policy_observe', rule.reason || 'policy_observe', { observation: true, matchedRuleId: rule.id });
      }
      return make('approval', 'policy_ask', rule.reason || 'policy_approval_required', {
        matchedRuleId: rule.id,
        approval: approvalFields(rule.requireApprovalScope || 'once', rule.inputEditable !== false, rule.reason || 'policy_approval_required'),
      });
    }

    const fallback = options.defaultDecision || (risk.readOnly ? 'allow' : 'approval');
    if (fallback === 'allow') return make('allow', 'policy_allow', 'default_allow');
    if (fallback === 'deny') return make('deny', 'policy_rule_denied', 'default_deny');
    return make('approval', 'policy_ask', 'default_approval', {
      approval: approvalFields('once', true, 'default_approval'),
    });
  }

  function evaluate(input = {}) {
    const decision = decide(input);
    return { decision: decision.decision, reason: decision.reason };
  }

  return {
    apiVersion: 1,
    decide,
    evaluate,
    admission,
  };
}

module.exports = { applyTrustCeiling, createPolicyEngine, POLICY_DECISIONS, TRUST_LEVELS, ACCESS_MODES };
