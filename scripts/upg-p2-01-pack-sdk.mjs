#!/usr/bin/env node
/**
 * scripts/upg-p2-01-pack-sdk.mjs — UPG-P2-01 Pack SDK / 领域包生命周期 Golden 实测。
 *
 * 真实领域包样本（resources/built-in-packs/petri-pack-create 临时副本）走完整
 * 发布 → 认证（含独立测试）→ 安装 → 升级 → 回滚 → 卸载：
 *   v0.1.0 releasePack/certifyPack → installPack → upgradePack(v0.2.1, 保留 previous)
 *   → rollbackPack(回 0.1.0) → uninstallPack；并测 schema/semver/权限/内核兼容负例、
 *   发布摘要篡改必红、版本回退拒绝、内核侧无领域包 import。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P2-01-PACK-SDK.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-01-PACK-SDK.json');

const packRegistry = require(path.join(ROOT, 'core/shared-backend/pack-registry.js'));
const packSdk = require(path.join(ROOT, 'core/shared-backend/pack-sdk.js'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p201-pack-sdk-'));
const dataDir = path.join(tmp, 'data');
const sourceRoot = path.join(ROOT, 'resources', 'built-in-packs', 'petri-pack-create');

function preparePackCopy(dest, version, marker) {
  fs.cpSync(sourceRoot, dest, { recursive: true });
  const manifestPath = path.join(dest, 'pack.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.version = version;
  manifest.schemaVersion = 2;
  manifest.permissions = ['filesystem:read', 'data:demo'];
  manifest.requires = { ...(manifest.requires || {}), core: '>=0.0.1' };
  manifest.tests = { suite: 'tests' };
  manifest.description = `${manifest.description || ''} ${marker}`.trim();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  fs.mkdirSync(path.join(dest, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'tests', 'pack.test.mjs'), `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport path from 'node:path';\nimport { fileURLToPath } from 'node:url';\nconst root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));\ntest('pack manifest valid', () => {\n  const m = JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf8'));\n  assert.match(m.version, /^\\d+\\.\\d+\\.\\d+$/);\n  assert.equal(m.packId, 'petri-pack-create');\n});\n`);
  return manifest;
}

const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

const v1 = path.join(tmp, 'packsrc-v1');
const v2 = path.join(tmp, 'packsrc-v2');
preparePackCopy(v1, '0.1.0', 'v1');
preparePackCopy(v2, '0.2.1', 'v2');

const rel1 = packSdk.releasePack({ packRoot: v1, outDir: path.join(tmp, 'release-v1'), runTests: true });
const rel2 = packSdk.releasePack({ packRoot: v2, outDir: path.join(tmp, 'release-v2'), runTests: true });
gate('certify_release_v1_v2', rel1.ok && rel2.ok && rel1.certification.tests.ran && rel1.certification.tests.exitCode === 0 && rel2.ok,
  `v1=${rel1.ok}/${rel1.certification?.tests?.exitCode} v2=${rel2.ok}/${rel2.certification?.tests?.exitCode}`);
const verified1 = rel1.ok ? packSdk.verifyPackRelease(rel1.releaseDir) : { ok: false, issues: ['release_failed'] };
gate('release_digest_verified', verified1.ok === true, verified1.issues?.join(',') || verified1.release?.digest?.slice(0, 16));

// 篡改发布文件 → verifyPackRelease 必红
let tamperRejected = false;
if (rel1.ok) {
  const tamperDir = path.join(tmp, 'release-tampered');
  fs.cpSync(rel1.releaseDir, tamperDir, { recursive: true });
  const manifestPath = path.join(tamperDir, 'pack.json');
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  m.description = `${m.description} tampered`;
  fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2) + '\n');
  tamperRejected = packSdk.verifyPackRelease(tamperDir).ok === false;
}
gate('release_tamper_rejected', tamperRejected, 'tampered RELEASE digest rejected');

// 安装 → 升级 → 回滚 → 卸载
let installRes = null;
let upgradeRes = null;
let rollbackRes = null;
let uninstallRes = null;
let installedAfterUpgrade = null;
let installedAfterRollback = null;
let afterUninstall = null;
if (rel1.ok && rel2.ok) {
  installRes = packRegistry.installPack(dataDir, rel1.releaseDir);
  installedAfterUpgrade = null;
  upgradeRes = packRegistry.upgradePack(dataDir, rel2.releaseDir);
  installedAfterUpgrade = packRegistry.readInstalledPacks(dataDir);
  rollbackRes = packRegistry.rollbackPack(dataDir, 'petri-pack-create');
  installedAfterRollback = packRegistry.readInstalledPacks(dataDir);
  uninstallRes = packRegistry.uninstallPack(dataDir, 'petri-pack-create');
  afterUninstall = packRegistry.readInstalledPacks(dataDir);
}
gate('install_v1', Boolean(installRes && installRes.ok && installRes.pack.version === '0.1.0'), `version=${installRes?.pack?.version}`);
gate('upgrade_v2_with_previous', Boolean(upgradeRes && upgradeRes.ok && upgradeRes.fromVersion === '0.1.0' && upgradeRes.toVersion === '0.2.1'
  && installedAfterUpgrade && installedAfterUpgrade[0]?.version === '0.2.1' && installedAfterUpgrade[0]?.previous?.version === '0.1.0'),
`${upgradeRes?.fromVersion} -> ${upgradeRes?.toVersion} previous=${installedAfterUpgrade?.[0]?.previous?.version}`);
gate('rollback_v1', Boolean(rollbackRes && rollbackRes.ok && rollbackRes.fromVersion === '0.2.1' && rollbackRes.version === '0.1.0'
  && installedAfterRollback && installedAfterRollback[0]?.version === '0.1.0'), `restored=${installedAfterRollback?.[0]?.version}`);
gate('uninstall_clean', Boolean(uninstallRes && uninstallRes.ok && Array.isArray(afterUninstall) && afterUninstall.length === 0), `remaining=${afterUninstall?.length}`);

// 负例：非法 manifest / 内核不兼容 / 未知权限 / 降级
const manifestBadVersion = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: 'v1', requires: { core: '>=0.0.1' } });
const manifestBadPermission = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: '1.0.0', requires: { core: '>=0.0.1' }, permissions: ['root:everything'] });
const manifestBadKernel = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: '1.0.0', requires: { core: '>=99.0.0' } });
let downgradeRejected = false;
let rollbackNoPreviousRejected = false;
if (rel1.ok && rel2.ok) {
  // 重新装 v1 后尝试升到 v1（幂等 alreadyCurrent），再验降级拒绝
  const d2 = path.join(tmp, 'data-neg');
  packRegistry.installPack(d2, rel1.releaseDir);
  const same = packRegistry.upgradePack(d2, rel1.releaseDir);
  const down = packRegistry.upgradePack(d2, rel1.releaseDir); // 同版本幂等
  // 先装 v2 再用 v1 升级=降级拒绝
  packRegistry.uninstallPack(d2, 'petri-pack-create');
  packRegistry.installPack(d2, rel2.releaseDir);
  const lower = packRegistry.upgradePack(d2, rel1.releaseDir);
  downgradeRejected = lower.ok === false && lower.error === 'pack_version_not_newer';
  packRegistry.uninstallPack(d2, 'petri-pack-create');
  packRegistry.installPack(d2, rel1.releaseDir);
  const noPrev = packRegistry.rollbackPack(d2, 'petri-pack-create');
  rollbackNoPreviousRejected = noPrev.ok === false && noPrev.error === 'pack_no_previous_version';
  void same; void down;
}
gate('invalid_manifest_rejected', manifestBadVersion.ok === false && manifestBadVersion.errors.includes('version_not_semver')
  && manifestBadPermission.ok === false && manifestBadKernel.ok === false && manifestBadKernel.errors.includes('kernel_incompatible'),
  `badVersion=${manifestBadVersion.errors.join('|')} badPerm=${manifestBadPermission.errors.join('|')} badKernel=${manifestBadKernel.errors.join('|')}`);
gate('downgrade_and_no_previous_rejected', downgradeRejected && rollbackNoPreviousRejected, `downgrade=${downgradeRejected} rollbackNoPrev=${rollbackNoPreviousRejected}`);

// 内核边界：pack-sdk / pack-registry 不得 require 领域包实现（packs/*）
const sdkSource = fs.readFileSync(path.join(ROOT, 'core/shared-backend/pack-sdk.js'), 'utf8');
const regSource = fs.readFileSync(path.join(ROOT, 'core/shared-backend/pack-registry.js'), 'utf8');
const requireLines = `${sdkSource}\n${regSource}`.split('\n').filter((line) => /require\s*\(/.test(line));
const domainImports = requireLines.filter((line) => /packs\/|petri-server\/packs|result-studio|model3d|godot/.test(line));
gate('kernel_no_domain_pack_import', domainImports.length === 0 && !/petri-pack-(bio|create)/.test(sdkSource),
  domainImports.length ? domainImports.join(' | ') : 'pack-sdk/pack-registry require no domain pack implementation');

const evidence = {
  schemaVersion: 1,
  kind: 'upg-p2-01-pack-sdk-evidence',
  generatedAt: new Date().toISOString(),
  classification: 'deterministic_local_pack_fixture_no_network',
  pack: { packId: 'petri-pack-create', source: 'resources/built-in-packs/petri-pack-create (temp copy)', v1: '0.1.0', v2: '0.2.1' },
  release: {
    v1: rel1.ok ? { digest: rel1.release.digest, files: rel1.release.files.length, certified: rel1.release.certified, tests: rel1.certification.tests } : { error: rel1.error },
    v2: rel2.ok ? { digest: rel2.release.digest, files: rel2.release.files.length, certified: rel2.release.certified, tests: rel2.certification.tests } : { error: rel2.error },
    verify: verified1.ok,
  },
  lifecycle: {
    install: installRes?.pack?.version || null,
    upgrade: upgradeRes ? { from: upgradeRes.fromVersion, to: upgradeRes.toVersion, previous: installedAfterUpgrade?.[0]?.previous?.version || null } : null,
    rollback: rollbackRes ? { from: rollbackRes.fromVersion, to: rollbackRes.version } : null,
    uninstall: uninstallRes?.ok || false,
  },
  negative: {
    badVersion: manifestBadVersion.errors,
    badPermission: manifestBadPermission.errors,
    badKernel: manifestBadKernel.errors,
    downgradeRejected,
    rollbackNoPreviousRejected,
    tamperRejected,
  },
  kernelBoundary: { domainImports: domainImports.length },
  validation: {
    packSdkCheck: spawnSync(process.execPath, ['--check', path.join(ROOT, 'core/shared-backend/pack-sdk.js')], { encoding: 'utf8' }).status === 0,
    registryCheck: spawnSync(process.execPath, ['--check', path.join(ROOT, 'core/shared-backend/pack-registry.js')], { encoding: 'utf8' }).status === 0,
  },
  gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
  honestGaps: [
    '本地目录发布/认证（含 pack 自测）与安装/升级/回滚/卸载为真实文件系统闭环；不涉及远程签名/公证/远程分发（G1+ 不在本包）。',
    '样本领域包使用仓库内置 petri-pack-create 的临时副本，不代表其外部 provider 能力在线可用。',
    '升级/回滚只修改安装记录（包源目录与用户数据不动）；运行时依赖装卸沿用既有 pack-lifecycle（未在本包改动）。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify({ gates: evidence.gates, lifecycle: evidence.lifecycle, report: reportPath }, null, 2));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* handle delay */ }
if (!evidence.gates.allPass) process.exitCode = 1;
