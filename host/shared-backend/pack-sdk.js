'use strict';

/**
 * shared-backend/pack-sdk.js — UPG-P2-01 Pack SDK / 领域包生命周期。
 *
 * 稳定协议（内核只保留协议，不知道任何领域包/领域工具名）：
 *   - manifest schema：packId/version(semver)/name/requires.core(kernel range)/permissions/
 *     provides/requires.runtimes；缺失核心字段或不满足内核范围 fail-closed。
 *   - semver：compareSemver / satisfiesRange（支持 `*`、精确、`>=`、`>`、`<=`、`<`、`^`）。
 *   - 独立测试认证 certifyPack：manifest+schema+内容+声明测试（pack.json `tests.suite`
 *     相对目录内 *.test.mjs / *.test.cjs，node --test 子进程有界执行；未声明如实 skipped）。
 *   - 发布 releasePack：认证+树摘要（RELEASE.json 含 files sha256/digest/版本/权限/内核范围）。
 *   - 安装/升级/回滚/卸载编排沿用 pack-registry（本模块只做协议/认证/发布）。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { SEMVER_RE, parseSemver, compareSemver, satisfiesRange } = require('./pack-semver');

const RELEASE_SCHEMA_VERSION = 1;
const PACK_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const KERNEL_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
    return String(pkg.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
})();

function validatePackManifest(manifest, { kernelVersion = KERNEL_VERSION } = {}) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, errors: ['manifest_not_object'], manifest: null };
  }
  const packId = String(manifest.packId || '').trim();
  if (!PACK_ID_RE.test(packId)) errors.push('packId_invalid');
  const version = String(manifest.version || '').trim();
  if (!parseSemver(version)) errors.push('version_not_semver');
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) errors.push('name_missing');
  const requires = manifest.requires && typeof manifest.requires === 'object' ? manifest.requires : null;
  const coreRange = requires && typeof requires.core === 'string' ? requires.core.trim() : '';
  if (!coreRange) errors.push('requires_core_missing');
  else if (!satisfiesRange(kernelVersion, coreRange)) errors.push('kernel_incompatible');
  let permissions = undefined;
  try {
    const { normalizePermissions } = require('./pack-registry');
    const perms = normalizePermissions(manifest.permissions);
    if (!perms.ok) errors.push(perms.error);
    else permissions = perms.permissions;
  } catch {
    if (manifest.permissions !== undefined) errors.push('permissions_unverifiable');
  }
  if (manifest.provides !== undefined && (typeof manifest.provides !== 'object' || Array.isArray(manifest.provides))) {
    errors.push('provides_invalid');
  }
  if (manifest.tests !== undefined) {
    const suite = typeof manifest.tests === 'string'
      ? manifest.tests
      : manifest.tests && typeof manifest.tests === 'object' ? manifest.tests.suite : null;
    if (typeof suite !== 'string' || !suite.trim() || path.isAbsolute(suite) || suite.split(/[\\/]+/).includes('..')) {
      errors.push('tests_suite_invalid');
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    manifest: errors.length === 0 ? {
      packId,
      name: String(manifest.name).trim(),
      version,
      description: typeof manifest.description === 'string' ? manifest.description : '',
      permissions,
      kernelRange: coreRange,
      providesKeys: manifest.provides && typeof manifest.provides === 'object' ? Object.keys(manifest.provides).sort() : [],
      testsSuite: manifest.tests !== undefined
        ? (typeof manifest.tests === 'string' ? manifest.tests : manifest.tests.suite)
        : null,
    } : null,
  };
}

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function collectReleaseFiles(packRoot, { excludeNames = new Set(['RELEASE.json', '.DS_Store']) } = {}) {
  const files = [];
  const root = path.resolve(packRoot);
  const walk = (dir, rel) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { walk(full, childRel); continue; }
      if (!entry.isFile() || excludeNames.has(entry.name)) continue;
      const bytes = fs.readFileSync(full);
      files.push({ path: childRel, sha256: sha256Buffer(bytes), bytes: bytes.length });
    }
  };
  walk(root, '');
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

function releaseDigest(files) {
  return sha256Buffer(Buffer.from(JSON.stringify((files || []).map((f) => [f.path, f.sha256, f.bytes]))));
}

function listTestFiles(packRoot, suiteRel) {
  const root = path.resolve(packRoot);
  const suiteDir = path.resolve(root, suiteRel);
  if (suiteDir !== root && !suiteDir.startsWith(`${root}${path.sep}`)) return [];
  let entries;
  try { entries = fs.readdirSync(suiteDir, { withFileTypes: true }); } catch { return []; }
  return entries
    .filter((e) => e.isFile() && /\.test\.(mjs|cjs|js)$/.test(e.name))
    .map((e) => path.join(suiteDir, e.name))
    .sort();
}

function certifyPack(packRoot, { runTests = true, timeoutMs = 30_000 } = {}) {
  const root = path.resolve(String(packRoot || ''));
  const checks = [];
  const push = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  let manifestRaw = null;
  try { manifestRaw = JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf8')); } catch { manifestRaw = null; }
  const validation = validatePackManifest(manifestRaw);
  push('manifest_schema', validation.ok, validation.ok ? `${validation.manifest.packId}@${validation.manifest.version}` : validation.errors.join(','));
  let content = null;
  try { content = require('./pack-registry').validatePackDir(root); } catch { content = { ok: false, error: 'content_unverifiable' }; }
  push('content_loadable', Boolean(content && content.ok), content && content.ok ? 'pack content valid' : (content && content.error) || 'invalid');
  let files = [];
  try { files = collectReleaseFiles(root); } catch { files = []; }
  push('pack_tree_nonempty', files.length > 0, `files=${files.length}`);
  let tests = { declared: false, ran: false, files: 0, exitCode: null, skipped: true };
  if (validation.ok && validation.manifest.testsSuite) {
    const suiteFiles = listTestFiles(root, validation.manifest.testsSuite);
    tests = { declared: true, ran: false, files: suiteFiles.length, exitCode: null, skipped: true };
    if (suiteFiles.length === 0) {
      push('pack_tests_present', false, `no test files in ${validation.manifest.testsSuite}`);
    } else if (runTests) {
      const childEnv = { ...process.env };
      delete childEnv.NODE_TEST_CONTEXT;
      delete childEnv.NODE_TEST_WORKER_ID;
      const result = spawnSync(process.execPath, ['--test', ...suiteFiles], {
        cwd: root, env: childEnv, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024,
      });
      tests = { declared: true, ran: true, files: suiteFiles.length, exitCode: result.status, skipped: false };
      push('pack_tests_pass', result.status === 0, `files=${suiteFiles.length} exit=${result.status}`);
    } else {
      push('pack_tests_present', true, `files=${suiteFiles.length} (execution skipped by request)`);
    }
  }
  const ok = checks.every((c) => c.ok);
  return {
    ok,
    packId: validation.manifest ? validation.manifest.packId : null,
    version: validation.manifest ? validation.manifest.version : null,
    manifest: validation.manifest,
    kernelVersion: KERNEL_VERSION,
    checks,
    tests,
    digest: releaseDigest(files),
    files,
  };
}

function copyTree(sourceDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  fs.cpSync(sourceDir, destDir, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.git|RELEASE\.json)$/.test(src),
  });
}

/**
 * 发布：认证通过后把包复制到发布目录并写 RELEASE.json（树摘要+文件清单）。
 * @param {{packRoot?:string, outDir?:string, runTests?:boolean}} [opts]
 */
