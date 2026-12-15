'use strict';

const crypto = require('crypto');
const { stableStringify } = require('../../kernel/lib/canonical-json.js');
const { redactSensitiveValue } = require('../../kernel/lib/redaction.js');

function policyError(code, message, details = {}) {
  const error = new Error(message || code);
  error.name = 'HostSdkError';
  error.code = code;
  error.details = details && typeof details === 'object' ? details : {};
  error.retryable = false;
  return error;
}

function toMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function nowMs(clock) {
  if (typeof clock === 'function') return toMs(clock());
  return Date.now();
}

function toIso(value) {
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return new Date().toISOString();
}

function fingerprintFor(toolName, args) {
  const canonical = (() => {
    try {
      const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
      return stableStringify({ name: String(toolName || ''), args: safeArgs });
    } catch {
      return JSON.stringify(String(toolName || ''));
    }
  })();
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

function redactValue(value, redactFn) {
  const fn = typeof redactFn === 'function' ? redactFn : redactSensitiveValue;
  try {
    return fn(value == null ? {} : value);
  } catch {
    return {};
  }
}

function redactedArgs(args, redactFn) {
  const safe = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const redacted = redactValue(safe, redactFn);
  return redacted && typeof redacted === 'object' && !Array.isArray(redacted) ? redacted : {};
}

function previewArgs(args, redactFn, maxChars = 2000) {
  const redacted = redactedArgs(args, redactFn);
  let text;
  try {
    text = JSON.stringify(redacted);
  } catch {
    text = '{}';
  }
  if (typeof text !== 'string') text = '{}';
  const limit = Number.isInteger(maxChars) && maxChars > 0 ? maxChars : 2000;
  if (text.length <= limit) return { text, truncated: false, redacted: text.includes('[REDACTED]') };
  return { text: `${text.slice(0, limit)}…`, truncated: true, redacted: text.includes('[REDACTED]') };
}

function randomId(prefix, bytes = 9) {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

function sha256Text(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

module.exports = {
  policyError,
  toMs,
  nowMs,
  toIso,
  fingerprintFor,
  redactedArgs,
  previewArgs,
  randomId,
  sha256Text,
  stableStringify,
  redactSensitiveValue,
};
