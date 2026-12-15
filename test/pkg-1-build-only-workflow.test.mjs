/**
 * PKG-1 HK-01 — build-only workflow / 打包 smoke 脚本契约（不发布/不建 tag/不依赖 desktop-ci）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const WORKFLOW = '.github/workflows/pkg-1-build-only.yml';

test('PKG-1 build-only workflow：双平台原生 runner、不发布/不建 tag/不依赖 desktop-ci/仅 artifact', () => {
  const text = read(WORKFLOW);
  assert.match(text, /^name:\s*pkg-1-build-only/m);
  assert.match(text, /workflow_dispatch:/);
  assert.match(text, /branches:\s*\n\s*-\s*pkg-1-build-only/);
  assert.match(text, /permissions:\s*\n\s*contents:\s*read/);
  assert.match(text, /runs-on:\s*macos-latest/);
  assert.match(text, /runs-on:\s*windows-latest/);
  assert.match(text, /npm run build:mac-x64 -- --publish never/);
  assert.match(text, /npm run build:win -- --publish never/);
  assert.match(text, /actions\/upload-artifact@v4/);
  assert.match(text, /name:\s*pkg-1-macos-x64/);
  assert.match(text, /name:\s*pkg-1-windows-x64/);
  for (const forbidden of [
    'action-gh-release',
    'softprops/',
    'gh release',
    'release upload',
    'git tag',
    'contents: write',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'desktop-ci',
    'release-windows.yml',
    'release.yml',
  ]) {
    assert.equal(text.includes(forbidden), false, `build-only workflow 不得包含 ${forbidden}`);
  }
  assert.ok(text.includes('upg-p2-04-release-notes.mjs'), '应注入发布说明（校验版本/说明）');
  assert.ok(text.includes('release-manifest-assert.mjs'), '应校验 manifest ↔ 产物 sha512/size');
  assert.ok(text.includes('pkg1-packaged-smoke.mjs'), '应有 mac/win 打包 smoke');
  assert.ok(text.includes('pkg1-win-installer-smoke.mjs'), '应有 NSIS 安装/覆盖重装/卸载 smoke');
  assert.ok(text.includes('dist/Petri-*-x64.dmg'));
  assert.ok(text.includes('dist/Petri-*-x64.exe'));
  assert.ok(text.includes('pkg1-smoke-macos-x64.json'));
  assert.ok(text.includes('pkg1-smoke-windows-x64.json'));
  assert.equal(text.includes('workflow_call') || text.includes('repository_dispatch'), false);
});

test('PKG-1 脚本在场、语法通过、帮助入口可用且无发布动作', () => {
  for (const rel of [
    'scripts/pkg1-packaged-smoke.mjs',
    'scripts/pkg1-packaged-runtime-smoke.cjs',
    'scripts/pkg1-win-installer-smoke.mjs',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} missing`);
    const check = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(check.status, 0, `${rel} syntax: ${check.stderr}`);
    const src = read(rel);
    assert.equal(/\bnpm\s+publish\b|\bgh\s+release\b|action-gh-release|softprops/.test(src), false, `${rel} 不得含发布动作`);
  }
  for (const rel of ['scripts/pkg1-packaged-smoke.mjs', 'scripts/pkg1-win-installer-smoke.mjs']) {
    const run = spawnSync(process.execPath, [path.join(ROOT, rel), '--help'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(run.status, 0, `${rel} --help: ${run.stderr}`);
    assert.ok(`${run.stdout}${run.stderr}`.includes('用法'));
  }
  const smoke = read('scripts/pkg1-packaged-smoke.mjs');
  for (const needle of ['Resources/core/packages', 'protocolClientSmoke', 'releaseNotesPresent', 'manifestSha512Matched', 'hdiutil', 'x64', '未签名']) {
    assert.ok(smoke.includes(needle) || read('scripts/pkg1-packaged-runtime-smoke.cjs').includes(needle), `packaged smoke 缺 ${needle}`);
  }
  const runtime = read('scripts/pkg1-packaged-runtime-smoke.cjs');
  for (const needle of ['core/packages/kernel/index.js', 'core/packages/host-protocol/index.js', 'core/packages/host-sdk/index.js', 'createHostProtocolClient', 'createKernelServer', 'ELECTRON_RUN_AS_NODE']) {
    assert.ok(runtime.includes(needle), `runtime smoke 缺 ${needle}`);
  }
  const installer = read('scripts/pkg1-win-installer-smoke.mjs');
  for (const needle of ["'/S'", 'reinstall', 'uninstall', 'installedSmoke', '同版本覆盖重装']) {
    assert.ok(installer.includes(needle), `installer smoke 缺 ${needle}`);
  }
  const missing = spawnSync(process.execPath, [path.join(ROOT, 'scripts/pkg1-packaged-smoke.mjs'), '--platform=mac', '--artifact=/nonexistent-pkg1-artifact', '--manifest=/nonexistent-manifest'], { cwd: ROOT, encoding: 'utf8' });
  assert.notEqual(missing.status, 0);
  assert.ok(`${missing.stdout}${missing.stderr}`.includes('artifact missing'));
});

test('PKG-1 版本/发布说明/未签名限制与现有发布边界一致', async () => {
  const pkg = JSON.parse(read('package.json'));
  const release = read('docs/releases/v0.0.7.md');
  assert.equal(pkg.version, '0.0.7');
  assert.ok(release.includes('# Petri Desktop v0.0.7'));
  assert.ok(release.includes('未签名'));
  assert.ok(release.includes('未公证'));
  assert.ok(release.includes('build-only'));
  assert.ok(release.includes('不上传 GitHub Release'));
  const releaseNotes = await import('../src/release-notes.js').catch(() => null);
  if (releaseNotes && releaseNotes.parseReleaseDoc) {
    const parsed = releaseNotes.parseReleaseDoc(release);
    assert.equal(parsed.version, '0.0.7');
    assert.ok(parsed.bullets.some((item) => item.includes('build-only')));
  }
  const layout = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-packaged-layout-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  assert.equal(layout.status, 0, layout.stderr || layout.stdout);
  const parsedLayout = JSON.parse(String(layout.stdout || '').trim().split('\n').slice(-1)[0]);
  assert.equal(parsedLayout.ok, true);
});