function releasePack({ packRoot = '', outDir = '', runTests = true } = {}) {
  const certification = certifyPack(packRoot, { runTests });
  if (!certification.ok) return { ok: false, error: 'pack_certification_failed', certification };
  const resolvedOut = path.resolve(String(outDir || ''));
  if (!outDir) return { ok: false, error: 'release_outdir_required' };
  try { fs.rmSync(resolvedOut, { recursive: true, force: true }); } catch { /* 新目录 */ }
  try {
    copyTree(path.resolve(packRoot), resolvedOut);
  } catch (error) {
    return { ok: false, error: `release_copy_failed:${error.message}` };
  }
  const files = collectReleaseFiles(resolvedOut);
  const release = {
    releaseSchemaVersion: RELEASE_SCHEMA_VERSION,
    packId: certification.packId,
    version: certification.version,
    name: certification.manifest.name,
    kernelRange: certification.manifest.kernelRange,
    permissions: certification.manifest.permissions || null,
    providesKeys: certification.manifest.providesKeys,
    digest: releaseDigest(files),
    files,
    certified: true,
    certificationTests: {
      declared: certification.tests.declared,
      ran: certification.tests.ran,
      files: certification.tests.files,
      exitCode: certification.tests.exitCode,
    },
    releasedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(resolvedOut, 'RELEASE.json'), `${JSON.stringify(release, null, 2)}\n`, 'utf8');
  return { ok: true, releaseDir: resolvedOut, release, certification };
}

function verifyPackRelease(releaseDir) {
  const root = path.resolve(String(releaseDir || ''));
  const issues = [];
  let release = null;
  try { release = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE.json'), 'utf8')); } catch { issues.push('release_manifest_unreadable'); }
  if (!release) return { ok: false, issues, release: null };
  if (release.releaseSchemaVersion !== RELEASE_SCHEMA_VERSION) issues.push('release_schema_version');
  const files = collectReleaseFiles(root);
  const digest = releaseDigest(files);
  if (digest !== release.digest) issues.push('release_digest_mismatch');
  const declared = new Map((Array.isArray(release.files) ? release.files : []).map((f) => [f.path, f.sha256]));
  for (const file of files) {
    if (declared.get(file.path) !== file.sha256) issues.push(`release_file_mismatch:${file.path}`);
  }
  const validation = validatePackManifest(
    (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf8')); } catch { return null; } })(),
  );
  if (!validation.ok) issues.push(`manifest_invalid:${validation.errors.join(',')}`);
  if (validation.manifest && (validation.manifest.packId !== release.packId || validation.manifest.version !== release.version)) {
    issues.push('release_manifest_mismatch');
  }
  return { ok: issues.length === 0, issues, release, files };
}

module.exports = {
  RELEASE_SCHEMA_VERSION,
  KERNEL_VERSION,
  SEMVER_RE,
  parseSemver,
  compareSemver,
  satisfiesRange,
  validatePackManifest,
  collectReleaseFiles,
  releaseDigest,
  certifyPack,
  releasePack,
  verifyPackRelease,
};
