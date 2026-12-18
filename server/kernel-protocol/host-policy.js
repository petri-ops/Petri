'use strict';

/**
 * 协议模式宿主工具最终策略门（host-policy 适配；D1–D9 按 host-sdk 草案默认）。
 *
 * 旧路径薄适配：规则引擎/枚举来自 @petri/host-policy，本文件只保留 Petri 协议模式
 * 的旧输出形状（decision/code/reason/risk/approval）与 PETRI_KERNEL_PROTOCOL_TOOL_POLICY
 * 开关映射，行为与原实现一致。
 */

const { createPolicyEngine } = require('../../host/packages/host-policy/index.js');

function riskOf(entry) {
  return {
    capability: entry.capability || 'read',
    readOnly: entry.readOnly !== false,
    destructive: entry.destructive === true,
    riskTier: entry.riskTier || 'R2',
    sideEffect: entry.sideEffect || 'none',
  };
}

function capabilityGranted(meta, capability) {
  const permissionInfo = meta && meta.permissions && typeof meta.permissions === 'object' ? meta.permissions : null;
  if (!permissionInfo || !Array.isArray(permissionInfo.granted)) return true;
  const granted = permissionInfo.granted.map(String);
  if (granted.includes('*') || granted.includes(capability)) return true;
  // 兼容 workspace.exec 与协议简写 exec 的等价能力名（不合并其他能力，不放宽审批）。
  if (capability === 'exec' && granted.includes('workspace.exec')) return true;
  if (capability === 'workspace.exec' && granted.includes('exec')) return true;
  return false;
}

function decideHostToolPolicy({ entry, meta = {}, env = process.env, approvalTtlMs = 45000 } = {}) {
  if (!entry || typeof entry !== 'object') {
    return { decision: 'deny', code: 'unknown_tool', reason: 'unknown_tool', risk: null };
  }
  const risk = riskOf(entry);
  if (!capabilityGranted(meta, risk.capability)) {
    return { decision: 'deny', code: 'tool_permission_denied', reason: `missing_permission:${risk.capability}`, risk };
  }
  const configured = String((env && env.PETRI_KERNEL_PROTOCOL_TOOL_POLICY) || 'approval').trim().toLowerCase();
  const invalidPolicy = configured !== 'approval' && configured !== '' && configured !== 'deny';
  const globalDeny = configured === 'deny' || invalidPolicy;
  // Q3 拍板（TOOL-2）：执行类 R3/destructive 默认显式人工审批，不能由任务权限绕过；
  // 策略只能更严（全局 deny/非法配置一律拒绝），不存在自动放行 R3 的放宽分支。
  const engine = createPolicyEngine({
    rules: [
      {
        id: 'petri-risk-r3',
        priority: 300,
        match: { riskTier: ['R3'] },
        action: globalDeny ? 'deny' : 'ask',
        reason: globalDeny
          ? (configured === 'deny' ? 'mutating_tools_disabled' : `invalid_mutating_tool_policy:${configured}`)
          : 'risk_tier_r3_requires_approval',
        requireApprovalScope: 'once',
        inputEditable: false,
      },
      { id: 'petri-read-only-auto', priority: 200, match: { readOnly: true, capability: ['read'] }, action: 'allow', reason: 'read_only_auto' },
      {
        id: 'petri-mutating',
        priority: 0,
        match: {},
        action: globalDeny ? 'deny' : 'ask',
        reason: configured === 'deny'
          ? 'mutating_tools_disabled'
          : (invalidPolicy ? `invalid_mutating_tool_policy:${configured}` : `${risk.capability}_requires_local_approval`),
        requireApprovalScope: 'once',
        inputEditable: false,
      },
    ],
    defaultDecision: 'approval',
    defaultApprovalTtlMs: Number.isInteger(approvalTtlMs) && approvalTtlMs > 0 ? approvalTtlMs : 45000,
  });
  const decision = engine.decide({
    tool: {
      name: String(entry.name || ''),
      contract: {
        capability: risk.capability,
        readOnly: risk.readOnly,
        destructive: risk.destructive,
        needsApproval: entry.needsApproval === true,
        riskTier: risk.riskTier,
        sideEffect: risk.sideEffect,
      },
    },
    args: {},
  });
  if (decision.decision === 'deny') {
    return { decision: 'deny', code: 'policy_denied', reason: decision.reason, risk };
  }
  if (decision.decision === 'allow') {
    return { decision: 'allow', code: 'read_only_auto', reason: 'read_only_auto', risk };
  }
  return {
    decision: 'approval',
    code: 'approval_required',
    reason: decision.reason,
    risk,
    approval: {
      required: true,
      scope: 'once',
      ttlMs: decision.approval && decision.approval.ttlMs ? decision.approval.ttlMs : (Number.isInteger(approvalTtlMs) && approvalTtlMs > 0 ? approvalTtlMs : 45000),
      editable: false,
      guardKey: `tool:${entry.name}`,
    },
  };
}

module.exports = {
  decideHostToolPolicy,
  riskOf,
  capabilityGranted,
};
