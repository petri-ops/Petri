'use strict';

/**
 * agent-tools/tool-contract-v2.js — UPG-P1-03 工具契约 2.0 单一侧车（不改模型可见 schema）。
 *
 * 在既有四表（TOOL_DEFS / TOOL_METADATA / registry CONTRACTS / TOOL_REGISTRY）之上
 * 提供统一查询面：
 *   - schema：来自 TOOL_DEFS（本模块不复制/不改写 schema）
 *   - permission：readOnly/destructive/needsApproval/riskLevel + riskTier/sideEffect/resources
 *     + capability 能力声明（派生规则见 capabilityOf）
 *   - idempotency：pure / keyed / idempotent / non-idempotent（新事实，单一来源）
 *   - errorModel：统一结构化错误（invalid_arguments / permission_denied / tool_failed …）
 *   - audit/replay：审计记录 + 可回放计划（仅 pure/keyed/idempotent 自动回放；
 *     non-idempotent 需显式确认）
 * 兼容层：MCP / skills / packs 无静态 TOOL_DEFS 时以 describeExternalToolContract
 * 给同一形状（保守缺省：串行、需审批、non-idempotent）。
 */

const crypto = require('node:crypto');
const { redactSensitiveValue } = require('../../host/packages/kernel/lib/redaction.js');
const { TOOL_DEFS, DOMAIN_TOOL_DEFS } = require('./tool-defs');
const metadataMod = require('../helpers/agent/tool-metadata');
const tiers = require('./tool-surface-tiers');
const providerNames = require('../../host/packages/kernel/agent/provider-tool-names.js');

const CONTRACT_V2_SCHEMA = 'tool-contract-v2';
const CONTRACT_V2_VERSION = '2.0';

const IDEMPOTENCY_MODES = Object.freeze({
  PURE: 'pure',
  KEYED: 'keyed',
  IDEMPOTENT: 'idempotent',
  NON_IDEMPOTENT: 'non-idempotent',
});
const IDEMPOTENCY_MODE_SET = new Set(Object.values(IDEMPOTENCY_MODES));

// 仅声明无法由既有元数据推导的新事实：幂等性。未在表内的工具按保守缺省推导：
// readOnly → pure；其余 → non-idempotent。
const IDEMPOTENCY_OVERRIDES = Object.freeze({
  workspace_write: IDEMPOTENCY_MODES.KEYED,
  workspace_replace: IDEMPOTENCY_MODES.KEYED,
  workspace_exec: IDEMPOTENCY_MODES.KEYED,
  todo_write: IDEMPOTENCY_MODES.IDEMPOTENT,
  process_stop: IDEMPOTENCY_MODES.IDEMPOTENT,
});

const ERROR_MODEL = Object.freeze({
  version: '2.0',
  codes: Object.freeze([
    'invalid_arguments',
    'unknown_tool',
    'permission_denied',
    'approval_required',
    'tool_cancelled',
    'tool_failed',
    'timeout',
    'external_error',
  ]),
  retryable: Object.freeze(['tool_failed', 'timeout', 'external_error']),
});

const DOMAIN_BY_NAME = new Map();
for (const [domain, defs] of Object.entries(DOMAIN_TOOL_DEFS)) {
  for (const def of defs || []) {
    const n = def && def.function && def.function.name;
    if (n) DOMAIN_BY_NAME.set(n, domain);
  }
}
const DEF_BY_NAME = new Map(TOOL_DEFS.map((t) => [t.function.name, t]));

function canonicalName(name) {
  return providerNames.fromProviderToolName(String(name || ''));
}

function registryContract(name) {
  try {
    return require('./registry').getToolContract(name) || {};
  } catch {
    return {};
  }
}

