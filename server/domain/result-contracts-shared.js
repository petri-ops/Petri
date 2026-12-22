'use strict';

/**
 * Result Studio 持久化契约共享原语（result-contracts 系列模块内部使用）。
 */

const crypto = require('crypto');
const path = require('path');

const SHA256_PATTERN = /^[a-f0-9]{64}$/;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function trimmed(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback;
}

function nullableTrimmed(value) {
  const normalized = trimmed(value);
  return normalized || null;
}

function stringArray(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => trimmed(item)).filter(Boolean))];
}

/**
 * 受管理的相对路径校验：拒绝绝对路径、`..` 逃逸与 NUL。
 * 与 git-adapter 的 pathspec 校验同源，但这里作用于持久化记录。
 */
function isSafeRelativePath(value) {
  if (typeof value !== 'string' || value === '') return false;
  if (value.includes('\0')) return false;
  const normalized = value.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) return false;
  if (normalized.split('/').includes('..')) return false;
  return path.posix.normalize(normalized) === normalized;
}

function fail(errors, code, message) {
  errors.push({ code, message });
}

module.exports = {
  SHA256_PATTERN,
  sha256Hex,
  isNonEmptyString,
  trimmed,
  nullableTrimmed,
  stringArray,
  isSafeRelativePath,
  fail,
};
