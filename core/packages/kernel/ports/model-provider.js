'use strict';

const { portError } = require('./errors');

const MODEL_PROVIDER_PORT_NAME = 'ModelProvider';
const MODEL_PROVIDER_PORT_VERSION = 1;

function assertModelProvider(provider) {
  if (!provider || typeof provider !== 'object') {
    throw portError('invalid_port', 'ModelProvider must be an object', { port: MODEL_PROVIDER_PORT_NAME });
  }
  if (typeof provider.id !== 'string' || !provider.id.trim()) {
    throw portError('invalid_port', 'ModelProvider.id must be a non-empty string', { port: MODEL_PROVIDER_PORT_NAME });
  }
  if (typeof provider.getCapabilities !== 'function') {
    throw portError('invalid_port', 'ModelProvider.getCapabilities must be a function', { port: MODEL_PROVIDER_PORT_NAME });
  }
  if (typeof provider.complete !== 'function' && typeof provider.stream !== 'function') {
    throw portError('invalid_port', 'ModelProvider requires complete or stream', { port: MODEL_PROVIDER_PORT_NAME });
  }
  return true;
}

function normalizeCapabilityProfile(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const models = Array.isArray(source.models) ? source.models.filter((m) => typeof m === 'string') : [];
  return {
    models,
    streaming: source.streaming === true,
    tools: source.tools === true,
    vision: source.vision === true,
    contextWindow: Number.isFinite(source.contextWindow) && source.contextWindow > 0 ? source.contextWindow : null,
    costProfile: source.costProfile && typeof source.costProfile === 'object' ? { ...source.costProfile } : null,
  };
}

function getModelCapabilities(provider) {
  assertModelProvider(provider);
  const raw = provider.getCapabilities();
  if (raw && typeof raw !== 'object') {
    throw portError('invalid_port', 'ModelProvider.getCapabilities must return an object', { port: MODEL_PROVIDER_PORT_NAME });
  }
  return normalizeCapabilityProfile(raw);
}

function assertModelCapability(provider, capability) {
  const caps = getModelCapabilities(provider);
  const supported = capability === 'streaming'
    ? caps.streaming || typeof provider.stream === 'function'
    : capability === 'tools'
      ? caps.tools
      : capability === 'vision'
        ? caps.vision
        : false;
  if (supported !== true) {
    throw portError('capability_missing', `ModelProvider ${provider.id} missing capability: ${capability}`, {
      port: MODEL_PROVIDER_PORT_NAME,
      capability,
    });
  }
  return true;
}

function normalizeUsage(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const num = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
  return {
    inputTokens: num(source.inputTokens),
    outputTokens: num(source.outputTokens),
    costCNY: num(source.costCNY),
  };
}

function normalizeToolCall(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  let args = raw.arguments;
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch (error) {
      args = { _raw: args, _parseError: error instanceof Error ? error.message : 'invalid_json' };
    }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `call_${name}`,
    name,
    arguments: args,
  };
}

function normalizeModelResult(raw) {
  if (!raw || typeof raw !== 'object') {
    throw portError('invalid_model_result', 'ModelProvider result must be an object', { port: MODEL_PROVIDER_PORT_NAME });
  }
  const toolCalls = Array.isArray(raw.toolCalls)
    ? raw.toolCalls.map(normalizeToolCall).filter(Boolean)
    : [];
  return {
    content: typeof raw.content === 'string' ? raw.content : '',
    toolCalls,
    usage: normalizeUsage(raw.usage),
    finishReason: typeof raw.finishReason === 'string' ? raw.finishReason : null,
  };
}

module.exports = {
  MODEL_PROVIDER_PORT_NAME,
  MODEL_PROVIDER_PORT_VERSION,
  assertModelProvider,
  normalizeCapabilityProfile,
  getModelCapabilities,
  assertModelCapability,
  normalizeUsage,
  normalizeModelResult,
};
