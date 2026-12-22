'use strict';

/**
 * Result Studio — SelectionContext v1：规范化/校验、兼容性评估与 Agent 紧凑摘要。
 * 由 result-contracts.js 统一 re-export（原导出面不变）。
 */

const { stableStringify } = require('../../vendor/kernel/lib/canonical-json.js');
const { RESULT_STUDIO_CONTRACT_VERSION } = require('../../libs/libcore/schema-versions');
const {
  sha256Hex,
  isNonEmptyString,
  trimmed,
  nullableTrimmed,
  stringArray,
  fail,
  SHA256_PATTERN,
} = require('./result-contracts-shared');

/**
 * 超过该数量的选择不再逐个持久化实体 ID，改为保留 filter + hash + 计数。
 * 计划 §6.2 要求 10 万行表格仍可用；把百万 ID 塞进会话既拖慢 UI 也污染 prompt。
 */
const MAX_PERSISTED_ENTITY_IDS = 2000;

// ---------------------------------------------------------------------------
// SelectionContext v1
// ---------------------------------------------------------------------------

/**
 * 规范化并校验一个 SelectionContext。
 *
 * 大型选择不逐个持久化 ID：超过 MAX_PERSISTED_ENTITY_IDS 时保留
 * filter + 计数 + 全量 ID 的稳定 hash，并标记 truncated。
 * 这样 Agent 上下文拿到的是有界摘要，但仍能校验选择是否变化。
 */
function validateSelectionContext(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ code: 'selection_invalid', message: 'Selection must be an object.' }], selection: null };
  }

  const selectionId = trimmed(input.selectionId);
  const projectId = trimmed(input.projectId);
  const artifactId = trimmed(input.artifactId);
  const entityType = trimmed(input.entityType);

  if (!isNonEmptyString(selectionId)) fail(errors, 'selection_id_required', 'selectionId is required.');
  if (!isNonEmptyString(projectId)) fail(errors, 'project_id_required', 'projectId is required.');
  if (!isNonEmptyString(artifactId)) fail(errors, 'artifact_id_required', 'artifactId is required.');
  if (!isNonEmptyString(entityType)) fail(errors, 'entity_type_required', 'entityType is required.');

  const allEntityIds = stringArray(input.entityIds);
  const suppliedCount = Number(input.entityIdCount);
  const authoritativeCount = Number.isInteger(suppliedCount) && suppliedCount >= allEntityIds.length
    ? suppliedCount
    : allEntityIds.length;
  const suppliedHash = nullableTrimmed(input.entityIdsHash);
  const filterHash = nullableTrimmed(input.filterHash);
  const explicitIdsHash = allEntityIds.length > 0
    ? sha256Hex(stableStringify([...allEntityIds].sort()))
    : null;
  const queryBacked = authoritativeCount > allEntityIds.length;

  if (suppliedHash && !SHA256_PATTERN.test(suppliedHash)) {
    fail(errors, 'entity_ids_hash_invalid', 'entityIdsHash must be a lowercase sha256 digest.');
  }
  if (filterHash && !SHA256_PATTERN.test(filterHash)) {
    fail(errors, 'filter_hash_invalid', 'filterHash must be a lowercase sha256 digest.');
  }
  if (queryBacked && !input.filterExpression) {
    fail(errors, 'query_selection_requires_filter', 'A query-backed selection requires filterExpression.');
  }
  if (queryBacked && (!suppliedHash || !filterHash)) {
    fail(errors, 'query_selection_requires_evidence', 'A query-backed selection requires entityIdsHash and filterHash.');
  }
  if (!queryBacked && suppliedHash && explicitIdsHash && suppliedHash !== explicitIdsHash) {
    fail(errors, 'entity_ids_hash_mismatch', 'entityIdsHash does not match the explicit entity ID set.');
  }

  const truncated = authoritativeCount > MAX_PERSISTED_ENTITY_IDS || queryBacked;
  const persistedEntityIds = truncated ? allEntityIds.slice(0, MAX_PERSISTED_ENTITY_IDS) : allEntityIds;
  // Query 选择的全量 hash 由权威表查询器计算；显式小选择则在这里重算，
  // 永不信任浏览器为显式 ID 集合自报的摘要。
  const entityIdsHash = queryBacked ? suppliedHash : explicitIdsHash;

  if (truncated && !input.filterExpression) {
    // 没有 filter 就无法在截断后重建完整选择 → 选择将不可复现。
    fail(errors, 'large_selection_requires_filter',
      `A selection larger than ${MAX_PERSISTED_ENTITY_IDS} entities requires filterExpression to stay reproducible.`);
  }

  const selection = {
    contractVersion: RESULT_STUDIO_CONTRACT_VERSION,
    selectionId,
    projectId,
    conversationId: nullableTrimmed(input.conversationId),
    artifactId,
    revisionId: nullableTrimmed(input.revisionId),
    entityType,
    entityIds: persistedEntityIds,
    entityIdCount: authoritativeCount,
    entityIdsTruncated: truncated,
    entityIdsHash,
    filterHash,
    filterExpression: input.filterExpression && typeof input.filterExpression === 'object' ? input.filterExpression : null,
    sort: Array.isArray(input.sort)
      ? input.sort
        .filter((item) => item && isNonEmptyString(item.field))
        .map((item) => ({ field: trimmed(item.field), direction: item.direction === 'desc' ? 'desc' : 'asc' }))
      : [],
    viewport: input.viewport && typeof input.viewport === 'object' ? input.viewport : null,
    displayState: input.displayState && typeof input.displayState === 'object' ? input.displayState : null,
    createdAt: nullableTrimmed(input.createdAt) || new Date().toISOString(),
    updatedAt: nullableTrimmed(input.updatedAt) || new Date().toISOString(),
  };

  return { ok: errors.length === 0, errors, selection: errors.length === 0 ? selection : null };
}