function capabilityOf(name, meta, contract, domain) {
  const suffix = meta && meta.readOnly ? 'read' : 'write';
  if (name.startsWith('workspace_') || name.startsWith('process_') || name.startsWith('resident_')) {
    if (meta && meta.readOnly) return 'workspace.read';
    return contract && contract.sideEffect === 'execution' ? 'workspace.exec' : 'workspace.write';
  }
  if (name.startsWith('web_')) return 'network.egress';
  if (name.startsWith('browser_')) return meta && meta.readOnly ? 'browser.read' : 'browser.control';
  if (name.startsWith('knowledge_')) return `knowledge.${suffix}`;
  if (name.startsWith('result_') || name.startsWith('artifact_')) return `result.${suffix}`;
  if (name.startsWith('skill_')) return 'skill.invoke';
  if (name.startsWith('model3d_')) return `model3d.${suffix}`;
  if (name.startsWith('generate.')) return 'media.generate';
  if (name.startsWith('computer_')) return `computer.${suffix}`;
  if (name.startsWith('mcp_')) return 'mcp.call';
  if (['spawn_agent', 'wait_agent', 'list_agents', 'interrupt_agent', 'send_message', 'followup_task', 'read_agent_journal', 'run_workflow', 'ask_user_question'].includes(name)) {
    return 'agent.orchestration';
  }
  if (['plan', 'todo_write', 'create_goal', 'get_goal', 'update_goal'].includes(name)) return 'agent.state';
  if (name === 'system_info') return 'system.info';
  if (name === 'read_image' || name === 'read_video') return 'media.read';
  if (name === 'search' || name === 'query' || name === 'read_page') return 'retrieval.read';
  if (name === 'run_tool') return 'tool.job';
  return `${domain || 'core'}.${suffix}`;
}

function idempotencyFor(name, meta) {
  const override = Object.getOwnPropertyDescriptor(IDEMPOTENCY_OVERRIDES, name)?.value;
  if (override) return override;
  if (meta && meta.readOnly) return IDEMPOTENCY_MODES.PURE;
  return IDEMPOTENCY_MODES.NON_IDEMPOTENT;
}

function replayKeyFor(name, args) {
  return crypto.createHash('sha256').update(JSON.stringify([canonicalName(name), args || {}])).digest('hex');
}

function schemaSummary(def) {
  const schema = def && def.function && def.function.parameters;
  if (!schema || typeof schema !== 'object') return { ok: false, type: null, required: [], propertyKeys: [] };
  const required = Array.isArray(schema.required) ? schema.required.slice() : [];
  const propertyKeys = schema.properties && typeof schema.properties === 'object'
    ? Object.keys(schema.properties)
    : [];
  return { ok: schema.type === 'object', type: schema.type || null, required, propertyKeys };
}

function contractErrorModel() {
  return {
    version: ERROR_MODEL.version,
    codes: [...ERROR_MODEL.codes],
    retryable: [...ERROR_MODEL.retryable],
  };
}

/**
 * 内置工具统一契约（v2）。未知工具返回 null。
 * @param {string} rawName 规范名或 provider 投影名
 */
function getToolContractV2(rawName) {
  const name = canonicalName(rawName);
  const def = DEF_BY_NAME.get(name);
  if (!def) return null;
  const meta = metadataMod.getToolMetadata(name);
  const contract = registryContract(name);
  const domain = DOMAIN_BY_NAME.get(name) || 'unknown';
  const schema = schemaSummary(def);
  const idempotencyMode = idempotencyFor(name, meta);
  const permission = {
    capability: capabilityOf(name, meta, contract, domain),
    readOnly: Boolean(meta.readOnly),
    destructive: Boolean(meta.destructive),
    concurrentSafe: Boolean(meta.concurrentSafe),
    needsApproval: Boolean(meta.needsApproval),
    riskLevel: meta.riskLevel || 'high',
    riskTier: contract.riskTier || 'R0',
    sideEffect: contract.sideEffect || 'none',
    resources: Array.isArray(contract.resources) ? [...contract.resources] : [],
    timeoutMs: meta.timeoutMs == null ? null : meta.timeoutMs,
    cancellable: contract.cancellable === true,
  };
  return Object.freeze({
    schemaVersion: CONTRACT_V2_SCHEMA,
    version: CONTRACT_V2_VERSION,
    name,
    requestedName: String(rawName || name),
    kind: 'builtin',
    tier: tiers.tierOf(name),
    domain,
    pack: tiers.packOf(domain),
    schema: Object.freeze({ ...schema, required: Object.freeze(schema.required), propertyKeys: Object.freeze(schema.propertyKeys) }),
    schemaRef: 'TOOL_DEFS',
    permission: Object.freeze(permission),
    idempotency: Object.freeze({
      mode: idempotencyMode,
      replayable: idempotencyMode !== IDEMPOTENCY_MODES.NON_IDEMPOTENT,
      keyStrategy: idempotencyMode === IDEMPOTENCY_MODES.KEYED
        ? 'hash(name+args)'
        : idempotencyMode === IDEMPOTENCY_MODES.PURE
          ? 'none'
          : idempotencyMode === IDEMPOTENCY_MODES.IDEMPOTENT ? 'state-based' : 'explicit-confirmation',
    }),
    errorModel: contractErrorModel(),
    audit: Object.freeze({
      eventTypes: Object.freeze(['tool_call', 'tool_result']),
      traceStore: true,
      replayable: idempotencyMode !== IDEMPOTENCY_MODES.NON_IDEMPOTENT,
    }),
  });
}

