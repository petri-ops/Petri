'use strict';

/**
 * helpers/trust/evidence-bundle.js — UPG-P1-05 可离线校验的证据包（导出 + 校验）。
 *
 * 导出：基于 artifact-provenance 单源构建便携 JSON（任务/产物来源链/审批/模型成本/
 * 文件 diff/产物内容与 sha256 + bundleHash），不依赖数据库/网络即可校验。
 * 离线校验：verifyEvidenceBundle(bundle) 只做纯计算（stableStringify 重算 bundleHash +
 * 逐产物内容 sha256）+ 路径安全/来源链完整性检查；不使用 DB/FS/网络。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { stableStringify } = require('../../../host/packages/kernel/lib/canonical-json.js');

const BUNDLE_SCHEMA_VERSION = 1;
const BUNDLE_KIND = 'petri-evidence-bundle';
const MAX_CONTENT_BYTES = 512 * 1024;

function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function isSafeRelativeArtifactPath(p) {
  const value = String(p || '');
  if (!value || value.includes('\0')) return false;
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  const parts = value.split(/[\\/]+/);
  if (parts.some((part) => part === '..' || part === '')) return false;
  return true;
}

function workspaceRootForProject(projectId, sqlite) {
  if (!projectId || !sqlite) return null;
  try {
    const row = sqlite.prepare('SELECT workspace_path FROM projects WHERE id = ?').get(String(projectId));
    return row && row.workspace_path ? String(row.workspace_path) : null;
  } catch {
    return null;
  }
}

function readArtifactContent(root, relativePath) {
  if (!root || !isSafeRelativeArtifactPath(relativePath)) {
    return { contentStatus: 'path_unavailable', content: null, computedSha256: null, sizeBytes: null };
  }
  try {
    const rootAbs = path.resolve(root);
    const full = path.resolve(rootAbs, relativePath);
    if (full !== rootAbs && !full.startsWith(`${rootAbs}${path.sep}`)) {
      return { contentStatus: 'outside_workspace', content: null, computedSha256: null, sizeBytes: null };
    }
    const stat = fs.statSync(full);
    if (!stat.isFile()) return { contentStatus: 'not_file', content: null, computedSha256: null, sizeBytes: null };
    if (stat.size > MAX_CONTENT_BYTES) {
      return { contentStatus: 'too_large', content: null, computedSha256: null, sizeBytes: stat.size };
    }
    const buf = fs.readFileSync(full);
    const computedSha256 = crypto.createHash('sha256').update(buf).digest('hex');
    if (buf.includes(0)) {
      return { contentStatus: 'binary', content: null, computedSha256, sizeBytes: stat.size };
    }
    return { contentStatus: 'included', content: buf.toString('utf8'), computedSha256, sizeBytes: stat.size };
  } catch {
    return { contentStatus: 'unavailable', content: null, computedSha256: null, sizeBytes: null };
  }
}

function taskProjectId(task) {
  const params = task && task.params && typeof task.params === 'object' ? task.params : {};
  const context = params.context && typeof params.context === 'object' ? params.context : {};
  return context.projectId ? String(context.projectId) : null;
}

/**
 * 导出证据包（不写盘；调用方决定下载/保存）。
 * @param {{taskId?:string, conversationId?:string, userId?:string, artifactPath?:string|null, sqlite?:object}} opts
 */
function createEvidenceBundle({ taskId = null, conversationId = null, userId = null, artifactPath = null, sqlite = null } = {}) {
  const { buildTaskProvenance } = require('./artifact-provenance');
  let dbSqlite = sqlite;
  if (!dbSqlite) {
    try { dbSqlite = require('../../db').getDatabase(); } catch { dbSqlite = null; }
  }
  const provenance = buildTaskProvenance({ taskId, conversationId, userId, artifactPath, sqlite: dbSqlite });
  if (!provenance.ok) return provenance;
  const taskRecord = (() => {
    try { return require('../../agent-task-store').getAgentTask(provenance.taskId); } catch { return null; }
  })();
  const projectId = taskProjectId(taskRecord);
  const workspaceRoot = workspaceRootForProject(projectId, dbSqlite);
  const artifacts = [];
  for (const item of provenance.items) {
    if (!item.path) continue;
    const read = readArtifactContent(workspaceRoot, item.path);
    const knownSha = item.artifact && item.artifact.sha256 ? item.artifact.sha256 : null;
    artifacts.push({
      path: item.path,
      verified: Boolean(item.artifact && item.artifact.verified),
      declaredSha256: knownSha,
      computedSha256: read.computedSha256,
      sha256: read.computedSha256 || knownSha || null,
      sizeBytes: read.sizeBytes,
      contentStatus: read.contentStatus,
      contentEncoding: read.content ? 'utf8' : null,
      content: read.content,
    });
  }
  const body = {
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    kind: BUNDLE_KIND,
    generatedAt: new Date().toISOString(),
    offlineVerification: {
      algorithm: 'sha256',
      canonicalization: 'stableStringify',
      verifier: 'scripts/evidence-bundle-verify.mjs',
      note: 'bundleHash = sha256(stableStringify(bundle without bundleHash)); 每个含 content 的产物 sha256(content) 必须等于 artifact.sha256。',
    },
    task: {
      taskId: provenance.taskId,
      projectId,
      ...provenance.task,
    },
    artifacts,
    provenance: {
      items: provenance.items.map((item) => ({
        path: item.path,
        artifact: item.artifact,
        sections: item.sections,
        reproduction: item.reproduction,
        sourceChain: item.sourceChain,
      })),
      sourceChain: provenance.sourceChain,
    },
  };
  const bundleHash = sha256Text(stableStringify(body));
  return { ...body, bundleId: `evb_${bundleHash.slice(0, 16)}`, bundleHash };
}

