'use strict';

/**
 * server/domain/evidence-graph-schema.js — Evidence Graph v1 Phase 0 契约与纯函数校验器。
 *
 * 定位：零 SQLite 迁移、零新依赖的轻量验证层（单一真源 G5）。
 * 只保存推理主张层（Question / Claim / Limitation）与类型化引用边（EvidenceLink），
 * 严禁复制 tool_jobs 状态、loop_evidence 链或产物字节——均通过 ID 与 digest 引用既有真相。
 */

const EVIDENCE_GRAPH_SCHEMA_VERSION = 1;
const SHA256_RE = /^[a-f0-9]{64}$/;

const QUESTION_STATUSES = Object.freeze(['open', 'answered', 'contested', 'dropped']);
const CLAIM_STRENGTHS = Object.freeze(['descriptive', 'associative', 'causal', 'tentative']);
const CLAIM_STATUSES = Object.freeze(['draft', 'supported', 'weakened', 'contradicted', 'superseded']);
const LIMITATION_SCOPES = Object.freeze(['claim', 'artifact', 'dataset']);
const LIMITATION_KINDS = Object.freeze([
  'sample_size',
  'confounding',
  'missing_control',
  'env_drift',
  'unverified_source',
  'tool_partial',
  'other',
]);
const LIMITATION_SEVERITIES = Object.freeze(['info', 'caution', 'blocking']);
const LINK_FROM_TYPES = Object.freeze(['claim', 'limitation', 'figure']);
const LINK_TO_TYPES = Object.freeze(['artifact', 'loop_evidence', 'tool_job', 'citation', 'claim', 'limitation']);
const LINK_RELATIONS = Object.freeze(['supports', 'weakens', 'contradicts', 'cites', 'generated_by', 'discloses']);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isObj = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * 收集重复 ID 并构造集合。
 * @param {unknown[]} items
 * @param {string} kind
 * @param {Array<{ code: string, target: string, message: string }>} issues
 * @returns {Set<string>}
 */
function indexIds(items, kind, issues) {
  const ids = new Set();
  for (const item of items) {
    if (!isObj(item) || !isNonEmptyString(item.id)) {
      issues.push({ code: 'invalid_node_id', target: kind, message: `${kind} 节点缺少非空字符串 id` });
      continue;
    }
    if (ids.has(item.id)) {
      issues.push({ code: 'duplicate_node_id', target: item.id, message: `${kind} id 重复: ${item.id}` });
      continue;
    }
    ids.add(item.id);
  }
  return ids;
}

/**
 * 检查 Claim.supersedesClaimId 版本链是否成环。
 * @param {Array<Record<string, any>>} claims
 * @param {Set<string>} claimIds
 * @param {Array<{ code: string, target: string, message: string }>} issues
 */
function checkSupersedesChain(claims, claimIds, issues) {
  const parentById = new Map();
  for (const c of claims) {
    if (!isObj(c) || !isNonEmptyString(c.id)) continue;
    if (c.supersedesClaimId == null) continue;
    if (!isNonEmptyString(c.supersedesClaimId) || !claimIds.has(c.supersedesClaimId)) {
      issues.push({
        code: 'dangling_supersedes_ref',
        target: c.id,
        message: `claim ${c.id} 的 supersedesClaimId 指向不存在节点`,
      });
      continue;
    }
    parentById.set(c.id, c.supersedesClaimId);
  }
  for (const startId of parentById.keys()) {
    const visited = new Set();
    let cur = startId;
    while (cur && parentById.has(cur)) {
      if (visited.has(cur)) {
        issues.push({ code: 'supersedes_cycle', target: startId, message: `supersedesClaimId 版本链成环: ${startId}` });
        break;
      }
      visited.add(cur);
      cur = parentById.get(cur);
    }
  }
}

/**
 * 校验 Evidence Graph Phase 0 结构与诚实性不变量。
 * @param {unknown} graph
 * @param {{ digests?: Record<string, string> }} [knownRefs]
 * @returns {{ ok: boolean, issues: Array<{ code: string, target: string, message: string }> }}
 */
