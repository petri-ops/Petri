'use strict';

const { portError } = require('./errors');

const TOOL_REGISTRY_PORT_NAME = 'ToolRegistry';
const TOOL_REGISTRY_PORT_VERSION = 1;
const TOOL_IDEMPOTENCY_VALUES = Object.freeze(['pure', 'keyed', 'idempotent', 'non-idempotent']);

function assertToolRegistry(registry) {
  if (!registry || typeof registry !== 'object') {
    throw portError('invalid_port', 'ToolRegistry must be an object', { port: TOOL_REGISTRY_PORT_NAME });
  }
  if (
    typeof registry.listTools !== 'function'
    || typeof registry.getTool !== 'function'
    || typeof registry.execute !== 'function'
  ) {
    throw portError('invalid_port', 'ToolRegistry requires listTools/getTool/execute functions', { port: TOOL_REGISTRY_PORT_NAME });
  }
  return true;
}

function normalizeToolContract(contract) {
  const source = contract && typeof contract === 'object' ? contract : {};
  const idempotency = source.idempotency === undefined ? 'non-idempotent' : String(source.idempotency);
  if (!TOOL_IDEMPOTENCY_VALUES.includes(idempotency)) {
    throw portError('invalid_tool_contract', `Unsupported tool idempotency: ${idempotency}`, { idempotency });
  }
  const replay = typeof source.replay === 'string' && source.replay
    ? source.replay
    : idempotency === 'non-idempotent' ? 'confirm' : 'auto';
  return {
    schema: source.schema && typeof source.schema === 'object' ? source.schema : { type: 'object' },
    capability: typeof source.capability === 'string' && source.capability ? source.capability : 'read',
    idempotency,
    errorModel: typeof source.errorModel === 'string' && source.errorModel ? source.errorModel : 'structured',
    audit: source.audit !== false,
    replay,
  };
}

function assertToolDescriptor(tool) {
  if (!tool || typeof tool !== 'object') {
    throw portError('invalid_tool_descriptor', 'Tool descriptor must be an object', { port: TOOL_REGISTRY_PORT_NAME });
  }
  if (typeof tool.name !== 'string' || !tool.name.trim()) {
    throw portError('invalid_tool_descriptor', 'Tool descriptor.name must be a non-empty string', { port: TOOL_REGISTRY_PORT_NAME });
  }
  if (tool.contract !== undefined) normalizeToolContract(tool.contract);
  return true;
}

function normalizeToolResult(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    ok: source.ok !== false,
    data: source.data === undefined ? null : source.data,
    error: typeof source.error === 'string' && source.error ? source.error : null,
    artifacts: Array.isArray(source.artifacts) ? source.artifacts.slice() : [],
  };
}

module.exports = {
  TOOL_REGISTRY_PORT_NAME,
  TOOL_REGISTRY_PORT_VERSION,
  TOOL_IDEMPOTENCY_VALUES,
  assertToolRegistry,
  normalizeToolContract,
  assertToolDescriptor,
  normalizeToolResult,
};
