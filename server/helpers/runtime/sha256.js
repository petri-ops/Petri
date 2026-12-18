'use strict';

/**
 * runtime/sha256.js — 统一 SHA-256 hex 单源（HOST-REFACTOR-BF D：收编 helpers 内 8 份本地 sha256）。
 * 语义：crypto.update(value) 默认行为（string 按 utf8，Buffer/TypedArray 按原始字节）。
 */

const crypto = require('node:crypto');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

module.exports = { sha256 };
