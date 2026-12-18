/**
 * test/upg-p2-01-pack-sdk.test.mjs — UPG-P2-01 Pack SDK / 领域包生命周期 HK-01 门禁。
 *
 * 覆盖：manifest schema / semver / 权限 / 内核兼容校验；独立测试认证 + 发布摘要 +
 * 篡改必红；安装→升级→回滚→卸载全生命周期（previous 存档/降级拒绝/无上版本拒绝）；
 * 内核侧无领域包 import；Golden 证据门禁。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p201-'));
const packSdk = require(path.join(ROOT, 'host/shared-backend/compat/pack-sdk.js'));
const packRegistry = require(path.join(ROOT, 'host/shared-backend/domain/pack-registry.js'));

after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

function makePack(name, version, extra = {}) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugins', 'installed.json'), '[]\n');
  fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify({
    packId: 'demo-pack-sdk',
    name: 'Demo Pack SDK',
    version,
    schemaVersion: 2,
    description: 'demo',
    permissions: ['filesystem:read'],
    requires: { core: '>=0.0.1' },
    provides: { plugins: 'plugins/' },
    tests: { suite: 'tests' },
    ...extra,
  }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'tests', 'pack.test.mjs'), "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('ok', () => assert.equal(1 + 1, 2));\n");
  return dir;
}

describe('Pack SDK 协议（manifest / semver / 权限 / 内核兼容）', () => {
  it('semver 比较与范围（精确/>=/~ ^/预发布）', () => {
    assert.equal(packSdk.compareSemver('0.2.1', '0.1.0'), 1);
    assert.equal(packSdk.compareSemver('0.1.0', '0.1.0'), 0);
    assert.equal(packSdk.compareSemver('0.0.9', '0.1.0'), -1);
    assert.equal(packSdk.compareSemver('v1.0.0', '1.0.0'), null);
    assert.equal(packSdk.satisfiesRange('0.0.7', '>=0.0.1'), true);
    assert.equal(packSdk.satisfiesRange('0.0.7', '>=0.0.1-rc.7'), true);
    assert.equal(packSdk.satisfiesRange('0.0.7', '^0.0.7'), true);
    assert.equal(packSdk.satisfiesRange('0.0.8', '^0.0.7'), false);
    assert.equal(packSdk.satisfiesRange('0.1.5', '^0.1.0'), true);
    assert.equal(packSdk.satisfiesRange('0.1.5', '*'), true);
    assert.equal(packSdk.satisfiesRange('0.1.5', '>=99.0.0'), false);
  });

  it('manifest 校验：合法通过；非法版本/未知权限/内核不兼容/缺 requires.core 拒绝', () => {
    const good = packSdk.validatePackManifest({ packId: 'demo-pack', name: 'Demo', version: '1.2.3', requires: { core: '>=0.0.1' }, permissions: ['filesystem:read', 'data:demo'] });
    assert.equal(good.ok, true);
    assert.equal(good.manifest.version, '1.2.3');
    const badVersion = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: 'v1', requires: { core: '>=0.0.1' } });
    assert.equal(badVersion.ok, false);
    assert.ok(badVersion.errors.includes('version_not_semver'));
    const badPerm = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: '1.0.0', requires: { core: '>=0.0.1' }, permissions: ['root:all'] });
    assert.equal(badPerm.ok, false);
    const badKernel = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: '1.0.0', requires: { core: '>=99.0.0' } });
    assert.equal(badKernel.ok, false);
    assert.ok(badKernel.errors.includes('kernel_incompatible'));
    const missingCore = packSdk.validatePackManifest({ packId: 'demo', name: 'X', version: '1.0.0' });
    assert.equal(missingCore.ok, false);
    assert.ok(missingCore.errors.includes('requires_core_missing'));
  });
});

describe('独立测试认证 + 发布 + 摘要校验', () => {
  it('certifyPack 运行包内测试；releasePack 产 RELEASE.json 且可校验；篡改必红', () => {
    const v1 = makePack('cert-v1', '0.1.0');
    const rel = packSdk.releasePack({ packRoot: v1, outDir: path.join(tmp, 'release-cert-v1'), runTests: true });
    assert.equal(rel.ok, true, JSON.stringify(rel.certification && rel.certification.checks));
    assert.equal(rel.certification.tests.ran, true);
    assert.equal(rel.certification.tests.exitCode, 0);
    assert.equal(rel.release.certified, true);
    assert.match(rel.release.digest, /^[a-f0-9]{64}$/);
    assert.ok(rel.release.files.some((f) => f.path === 'pack.json'));
    const verified = packSdk.verifyPackRelease(rel.releaseDir);
    assert.equal(verified.ok, true, verified.issues.join(','));
    const tampered = path.join(tmp, 'release-cert-tampered');
    fs.cpSync(rel.releaseDir, tampered, { recursive: true });
    const manifest = path.join(tampered, 'pack.json');
    const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    m.description = 'tampered';
    fs.writeFileSync(manifest, JSON.stringify(m, null, 2) + '\n');
    const v = packSdk.verifyPackRelease(tampered);
    assert.equal(v.ok, false);
    assert.ok(v.issues.some((i) => i.includes('digest') || i.includes('mismatch')));
  });

  it('pack 测试失败时认证不通过（不放行发布）', () => {
    const bad = makePack('cert-bad', '0.1.0');
    fs.writeFileSync(path.join(bad, 'tests', 'pack.test.mjs'), "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('fails', () => assert.equal(1, 2));\n");
    const cert = packSdk.certifyPack(bad, { runTests: true });
    assert.equal(cert.ok, false);
    assert.ok(cert.checks.some((c) => c.name === 'pack_tests_pass' && c.ok === false));
    const rel = packSdk.releasePack({ packRoot: bad, outDir: path.join(tmp, 'release-bad'), runTests: true });
    assert.equal(rel.ok, false);
    assert.equal(rel.error, 'pack_certification_failed');
  });
});

describe('安装 → 升级 → 回滚 → 卸载（pack-registry）', () => {
  it('完整生命周期 + previous 存档 + 降级拒绝 + 无上版本拒绝', () => {
    const v1 = makePack('life-v1', '0.1.0');
    const v2 = makePack('life-v2', '0.2.1', { description: 'v2' });
    const r1 = packSdk.releasePack({ packRoot: v1, outDir: path.join(tmp, 'rel-life-v1'), runTests: false });
    const r2 = packSdk.releasePack({ packRoot: v2, outDir: path.join(tmp, 'rel-life-v2'), runTests: false });
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    const dataDir = path.join(tmp, 'data-life');

    const inst = packRegistry.installPack(dataDir, r1.releaseDir);
    assert.equal(inst.ok, true);
    assert.equal(inst.pack.version, '0.1.0');

    const up = packRegistry.upgradePack(dataDir, r2.releaseDir);
    assert.equal(up.ok, true);
    assert.equal(up.fromVersion, '0.1.0');
    assert.equal(up.toVersion, '0.2.1');
    let rows = packRegistry.readInstalledPacks(dataDir);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].version, '0.2.1');
    assert.equal(rows[0].previous.version, '0.1.0');

    const same = packRegistry.upgradePack(dataDir, r2.releaseDir);
    assert.equal(same.ok, true);
    assert.equal(same.alreadyCurrent, true);

    const down = packRegistry.upgradePack(dataDir, r1.releaseDir);
    assert.equal(down.ok, false);
    assert.equal(down.error, 'pack_version_not_newer');

    const rb = packRegistry.rollbackPack(dataDir, 'demo-pack-sdk');
    assert.equal(rb.ok, true);
    assert.equal(rb.fromVersion, '0.2.1');
    assert.equal(rb.version, '0.1.0');
    rows = packRegistry.readInstalledPacks(dataDir);
    assert.equal(rows[0].version, '0.1.0');

    const noPrev = packRegistry.rollbackPack(dataDir, 'demo-pack-sdk');
    assert.equal(noPrev.ok, false);
    assert.equal(noPrev.error, 'pack_no_previous_version');

    const un = packRegistry.uninstallPack(dataDir, 'demo-pack-sdk');
    assert.equal(un.ok, true);
    assert.deepEqual(packRegistry.readInstalledPacks(dataDir), []);
    assert.equal(packRegistry.upgradePack(dataDir, r2.releaseDir).error, 'pack_not_installed');
  });
});

describe('内核边界与 Golden 证据', () => {
  it('内核侧 pack-sdk / pack-registry 不 require 领域包实现', () => {
    const sdk = fs.readFileSync(path.join(ROOT, 'host/shared-backend/compat/pack-sdk.js'), 'utf8');
    const reg = fs.readFileSync(path.join(ROOT, 'host/shared-backend/domain/pack-registry.js'), 'utf8');
    const lines = `${sdk}\n${reg}`.split('\n').filter((l) => /require\s*\(/.test(l));
    assert.deepEqual(lines.filter((l) => /packs\/|petri-server\/packs|result-studio|model3d|godot/.test(l)), []);
    assert.equal(/petri-pack-(bio|create)/.test(sdk), false);
  });

  it('Golden 证据 JSON：全部门禁绿且 lifecycle 走通', () => {
    const file = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-01-PACK-SDK.json');
    assert.ok(fs.existsSync(file), '缺少 UPG-P2-01-PACK-SDK.json');
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(ev.gates.allPass, true, `门禁失败：${JSON.stringify(ev.gates.failed)}`);
    assert.equal(ev.lifecycle.install, '0.1.0');
    assert.equal(ev.lifecycle.upgrade.from, '0.1.0');
    assert.equal(ev.lifecycle.upgrade.to, '0.2.1');
    assert.equal(ev.lifecycle.rollback.to, '0.1.0');
    assert.equal(ev.lifecycle.uninstall, true);
  });
});
