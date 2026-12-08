'use strict';

/**
 * W8-08 — isPlainObject 单源（首批收编）。
 * 语义与既有 20+ 份实现逐字一致：非 null 对象且非数组；
 * 不要求原型为 Object.prototype（保留跨 realm / Object.create(null) 的既有宽容语义）。
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

module.exports = { isPlainObject };