function validateEvidenceGraph(graph, knownRefs = {}) {
  const issues = [];
  if (!isObj(graph)) {
    return { ok: false, issues: [{ code: 'invalid_graph_root', target: '$', message: 'graph 必须是对象' }] };
  }
  if (graph.schemaVersion !== EVIDENCE_GRAPH_SCHEMA_VERSION) {
    issues.push({
      code: 'unsupported_schema_version',
      target: 'schemaVersion',
      message: `仅支持 schemaVersion=${EVIDENCE_GRAPH_SCHEMA_VERSION}`,
    });
  }
  const questions = Array.isArray(graph.questions) ? graph.questions : null;
  const claims = Array.isArray(graph.claims) ? graph.claims : null;
  const limitations = Array.isArray(graph.limitations) ? graph.limitations : null;
  const links = Array.isArray(graph.links) ? graph.links : null;
  if (!questions || !claims || !limitations || !links) {
    issues.push({
      code: 'missing_collections',
      target: '$',
      message: 'questions / claims / limitations / links 必须全部为数组',
    });
    return { ok: false, issues };
  }

  const questionIds = indexIds(questions, 'question', issues);
  const claimIds = indexIds(claims, 'claim', issues);
  const limitationIds = indexIds(limitations, 'limitation', issues);

  for (const q of questions) {
    if (!isObj(q) || !isNonEmptyString(q.id)) continue;
    if (!isNonEmptyString(q.projectId) || !isNonEmptyString(q.statement)) {
      issues.push({ code: 'invalid_question', target: q.id, message: `question ${q.id} 缺少 projectId 或 statement` });
    }
    if (!QUESTION_STATUSES.includes(q.status)) {
      issues.push({ code: 'invalid_question_status', target: q.id, message: `非法 question.status: ${q.status}` });
    }
    if (q.parentQuestionId != null && !questionIds.has(q.parentQuestionId)) {
      issues.push({ code: 'dangling_question_ref', target: q.id, message: `parentQuestionId 不存在: ${q.parentQuestionId}` });
    }
  }

  const unverifiedClaimIds = new Set();
  for (const l of limitations) {
    if (!isObj(l) || !isNonEmptyString(l.id)) continue;
    if (!LIMITATION_SCOPES.includes(l.scope) || !LIMITATION_KINDS.includes(l.kind) || !LIMITATION_SEVERITIES.includes(l.severity)) {
      issues.push({ code: 'invalid_limitation', target: l.id, message: `limitation ${l.id} 枚举值非法` });
    }
    if (!isNonEmptyString(l.statement) || !isNonEmptyString(l.targetId)) {
      issues.push({ code: 'invalid_limitation', target: l.id, message: `limitation ${l.id} 缺少 targetId 或 statement` });
    }
    if (l.scope === 'claim' && isNonEmptyString(l.targetId) && !claimIds.has(l.targetId)) {
      issues.push({ code: 'dangling_claim_ref', target: l.id, message: `limitation ${l.id} 指向不存在 claim: ${l.targetId}` });
    }
    if (l.scope === 'claim' && l.kind === 'unverified_source' && isNonEmptyString(l.targetId)) {
      unverifiedClaimIds.add(l.targetId);
    }
  }

  const digests = isObj(knownRefs?.digests) ? knownRefs.digests : {};
  const supportedClaimIds = new Set();
  for (const link of links) {
    if (!isObj(link)) {
      issues.push({ code: 'invalid_link', target: 'links', message: 'link 必须是对象' });
      continue;
    }
    if (!LINK_FROM_TYPES.includes(link.fromType) || !LINK_TO_TYPES.includes(link.toType) || !LINK_RELATIONS.includes(link.relation)) {
      issues.push({ code: 'invalid_link_enum', target: String(link.fromId || 'links'), message: 'link 枚举值非法' });
      continue;
    }
    if (!isNonEmptyString(link.fromId) || !isNonEmptyString(link.toId)) {
      issues.push({ code: 'invalid_link_id', target: String(link.fromId || 'links'), message: 'link 缺少 fromId 或 toId' });
      continue;
    }
    if (link.fromType === 'claim' && !claimIds.has(link.fromId)) {
      issues.push({ code: 'dangling_claim_ref', target: link.fromId, message: `link.fromId 不存在: ${link.fromId}` });
    }
    if (link.fromType === 'limitation' && !limitationIds.has(link.fromId)) {
      issues.push({ code: 'dangling_limitation_ref', target: link.fromId, message: `link.fromId 不存在: ${link.fromId}` });
    }
    if (link.toType === 'claim' && !claimIds.has(link.toId)) {
      issues.push({ code: 'dangling_claim_ref', target: link.toId, message: `link.toId 不存在: ${link.toId}` });
    }
    if (link.toType === 'limitation' && !limitationIds.has(link.toId)) {
      issues.push({ code: 'dangling_limitation_ref', target: link.toId, message: `link.toId 不存在: ${link.toId}` });
    }
    if (link.fromType === 'claim' && (link.relation === 'supports' || link.relation === 'cites')) {
      supportedClaimIds.add(link.fromId);
    }
    if (link.verifiedDigest != null) {
      if (typeof link.verifiedDigest !== 'string' || !SHA256_RE.test(link.verifiedDigest)) {
        issues.push({ code: 'invalid_digest_format', target: link.fromId, message: 'verifiedDigest 必须是 64 位小写 hex sha256' });
      } else {
        const expected = digests[`${link.toType}:${link.toId}`];
        if (typeof expected === 'string' && expected !== link.verifiedDigest) {
          issues.push({
            code: 'evidence_digest_mismatch',
            target: `${link.toType}:${link.toId}`,
            message: `证据摘要不一致: ${link.toType}:${link.toId}`,
          });
        }
      }
    }
  }

  for (const c of claims) {
    if (!isObj(c) || !isNonEmptyString(c.id)) continue;
    if (!isNonEmptyString(c.statement)) {
      issues.push({ code: 'invalid_claim', target: c.id, message: `claim ${c.id} 缺少 statement` });
    }
    if (!CLAIM_STRENGTHS.includes(c.strength) || !CLAIM_STATUSES.includes(c.status)) {
      issues.push({ code: 'invalid_claim_enum', target: c.id, message: `claim ${c.id} strength/status 非法` });
    }
    if (!isNonEmptyString(c.questionId) || !questionIds.has(c.questionId)) {
      issues.push({ code: 'dangling_question_ref', target: c.id, message: `claim ${c.id} questionId 不存在: ${c.questionId}` });
    }
    const hasSupport = supportedClaimIds.has(c.id);
    if (c.status === 'supported' && !hasSupport) {
      issues.push({
        code: 'supported_claim_without_evidence',
        target: c.id,
        message: `supported claim ${c.id} 必须至少有 1 条 supports/cites 证据边`,
      });
    }
    if (!hasSupport && !unverifiedClaimIds.has(c.id) && c.status !== 'superseded') {
      issues.push({
        code: 'unverified_claim_missing_limitation',
        target: c.id,
        message: `无证据 claim ${c.id} 必须披露 unverified_source limitation`,
      });
    }
  }

  checkSupersedesChain(claims, claimIds, issues);
  return { ok: issues.length === 0, issues };
}

