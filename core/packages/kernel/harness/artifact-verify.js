'use strict';

/**
 * helpers/harness/artifact-verify.js — Harness v2 产物验证（每个产物一次可复算校验）。
 *
 * 职责（零新依赖、纯本地文件系统）：
 *   - capturePreImage → 变更前快照（回滚依据）
 *   - verifyMutation → 变更后校验（存在/大小/sha256/内容匹配；失败可复算）
 *   - restorePreImage → 校验失败时回滚到变更前
 *   - verifyTaskContract → 任务级验收条件（file_exists / file_contains / file_sha256 / file_min_bytes）
 *
 * 只读不改状态约定：verifyMutation 永不改文件；rollback 由调用方在确认失败后触发。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MUTATION_TOOLS = new Set(['workspace_write', 'workspace_replace']);
const PREIMAGE_MAX_BYTES = 2 * 1024 * 1024;
const CONTRACT_MAX_ITEMS = 20;
const VERIFY_KINDS = new Set(['file_exists', 'file_contains', 'file_sha256', 'file_min_bytes']);

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256Text(text) {
  return sha256Buffer(Buffer.from(String(text == null ? '' : text), 'utf8'));
}

function resolveArtifactPath(workspaceRoot, relPath) {
  if (!workspaceRoot || typeof relPath !== 'string' || !relPath.trim()) return null;
  const root = path.resolve(String(workspaceRoot));
  const abs = path.resolve(root, relPath);
  const rel = path.relative(root, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return { abs, rel: rel.replaceAll('\\', '/') };
}

function isMutationTool(toolName) {
  return MUTATION_TOOLS.has(toolName);
}

function capturePreImage({ workspaceRoot, toolName, args = {} } = {}) {
  if (!isMutationTool(toolName)) return null;
  if (!args || args.dryRun === true) return null;
  const target = resolveArtifactPath(workspaceRoot, args.path);
  if (!target) return { supported: false, existed: false, rel: null, abs: null, text: null };
  try {
    const stat = fs.statSync(target.abs);
    if (!stat.isFile()) return { supported: false, existed: false, rel: target.rel, abs: null, text: null };
    if (stat.size > PREIMAGE_MAX_BYTES) return { supported: false, existed: true, rel: target.rel, abs: null, text: null, oversize: true };
    return { supported: true, rel: target.rel, abs: target.abs, existed: true, text: fs.readFileSync(target.abs, 'utf8') };
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { supported: true, rel: target.rel, abs: target.abs, existed: false, text: null };
    }
    return { supported: false, rel: target.rel, abs: null, text: null, error: String((error && error.code) || (error && error.message) || error) };
  }
}

function restorePreImage(preImage) {
  if (!preImage || preImage.supported === false || !preImage.abs) return { ok: false, skipped: true };
  try {
    if (preImage.existed) {
      fs.mkdirSync(path.dirname(preImage.abs), { recursive: true });
      fs.writeFileSync(preImage.abs, String(preImage.text == null ? '' : preImage.text), 'utf8');
      return { ok: true, restored: 'content' };
    }
    try {
      fs.unlinkSync(preImage.abs);
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error;
    }
    return { ok: true, restored: 'deleted' };
  } catch (error) {
    return { ok: false, error: String((error && error.code) || (error && error.message) || error) };
  }
}

function verifyMutation({ workspaceRoot, toolName, args = {}, result = null } = {}) {
  if (!isMutationTool(toolName)) return { required: false, verified: true, kind: 'not-applicable', checks: [] };
  if (args && args.dryRun === true) return { required: false, verified: true, kind: 'dry-run', checks: [] };
  if (!workspaceRoot) {
    return {
      required: true,
      verified: false,
      skipped: true,
      kind: 'workspace_unavailable',
      checks: [{ name: 'workspace_root', ok: false, detail: 'workspace_root_unavailable' }],
    };
  }
  if (!result || result.ok === false || result.error) {
    return {
      required: true,
      verified: false,
      kind: 'mutation_failed',
      checks: [{ name: 'handler_ok', ok: false, detail: String((result && (result.error || result.message)) || 'handler_failed') }],
    };
  }
  const target = resolveArtifactPath(workspaceRoot, result.path || args.path);
  if (!target) {
    return {
      required: true,
      verified: false,
      kind: 'path',
      checks: [{ name: 'path_contained', ok: false, detail: 'path_outside_workspace' }],
    };
  }
  let stat;
  let content;
  try {
    stat = fs.statSync(target.abs);
    content = fs.readFileSync(target.abs);
  } catch (error) {
    return {
      required: true,
      verified: false,
      kind: toolName,
      checks: [{ name: 'exists', ok: false, detail: String((error && error.code) || (error && error.message) || error) }],
      artifact: { path: target.rel, sha256: null, bytes: 0 },
    };
  }
  const checks = [];
  checks.push({ name: 'exists', ok: stat.isFile() });
  const fileSha = sha256Buffer(content);
  if (typeof result.sha256 === 'string' && result.sha256) {
    checks.push({
      name: 'result_sha256',
      ok: fileSha === result.sha256,
      ...(fileSha === result.sha256 ? {} : { detail: `expected ${result.sha256.slice(0, 12)} got ${fileSha.slice(0, 12)}` }),
    });
  }
  if (toolName === 'workspace_write' && typeof args.content === 'string') {
    const expectedSha = sha256Text(args.content);
    checks.push({
      name: 'content_sha256',
      ok: fileSha === expectedSha,
      ...(fileSha === expectedSha ? {} : { detail: `expected ${expectedSha.slice(0, 12)} got ${fileSha.slice(0, 12)}` }),
    });
    const expectedBytes = Buffer.byteLength(args.content, 'utf8');
    checks.push({
      name: 'content_bytes',
      ok: content.length === expectedBytes,
      ...(content.length === expectedBytes ? {} : { detail: `expected ${expectedBytes} got ${content.length}` }),
    });
  }
  if (toolName === 'workspace_replace') {
    const text = content.toString('utf8');
    if (typeof args.newText === 'string' && args.newText.length > 0 && args.newText !== args.oldText) {
      checks.push({ name: 'new_text_present', ok: text.includes(args.newText), ...(text.includes(args.newText) ? {} : { detail: 'newText 未落盘' }) });
    }
    if (typeof args.expectedSha256 === 'string' && args.expectedSha256) {
      const unchanged = fileSha === args.expectedSha256;
      checks.push({ name: 'content_changed', ok: fileSha !== args.expectedSha256, ...(unchanged ? { detail: '文件 sha 与 expectedSha256 相同（未发生替换）' } : {}) });
    }
  }
  const verified = checks.every((check) => check.ok);
  return {
    required: true,
    verified,
    kind: toolName,
    artifact: { path: target.rel, sha256: fileSha, bytes: content.length },
    checks,
  };
}

function normalizeVerificationContract(raw) {
  if (!Array.isArray(raw)) return [];
  const items = [];
  for (const entry of raw.slice(0, CONTRACT_MAX_ITEMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const kind = String(entry.kind || '').trim();
    if (!VERIFY_KINDS.has(kind)) continue;
    const rel = typeof entry.path === 'string' ? entry.path.trim() : '';
    if (!rel) continue;
    const item = { kind, path: rel };
    if (kind === 'file_contains') {
      if (typeof entry.value !== 'string' || entry.value.length === 0) continue;
      item.value = entry.value;
    } else if (kind === 'file_sha256') {
      if (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256)) continue;
      item.sha256 = entry.sha256.toLowerCase();
    } else if (kind === 'file_min_bytes') {
      const bytes = Number(entry.bytes);
      if (!Number.isFinite(bytes) || bytes < 0) continue;
      item.bytes = Math.floor(bytes);
    }
    items.push(item);
  }
  return items;
}

function verifyTaskContract(contract, { workspaceRoot } = {}) {
  const items = normalizeVerificationContract(contract);
  if (items.length === 0) return { configured: false, ok: true, checks: [], failures: [] };
  const checks = items.map((item) => {
    if (!workspaceRoot) return { kind: item.kind, path: item.path, ok: false, detail: 'workspace_root_unavailable' };
    const target = resolveArtifactPath(workspaceRoot, item.path);
    if (!target) return { kind: item.kind, path: item.path, ok: false, detail: 'path_outside_workspace' };
    try {
      if (item.kind === 'file_exists') {
        const stat = fs.statSync(target.abs);
        const ok = stat.isFile();
        return { kind: item.kind, path: item.path, ok, ...(ok ? {} : { detail: 'not_a_file' }) };
      }
      if (item.kind === 'file_contains') {
        const text = fs.readFileSync(target.abs, 'utf8');
        const ok = text.includes(item.value);
        return { kind: item.kind, path: item.path, ok, ...(ok ? {} : { detail: `缺少内容「${item.value.slice(0, 40)}」` }) };
      }
      if (item.kind === 'file_sha256') {
        const digest = sha256Buffer(fs.readFileSync(target.abs));
        const ok = digest === item.sha256;
        return { kind: item.kind, path: item.path, ok, ...(ok ? {} : { detail: `期望 ${item.sha256.slice(0, 12)} 实际 ${digest.slice(0, 12)}` }) };
      }
      const stat = fs.statSync(target.abs);
      const ok = stat.isFile() && stat.size >= item.bytes;
      return { kind: item.kind, path: item.path, ok, ...(ok ? {} : { detail: `字节数 ${stat.size} < ${item.bytes}` }) };
    } catch (error) {
      return { kind: item.kind, path: item.path, ok: false, detail: String((error && error.code) || (error && error.message) || error) };
    }
  });
  const failures = checks.filter((check) => !check.ok);
  return { configured: true, ok: failures.length === 0, checks, failures };
}

function summarizeChecks(checks = [], limit = 2) {
  return checks
    .filter((check) => check && check.ok === false)
    .slice(0, limit)
    .map((check) => {
      const label = check.name || check.kind || 'check';
      const target = check.path ? `(${check.path})` : '';
      return `${label}${target}${check.detail ? `:${check.detail}` : ''}`;
    })
    .join('；');
}

module.exports = {
  MUTATION_TOOLS,
  sha256Text,
  resolveArtifactPath,
  isMutationTool,
  capturePreImage,
  restorePreImage,
  verifyMutation,
  normalizeVerificationContract,
  verifyTaskContract,
  summarizeChecks,
};