/**
 * MCP / skills / packs 外部工具的保守统一契约（无静态 TOOL_DEFS 时）。
 * @param {{name:string, kind?:'mcp'|'skill'|'pack', schema?:object, permission?:object}} input
 */
function describeExternalToolContract(input = {}) {
  const rawName = String(input.name || '');
  const kind = ['mcp', 'skill', 'pack'].includes(input.kind) ? input.kind : 'mcp';
  const permissionIn = input.permission && typeof input.permission === 'object' ? input.permission : {};
  const readOnly = permissionIn.readOnly === true;
  const override = Object.getOwnPropertyDescriptor(IDEMPOTENCY_OVERRIDES, rawName)?.value;
  const mode = override || (readOnly ? IDEMPOTENCY_MODES.PURE : IDEMPOTENCY_MODES.NON_IDEMPOTENT);
  const schema = input.schema && typeof input.schema === 'object'
    ? schemaSummary({ function: { parameters: input.schema } })
    : { ok: false, type: null, required: [], propertyKeys: [] };
  const capability = permissionIn.capability
    || (kind === 'mcp' ? 'mcp.call' : kind === 'skill' ? 'skill.invoke' : 'pack.invoke');
  return Object.freeze({
    schemaVersion: CONTRACT_V2_SCHEMA,
    version: CONTRACT_V2_VERSION,
    name: rawName,
    requestedName: rawName,
    kind,
    tier: 'external',
    domain: kind,
    pack: kind,
    schema: Object.freeze({ ...schema, required: Object.freeze(schema.required), propertyKeys: Object.freeze(schema.propertyKeys) }),
    schemaRef: input.schema ? 'provided' : 'none',
    permission: Object.freeze({
      capability,
      readOnly,
      destructive: permissionIn.destructive === true,
      concurrentSafe: readOnly && permissionIn.concurrentSafe !== false,
      needsApproval: permissionIn.needsApproval !== false,
      riskLevel: permissionIn.riskLevel || 'high',
      riskTier: permissionIn.riskTier || 'R2',
      sideEffect: permissionIn.sideEffect || (readOnly ? 'external-request' : 'state-write'),
      resources: Array.isArray(permissionIn.resources) ? [...permissionIn.resources] : [],
      timeoutMs: permissionIn.timeoutMs == null ? null : permissionIn.timeoutMs,
      cancellable: permissionIn.cancellable === true,
    }),
    idempotency: Object.freeze({
      mode,
      replayable: mode !== IDEMPOTENCY_MODES.NON_IDEMPOTENT,
      keyStrategy: mode === IDEMPOTENCY_MODES.PURE ? 'none' : mode === IDEMPOTENCY_MODES.KEYED ? 'hash(name+args)' : 'explicit-confirmation',
    }),
    errorModel: contractErrorModel(),
    audit: Object.freeze({
      eventTypes: Object.freeze(['tool_call', 'tool_result']),
      traceStore: false,
      replayable: mode !== IDEMPOTENCY_MODES.NON_IDEMPOTENT,
    }),
  });
}

