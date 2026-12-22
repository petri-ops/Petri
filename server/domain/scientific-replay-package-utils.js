// scientific-replay-package utils — extracted from scientific-replay-package.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

const { isPlainObject } = require('../../vendor/std/is-plain-object');

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { redactSensitiveValue } = require('../../vendor/kernel/lib/redaction.js');
const { REPLAY_PACKAGE_VERSION } = require('../../libs/libcore/schema-versions');
const { stableStringify } = require('./scientific-task-spec');

// The v1 manifest already carries these fields. Its verifier now binds every
// field (apart from its own digest) and the exact on-disk inventory, so an
// edited manifest cannot silently redefine the package it describes.
const REPLAY_DRIFT_KINDS = Object.freeze([
  'input_drift',
  'environment_drift',
  'plugin_drift',
  'parameter_drift',
  'execution_failure',
  'artifact_drift',
]);
const SENSITIVE_KEY = /(?:authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|secret|private[_-]?key)/i;
const SECRET_VALUE = /(?:sk-[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[A-Z0-9]{16})/;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const PACKAGE_MANIFEST_FIELDS = Object.freeze([
  'replayPackageVersion',
  'status',
  'packageDigest',
  'sourceDigest',
  'privacyMode',
  'requiredFiles',
  'files',
  'generatedAt',
]);
const REQUIRED_PACKAGE_FILES = Object.freeze([
  'task-spec.json',
  'context-checkpoint.json',
  'workflow-plan.json',
  'job-manifest.json',
  'artifact-manifest.json',
  'delivery-manifest.json',
  'provenance.json',
  'replay.json',
  'HANDOFF.md',
  'repro/reproduce.mjs',
]);
const PACKAGE_PRIVACY_MODES = new Set([
  'references_only',
  'repository_demo_data_only',
  'project_bound_private',
]);
const PACKAGE_STATUSES = new Set(['complete', 'partial_history']);

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  return sha256Buffer(fs.readFileSync(filePath));
}

function parseJson(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function relativeInside(root, target) {
  if (!root || !target) return null;
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) return null;
  return path.relative(resolvedRoot, resolvedTarget).split(path.sep).join('/');
}

function isSafePackageRelativePath(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\')) return false;
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) return false;
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return false;
  return path.posix.normalize(value) === value;
}

function sameOrderedStrings(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function packageManifestDigestPayload(manifest) {
  return {
    replayPackageVersion: manifest.replayPackageVersion,
    status: manifest.status,
    sourceDigest: manifest.sourceDigest,
    privacyMode: manifest.privacyMode,
    requiredFiles: manifest.requiredFiles,
    files: manifest.files,
    generatedAt: manifest.generatedAt,
  };
}

function packageManifestDigest(manifest) {
  return sha256Buffer(Buffer.from(stableStringify(packageManifestDigestPayload(manifest))));
}

function collectPackageTree(packageDir, excluded = new Set()) {
  const files = [];
  const unsupported = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(dir, entry.name);
      const relativePath = relativeInside(packageDir, absolute);
      if (!relativePath) {
        unsupported.push({ relativePath: null, kind: 'path_outside_package' });
      } else if (entry.isSymbolicLink()) {
        unsupported.push({ relativePath, kind: 'symlink' });
      } else if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile()) {
        if (!excluded.has(relativePath)) {
          files.push({ relativePath, sha256: hashFile(absolute), sizeBytes: fs.statSync(absolute).size });
        }
      } else {
        unsupported.push({ relativePath, kind: 'non_regular' });
      }
    }
  };
  walk(packageDir);
  return { files, unsupported };
}

function inspectPackagedRegularFile(packageDir, relativePath) {
  if (!isSafePackageRelativePath(relativePath)) return { ok: false, code: 'package_path_invalid' };
  const target = path.resolve(packageDir, relativePath);
  if (relativeInside(packageDir, target) == null) return { ok: false, code: 'package_path_escape' };
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isFile()) return { ok: false, code: 'package_file_not_regular' };
    const realTarget = fs.realpathSync(target);
    if (relativeInside(packageDir, realTarget) == null) return { ok: false, code: 'package_path_escape' };
    return { ok: true, target, stat };
  } catch {
    return { ok: false, code: 'package_file_missing' };
  }
}

