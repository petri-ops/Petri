'use strict';

const { resolveCore } = require('../../main/core-utils');
const { GitAdapterError } = require(resolveCore('shared-backend/domain/git-adapter'));
const { parseDiffFiles } = require('./diff-parse');

// HOST-REFACTOR-F3 — 自 src/ipc/working-tree-review.js 纯搬运（零行为变化）：
// BLOCK-29 — 提交历史只读视图的 SHA 校验与单提交 diff 解析（根提交回退空树）。

const SHA_RE = /^[0-9a-f]{7,64}$/i;
const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

function assertSha(value, name) {
  if (typeof value !== 'string' || !SHA_RE.test(value)) {
    throw new GitAdapterError('invalid_sha', `${name} must be a hex commit sha.`);
  }
  return value;
}

/** 单个提交的 diff（vs 第一父提交；根提交回退到空树）。 */
function commitDiffParsed(adapter, hash) {
  try {
    return parseDiffFiles(adapter.diff({ fromRef: `${hash}^`, toRef: hash }).patch || '');
  } catch (e) {
    // 根提交无父：与空树比较
    if (e instanceof GitAdapterError) {
      return parseDiffFiles(adapter.diff({ fromRef: EMPTY_TREE_SHA, toRef: hash }).patch || '');
    }
    throw e;
  }
}

module.exports = { assertSha, commitDiffParsed };
