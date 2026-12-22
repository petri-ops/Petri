'use strict';

/**
 * Agent tool registry builder — definitions/handlers/contracts 跨表一致性校验
 * 与条目冻结（registry.js 在模块装载时调用）。原 registry.js 内联实现外迁，行为不变。
 */

const RISK_TIERS = Object.freeze(['R0', 'R1', 'R2', 'R3']);
const RISK_TIER_SET = new Set(RISK_TIERS);
const CATEGORIES = new Set([
  'workspace',
  'retrieval',
  'action',
  'planning',
  'analysis',
  'vision',
  'reporting',
  'verification',
  'result',
  'agent-management',
]);
const SIDE_EFFECTS = new Set([
  'none',
  'state-write',
  'workspace-write',
  'execution',
  'external-request',
]);


function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function getDefinitionName(definition) {
  return definition && definition.function && definition.function.name;
}

function validateContract(name, metadata, errors) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    errors.push(`${name}: missing contract metadata`);
    return;
  }
  if (typeof metadata.contractVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(metadata.contractVersion)) {
    errors.push(`${name}: invalid contractVersion`);
  }
  if (!CATEGORIES.has(metadata.category)) errors.push(`${name}: invalid category`);
  if (!SIDE_EFFECTS.has(metadata.sideEffect)) errors.push(`${name}: invalid sideEffect`);
  if (!RISK_TIER_SET.has(metadata.riskTier)) errors.push(`${name}: invalid riskTier`);
  if (
    !Array.isArray(metadata.resources) ||
    metadata.resources.some((resource) => typeof resource !== 'string' || resource.length === 0)
  ) {
    errors.push(`${name}: invalid resources`);
  }
  if (!Number.isInteger(metadata.estimatedDurationMs) || metadata.estimatedDurationMs < 0) {
    errors.push(`${name}: invalid estimatedDurationMs`);
  }
  if (typeof metadata.cancellable !== 'boolean') errors.push(`${name}: invalid cancellable`);
}

function buildToolRegistry(definitions, handlers = {}, contracts = {}) {
  const errors = [];
  const seen = new Set();
  const definitionNames = new Set();

  if (!Array.isArray(definitions)) {
    throw new Error('Invalid agent tool registry:\n- definitions must be an array');
  }
  if (!handlers || typeof handlers !== 'object' || Array.isArray(handlers)) {
    throw new Error('Invalid agent tool registry:\n- handlers must be an object');
  }
  if (!contracts || typeof contracts !== 'object' || Array.isArray(contracts)) {
    throw new Error('Invalid agent tool registry:\n- contracts must be an object');
  }

  for (const definition of definitions) {
    const name = getDefinitionName(definition);
    if (
      !definition ||
      definition.type !== 'function' ||
      !definition.function ||
      typeof name !== 'string' ||
      name.length === 0 ||
      !definition.function.parameters ||
      typeof definition.function.parameters !== 'object'
    ) {
      errors.push('definition: invalid OpenAI-compatible function schema');
      continue;
    }
    if (seen.has(name)) errors.push(`${name}: duplicate definition`);
    seen.add(name);
    definitionNames.add(name);
    if (typeof handlers[name] !== 'function') errors.push(`${name}: definition has no handler`);
    validateContract(name, contracts[name], errors);
  }

  for (const name of Object.keys(handlers || {})) {
    if (!definitionNames.has(name)) errors.push(`${name}: handler has no definition`);
  }
  for (const name of Object.keys(contracts || {})) {
    if (!definitionNames.has(name)) errors.push(`${name}: contract has no definition`);
  }

  if (errors.length) {
    throw new Error(`Invalid agent tool registry:\n- ${errors.join('\n- ')}`);
  }

  return Object.freeze(
    definitions.map((definition) => {
      const name = getDefinitionName(definition);
      const metadata = Object.freeze({
        ...contracts[name],
        resources: Object.freeze([...contracts[name].resources]),
      });
      return Object.freeze({
        definition: deepFreeze(cloneJson(definition)),
        handler: handlers[name],
        contract: metadata,
      });
    })
  );
}

module.exports = {
  RISK_TIERS,
  buildToolRegistry,
  cloneJson,
};
