'use strict';

/**
 * Canonical JSON serialization (BLOCK-83 D1：从 scientific-task-spec 上提的通用原语).
 *
 * Domain-neutral: key-sorted deterministic stringify used for digests and
 * equality checks across contracts, manifests, provenance and replay services.
 * Absorbs Date → ISO string handling and a depth guard (8 层；超出返回 String(value)，
 * 避免循环/病态深对象无限递归；行为与既有 loop-contract / harness-state 副本一致)。
 */

const MAX_CANONICAL_DEPTH = 8;

function stableValue(value, depth = 0) {
  if (depth > MAX_CANONICAL_DEPTH) return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => stableValue(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableValue(value[key], depth + 1)])
  );
}

function stableStringify(value) {
  return JSON.stringify(stableValue(value));
}

module.exports = { stableValue, stableStringify, MAX_CANONICAL_DEPTH };