function verifyEvidenceBundle(bundle) {
  const checks = [];
  const issues = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
    if (!ok) issues.push({ name, detail: String(detail || '') });
  };
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    check('bundle_object', false, 'bundle must be an object');
    return { ok: false, checks, issues, contentChecked: 0, contentMissing: [] };
  }
  check('bundle_kind', bundle.schemaVersion === BUNDLE_SCHEMA_VERSION && bundle.kind === BUNDLE_KIND, `schemaVersion=${bundle.schemaVersion} kind=${bundle.kind}`);
  const { bundleHash, bundleId: _bundleId, ...rest } = bundle;
  const expectedHash = sha256Text(stableStringify(rest));
  check('bundle_hash', typeof bundleHash === 'string' && /^[a-f0-9]{64}$/.test(bundleHash) && bundleHash === expectedHash, `declared=${String(bundleHash || '').slice(0, 16)} computed=${expectedHash.slice(0, 16)}`);
  const artifacts = Array.isArray(bundle.artifacts) ? bundle.artifacts : [];
  check('artifact_present', artifacts.length > 0, `count=${artifacts.length}`);
  const unsafePaths = artifacts.map((a) => a && a.path).filter((p) => !isSafeRelativeArtifactPath(p));
  check('artifact_paths_safe', unsafePaths.length === 0, unsafePaths.length ? `unsafe=${unsafePaths.join(',')}` : 'all relative inside workspace');
  let contentChecked = 0;
  const contentMissing = [];
  const mismatches = [];
  for (const artifact of artifacts) {
    if (!artifact || typeof artifact !== 'object') continue;
    if (typeof artifact.content === 'string') {
      contentChecked += 1;
      const actual = sha256Text(artifact.content);
      if (!artifact.sha256 || actual !== artifact.sha256) {
        mismatches.push(`${artifact.path}: declared=${String(artifact.sha256 || '').slice(0, 12)} actual=${actual.slice(0, 12)}`);
      }
    } else {
      contentMissing.push(String(artifact.path || '(unknown)'));
    }
  }
  check('artifact_content_integrity', mismatches.length === 0 && contentChecked > 0, mismatches.length ? mismatches.join('; ') : `checked=${contentChecked} missing=${contentMissing.length}`);
  const items = bundle.provenance && Array.isArray(bundle.provenance.items) ? bundle.provenance.items : [];
  const requiredSections = ['input', 'commands', 'models', 'approvals', 'fileDiff', 'verification'];
  const unreadable = [];
  for (const item of items) {
    const sections = item && item.sections && typeof item.sections === 'object' ? item.sections : null;
    const chain = item && Array.isArray(item.sourceChain) ? item.sourceChain : [];
    if (!sections || requiredSections.some((key) => !(key in sections)) || chain.length === 0) {
      unreadable.push(String(item && item.path || '(unknown)'));
    }
  }
  check('provenance_readable', items.length > 0 && unreadable.length === 0, unreadable.length ? `unreadable=${unreadable.join(',')}` : `items=${items.length}`);
  return {
    ok: issues.length === 0,
    checks,
    issues,
    contentChecked,
    contentMissing,
  };
}

module.exports = {
  BUNDLE_SCHEMA_VERSION,
  BUNDLE_KIND,
  isSafeRelativeArtifactPath,
  createEvidenceBundle,
  verifyEvidenceBundle,
};