function validatePackageManifestSchema(manifest) {
  const issues = [];
  if (!isPlainObject(manifest)) return { issues: [{ code: 'package_manifest_schema_invalid' }] };
  const keys = Object.keys(manifest);
  for (const field of keys) {
    if (!PACKAGE_MANIFEST_FIELDS.includes(field)) issues.push({ code: 'package_manifest_unknown_field', field });
  }
  for (const field of PACKAGE_MANIFEST_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(manifest, field)) issues.push({ code: 'package_manifest_field_missing', field });
  }
  if (manifest.replayPackageVersion !== REPLAY_PACKAGE_VERSION) {
    issues.push({ code: 'package_manifest_version_invalid', actual: manifest.replayPackageVersion || null });
  }
  if (!PACKAGE_STATUSES.has(manifest.status)) issues.push({ code: 'package_manifest_status_invalid' });
  if (!SHA256_HEX.test(String(manifest.packageDigest || ''))) issues.push({ code: 'package_manifest_digest_invalid' });
  if (!SHA256_HEX.test(String(manifest.sourceDigest || ''))) issues.push({ code: 'package_manifest_source_digest_invalid' });
  if (!PACKAGE_PRIVACY_MODES.has(manifest.privacyMode)) issues.push({ code: 'package_manifest_privacy_mode_invalid' });
  if (typeof manifest.generatedAt !== 'string' || !manifest.generatedAt || Number.isNaN(Date.parse(manifest.generatedAt))) {
    issues.push({ code: 'package_manifest_generated_at_invalid' });
  }

  if (!Array.isArray(manifest.requiredFiles)
      || !sameOrderedStrings(manifest.requiredFiles, REQUIRED_PACKAGE_FILES)) {
    issues.push({ code: 'package_manifest_required_files_invalid' });
  }
  if (!Array.isArray(manifest.files)) {
    issues.push({ code: 'package_manifest_files_invalid' });
  } else {
    const seenPaths = new Set();
    for (const item of manifest.files) {
      if (!isPlainObject(item)) {
        issues.push({ code: 'package_manifest_file_entry_invalid' });
        continue;
      }
      const itemKeys = Object.keys(item);
      if (itemKeys.length !== 3 || itemKeys.some((key) => !['relativePath', 'sha256', 'sizeBytes'].includes(key))) {
        issues.push({ code: 'package_manifest_file_entry_schema_invalid', path: item.relativePath || null });
      }
      if (!isSafePackageRelativePath(item.relativePath) || item.relativePath === 'package-manifest.json') {
        issues.push({ code: 'package_manifest_file_path_invalid', path: item.relativePath || null });
      } else if (seenPaths.has(item.relativePath)) {
        issues.push({ code: 'package_manifest_file_duplicate', path: item.relativePath });
      } else {
        seenPaths.add(item.relativePath);
      }
      if (!SHA256_HEX.test(String(item.sha256 || ''))) {
        issues.push({ code: 'package_manifest_file_hash_invalid', path: item.relativePath || null });
      }
      if (!Number.isSafeInteger(item.sizeBytes) || item.sizeBytes < 0) {
        issues.push({ code: 'package_manifest_file_size_invalid', path: item.relativePath || null });
      }
    }
  }
  return { issues };
}

function safeSegment(value, fallback = 'item') {
  const normalized = String(value || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return normalized || fallback;
}

function stripSensitiveKeys(value) {
  const redacted = redactSensitiveValue(value);
  if (Array.isArray(redacted)) return redacted.map(stripSensitiveKeys);
  if (!redacted || typeof redacted !== 'object') return redacted;
  const output = {};
  for (const [key, child] of Object.entries(redacted)) {
    if (SENSITIVE_KEY.test(key)) continue;
    output[key] = stripSensitiveKeys(child);
  }
  return output;
}

function sanitizeParams(params, inputs, includeFixtureInputs) {
  const byRole = new Map((inputs || []).map((item) => [String(item.role || ''), item]));
  const visit = (value, key = '') => {
    if (Array.isArray(value)) return value.map((item) => visit(item, key));
    if (value && typeof value === 'object') {
      const output = {};
      for (const [childKey, child] of Object.entries(value)) {
        if (SENSITIVE_KEY.test(childKey)) continue;
        output[childKey] = visit(child, childKey);
      }
      return output;
    }
    if (typeof value !== 'string') return value;
    const input = byRole.get(key);
    if (input) return includeFixtureInputs ? `inputs/${input.relativePath}` : `input://${input.role}`;
    if (path.isAbsolute(value)) return `external://${path.basename(value)}`;
    return value;
  };
  return visit(stripSensitiveKeys(params || {}));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + '\n');
}

function writeText(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value);
}

function projectJobResult(job) {
  if (job?.result && typeof job.result === 'object') return job.result;
  return parseJson(job?.result_json, {});
}

function projectJobParams(job) {
  if (job?.params && typeof job.params === 'object' && !Array.isArray(job.params)) return job.params;
  return parseJson(job?.params_json, {});
}

function resolveRevisionInputSource({ projectRoot, input, params }) {
  const realProjectRoot = fs.realpathSync(projectRoot);
  const relativePath = String(input?.relativePath || '').trim();
  const expectedHash = String(input?.sha256 || '').trim();
  const candidates = [
    relativePath ? path.join(realProjectRoot, relativePath) : null,
    input?.id && typeof params?.[input.id] === 'string' ? params[input.id] : null,
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const target = fs.realpathSync(candidate);
      if (relativeInside(realProjectRoot, target) == null || !fs.statSync(target).isFile()) continue;
      if (hashFile(target) === expectedHash) return target;
    } catch { /* Try the next authoritative project-contained location. */ }
  }
  throw new Error(`result_revision_replay_input_unavailable:${input?.id || 'unknown'}`);
}


module.exports = {
  crypto,
  fs,
  path,
  REPLAY_DRIFT_KINDS,
  SENSITIVE_KEY,
  SECRET_VALUE,
  SHA256_HEX,
  PACKAGE_MANIFEST_FIELDS,
  REQUIRED_PACKAGE_FILES,
  PACKAGE_PRIVACY_MODES,
  PACKAGE_STATUSES,
  sha256Buffer,
  hashFile,
  parseJson,
  relativeInside,
  isSafePackageRelativePath,
  sameOrderedStrings,
  packageManifestDigestPayload,
  packageManifestDigest,
  collectPackageTree,
  inspectPackagedRegularFile,
  validatePackageManifestSchema,
  safeSegment,
  stripSensitiveKeys,
  sanitizeParams,
  writeJson,
  writeText,
  projectJobResult,
  projectJobParams,
  resolveRevisionInputSource
};