function structuredToolError({ code = 'tool_failed', message = '', tool = null, details = null, retryable } = {}) {
  const retryableByCode = ERROR_MODEL.retryable.includes(code);
  return Object.freeze({
    code: String(code),
    message: String(message || code),
    tool: tool ? String(tool) : null,
    retryable: retryable === undefined ? retryableByCode : retryable === true,
    details: details || null,
  });
}

function validateArgsForSchema(args, schema) {
  if (!schema || typeof schema !== 'object') return [];
  try {
    const { validateToolArguments } = require('./agent-tool-interceptor');
    if (typeof validateToolArguments === 'function') return validateToolArguments(args, schema);
  } catch { /* fallback below */ }
  return [];
}

/**
 * 统一调用协议入口（兼容内置 / skill / MCP / pack 外部 schema）。
 * @param {{name:string, arguments?:object|string, callId?:string, source?:string}} invocation
 * @param {{schema?:object, contract?:object, describeExternal?:object}} [opts]
 * @returns {{ok:boolean, protocol:string, name?:string, args?:object, callId?:string|null, source?:string, contract?:object, error?:object}}
 */
function normalizeToolInvocation(invocation = {}, opts = {}) {
  const protocol = CONTRACT_V2_SCHEMA;
  const rawName = canonicalName(invocation.name);
  if (!rawName) {
    return {
      ok: false,
      protocol,
      error: structuredToolError({ code: 'unknown_tool', message: '缺少工具名', tool: null }),
    };
  }
  let args = invocation.arguments;
  if (typeof args === 'string') {
    try {
      args = args.trim() === '' ? {} : JSON.parse(args);
    } catch {
      return {
        ok: false,
        protocol,
        name: rawName,
        error: structuredToolError({
          code: 'invalid_arguments', message: '工具参数不是合法 JSON', tool: rawName,
          details: [{ path: '$', code: 'invalid_json' }],
        }),
      };
    }
  }
  if (args == null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) {
    return {
      ok: false,
      protocol,
      name: rawName,
      error: structuredToolError({
        code: 'invalid_arguments', message: '工具参数必须是 JSON 对象', tool: rawName,
        details: [{ path: '$', code: 'expected_object' }],
      }),
    };
  }
  const builtinDef = DEF_BY_NAME.get(rawName);
  const builtinContract = builtinDef ? getToolContractV2(rawName) : null;
  const externalContract = !builtinContract && (opts.contract || opts.schema || opts.describeExternal)
    ? describeExternalToolContract({
        name: rawName,
        kind: opts.describeExternal?.kind,
        schema: opts.schema || opts.describeExternal?.schema,
        permission: opts.contract?.permission || opts.describeExternal?.permission,
      })
    : null;
  const contract = builtinContract || externalContract;
  if (!contract || !builtinDef && !opts.schema && !opts.describeExternal) {
    return {
      ok: false,
      protocol,
      name: rawName,
      error: structuredToolError({ code: 'unknown_tool', message: `未知工具：${rawName}`, tool: rawName }),
    };
  }
  const schema = builtinDef ? builtinDef.function.parameters : (opts.schema || opts.describeExternal?.schema);
  if (schema) {
    const errors = validateArgsForSchema(args, schema);
    if (errors.length > 0) {
      return {
        ok: false,
        protocol,
        name: rawName,
        error: structuredToolError({
          code: 'invalid_arguments', message: '工具参数不符合 schema', tool: rawName, details: errors,
        }),
      };
    }
  }
  return {
    ok: true,
    protocol,
    name: rawName,
    args,
    callId: invocation.callId || null,
    source: invocation.source || 'agent',
    contract,
  };
}

