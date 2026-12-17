/**
 * KERNEL-SDK-S10 HK-01 — 安装包重打（G-07）与 kernel 生态包 semver/CHANGELOG 版本治理。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const PACKAGES = [
  { dir: 'host/packages/kernel', version: '0.3.0' },
  { dir: 'host/packages/kernel-adapters', version: '0.3.0' },
  { dir: 'host/packages/kernel-cli', version: '0.2.0' },
  { dir: 'host/packages/kernel-sdk-ts', version: '1.0.0-preview.2' },
];

test('S10 包级 semver + private 边界 + kernel/SDK 运行时版本单源一致', () => {
  const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));
  for (const entry of PACKAGES) {
    const pkg = readJson(`${entry.dir}/package.json`);
    assert.match(pkg.version, SEMVER, `${entry.dir} version 必须 semver`);
    assert.equal(pkg.version, entry.version);
    assert.equal(pkg.private, true, `${entry.dir} 对外发布前保持 private`);
    assert.equal(pkg.license, 'MIT');
    assert.equal(pkg.author, 'Petri');
  }
  const kernelPkg = readJson('host/packages/kernel/package.json');
  assert.equal(kernel.KERNEL_VERSION, kernelPkg.version, 'KERNEL_VERSION 必须从 package.json 单源读取');
  assert.equal(kernel.KERNEL_CONTRACT_VERSION, 1);
  const sdkPkg = readJson('host/packages/kernel-sdk-ts/package.json');
  assert.equal(kernel.sdk.SDK_VERSION, sdkPkg.version, 'SDK_VERSION 必须与 @petri/kernel-sdk package.json 一致');
  assert.ok(read('host/packages/kernel/README.md').includes(`SDK \`${sdkPkg.version}\``));
});

test('S10 包级 CHANGELOG（Keep a Changelog）在场且包含当前版本', () => {
  for (const entry of PACKAGES) {
    const text = read(`${entry.dir}/CHANGELOG.md`);
    assert.match(text, /^# Changelog/m);
    assert.ok(text.includes('Keep a Changelog'));
    assert.ok(text.includes('Semantic Versioning'));
    assert.ok(text.includes(`[${entry.version}]`), `${entry.dir}/CHANGELOG.md 缺 [${entry.version}] 条目`);
  }
  assert.match(read('CHANGELOG.md'), /0\.0\.7/);
  assert.match(read('CHANGELOG.md'), /@petri\/kernel.*0\.2\.0/);
});

test('S10 不执行对外发布：包保持 private、无 publishConfig、构建禁用 publish', () => {
  for (const entry of PACKAGES) {
    const pkg = readJson(`${entry.dir}/package.json`);
    assert.equal(pkg.private, true);
    assert.equal(pkg.publishConfig, undefined, `${entry.dir} 不得配置发布目标`);
  }
  const rootPkg = readJson('package.json');
  for (const script of Object.values(rootPkg.scripts || {})) {
    assert.doesNotMatch(String(script), /\bnpm\s+publish\b|\bgh\s+release\b/, 'package scripts 不得含对外发布命令');
  }
  const builder = read('electron-builder.yml');
  assert.match(builder, /from:\s*\.\.\/petri-kernel\/packages/);
  assert.match(builder, /to:\s*host\/packages/);
  for (const entry of PACKAGES) {
    const pkg = readJson(`${entry.dir}/package.json`);
    assert.ok(pkg.private === true, '所有 kernel 生态包必须保持 private');
  }
});

test('S10 模拟 packaged 布局与配置门禁：host/packages 进入 extraResources、afterPack 核心依赖断言在场', () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-packaged-layout-check.mjs'), '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const result = JSON.parse(String(run.stdout || '').trim().split('\n').slice(-1)[0]);
  assert.equal(result.ok, true);
  assert.equal(result.kernelName, '@petri/kernel');
  assert.equal(result.runtimeStatus, 'completed');
  assert.equal(result.output, 'packaged-ok');
  assert.ok(result.filesCopied >= 70);
  const afterPack = read('build/afterPack.js');
  assert.ok(afterPack.includes('assertPackagedCoreDeps'));
  assert.ok(afterPack.includes('coreEntrypoint'));
});

test('S10 真实打包产物（存在时）Resources/host/packages 与宿主薄 binder 加载正常', (t) => {
  const appPath = path.join(ROOT, 'dist', 'mac-arm64', 'Petri.app');
  if (!fs.existsSync(appPath)) {
    t.skip('dist/mac-arm64/Petri.app 不存在（当前 checkout 未构建安装包）');
    return;
  }
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-packaged-real-check.mjs'), '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const result = JSON.parse(String(run.stdout || '').trim().split('\n').slice(-1)[0]);
  assert.equal(result.ok, true);
  assert.equal(result.load.electronRunAsNode, true);
  assert.equal(result.load.kernelName, '@petri/kernel');
  assert.equal(result.load.kernelVersion, '0.3.0');
  assert.equal(result.load.sdkVersion, '1.0.0-preview.2');
  assert.equal(result.load.runtimeStatus, 'completed');
  assert.equal(result.load.output, 'packaged-ok');
  assert.equal(result.load.oldBinderActiveJob, true);
  assert.equal(result.load.oldBinderFunnel, true);
  assert.equal(result.packages.kernel.version, '0.3.0');
  assert.equal(result.packages['kernel-adapters'].version, '0.3.0');
  assert.equal(result.packages['kernel-adapters'].private, true);
  assert.equal(result.packages.kernel.hasChangelog, true);
  assert.equal(result.packages['kernel-adapters'].hasChangelog, true);
  const dmg = path.join(ROOT, 'dist', 'Petri-0.0.7-arm64.dmg');
  if (fs.existsSync(dmg)) assert.ok(fs.statSync(dmg).size > 50 * 1024 * 1024);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s10-'));
  fs.rmSync(tmp, { recursive: true, force: true });
});
