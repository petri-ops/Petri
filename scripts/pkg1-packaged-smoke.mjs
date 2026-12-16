#!/usr/bin/env node
/**
 * PKG-1 packaged-smoke — 校验 mac x64 DMG / Windows x64 NSIS 产物的版本/清单/哈希/签名现状，
 * 并在打包后的 Electron 运行时内验证 Resources/host/packages 加载 + kernel runtime + host-protocol 客户端 smoke。
 * 只读、不发布；`--dmg` 在 macOS 上挂载 DMG 后校验内部 Petri.app，随后卸载。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIDECAR = path.join(ROOT, 'scripts', 'pkg1-packaged-runtime-smoke.cjs');
const releaseNotes = require(path.join(ROOT, 'src', 'release-notes.js'));

function parseArgs(argv) {
  const out = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) { out.set(arg.slice(2, eq), arg.slice(eq + 1)); continue; }
    const key = arg.slice(2);
    const next = argv.at(i + 1);
    if (next && !next.startsWith('--')) { out.set(key, next); i += 1; }
    else out.set(key, true);
  }
  return Object.fromEntries(out);
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function sha512File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('base64')));
    stream.on('error', reject);
  });
}

function parseManifestYaml(text) {
  const version = (text.match(/^version:\s*(\S+)/m) || [])[1] || null;
  const files = [];
  const fileBlock = text.slice(text.indexOf('files:'));
  const entryRe = /-\s*url:\s*(\S+)[\s\S]*?sha512:\s*(\S+)[\s\S]*?size:\s*(\d+)/g;
  let match;
  while ((match = entryRe.exec(fileBlock)) !== null) {
    files.push({ url: match[1], sha512: match[2], size: Number(match[3]) });
  }
  return { version, files, hasReleaseNotes: /^releaseNotes:\s*\|/m.test(text) };
}

function findAppInDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const app = entries.find((entry) => entry.name.endsWith('.app') && entry.isDirectory());
  return app ? path.join(dir, app.name) : null;
}

function findFileRecursive(dir, predicate, maxDepth = 3, depth = 0) {
  if (!dir || depth > maxDepth || !fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && predicate(entry.name, full)) return full;
    if (entry.isDirectory() && depth < maxDepth) {
      const nested = findFileRecursive(full, predicate, maxDepth, depth + 1);
      if (nested) return nested;
    }
  }
  return null;
}

function readRepoPackageVersion(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')).version;
}

function detectSignature(executable, appPath, platform) {
  try {
    if (platform === 'mac') {
      const run = spawnSync('codesign', ['-dv', '--verbose=2', appPath], { encoding: 'utf8', timeout: 30000 });
      const text = `${run.stdout || ''}\n${run.stderr || ''}`;
      const authority = [...text.matchAll(/^Authority=(.+)$/gm)].map((m) => m[1].trim());
      const signature = (text.match(/^Signature=(.+)$/m) || [])[1] || null;
      return { tool: 'codesign', authority, signature, developerIdSigned: authority.length > 0 };
    }
    if (platform === 'win') {
      const escaped = executable.replace(/'/g, "''");
      const run = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${escaped}').Status`], { encoding: 'utf8', timeout: 30000 });
      const status = String(run.stdout || '').trim() || null;
      return { tool: 'Get-AuthenticodeSignature', status, signed: Boolean(status && status !== 'NotSigned') };
    }
  } catch (error) {
    return { error: String(error && error.message ? error.message : error) };
  }
  return { tool: null };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法：node scripts/pkg1-packaged-smoke.mjs --platform=mac|win --app=<dir|.app> | --dmg=<dmg> [--manifest=latest-*.yml --artifact=<dmg|exe>] [--release-doc=docs/releases/v0.0.7.md] [--out=file.json]');
    return;
  }
  const platform = String(args.platform || '').trim();
  if (platform !== 'mac' && platform !== 'win') throw new Error('--platform must be mac or win');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const releaseDocPath = path.resolve(ROOT, String(args['release-doc'] || `docs/releases/v${version}.md`));
  if (!fs.existsSync(releaseDocPath)) throw new Error(`release doc missing: ${releaseDocPath}`);
  const parsedReleaseDoc = releaseNotes.parseReleaseDoc(fs.readFileSync(releaseDocPath, 'utf8'));
  if (parsedReleaseDoc.version !== version) throw new Error(`release doc version mismatch: ${parsedReleaseDoc.version} != ${version}`);
  const releaseDocHasUnsignedLimit = /未签名/.test(fs.readFileSync(releaseDocPath, 'utf8'));

  const artifactPath = args.artifact ? path.resolve(ROOT, String(args.artifact)) : null;
  const manifestPath = args.manifest ? path.resolve(ROOT, String(args.manifest)) : null;
  if (!artifactPath || !fs.existsSync(artifactPath)) throw new Error(`artifact missing: ${artifactPath || '(unset)'}`);
  if (!manifestPath || !fs.existsSync(manifestPath)) throw new Error(`manifest missing: ${manifestPath || '(unset)'}`);
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const manifest = parseManifestYaml(manifestText);
  if (manifest.version !== version) throw new Error(`manifest version mismatch: ${manifest.version} != ${version}`);
  if (!manifest.hasReleaseNotes) throw new Error('manifest releaseNotes missing (release notes injection expected)');
  const artifactName = path.basename(artifactPath);
  const manifestEntry = manifest.files.find((entry) => entry.url === artifactName);
  if (!manifestEntry) throw new Error(`manifest has no entry for ${artifactName}`);
  const artifactBytes = fs.statSync(artifactPath).size;
  if (manifestEntry.size !== artifactBytes) throw new Error(`manifest size mismatch: ${manifestEntry.size} != ${artifactBytes}`);
  const artifactSha512 = await sha512File(artifactPath);
  if (manifestEntry.sha512 !== artifactSha512) throw new Error('manifest sha512 mismatch');
  const artifactSha256 = await sha256File(artifactPath);

  const report = {
    schemaVersion: 1,
    kind: 'pkg-1-packaged-smoke',
    ok: false,
    version,
    platform: platform === 'mac' ? 'macos-x64' : 'windows-x64',
    timestamp: new Date().toISOString(),
    artifact: { name: artifactName, bytes: artifactBytes, sha256: artifactSha256, manifestSha512Matched: true },
    manifest: { name: path.basename(manifestPath), version: manifest.version, files: manifest.files.length, releaseNotesPresent: manifest.hasReleaseNotes },
    releaseDoc: { name: path.basename(releaseDocPath), version: parsedReleaseDoc.version, bullets: parsedReleaseDoc.bullets.length, hasUnsignedLimit: releaseDocHasUnsignedLimit },
    checks: {},
  };

  let mountPoint = null;
  try {
    let appPath = null;
    let executable = null;
    let resources = null;
    if (platform === 'mac') {
      let dmgAppPath = null;
      if (args.dmg) {
        const dmgPath = path.resolve(ROOT, String(args.dmg));
        if (!fs.existsSync(dmgPath)) throw new Error(`dmg missing: ${dmgPath}`);
        mountPoint = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-pkg1-mnt-'));
        const attach = spawnSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mountPoint, dmgPath], { encoding: 'utf8', timeout: 180000 });
        if (attach.status !== 0) throw new Error(`hdiutil attach failed: ${attach.stderr || attach.stdout}`);
        dmgAppPath = findAppInDir(mountPoint);
        if (!dmgAppPath) throw new Error('DMG contains no .app bundle');
      }
      if (args.app) appPath = path.resolve(ROOT, String(args.app)); else appPath = dmgAppPath;
      if (!appPath || !fs.existsSync(appPath)) throw new Error(`mac app missing: ${appPath || '(unset)'}`);
      executable = path.join(appPath, 'Contents', 'MacOS', 'Petri');
      resources = path.join(appPath, 'Contents', 'Resources');
      if (!fs.existsSync(executable)) throw new Error(`mac executable missing: ${executable}`);
      const infoPlist = path.join(appPath, 'Contents', 'Info.plist');
      const plist = spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', infoPlist], { encoding: 'utf8', timeout: 30000 });
      const infoVersion = plist.status === 0 ? String(plist.stdout || '').trim() : null;
      if (infoVersion !== version) throw new Error(`Info.plist version mismatch: ${infoVersion} != ${version}`);
      report.app = { bundle: path.basename(appPath), infoPlistVersion: infoVersion, ...(dmgAppPath ? { smokedFromMountedDmg: true } : {}) };
      report.checks.dmgMountedReadOnly = Boolean(dmgAppPath);
    } else {
      if (!args.app) throw new Error('--app is required for platform=win');
      const appArg = path.resolve(ROOT, String(args.app));
      appPath = fs.statSync(appArg).isFile() ? path.dirname(appArg) : appArg;
      executable = path.join(appPath, 'Petri.exe');
      if (!fs.existsSync(executable)) executable = findFileRecursive(appPath, (name) => name.toLowerCase() === 'petri.exe', 2);
      if (!executable || !fs.existsSync(executable)) throw new Error(`win executable missing under ${appPath}`);
      appPath = path.dirname(executable);
      resources = path.join(appPath, 'resources');
      if (!fs.existsSync(resources)) throw new Error(`win resources missing: ${resources}`);
      report.app = { dir: path.basename(appPath) };
    }
    if (!fs.existsSync(resources)) throw new Error(`resources missing: ${resources}`);
    const expectedPackages = ['kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts', 'std', 'shared-config', 'host-protocol', 'host-sdk', 'host-tools', 'host-policy', 'host-runtime', 'host-run-state'];
    const repoVersions = {
      kernel: readRepoPackageVersion('host/packages/kernel/package.json'),
      'kernel-adapters': readRepoPackageVersion('host/packages/kernel-adapters/package.json'),
      'kernel-cli': readRepoPackageVersion('host/packages/kernel-cli/package.json'),
      'kernel-sdk-ts': readRepoPackageVersion('host/packages/kernel-sdk-ts/package.json'),
      'host-protocol': readRepoPackageVersion('host/packages/host-protocol/package.json'),
      'host-sdk': readRepoPackageVersion('host/packages/host-sdk/package.json'),
    };
    for (const name of expectedPackages) {
      const dir = path.join(resources, 'host', 'packages', name);
      if (!fs.existsSync(dir)) throw new Error(`missing packaged package dir: host/packages/${name}`);
    }
    const buildSubjectPath = path.join(resources, 'g0-build-subject.json');
    if (!fs.existsSync(buildSubjectPath)) throw new Error('g0-build-subject.json missing');
    const buildSubject = JSON.parse(fs.readFileSync(buildSubjectPath, 'utf8'));
    const expectedPlatform = platform === 'mac' ? 'darwin' : 'win32';
    if (buildSubject.platform !== expectedPlatform) throw new Error(`build-subject platform mismatch: ${buildSubject.platform} != ${expectedPlatform}`);
    if (buildSubject.architecture !== 'x64') throw new Error(`build-subject architecture mismatch: ${buildSubject.architecture} != x64`);
    if (buildSubject.packageVersion !== version) throw new Error(`build-subject packageVersion mismatch: ${buildSubject.packageVersion} != ${version}`);
    if (process.env.GITHUB_SHA && buildSubject.sourceCommit !== process.env.GITHUB_SHA) {
      throw new Error(`build-subject sourceCommit mismatch: ${buildSubject.sourceCommit} != GITHUB_SHA ${process.env.GITHUB_SHA}`);
    }
    report.buildSubject = {
      sourceCommit: buildSubject.sourceCommit,
      platform: buildSubject.platform,
      architecture: buildSubject.architecture,
      packageVersion: buildSubject.packageVersion,
    };

    const run = spawnSync(executable, [SIDECAR], {
      encoding: 'utf8',
      timeout: 180000,
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PETRI_RESOURCES: resources, PETRI_EXPECT_VERSION: version },
    });
    const lines = String(run.stdout || '').trim().split('\n').filter(Boolean).reverse();
    let sidecar = null;
    for (const line of lines) {
      try { sidecar = JSON.parse(line); break; } catch { /* keep scanning */ }
    }
    if (run.status !== 0 || !sidecar || sidecar.ok !== true) {
      throw new Error(`packaged runtime smoke failed: status=${run.status} stderr=${String(run.stderr || '').slice(0, 500)} stdout=${String(run.stdout || '').slice(-500)}`);
    }
    const packagedMap = new Map(Object.entries(sidecar.packages || {}));
    for (const [name, expected] of Object.entries(repoVersions)) {
      const packaged = packagedMap.get(name);
      if (!packaged || packaged.version !== expected) throw new Error(`packaged package version mismatch ${name}: ${packaged ? packaged.version : 'missing'} != ${expected}`);
    }
    const packagedKernel = packagedMap.get('kernel');
    const packagedAdapters = packagedMap.get('kernel-adapters');
    if (!packagedKernel || packagedKernel.hasChangelog !== true || !packagedAdapters || packagedAdapters.hasChangelog !== true) throw new Error('packaged package CHANGELOG missing');
    if (sidecar.oldBinderActiveJob !== true || sidecar.oldBinderFunnel !== true) throw new Error('packaged old host binder smoke failed');
    if (!sidecar.protocolClient || sidecar.protocolClient.runTaskStatus !== 'completed' || sidecar.protocolClient.runTaskOutput !== 'protocol-client-ok') {
      throw new Error('packaged protocol client smoke failed');
    }
    report.runtimeSmoke = {
      electronRunAsNode: sidecar.electronRunAsNode,
      nodeVersion: sidecar.nodeVersion,
      platform: sidecar.platform,
      arch: sidecar.arch,
      kernelName: sidecar.kernelName,
      kernelVersion: sidecar.kernelVersion,
      contractVersion: sidecar.contractVersion,
      portsCount: sidecar.portsCount,
      sdkVersion: sidecar.sdkVersion,
      runtimeStatus: sidecar.runtimeStatus,
      runtimeOutput: sidecar.runtimeOutput,
      adaptersLoaded: sidecar.adaptersLoaded,
      oldBinderActiveJob: sidecar.oldBinderActiveJob,
      oldBinderFunnel: sidecar.oldBinderFunnel,
      hostProtocolLoaded: sidecar.hostProtocolLoaded,
      hostSdkLoaded: sidecar.hostSdkLoaded,
      protocolClient: sidecar.protocolClient,
      packages: sidecar.packages,
    };
    report.signature = detectSignature(executable, appPath, platform);
    report.checks.packagedResourcesLoaded = true;
    report.checks.protocolClientSmoke = true;
    report.checks.versionMatched = true;
    report.checks.manifestMatched = true;
    report.checks.releaseNotesPresent = true;
    report.ok = true;
  } finally {
    if (mountPoint) {
      try { spawnSync('hdiutil', ['detach', mountPoint, '-quiet'], { timeout: 60000 }); } catch { /* best effort */ }
      try { fs.rmSync(mountPoint, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
  if (args.out) {
    const outPath = path.resolve(ROOT, String(args.out));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(`[pkg1-smoke] PASS ${report.platform} v${version} ${artifactName} sha256=${artifactSha256.slice(0, 16)}… resources=host/packages protocol-client=ok`);
  console.log(JSON.stringify({ ok: report.ok, platform: report.platform, version, artifactSha256, artifactBytes: artifactBytes }));
}

main().catch((error) => {
  console.error(`[pkg1-smoke] FAIL：${String(error && error.message ? error.message : error)}`);
  process.exitCode = 1;
});
