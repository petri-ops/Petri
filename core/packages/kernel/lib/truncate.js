'use strict';

/** 字符串截断单源：超长时截到 maxLen 并追加省略后缀（默认 …）。 */
function truncate(value, maxLen, suffix = '…') {
  if (!value || value.length <= maxLen) return value;
  return value.slice(0, maxLen) + suffix;
}

module.exports = { truncate };