/**
 * 汇总 Evidence Graph 计数（不伪造任何状态）。
 * @param {Record<string, any>} graph
 */
function summarizeEvidenceGraph(graph) {
  const questions = Array.isArray(graph?.questions) ? graph.questions : [];
  const claims = Array.isArray(graph?.claims) ? graph.claims : [];
  const limitations = Array.isArray(graph?.limitations) ? graph.limitations : [];
  const links = Array.isArray(graph?.links) ? graph.links : [];
  const supportedIds = new Set(
    links
      .filter((l) => isObj(l) && l.fromType === 'claim' && (l.relation === 'supports' || l.relation === 'cites'))
      .map((l) => l.fromId),
  );
  return {
    schemaVersion: graph?.schemaVersion ?? null,
    questions: questions.length,
    claims: claims.length,
    limitations: limitations.length,
    links: links.length,
    supportedClaims: claims.filter((c) => isObj(c) && c.status === 'supported' && supportedIds.has(c.id)).length,
    unverifiedClaims: claims.filter((c) => isObj(c) && !supportedIds.has(c.id)).length,
  };
}

module.exports = {
  EVIDENCE_GRAPH_SCHEMA_VERSION,
  QUESTION_STATUSES,
  CLAIM_STRENGTHS,
  CLAIM_STATUSES,
  LIMITATION_SCOPES,
  LIMITATION_KINDS,
  LIMITATION_SEVERITIES,
  LINK_FROM_TYPES,
  LINK_TO_TYPES,
  LINK_RELATIONS,
  validateEvidenceGraph,
  summarizeEvidenceGraph,
};
