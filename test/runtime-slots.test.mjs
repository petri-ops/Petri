/**
 * RUNTIME-HOTSWAP P1 定向测试：运行时版本槽与清单校验（src/main/runtime-slots.js）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const slots = require('../src/main/runtime-slots.js');

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSource(files) {
  const dir = makeTempDir('petri-slot-src-');
  const entries = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    entries.push({ path: rel, sha256: sha256(Buffer.from(content)), size: Buffer.byteLength(content) });
  }
  return { dir, entries };
}

function makeManifest(entries, overrides = {}) {
  return {
    schemaVersion: 1,
    kind: 'petri-runtime-manifest',
    runtimeVersion: '0.0.8',
    protocolSchemaSha256: 'a'.repeat(64),
    minShellVersion: '0.0.7',
    ipcContractVersion: 1,
    depsDigest: 'b'.repeat(64),
    entrypoints: { server: 'host/server/server.js', frontendDist: 'frontend/dist', packagesDir: 'host/packages' },
    channel: 'stable',
    commit: 'abcdef1',
    builtAt: '2026-12-16T00:00:00.000Z',
    files: entries,
    ...overrides,
  };
}

function baseFiles(version = '0.0.8') {
  return {
    'host/server/server.js': `// server ${version}\n`,
    'frontend/dist/index.html': '<html>ok</html>',
    'host/packages/kernel/package.json': '{"name":"@petri/kernel"}\n',
  };
}

function installVerifiedSlot(runtimeRoot, version = '0.0.8') {
  const { dir, entries } = makeSource(baseFiles(version));
  const manifest = makeManifest(entries, { runtimeVersion: version });
  const staged = slots.stageSlot(runtimeRoot, { version, manifest, sourceDir: dir });
  assert.equal(staged.ok, true, JSON.stringify(staged.errors));
  const verified = slots.markVerified(runtimeRoot, version, staged.digest);
  assert.equal(verified.ok, true, JSON.stringify(verified.errors));
  return { manifest, digest: staged.digest, sourceDir: dir };
}

test('路径布局与 semver 比较', () => {
  const root = makeTempDir('petri-runtime-');
  const p = slots.runtimePaths(root);
  assert.equal(p.slots, path.join(path.resolve(root), 'slots'));
  assert.equal(p.pointer, path.join(path.resolve(root), 'current.json'));
  assert.equal(slots.isValidVersion('0.0.8'), true);
  assert.equal(slots.isValidVersion('0.0.8-beta.1'), true);
  assert.equal(slots.isValidVersion('v0.0.8'), false);
  assert.equal(slots.compareSemver('0.0.8', '0.0.7'), 1);
  assert.equal(slots.compareSemver('0.0.8', '0.0.8'), 0);
  assert.equal(slots.compareSemver('0.0.8-beta.1', '0.0.8'), -1);
  assert.equal(slots.compareSemver('0.10.0', '0.9.9'), 1);
});

test('路径安全判据：拒绝绝对路径/穿越/反斜杠/盘符', () => {
  assert.equal(slots.isSafeRelativePath('host/server/server.js'), true);
  assert.equal(slots.isSafeRelativePath('../etc/passwd'), false);
  assert.equal(slots.isSafeRelativePath('/abs/path'), false);
  assert.equal(slots.isSafeRelativePath('a/../b'), false);
  assert.equal(slots.isSafeRelativePath('a\\b'), false);
  assert.equal(slots.isSafeRelativePath('C:/x'), false);
  assert.equal(slots.isSafeRelativePath('a//b'), false);
  assert.equal(slots.isSafeRelativePath(''), false);
});

test('validateManifest：合法清单通过，字段/路径异常逐项拒绝', () => {
  const { entries } = makeSource(baseFiles());
  const good = makeManifest(entries);
  assert.deepEqual(slots.validateManifest(good), { ok: true, errors: [] });

  const cases = [
    [{ schemaVersion: 2 }, 'schema_version_unsupported'],
    [{ kind: 'other' }, 'kind_invalid'],
    [{ runtimeVersion: 'v1' }, 'runtime_version_invalid'],
    [{ protocolSchemaSha256: 'xyz' }, 'protocol_schema_sha_invalid'],
    [{ minShellVersion: 'latest' }, 'min_shell_version_invalid'],
    [{ ipcContractVersion: 0 }, 'ipc_contract_version_invalid'],
    [{ depsDigest: 'short' }, 'deps_digest_invalid'],
    [{ commit: 'ZZZ' }, 'commit_invalid'],
    [{ builtAt: 'not-a-date' }, 'built_at_invalid'],
    [{ entrypoints: { server: '../escape.js', frontendDist: 'frontend/dist', packagesDir: 'host/packages' } }, 'entrypoint_path_unsafe'],
    [{ files: [] }, 'files_empty'],
    [{ files: [{ path: '../x.js', sha256: 'a'.repeat(64), size: 1 }] }, 'file_path_unsafe'],
    [{ files: [{ path: 'runtime.manifest.json', sha256: 'a'.repeat(64), size: 1 }] }, 'file_path_reserved'],
    [{ files: [...entries, { path: 'HOST/server/server.js', sha256: 'a'.repeat(64), size: 1 }] }, 'file_path_duplicate'],
    [{ files: [{ path: 'host/server/other.js', sha256: 'a'.repeat(64), size: 1 }] }, 'entrypoint_not_listed'],
  ];
  for (const [patch, code] of cases) {
    const res = slots.validateManifest(makeManifest(entries, patch));
    assert.equal(res.ok, false, `expected fail for ${code}`);
    assert.ok(res.errors.some((e) => e.startsWith(`${code}:`)), `${code} not in ${JSON.stringify(res.errors)}`);
  }
});

test('computeManifestDigest：与顺序无关、随内容变化', () => {
  const { entries } = makeSource(baseFiles());
  const m1 = makeManifest(entries);
  const m2 = makeManifest([...entries].reverse());
  assert.equal(slots.computeManifestDigest(m1), slots.computeManifestDigest(m2));
  const changed = makeManifest(entries.map((f, i) => (i === 0 ? { ...f, sha256: 'c'.repeat(64) } : f)));
  assert.notEqual(slots.computeManifestDigest(m1), slots.computeManifestDigest(changed));
  assert.match(slots.computeManifestDigest(m1), /^[0-9a-f]{64}$/);
});

test('stageSlot：复制并逐文件校验入槽，未校验前 listSlots.verified=false', () => {
  const runtimeRoot = makeTempDir('petri-runtime-');
  const { dir, entries } = makeSource(baseFiles());
  const manifest = makeManifest(entries);
  const staged = slots.stageSlot(runtimeRoot, { version: '0.0.8', manifest, sourceDir: dir });
  assert.equal(staged.ok, true, JSON.stringify(staged.errors));
  assert.equal(staged.reused, false);
  assert.equal(fs.existsSync(path.join(staged.slotDir, 'runtime.manifest.json')), true);
  assert.equal(fs.existsSync(path.join(staged.slotDir, 'frontend/dist/index.html')), true);
  assert.equal(slots.verifySlotFiles(staged.slotDir, manifest).ok, true);

  const before = slots.listSlots(runtimeRoot);
  assert.equal(before.length, 1);
  assert.equal(before[0].version, '0.0.8');
  assert.equal(before[0].verified, false);
  assert.equal(before[0].active, false);

  const again = slots.stageSlot(runtimeRoot, { version: '0.0.8', manifest, sourceDir: dir });
  assert.equal(again.ok, true);
  assert.equal(again.reused, true);

  const otherSource = makeSource(baseFiles('0.0.8-v2'));
  const conflict = slots.stageSlot(runtimeRoot, {
    version: '0.0.8',
    manifest: makeManifest(otherSource.entries),
    sourceDir: otherSource.dir,
  });
  assert.equal(conflict.ok, false);
  assert.ok(conflict.errors.some((e) => e.startsWith('slot_exists_different_digest:')));
});

test('stageSlot：源文件被篡改/缺失/版本不符时拒绝且不残留 staging', () => {
  const runtimeRoot = makeTempDir('petri-runtime-');
  const { dir, entries } = makeSource(baseFiles());
  const manifest = makeManifest(entries);

  fs.writeFileSync(path.join(dir, 'host/server/server.js'), '// tampered 123\n');
  const tampered = slots.stageSlot(runtimeRoot, { version: '0.0.8', manifest, sourceDir: dir });
  assert.equal(tampered.ok, false);
  assert.ok(tampered.errors.some((e) => e.startsWith('source_sha_mismatch:')));
  assert.deepEqual(fs.readdirSync(slots.runtimePaths(runtimeRoot).staging), []);

  const missing = slots.stageSlot(runtimeRoot, {
    version: '0.0.9',
    manifest: makeManifest(entries, { runtimeVersion: '0.0.9' }),
    sourceDir: makeTempDir('petri-slot-empty-'),
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.startsWith('source_file_missing:')));

  const mismatch = slots.stageSlot(runtimeRoot, { version: '0.0.9', manifest, sourceDir: dir });
  assert.equal(mismatch.ok, false);
  assert.ok(mismatch.errors.some((e) => e.startsWith('version_mismatch:')));
});

test('verifySlotFiles：检出篡改、缺失、未声明文件与符号链接', () => {
  const { dir, entries } = makeSource(baseFiles());
  const manifest = makeManifest(entries);
  const runtimeRoot = makeTempDir('petri-runtime-');
  const staged = slots.stageSlot(runtimeRoot, { version: '0.0.8', manifest, sourceDir: dir });
  assert.equal(staged.ok, true);
  const slotDir = staged.slotDir;

  fs.writeFileSync(path.join(slotDir, 'frontend/dist/index.html'), '<html>evil</html>');
  let res = slots.verifySlotFiles(slotDir, manifest);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.startsWith('file_sha_mismatch:') || e.startsWith('file_size_mismatch:')));

  fs.writeFileSync(path.join(slotDir, 'frontend/dist/index.html'), '<html>ok</html>');
  fs.writeFileSync(path.join(slotDir, 'frontend/dist/extra.js'), 'evil()');
  res = slots.verifySlotFiles(slotDir, manifest);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.startsWith('undeclared_file:')));

  fs.rmSync(path.join(slotDir, 'frontend/dist/extra.js'));
  fs.rmSync(path.join(slotDir, 'host/packages/kernel/package.json'));
  res = slots.verifySlotFiles(slotDir, manifest);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.startsWith('file_missing:')));

  const outside = path.join(runtimeRoot, 'outside.json');
  fs.writeFileSync(outside, '{"name":"@petri/kernel"}\n');
  fs.symlinkSync(outside, path.join(slotDir, 'host/packages/kernel/package.json'));
  res = slots.verifySlotFiles(slotDir, manifest);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.startsWith('file_not_regular:')));
});

test('指针：activate 需 verified；resolveActiveSlot 成功；rollback 回到 previous', () => {
  const runtimeRoot = makeTempDir('petri-runtime-');
  const v1 = installVerifiedSlot(runtimeRoot, '0.0.7');
  const v2 = installVerifiedSlot(runtimeRoot, '0.0.8');

  const unverified = makeSource(baseFiles('0.0.9'));
  const m3 = makeManifest(unverified.entries, { runtimeVersion: '0.0.9' });
  const s3 = slots.stageSlot(runtimeRoot, { version: '0.0.9', manifest: m3, sourceDir: unverified.dir });
  assert.equal(s3.ok, true);
  const denied = slots.activateSlot(runtimeRoot, '0.0.9', { digest: s3.digest });
  assert.equal(denied.ok, false);
  assert.ok(denied.errors.some((e) => e.startsWith('slot_not_verified:')));

  const wrongDigest = slots.activateSlot(runtimeRoot, '0.0.8', { digest: 'd'.repeat(64) });
  assert.equal(wrongDigest.ok, false);
  assert.ok(wrongDigest.errors.some((e) => e.startsWith('digest_mismatch:')));

  assert.equal(slots.activateSlot(runtimeRoot, '0.0.7', { digest: v1.digest }).ok, true);
  assert.equal(slots.activateSlot(runtimeRoot, '0.0.8', { digest: v2.digest }).ok, true);
  const active = slots.resolveActiveSlot(runtimeRoot);
  assert.equal(active.ok, true);
  assert.equal(active.version, '0.0.8');
  assert.equal(active.digest, v2.digest);

  const listed = slots.listSlots(runtimeRoot);
  assert.deepEqual(
    listed.map((r) => [r.version, r.active, r.previous, r.verified]),
    [
      ['0.0.9', false, false, false],
      ['0.0.8', true, false, true],
      ['0.0.7', false, true, true],
    ],
  );

  const rolled = slots.rollbackPointer(runtimeRoot);
  assert.equal(rolled.ok, true, JSON.stringify(rolled.errors));
  assert.equal(rolled.pointer.version, '0.0.7');
  assert.equal(rolled.pointer.rolledBackFrom, '0.0.8');
  assert.equal(slots.resolveActiveSlot(runtimeRoot).version, '0.0.7');
  assert.equal(slots.rollbackPointer(runtimeRoot).ok, false);
});

test('resolveActiveSlot fail-closed：指针缺失/槽未校验/摘要漂移/清单被改', () => {
  const runtimeRoot = makeTempDir('petri-runtime-');
  assert.deepEqual(slots.resolveActiveSlot(runtimeRoot), { ok: false, error: 'pointer_missing' });

  const v1 = installVerifiedSlot(runtimeRoot, '0.0.7');
  assert.equal(slots.activateSlot(runtimeRoot, '0.0.7', { digest: v1.digest }).ok, true);
  assert.equal(slots.resolveActiveSlot(runtimeRoot).ok, true);

  const pointerPath = slots.runtimePaths(runtimeRoot).pointer;
  const pointer = JSON.parse(fs.readFileSync(pointerPath, 'utf8'));
  fs.writeFileSync(pointerPath, JSON.stringify({ ...pointer, digest: 'e'.repeat(64) }));
  assert.deepEqual(slots.resolveActiveSlot(runtimeRoot), { ok: false, error: 'digest_mismatch' });

  fs.writeFileSync(pointerPath, JSON.stringify(pointer));
  const slotDir = path.join(slots.runtimePaths(runtimeRoot).slots, '0.0.7');
  fs.writeFileSync(path.join(slotDir, 'runtime.manifest.json'), '{"broken":true}');
  const broken = slots.resolveActiveSlot(runtimeRoot);
  assert.equal(broken.ok, false);
  assert.equal(broken.error, 'manifest_invalid');
});

test('quarantineSlot：隔离非活动槽并记录原因，拒绝隔离活动槽', () => {
  const runtimeRoot = makeTempDir('petri-runtime-');
  const v1 = installVerifiedSlot(runtimeRoot, '0.0.7');
  const v2 = installVerifiedSlot(runtimeRoot, '0.0.8');
  assert.equal(slots.activateSlot(runtimeRoot, '0.0.8', { digest: v2.digest }).ok, true);
  assert.equal(slots.activateSlot(runtimeRoot, '0.0.7', { digest: v1.digest }).ok, true);
  assert.equal(slots.activateSlot(runtimeRoot, '0.0.8', { digest: v2.digest }).ok, true);

  const denied = slots.quarantineSlot(runtimeRoot, '0.0.8', 'active');
  assert.equal(denied.ok, false);
  assert.ok(denied.errors.some((e) => e.startsWith('slot_active:')));

  const moved = slots.quarantineSlot(runtimeRoot, '0.0.7', 'health_check_failed');
  assert.equal(moved.ok, true, JSON.stringify(moved.errors));
  const record = JSON.parse(fs.readFileSync(path.join(moved.quarantineDir, 'quarantine.json'), 'utf8'));
  assert.equal(record.version, '0.0.7');
  assert.equal(record.reason, 'health_check_failed');
  assert.equal(fs.existsSync(path.join(slots.runtimePaths(runtimeRoot).slots, '0.0.7')), false);
  assert.deepEqual(
    slots.listSlots(runtimeRoot).map((r) => r.version),
    ['0.0.8'],
  );
});
