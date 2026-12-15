#!/usr/bin/env node
/**
 * PKG-1 Windows NSIS 安装/覆盖重装/卸载 smoke（Windows CI 执行，不发布）。
 * 静默安装安装包 → 对已安装目录执行 packaged-smoke（Resources/core/packages + protocol client）
 * → 同版本覆盖重装 → 静默卸载并检查 Exe 移除。全部步骤与退出码写入 JSON 报告。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGED_SMOKE = path.join(ROOT, 'scripts', 'pkg1-packaged-smoke.mjs');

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runInstaller(installerPath, installDir, timeoutMs = 300000) {
  const run = spawnSync(installerPath, ['/S', `/D=${installDir}`], {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  });
  return {
    status: run.status,
    error: run.error ? String(run.error.message || run.error) : null,
    stdoutTail: String(run.stdout || '').slice(-300),
    stderrTail: String(run.stderr || '').slice(-300),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法：node scripts/pkg1-win-installer-smoke.mjs --installer=dist/Petri-0.0.7-x64.exe --manifest=dist/latest-win.yml --out=dist/pkg1-smoke-windows-x64.json');
    return;
  }
  if (process.platform !== 'win32') throw new Error('pkg1-win-installer-smoke requires Windows');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const installerPath = path.resolve(ROOT, String(args.installer || `dist/Petri-${version}-x64.exe`));
  const manifestPath = path.resolve(ROOT, String(args.manifest || 'dist/latest-win.yml'));
  if (!fs.existsSync(installerPath)) throw new Error(`installer missing: ${installerPath}`);
  if (!fs.existsSync(manifestPath)) throw new Error(`manifest missing: ${manifestPath}`);
  const outPath = args.out ? path.resolve(ROOT, String(args.out)) : path.join(path.dirname(installerPath), 'pkg1-smoke-windows-x64.json');
  const installedSmokePath = path.join(path.dirname(outPath), 'pkg1-smoke-windows-x64-installed.json');
  const installerBytes = fs.statSync(installerPath).size;
  const installerSha256 = await sha256File(installerPath);
  const installDir = path.join(os.tmpdir(), `petri-pkg1-install-${Date.now().toString(36)}`);
  const report = {
    schemaVersion: 1,
    kind: 'pkg-1-win-installer-smoke',
    ok: false,
    version,
    platform: 'windows-x64',
    timestamp: new Date().toISOString(),
    installer: { name: path.basename(installerPath), bytes: installerBytes, sha256: installerSha256 },
    steps: {},
    limitations: ['同版本覆盖重装模拟升级路径；未执行跨版本真实升级', '未签名包 SmartScreen 行为不在此无界面 CI 中验证'],
  };
  try {
    fs.rmSync(installDir, { recursive: true, force: true });
    const install = runInstaller(installerPath, installDir);
    report.steps.install = { ...install, ok: install.status === 0 };
    if (install.status !== 0) throw new Error(`installer exit status=${install.status} error=${install.error || ''}`);
    const exe = findFileRecursive(installDir, (name) => name.toLowerCase() === 'petri.exe', 3);
    if (!exe) throw new Error(`installed Petri.exe not found under ${installDir}`);
    const appDir = path.dirname(exe);
    report.steps.install.installedExePresent = true;
    report.steps.install.resourcesPresent = fs.existsSync(path.join(appDir, 'resources'));
    if (!report.steps.install.resourcesPresent) throw new Error('installed resources/ missing');

    const smoke = spawnSync(process.execPath, [
      PACKAGED_SMOKE,
      '--platform=win',
      `--app=${appDir}`,
      `--manifest=${manifestPath}`,
      `--artifact=${installerPath}`,
      `--out=${installedSmokePath}`,
    ], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 300000,
      windowsHide: true,
      env: process.env,
    });
    report.steps.installedSmoke = {
      status: smoke.status,
      ok: smoke.status === 0 && fs.existsSync(installedSmokePath),
      stdoutTail: String(smoke.stdout || '').slice(-400),
      stderrTail: String(smoke.stderr || '').slice(-400),
      report: fs.existsSync(installedSmokePath) ? JSON.parse(fs.readFileSync(installedSmokePath, 'utf8')) : null,
    };
    if (!report.steps.installedSmoke.ok) throw new Error(`installed packaged smoke failed status=${smoke.status}: ${String(smoke.stderr || smoke.stdout || '').slice(0, 600)}`);

    const reinstall = runInstaller(installerPath, installDir);
    const reinstallExe = findFileRecursive(installDir, (name) => name.toLowerCase() === 'petri.exe', 3);
    report.steps.reinstall = { ...reinstall, ok: reinstall.status === 0 && Boolean(reinstallExe), exePresentAfterReinstall: Boolean(reinstallExe) };
    if (!report.steps.reinstall.ok) throw new Error(`reinstall (upgrade path) failed status=${reinstall.status}`);

    const uninstaller = findFileRecursive(installDir, (name) => /^uninstall.*\.exe$/i.test(name), 3);
    if (!uninstaller) throw new Error('uninstaller exe not found');
    const uninstall = spawnSync(uninstaller, ['/S'], { encoding: 'utf8', timeout: 180000, windowsHide: true });
    let exeAfterUninstall = true;
    for (let i = 0; i < 30; i += 1) {
      exeAfterUninstall = fs.existsSync(exe);
      if (!exeAfterUninstall) break;
      await sleep(500);
    }
    report.steps.uninstall = {
      status: uninstall.status,
      error: uninstall.error ? String(uninstall.error.message || uninstall.error) : null,
      exeRemoved: !exeAfterUninstall,
      ok: uninstall.status === 0 && !exeAfterUninstall,
    };
    if (!report.steps.uninstall.ok) throw new Error(`uninstall failed status=${uninstall.status} exeRemoved=${!exeAfterUninstall}`);
    report.ok = true;
  } catch (error) {
    report.error = String(error && error.message ? error.message : error);
  } finally {
    try { fs.rmSync(installDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) {
    console.error(`[pkg1-win-installer] FAIL：${report.error || 'unknown'}`);
    process.exitCode = 1;
    return;
  }
  console.log(`[pkg1-win-installer] PASS install→smoke→reinstall→uninstall sha256=${installerSha256.slice(0, 16)}…`);
  console.log(JSON.stringify({ ok: report.ok, platform: report.platform, version, installerSha256, installerBytes }));
}

main().catch((error) => {
  console.error(`[pkg1-win-installer] FAIL：${String(error && error.message ? error.message : error)}`);
  process.exitCode = 1;
});