function buildToolAuditRecord({ name, args, result, traceId = null, callId = null, source = 'agent' } = {}) {
  const contract = getToolContractV2(name) || describeExternalToolContract({ name, kind: 'mcp' });
  const redactedArgs = redactSensitiveValue(args || {});
  let argsSummary;
  try { argsSummary = JSON.stringify(redactedArgs); } catch { argsSummary = '[unserializable]'; }
  return Object.freeze({
    schemaVersion: CONTRACT_V2_SCHEMA,
    traceId,
    callId,
    tool: contract.name,
    source,
    capability: contract.permission.capability,
    idempotency: contract.idempotency.mode,
    replayKey: contract.idempotency.mode === IDEMPOTENCY_MODES.KEYED ? replayKeyFor(contract.name, args) : null,
    permission: Object.freeze({
      readOnly: contract.permission.readOnly,
      destructive: contract.permission.destructive,
      needsApproval: contract.permission.needsApproval,
      riskTier: contract.permission.riskTier,
      sideEffect: contract.permission.sideEffect,
    }),
    argsSummary: String(argsSummary).slice(0, 1200),
    status: (result && result.status) || null,
    terminationReason: (result && result.terminationReason) || null,
    durationMs: result && Number.isFinite(result.durationMs) ? result.durationMs : null,
  });
}

/**
 * 回放计划：纯读/幂等/keyed 可自动重放；non-idempotent 必须显式确认；未知工具阻断。
 */
function buildReplayPlan(records = []) {
  const steps = [];
  let replayableCount = 0;
  let blockedCount = 0;
  let confirmationCount = 0;
  for (const rec of Array.isArray(records) ? records : []) {
    const name = canonicalName(rec && (rec.tool || rec.name));
    const contract = getToolContractV2(name);
    if (!contract) {
      blockedCount += 1;
      steps.push(Object.freeze({ tool: name || null, action: 'blocked', reason: 'unknown_tool', replayKey: null }));
      continue;
    }
    const mode = contract.idempotency.mode;
    if (mode === IDEMPOTENCY_MODES.NON_IDEMPOTENT) {
      confirmationCount += 1;
      steps.push(Object.freeze({ tool: name, action: 'require_confirmation', reason: 'non_idempotent_tool', replayKey: null }));
      continue;
    }
    replayableCount += 1;
    steps.push(Object.freeze({
      tool: name,
      action: 'replay',
      mode,
      idempotency: mode,
      replayKey: mode === IDEMPOTENCY_MODES.KEYED ? replayKeyFor(name, rec.args || {}) : null,
    }));
  }
  return Object.freeze({
    replayableCount,
    blockedCount,
    confirmationCount,
    requiresConfirmation: confirmationCount > 0 || blockedCount > 0,
    steps: Object.freeze(steps),
  });
}

function summarizeToolContract(name) {
  const contract = getToolContractV2(name);
  if (!contract) return null;
  return {
    capability: contract.permission.capability,
    idempotencyMode: contract.idempotency.mode,
    replayable: contract.idempotency.replayable,
    riskTier: contract.permission.riskTier,
    sideEffect: contract.permission.sideEffect,
  };
}

function validateContractCompleteness(name) {
  const issues = [];
  const contract = getToolContractV2(name);
  if (!contract) return ['contract_missing'];
  if (!contract.schema || contract.schema.ok !== true) issues.push('schema_missing');
  if (!contract.permission || !contract.permission.capability) issues.push('permission_missing');
  if (!contract.permission || !['R0', 'R1', 'R2', 'R3'].includes(contract.permission.riskTier)) issues.push('risk_tier_invalid');
  if (!contract.idempotency || !IDEMPOTENCY_MODE_SET.has(contract.idempotency.mode)) issues.push('idempotency_missing');
  if (!contract.errorModel || !Array.isArray(contract.errorModel.codes)) issues.push('error_model_missing');
  return issues;
}

module.exports = {
  CONTRACT_V2_SCHEMA,
  CONTRACT_V2_VERSION,
  IDEMPOTENCY_MODES,
  IDEMPOTENCY_OVERRIDES,
  ERROR_MODEL,
  canonicalName,
  schemaSummary,
  getToolContractV2,
  describeExternalToolContract,
  structuredToolError,
  normalizeToolInvocation,
  buildToolAuditRecord,
  buildReplayPlan,
  replayKeyFor,
  summarizeToolContract,
  validateContractCompleteness,
};
