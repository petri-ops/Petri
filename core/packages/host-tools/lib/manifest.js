'use strict';

const {
  HOST_TOOL_MANIFEST_VERSION, TOOL_IDEMPOTENCY_MODES, TOOL_RISK_TIERS, TOOL_SIDE_EFFECTS,
  TOOL_ERROR_CODES, TOOL_SOURCE_KINDS, IDEMPOTENCY_KEY_STRATEGIES,
} = require('./constants.js');

const TOOL_NAME_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TOOL_IDEMPOTENCY_VALUES = Object.values(TOOL_IDEMPOTENCY_MODES);
const RETRYABLE_DEFAULT = new Set(['tool_failed', 'timeout', 'external_error']);

function toolError(code, message, details = {}) {
  const error = new Error(message || code);
  error.name = 'HostSdkError';
  error.code = code;
  error.details = details && typeof details === 'object' ? details : {};
  error.retryable = false;
  return error;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateToolManifest(manifest) {
  const errors = [];
  if (!isPlainObject(manifest)) return { ok: false, errors: ['manifest_not_object'] };
  if (manifest.manifestVersion !== HOST_TOOL_MANIFEST_VERSION) errors.push('manifestVersion_invalid');
  if (typeof manifest.name !== 'string' || !TOOL_NAME_RE.test(manifest.name)) errors.push('name_invalid');
  if (typeof manifest.description !== 'string' || !manifest.description.trim()) errors.push('description_missing');
  if (!isPlainObject(manifest.inputSchema)) errors.push('inputSchema_invalid');
  if (manifest.outputSchema !== undefined && !isPlainObject(manifest.outputSchema)) errors.push('outputSchema_invalid');
  if (manifest.source !== undefined) {
    if (!isPlainObject(manifest.source) || !TOOL_SOURCE_KINDS.includes(manifest.source.kind)) errors.push('source_kind_invalid');
  } else {
    errors.push('source_missing');
  }
  const permission = manifest.permission;
  if (!isPlainObject(permission)) {
    errors.push('permission_missing');
  } else {
    if (typeof permission.capability !== 'string' || !permission.capability.trim()) errors.push('permission.capability_missing');
    if (typeof permission.readOnly !== 'boolean') errors.push('permission.readOnly_invalid');
    if (typeof permission.destructive !== 'boolean') errors.push('permission.destructive_invalid');
    if (typeof permission.needsApproval !== 'boolean') errors.push('permission.needsApproval_invalid');
    if (!TOOL_RISK_TIERS.includes(permission.riskTier)) errors.push('permission.riskTier_invalid');
    if (!TOOL_SIDE_EFFECTS.includes(permission.sideEffect)) errors.push('permission.sideEffect_invalid');
    if (permission.concurrentSafe !== undefined && typeof permission.concurrentSafe !== 'boolean') errors.push('permission.concurrentSafe_invalid');
    if (permission.cancellable !== undefined && typeof permission.cancellable !== 'boolean') errors.push('permission.cancellable_invalid');
    if (permission.resources !== undefined && (!Array.isArray(permission.resources) || !permission.resources.every((item) => typeof item === 'string'))) errors.push('permission.resources_invalid');
    if (permission.timeoutMs !== undefined && !(Number.isFinite(permission.timeoutMs) && permission.timeoutMs > 0)) errors.push('permission.timeoutMs_invalid');
  }
  const idem = manifest.idempotency;
  if (!isPlainObject(idem)) {
    errors.push('idempotency_missing');
  } else {
    if (!TOOL_IDEMPOTENCY_VALUES.includes(idem.mode)) errors.push('idempotency.mode_invalid');
    if (idem.keyStrategy !== undefined && !IDEMPOTENCY_KEY_STRATEGIES.includes(idem.keyStrategy)) errors.push('idempotency.keyStrategy_invalid');
  }
  const execution = manifest.execution;
  if (!isPlainObject(execution)) {
    errors.push('execution_missing');
  } else {
    if (!(Number.isFinite(execution.timeoutMs) && execution.timeoutMs > 0)) errors.push('execution.timeoutMs_invalid');
    if (typeof execution.cancellable !== 'boolean') errors.push('execution.cancellable_invalid');
    if (typeof execution.concurrentSafe !== 'boolean') errors.push('execution.concurrentSafe_invalid');
    if (execution.maxOutputBytes !== undefined && !(Number.isFinite(execution.maxOutputBytes) && execution.maxOutputBytes > 0)) errors.push('execution.maxOutputBytes_invalid');
    if (execution.maxConcurrency !== undefined && !(Number.isInteger(execution.maxConcurrency) && execution.maxConcurrency > 0)) errors.push('execution.maxConcurrency_invalid');
  }
  if (manifest.errorModel !== 'tool-contract-v2') errors.push('errorModel_invalid');
  const audit = manifest.audit;
  if (!isPlainObject(audit)) {
    errors.push('audit_missing');
  } else {
    if (!Array.isArray(audit.eventTypes) || audit.eventTypes.length === 0 || !audit.eventTypes.every((item) => ['tool_call', 'tool_result'].includes(item))) {
      errors.push('audit.eventTypes_invalid');
    }
    if (typeof audit.replayable !== 'boolean') errors.push('audit.replayable_invalid');
    if (audit.redaction !== undefined && !['default', 'host'].includes(audit.redaction)) errors.push('audit.redaction_invalid');
  }
  if (manifest.metadata !== undefined && !isPlainObject(manifest.metadata)) errors.push('metadata_invalid');
  if (errors.length) return { ok: false, errors };
  const normalized = {
    manifestVersion: HOST_TOOL_MANIFEST_VERSION,
    name: manifest.name,
    ...(typeof manifest.title === 'string' ? { title: manifest.title } : {}),
    description: manifest.description,
    inputSchema: { ...manifest.inputSchema },
    ...(manifest.outputSchema ? { outputSchema: { ...manifest.outputSchema } } : {}),
    source: {
      kind: manifest.source.kind,
      ...(typeof manifest.source.id === 'string' ? { id: manifest.source.id } : {}),
      ...(typeof manifest.source.version === 'string' ? { version: manifest.source.version } : {}),
    },
    permission: {
      capability: manifest.permission.capability,
      readOnly: manifest.permission.readOnly,
      destructive: manifest.permission.destructive,
      needsApproval: manifest.permission.needsApproval,
      ...(manifest.permission.concurrentSafe !== undefined ? { concurrentSafe: manifest.permission.concurrentSafe } : {}),
      riskTier: manifest.permission.riskTier,
      sideEffect: manifest.permission.sideEffect,
      ...(Array.isArray(manifest.permission.resources) ? { resources: manifest.permission.resources.slice() } : {}),
      ...(manifest.permission.timeoutMs !== undefined ? { timeoutMs: manifest.permission.timeoutMs } : {}),
      ...(manifest.permission.cancellable !== undefined ? { cancellable: manifest.permission.cancellable } : {}),
    },
    idempotency: {
      mode: manifest.idempotency.mode,
      ...(manifest.idempotency.keyStrategy !== undefined ? { keyStrategy: manifest.idempotency.keyStrategy } : {}),
    },
    execution: {
      timeoutMs: manifest.execution.timeoutMs,
      ...(manifest.execution.maxOutputBytes !== undefined ? { maxOutputBytes: manifest.execution.maxOutputBytes } : {}),
      cancellable: manifest.execution.cancellable,
      concurrentSafe: manifest.execution.concurrentSafe,
      ...(manifest.execution.maxConcurrency !== undefined ? { maxConcurrency: manifest.execution.maxConcurrency } : {}),
    },
    errorModel: 'tool-contract-v2',
    audit: {
      eventTypes: manifest.audit.eventTypes.slice(),
      replayable: manifest.audit.replayable,
      ...(manifest.audit.redaction !== undefined ? { redaction: manifest.audit.redaction } : {}),
    },
    ...(manifest.metadata ? { metadata: { ...manifest.metadata } } : {}),
  };
  return { ok: true, errors: [], manifest: normalized };
}

function defineTool(manifest, execute) {
  if (typeof execute !== 'function') throw toolError('invalid_tool_manifest', 'defineTool requires execute function');
  return { manifest, execute };
}

function structuredToolError(input = {}) {
  const rawCode = typeof input.code === 'string' && TOOL_ERROR_CODES.includes(input.code) ? input.code : 'tool_failed';
  const retryable = input.retryable === undefined ? RETRYABLE_DEFAULT.has(rawCode) : input.retryable === true;
  return {
    code: rawCode,
    message: typeof input.message === 'string' && input.message ? input.message : rawCode,
    retryable,
    details: input.details && typeof input.details === 'object' ? input.details : null,
  };
}

const LEGACY_ERROR_CODE_MAP = new Map([
  ['tool_timeout', 'timeout'],
  ['timeout', 'timeout'],
  ['tool_cancelled', 'tool_cancelled'],
  ['tool_permission_denied', 'permission_denied'],
  ['permission_denied', 'permission_denied'],
  ['tool_not_available', 'unknown_tool'],
  ['unknown_tool', 'unknown_tool'],
  ['invalid_arguments', 'invalid_arguments'],
  ['approval_required', 'approval_required'],
  ['tool_failed', 'tool_failed'],
  ['external_error', 'external_error'],
]);

function normalizeToolError(raw) {
  if (raw === null || raw === undefined) return structuredToolError({ code: 'tool_failed', message: 'Tool failed' });
  if (typeof raw === 'string') {
    const mapped = LEGACY_ERROR_CODE_MAP.get(raw) || 'tool_failed';
    return structuredToolError({
      code: mapped,
      message: raw,
      ...(mapped === 'tool_failed' && raw !== 'tool_failed' ? { details: { legacyError: raw } } : {}),
    });
  }
  if (!isPlainObject(raw)) return structuredToolError({ code: 'tool_failed', message: String(raw) });
  const codeRaw = typeof raw.code === 'string' && raw.code ? raw.code : 'tool_failed';
  const code = TOOL_ERROR_CODES.includes(codeRaw) ? codeRaw : 'tool_failed';
  return structuredToolError({
    code,
    message: typeof raw.message === 'string' && raw.message ? raw.message : codeRaw,
    retryable: typeof raw.retryable === 'boolean' ? raw.retryable : undefined,
    details: raw.details !== undefined ? raw.details : (TOOL_ERROR_CODES.includes(codeRaw) ? undefined : { legacyCode: codeRaw }),
  });
}

function normalizeToolResult(raw) {
  if (!isPlainObject(raw)) {
    return { ok: false, data: null, error: structuredToolError({ code: 'tool_failed', message: 'Tool returned invalid result' }), artifacts: [] };
  }
  const ok = raw.ok !== false;
  const artifacts = Array.isArray(raw.artifacts) ? raw.artifacts.filter((item) => isPlainObject(item) && typeof item.path === 'string') : [];
  let error = ok ? null : normalizeToolError(raw.error);
  if (!ok && typeof raw.error === 'string' && typeof raw.message === 'string' && raw.message && error.message === raw.error) {
    error = { ...error, message: raw.message };
  }
  const normalized = {
    ok,
    data: raw.data === undefined ? null : raw.data,
    error,
    artifacts,
  };
  if (isPlainObject(raw.meta)) normalized.meta = { ...raw.meta };
  return normalized;
}

function describeExternalToolContract(input = {}) {
  const kind = ['mcp', 'skill', 'pack'].includes(input.kind) ? input.kind : 'mcp';
  const name = String(input.name || '').trim() || `${kind}.tool`;
  const permission = isPlainObject(input.permission) ? input.permission : {};
  const readOnly = permission.readOnly === true;
  const capability = typeof permission.capability === 'string' && permission.capability
    ? permission.capability
    : (kind === 'mcp' ? 'mcp.call' : kind === 'skill' ? 'skill.invoke' : 'pack.invoke');
  const mode = readOnly ? 'pure' : 'non-idempotent';
  const timeoutMs = Number.isFinite(permission.timeoutMs) && permission.timeoutMs > 0 ? permission.timeoutMs : 60000;
  const concurrentSafe = readOnly && permission.concurrentSafe !== false;
  return validateToolManifest({
    manifestVersion: HOST_TOOL_MANIFEST_VERSION,
    name,
    description: typeof input.description === 'string' && input.description.trim()
      ? input.description
      : `External ${kind} tool: ${name}`,
    inputSchema: isPlainObject(input.schema) ? input.schema : { type: 'object' },
    source: { kind, ...(input.id ? { id: String(input.id) } : {}), ...(input.version ? { version: String(input.version) } : {}) },
    permission: {
      capability,
      readOnly,
      destructive: permission.destructive === true,
      needsApproval: permission.needsApproval !== false,
      concurrentSafe,
      riskTier: TOOL_RISK_TIERS.includes(permission.riskTier) ? permission.riskTier : 'R2',
      sideEffect: TOOL_SIDE_EFFECTS.includes(permission.sideEffect) ? permission.sideEffect : (readOnly ? 'external-request' : 'state-write'),
      ...(Array.isArray(permission.resources) ? { resources: permission.resources.slice() } : {}),
      timeoutMs,
      cancellable: permission.cancellable === true,
    },
    idempotency: { mode, keyStrategy: readOnly ? 'none' : 'explicit-confirmation' },
    execution: { timeoutMs, cancellable: permission.cancellable === true, concurrentSafe },
    errorModel: 'tool-contract-v2',
    audit: { eventTypes: ['tool_call', 'tool_result'], replayable: mode !== 'non-idempotent', redaction: 'default' },
  }).manifest;
}

module.exports = {
  TOOL_NAME_RE,
  toolError,
  isPlainObject,
  validateToolManifest,
  defineTool,
  structuredToolError,
  normalizeToolResult,
  describeExternalToolContract,
};
