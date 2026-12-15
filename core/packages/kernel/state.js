'use strict';

const crypto = require('crypto');
const { redactSensitiveValue } = require('./lib/redaction');
const { KERNEL_VERSION } = require('./kernel-version');

const KERNEL_STATE_SCHEMA_VERSION = 1;
const KERNEL_STATE_COLLECTIONS = Object.freeze(['sessions', 'tasks', 'checkpoints', 'memories']);

function stateError(code, message, details = {}) {
  const error = new Error(message || code);
  error.code = code;
  error.details = details;
  return error;
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const entries = Object.entries(value).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

function checksumOf(data) {
  return crypto.createHash('sha256').update(stableStringify(data), 'utf8').digest('hex');
}

function cloneSerializable(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function normalizeStateData(data, { redact = false } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw stateError('invalid_state_data', 'Kernel state data must be an object');
  }
  const normalizeCollection = (name, value) => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw stateError('invalid_state_collection', `State collection ${name} must be an array`);
    return value;
  };
  const normalized = {
    sessions: normalizeCollection('sessions', data.sessions),
    tasks: normalizeCollection('tasks', data.tasks),
    checkpoints: normalizeCollection('checkpoints', data.checkpoints),
    memories: normalizeCollection('memories', data.memories),
    metadata: data.metadata === undefined ? {} : data.metadata,
  };
  if (!normalized.metadata || typeof normalized.metadata !== 'object' || Array.isArray(normalized.metadata)) {
    throw stateError('invalid_state_metadata', 'State metadata must be an object');
  }
  const cloned = cloneSerializable(normalized);
  return redact ? redactSensitiveValue(cloned) : cloned;
}

function exportKernelState(data = {}, options = {}) {
  const safeData = normalizeStateData(data, { redact: true });
  return {
    schemaVersion: KERNEL_STATE_SCHEMA_VERSION,
    kernelVersion: options.kernelVersion || KERNEL_VERSION,
    exportedAt: new Date().toISOString(),
    checksum: checksumOf(safeData),
    data: safeData,
  };
}

function migrateKernelState(envelope, migrations = []) {
  if (!envelope || typeof envelope !== 'object') {
    throw stateError('invalid_state_envelope', 'Kernel state envelope must be an object');
  }
  const start = envelope.schemaVersion;
  if (!Number.isInteger(start) || start < 0) {
    throw stateError('invalid_state_envelope', 'Kernel state schemaVersion must be a non-negative integer');
  }
  if (start > KERNEL_STATE_SCHEMA_VERSION) {
    throw stateError('unsupported_state_schema_version', `Unsupported kernel state schemaVersion ${start}`);
  }
  let current = { ...envelope };
  const steps = Array.isArray(migrations) ? migrations : [];
  while (current.schemaVersion < KERNEL_STATE_SCHEMA_VERSION) {
    const from = current.schemaVersion;
    const step = steps.find((item) => item && item.from === from && item.to === from + 1 && typeof item.migrate === 'function');
    if (!step) {
      throw stateError('missing_state_migration', `No migration registered for kernel state schema ${from} -> ${from + 1}`, { from });
    }
    const migrated = step.migrate({ ...current });
    if (!migrated || typeof migrated !== 'object') {
      throw stateError('invalid_state_migration', `Migration ${from} -> ${from + 1} must return an envelope`);
    }
    current = { ...current, ...migrated, schemaVersion: from + 1 };
  }
  return current;
}

function importKernelState(envelope, options = {}) {
  if (!envelope || typeof envelope !== 'object') {
    throw stateError('invalid_state_envelope', 'Kernel state envelope must be an object');
  }
  const rawVersion = envelope.schemaVersion;
  if (!Number.isInteger(rawVersion) || rawVersion < 0) {
    throw stateError('invalid_state_envelope', 'Kernel state schemaVersion must be a non-negative integer');
  }
  if (rawVersion > KERNEL_STATE_SCHEMA_VERSION) {
    throw stateError('unsupported_state_schema_version', `Unsupported kernel state schemaVersion ${rawVersion}`);
  }
  const migrated = rawVersion < KERNEL_STATE_SCHEMA_VERSION;
  const working = migrateKernelState(envelope, options.migrations || []);
  const data = normalizeStateData(working.data, { redact: false });
  if (!migrated && typeof working.checksum === 'string') {
    const expected = checksumOf(data);
    if (expected !== working.checksum) {
      throw stateError('state_checksum_mismatch', 'Kernel state checksum does not match data');
    }
  }
  return {
    schemaVersion: KERNEL_STATE_SCHEMA_VERSION,
    kernelVersion: typeof working.kernelVersion === 'string' ? working.kernelVersion : null,
    data,
  };
}

function serializeKernelState(envelope) {
  return JSON.stringify(envelope, null, 2);
}

function deserializeKernelState(text, options = {}) {
  let parsed;
  try {
    parsed = JSON.parse(String(text));
  } catch (error) {
    throw stateError('invalid_state_json', `Kernel state JSON parse failed: ${error instanceof Error ? error.message : 'unknown'}`);
  }
  return importKernelState(parsed, options);
}

module.exports = {
  KERNEL_STATE_SCHEMA_VERSION,
  KERNEL_STATE_COLLECTIONS,
  normalizeStateData,
  exportKernelState,
  migrateKernelState,
  importKernelState,
  serializeKernelState,
  deserializeKernelState,
};