/**
 * 判断一个持久 SelectionContext 是否仍能用于当前 Artifact/Revision。
 *
 * - compatible：同一 Revision，或跨 Revision 但权威 filter/entity hash 完全一致；
 * - stale：Artifact 相同但 Revision/内容证据发生变化，可展示、不可自动交给 Agent；
 * - invalid：跨项目/跨 Artifact、缺稳定身份或选择本身不可持久。
 */
function assessSelectionCompatibility({
  selection,
  projectId,
  artifactId,
  revisionId = null,
  entityIdsHash = null,
  filterHash = null,
  selectionDurable = true,
} = {}) {
  if (!selection || typeof selection !== 'object') {
    return { status: 'invalid', reason: 'selection_missing' };
  }
  if (selection.projectId !== projectId) {
    return { status: 'invalid', reason: 'project_mismatch' };
  }
  if (selection.artifactId !== artifactId) {
    return { status: 'invalid', reason: 'artifact_mismatch' };
  }
  if (!selectionDurable || selection.displayState?.durable === false) {
    return { status: 'invalid', reason: 'selection_not_durable' };
  }
  const hasIdentity = selection.entityIdCount > 0
    ? SHA256_PATTERN.test(selection.entityIdsHash || '')
    : Array.isArray(selection.displayState?.fields) && selection.displayState.fields.length > 0;
  if (!hasIdentity) return { status: 'invalid', reason: 'selection_identity_missing' };

  const sameRevision = (selection.revisionId || null) === (revisionId || null);
  const entityMatches = !entityIdsHash || selection.entityIdsHash === entityIdsHash;
  const filterMatches = !selection.filterHash || !filterHash || selection.filterHash === filterHash;
  if (sameRevision && entityMatches && filterMatches) {
    return { status: 'compatible', reason: 'same_revision' };
  }
  if (!sameRevision
      && entityIdsHash && selection.entityIdsHash === entityIdsHash
      && (!selection.filterHash || (filterHash && selection.filterHash === filterHash))) {
    return { status: 'compatible', reason: 'equivalent_entity_evidence' };
  }
  return {
    status: 'stale',
    reason: sameRevision ? 'selection_evidence_changed' : 'revision_changed',
  };
}

/**
 * 供 Agent 上下文使用的紧凑摘要。永不返回完整 ID 列表。
 */
function summarizeSelection(selection, { maxSampleIds = 12 } = {}) {
  if (!selection) return null;
  return {
    selectionId: selection.selectionId,
    artifactId: selection.artifactId,
    revisionId: selection.revisionId || null,
    entityType: selection.entityType,
    entityIdCount: selection.entityIdCount,
    truncated: selection.entityIdsTruncated === true,
    sampleEntityIds: (selection.entityIds || []).slice(0, maxSampleIds),
    entityIdsHash: selection.entityIdsHash || null,
    filterHash: selection.filterHash || null,
    hasFilter: !!selection.filterExpression,
    sort: selection.sort || [],
  };
}

module.exports = {
  MAX_PERSISTED_ENTITY_IDS,
  validateSelectionContext,
  assessSelectionCompatibility,
  summarizeSelection,
};
