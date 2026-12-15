'use strict';

/**
 * helpers/harness/approval-tiers.js — Harness v2 审批分级纯函数。
 *
 * 三档语义（P1-01）：
 *   read        → 只读自动放行（不改既有策略；仅为调用打统一档位标签）
 *   write       → 写入/执行：按用户规则 / 工具策略 / 访问档位决定是否审批
 *   destructive → 破坏确认：动态防护、R3、MCP destructiveHint 一律需确认
 * 用户规则优先解释（first-match 已在 policy 层生效，本模块只读同一匹配结果）。
 * 纯函数零 I/O；不改既有 allow/deny 判定，只补结构化档位与可解释文本。
 */

const TIERS = Object.freeze({ READ: 'read', WRITE: 'write', DESTRUCTIVE: 'destructive' });
const REQUIREMENTS = Object.freeze({ AUTO: 'auto', APPROVAL: 'approval', CONFIRM: 'confirm', DENY: 'deny' });

function classifyApprovalTier({ mutating = false, contract = null, guard = null, mcpApproval = null, userRule = null } = {}) {
  const guardFlagged = Boolean(guard && guard.flagged === true);
  const riskR3 = Boolean(contract && contract.riskTier === 'R3');
  const mcpDestructive = Boolean(mcpApproval && mcpApproval.destructive === true);
  if (guardFlagged || riskR3 || mcpDestructive) {
    let reasonCode = 'destructive_risk';
    if (guardFlagged) reasonCode = `guard:${guard.dimension || 'dynamic'}`;
    else if (riskR3) reasonCode = 'risk_r3';
    else if (mcpDestructive) reasonCode = 'mcp_destructive';
    return { tier: TIERS.DESTRUCTIVE, requirement: REQUIREMENTS.CONFIRM, reasonCode };
  }
  if (mutating) {
    const rule = userRule && userRule.rule ? userRule.rule : null;
    if (rule) {
      if (rule.action === 'allow') return { tier: TIERS.WRITE, requirement: REQUIREMENTS.AUTO, reasonCode: 'user_rule_allow', ruleId: rule.id };
      if (rule.action === 'observe') return { tier: TIERS.WRITE, requirement: REQUIREMENTS.AUTO, reasonCode: 'user_rule_observe', ruleId: rule.id };
      if (rule.action === 'deny') return { tier: TIERS.WRITE, requirement: REQUIREMENTS.DENY, reasonCode: 'user_rule_denied', ruleId: rule.id };
      if (rule.action === 'require-ack') return { tier: TIERS.WRITE, requirement: REQUIREMENTS.APPROVAL, reasonCode: 'user_rule_require_ack', ruleId: rule.id };
    }
    return { tier: TIERS.WRITE, requirement: REQUIREMENTS.APPROVAL, reasonCode: 'write_policy' };
  }
  return { tier: TIERS.READ, requirement: REQUIREMENTS.AUTO, reasonCode: 'read_only_auto' };
}

function explainTier(info, { guard = null, userRule = null, toolName = '', mcpApproval = null } = {}) {
  const tier = info && info.tier;
  if (tier === TIERS.READ) return `只读调用自动放行（${toolName || 'read'}）；无需人工确认`;
  if (tier === TIERS.DESTRUCTIVE) {
    if (guard && guard.detail) return `破坏级确认：${guard.detail}；需用户确认后才能执行`;
    if (mcpApproval && mcpApproval.serverId) {
      return `破坏级确认：MCP 服务「${mcpApproval.serverId}」声明 destructiveHint（可能不可逆）；需用户确认`;
    }
    return '破坏级确认：高风险不可逆操作需用户确认';
  }
  const rule = userRule && userRule.rule ? userRule.rule : null;
  if (rule) {
    if (rule.action === 'require-ack') return `写入审批：用户规则「${rule.id}」要求确认后放行`;
    if (rule.action === 'deny') return `写入拒绝：用户规则「${rule.id}」禁止该调用`;
    if (rule.action === 'allow') return `写入自动：用户规则「${rule.id}」已显式放行`;
    if (rule.action === 'observe') return `写入自动（观察）：用户规则「${rule.id}」命中，仅记录`;
  }
  return '写入审批：写/执行类调用按访问档位与策略判定是否需要人工确认';
}

/** decision 结果附加字段：拦截/放行都可携带，供审批卡与可观测面消费。 */
function tierFields(info, context = {}) {
  if (!info) return {};
  return {
    approvalTier: info.tier,
    tierRequirement: info.requirement,
    tierReasonCode: info.reasonCode,
    tierExplanation: explainTier(info, context),
  };
}

module.exports = {
  TIERS,
  REQUIREMENTS,
  classifyApprovalTier,
  explainTier,
  tierFields,
};
