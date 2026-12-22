/**
 * Evidence Graph v1 Phase 0 契约测试（HK-01 · 零 SQLite 迁移）。
 *
 * 守卫 3 原语（Question / Claim / Limitation）+ 1 类型化边（EvidenceLink）：
 *  - 合法图通过校验（含 digest 核对与版本链 supersedesClaimId）；
 *  - supported Claim 必须至少有 1 条 supports/cites 证据边；
 *  - 无证据支撑的 Claim 必须挂 unverified_source Limitation（诚实边界）；
 *  - 悬空 ID（questionId / targetId / fromId / toId / supersedesClaimId）即报错；
 *  - verifiedDigest 与 knownRefs 不一致即报完整性漂移；
 *  - supersedesClaimId 成环即报错；
 *  - 空图诚实通过并返回统计摘要。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  EVIDENCE_GRAPH_SCHEMA_VERSION,
  validateEvidenceGraph,
  summarizeEvidenceGraph,
} = require('../server/domain/evidence-graph-schema.js');

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

function sampleValidGraph() {
  return {
    schemaVersion: EVIDENCE_GRAPH_SCHEMA_VERSION,
    questions: [
      { id: 'q1', projectId: 'p1', statement: '修复后是否不再越界？', status: 'answered' },
    ],
    claims: [
      {
        id: 'c1',
        questionId: 'q1',
        statement: '循环上界已修正为 i < items.length，回归测试通过',
        strength: 'descriptive',
        status: 'supported',
        origin: { taskId: 't1', toolJobId: 'j1', deliveryManifestSha256: SHA_A },
      },
      {
        id: 'c2',
        questionId: 'q1',
        statement: '尚未验证 Windows 路径分隔符表现',
        strength: 'tentative',
        status: 'draft',
        origin: { taskId: 't1' },
      },
    ],
    limitations: [
      {
        id: 'l1',
        scope: 'claim',
        targetId: 'c1',
        kind: 'env_drift',
        statement: '仅在 macOS arm64 验证',
        severity: 'caution',
      },
      {
        id: 'l2',
        scope: 'claim',
        targetId: 'c2',
        kind: 'unverified_source',
        statement: '暂无 Windows 实跑证据',
        severity: 'info',
      },
    ],
    links: [
      {
        fromType: 'claim',
        fromId: 'c1',
        relation: 'supports',
        toType: 'loop_evidence',
        toId: 'ev-1',
        locator: 'test.log:12',
        verifiedDigest: SHA_A,
      },
    ],
  };
}

test('合法 Evidence Graph 通过校验并给出统计', () => {
  const g = sampleValidGraph();
  const res = validateEvidenceGraph(g, { digests: { 'loop_evidence:ev-1': SHA_A } });
  assert.equal(res.ok, true, JSON.stringify(res.issues));
  assert.deepEqual(res.issues, []);
  const summary = summarizeEvidenceGraph(g);
  assert.deepEqual(summary, {
    schemaVersion: 1,
    questions: 1,
    claims: 2,
    limitations: 2,
    links: 1,
    supportedClaims: 1,
    unverifiedClaims: 1,
  });
});

test('supported Claim 无 supports/cites 证据边必须拒绝', () => {
  const g = sampleValidGraph();
  g.links = [];
  const res = validateEvidenceGraph(g);
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.code === 'supported_claim_without_evidence' && i.target === 'c1'));
});

test('无证据 Claim 缺少 unverified_source Limitation 必须拒绝', () => {
  const g = sampleValidGraph();
  g.limitations = g.limitations.filter((l) => l.id !== 'l2');
  const res = validateEvidenceGraph(g);
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.code === 'unverified_claim_missing_limitation' && i.target === 'c2'));
});

test('悬空引用与 verifiedDigest 不一致必须拒绝', () => {
  const g = sampleValidGraph();
  g.claims[0].questionId = 'q-missing';
  g.links[0].verifiedDigest = SHA_B;
  const res = validateEvidenceGraph(g, { digests: { 'loop_evidence:ev-1': SHA_A } });
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.code === 'dangling_question_ref'));
  assert.ok(res.issues.some((i) => i.code === 'evidence_digest_mismatch'));
});

test('supersedesClaimId 成环必须拒绝', () => {
  const g = sampleValidGraph();
  g.claims[0].supersedesClaimId = 'c2';
  g.claims[1].supersedesClaimId = 'c1';
  const res = validateEvidenceGraph(g);
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.code === 'supersedes_cycle'));
});

test('空图诚实通过且计数为零', () => {
  const g = { schemaVersion: 1, questions: [], claims: [], limitations: [], links: [] };
  const res = validateEvidenceGraph(g);
  assert.equal(res.ok, true);
  assert.deepEqual(summarizeEvidenceGraph(g), {
    schemaVersion: 1,
    questions: 0,
    claims: 0,
    limitations: 0,
    links: 0,
    supportedClaims: 0,
    unverifiedClaims: 0,
  });
});
