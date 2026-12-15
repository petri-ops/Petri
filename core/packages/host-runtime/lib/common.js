'use strict';

const crypto = require('crypto');
const { stableStringify } = require('../../kernel/lib/canonical-json.js');
const { redactSensitiveValue } = require('../../kernel/lib/redaction.js');

function runtimeError(code, message, details = {}) {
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

function requireNonEmptyString(value, field, code = 'invalid_store_input') {
  if (typeof value !== 'string' || !value.trim()) {
    throw runtimeError(code, `${field} must be a non-empty string`, { field });
  }
  return value;
}

function requireString(value, field, code = 'invalid_store_input') {
  if (typeof value !== 'string') throw runtimeError(code, `${field} must be a string`, { field });
  return value;
}

function toDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'number' || typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function nowDate(clock) {
  const raw = typeof clock === 'function' ? clock() : new Date();
  const parsed = toDate(raw);
  if (!parsed) throw runtimeError('invalid_runtime_options', 'clock() must return a valid Date');
  return parsed;
}

function nowIso(clock) {
  return nowDate(clock).toISOString();
}

function timestampOrNow(value, field, clock) {
  if (value === undefined || value === null) return nowIso(clock);
  if (typeof value !== 'string' || !value.trim()) throw runtimeError('invalid_store_input', `${field} must be an ISO timestamp string`, { field });
  return value;
}

function timestampOrNull(value, field) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !value.trim()) throw runtimeError('invalid_store_input', `${field} must be an ISO timestamp string`, { field });
  return value;
}

function sha256Hex(input) {
  const data = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return crypto.createHash('sha256').update(data).digest('hex');
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('hex')}`;
}

function generateId(idGenerator, prefix) {
  if (typeof idGenerator === 'function') {
    const id = idGenerator(prefix);
    if (typeof id === 'string' && id) return id;
    throw runtimeError('invalid_runtime_options', 'idGenerator must return a non-empty string');
  }
  return randomId(prefix);
}

function parseJson(raw, fallback = null) {
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(String(raw));
  } catch {
    throw runtimeError('database_corrupt_or_unreadable', 'Stored JSON value is unreadable');
  }
}

function serializeJson(value) {
  if (value === undefined) return null;
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : text;
  } catch {
    throw runtimeError('invalid_store_input', 'Value must be JSON-serializable');
  }
}

function runTransaction(db, fn) {
  const result = db.transaction(fn);
  return typeof result === 'function' ? result() : result;
}

function canonicalJson(value) {
  return stableStringify(value);
}

function defaultRedact(value) {
  return redactSensitiveValue(value);
}

function redactedPayload(payload, redact) {
  const input = payload === undefined || payload === null ? {} : payload;
  if (!isPlainObject(input)) throw runtimeError('invalid_store_input', 'payload must be a plain object', { field: 'payload' });
  const redactor = typeof redact === 'function' ? redact : defaultRedact;
  let output;
  try {
    output = redactor(input);
  } catch {
    throw runtimeError('audit_write_failed', 'Audit redaction failed');
  }
  return isPlainObject(output) ? output : {};
}

module.exports = {
  runtimeError,
  isPlainObject,
  requireNonEmptyString,
  requireString,
  toDate,
  nowDate,
  nowIso,
  timestampOrNow,
  timestampOrNull,
  sha256Hex,
  randomId,
  generateId,
  parseJson,
  serializeJson,
  runTransaction,
  canonicalJson,
  defaultRedact,
  redactedPayload,
};
