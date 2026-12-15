'use strict';

/**
 * 协议模式宿主工具最终策略门（host-policy 适配；D1–D9 按 host-sdk 草案默认）。
 *
 * - 能力上限：grantedPermissions 必含工具 capability（read/write/exec）或 '*'，只收紧不放宽；
 * - 只读工具（riskTier R0 / readOnly）默认 allow；
 * - 写/执行工具（非只读）默认 approval（PETRI_KERNEL_PROTOCOL_TOOL_POLICY=approval|deny；
 *   默认 approval；deny 时直接关闭，不提供自动放行）；
 * - R3 恒 deny；决定函数同步、无 I/O（等待在审批服务）。
 */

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
  return granted.includes('*') || granted.includes(capability);
}

function decideHostToolPolicy({ entry, meta = {}, env = process.env, approvalTtlMs = 45000 } = {}) {
  if (!entry || typeof entry !== 'object') {
    return { decision: 'deny', code: 'unknown_tool', reason: 'unknown_tool', risk: null };
  }
  const risk = riskOf(entry);
  if (!capabilityGranted(meta, risk.capability)) {
    return { decision: 'deny', code: 'tool_permission_denied', reason: `missing_permission:${risk.capability}`, risk };
  }
  if (risk.riskTier === 'R3') {
    return { decision: 'deny', code: 'policy_denied', reason: 'risk_tier_r3_denied', risk };
  }
  if (risk.readOnly && risk.capability === 'read') {
    return { decision: 'allow', code: 'read_only_auto', reason: 'read_only_auto', risk };
  }
  const configured = String(env.PETRI_KERNEL_PROTOCOL_TOOL_POLICY || 'approval').trim().toLowerCase();
  if (configured === 'deny') {
    return { decision: 'deny', code: 'policy_denied', reason: 'mutating_tools_disabled', risk };
  }
  if (configured !== 'approval' && configured !== '') {
    return { decision: 'deny', code: 'policy_denied', reason: `invalid_mutating_tool_policy:${configured}`, risk };
  }
  return {
    decision: 'approval',
    code: 'approval_required',
    reason: `${risk.capability}_requires_local_approval`,
    risk,
    approval: {
      required: true,
      scope: 'once',
      ttlMs: approvalTtlMs,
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
