#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s10.mjs — KERNEL-SDK-S10 Golden（完整安装包重打 + packaged 布局校验 + semver/CHANGELOG）。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s10', 'KERNEL-SDK-S10.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PACKAGES = [
  { key: 'kernel', dir: 'core/packages/kernel', version: '0.2.0' },
  { key: 'kernelAdapters', dir: 'core/packages/kernel-adapters', version: '0.2.0' },
  { key: 'kernelCli', dir: 'core/packages/kernel-cli', version: '0.2.0' },
  { key: 'kernelSdk', dir: 'core/packages/kernel-sdk-ts', version: '1.0.0-preview.2' },
];
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const kernelPkg = readJson('core/packages/kernel/package.json');
const sdkPkg = readJson('core/packages/kernel-sdk-ts/package.json');
const packages = {};
for (const entry of PACKAGES) {
  const pkg = readJson(`${entry.dir}/package.json`);
  packages[entry.key] = {
    name: pkg.name,
    version: pkg.version,
    private: pkg.private === true,
    license: pkg.license || null,
    author: pkg.author || null,
    publishConfig: pkg.publishConfig === undefined ? null : pkg.publishConfig,
  };
}
gate('semver_single_source',
  PACKAGES.every((entry) => packages[entry.key].version === entry.version && SEMVER.test(packages[entry.key].version)
    && packages[entry.key].private === true && packages[entry.key].license === 'MIT' && packages[entry.key].author === 'Petri')
  && kernel.KERNEL_VERSION === kernelPkg.version && kernel.KERNEL_CONTRACT_VERSION === 1
  && kernel.sdk.SDK_VERSION === sdkPkg.version,
  `kernel=${kernel.KERNEL_VERSION} adapters=${packages.kernelAdapters.version} cli=${packages.kernelCli.version} sdk=${kernel.sdk.SDK_VERSION}`);

const changelogs = {};
let changelogsOk = true;
for (const entry of PACKAGES) {
  const rel = `${entry.dir}/CHANGELOG.md`;
  const text = read(rel);
  const ok = /^# Changelog/m.test(text) && text.includes('Keep a Changelog')
    && text.includes('Semantic Versioning') && text.includes(`[${entry.version}]`);
  changelogs[entry.key] = { path: rel, ok };
  if (!ok) changelogsOk = false;
}
const rootChangelogOk = /0\.0\.7/.test(read('CHANGELOG.md')) && /@petri\/kernel.*0\.2\.0/.test(read('CHANGELOG.md'));
gate('changelogs_present', changelogsOk && rootChangelogOk,
  `packageChangelogs=${Object.values(changelogs).filter((c) => c.ok).length}/${PACKAGES.length} root=${rootChangelogOk}`);

const rootPkg = readJson('package.json');
const publishScripts = Object.entries(rootPkg.scripts || {})
  .filter(([, script]) => /\bnpm\s+publish\b|\bgh\s+release\b/.test(String(script)))
  .map(([name]) => name);
const noPublishOk = PACKAGES.every((entry) => packages[entry.key].private === true && packages[entry.key].publishConfig === null)
  && publishScripts.length === 0;
gate('no_external_publish', noPublishOk,
  `privatePackages=${PACKAGES.length}/${PACKAGES.length} publishScripts=${publishScripts.length} executed=false`);

const simulatedRun = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-packaged-layout-check.mjs'), '--json'], {
  cwd: ROOT, encoding: 'utf8', timeout: 60000,
});
let simulated = { ok: false };
try { simulated = JSON.parse(String(simulatedRun.stdout || '').trim().split('\n').slice(-1)[0]); } catch { /* keep false */ }
gate('simulated_packaged_layout',
  simulatedRun.status === 0 && simulated.ok === true && simulated.kernelName === '@petri/kernel'
  && simulated.runtimeStatus === 'completed' && simulated.output === 'packaged-ok' && simulated.filesCopied >= 70,
  `files=${simulated.filesCopied} kernel=${simulated.kernelName} runtime=${simulated.runtimeStatus} output=${simulated.output}`);

const appPath = path.join(ROOT, 'dist', 'mac-arm64', 'Petri.app');
const dmgPath = path.join(ROOT, 'dist', `Petri-${rootPkg.version}-arm64.dmg`);
const realRun = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-packaged-real-check.mjs'), '--json'], {
  cwd: ROOT, encoding: 'utf8', timeout: 120000,
});
let real = { ok: false };
try { real = JSON.parse(String(realRun.stdout || '').trim().split('\n').slice(-1)[0]); } catch { /* keep false */ }
const dmgExists = fs.existsSync(dmgPath);
const dmg = dmgExists ? {
  path: path.relative(ROOT, dmgPath),
  bytes: fs.statSync(dmgPath).size,
  sha256: crypto.createHash('sha256').update(fs.readFileSync(dmgPath)).digest('hex'),
} : null;
let infoPlistVersion = null;
try {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  const r = spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', plist], { encoding: 'utf8' });
  if (r.status === 0) infoPlistVersion = r.stdout.trim();
} catch { /* optional */ }
gate('real_packaged_artifact',
  realRun.status === 0 && real.ok === true && dmgExists && dmg && dmg.bytes > 50 * 1024 * 1024
  && real.load.electronRunAsNode === true && real.load.kernelName === '@petri/kernel'
  && real.load.kernelVersion === kernel.KERNEL_VERSION && real.load.sdkVersion === kernel.sdk.SDK_VERSION
  && real.load.runtimeStatus === 'completed' && real.load.output === 'packaged-ok'
  && real.load.oldBinderActiveJob === true && real.load.oldBinderFunnel === true
  && real.packages.kernel.version === packages.kernel.version
  && real.packages['kernel-adapters'].version === packages.kernelAdapters.version
  && real.packages.kernel.hasChangelog === true && real.packages['kernel-adapters'].hasChangelog === true
  && infoPlistVersion === rootPkg.version,
  `dmg=${dmg ? `${dmg.bytes}B sha256=${dmg.sha256.slice(0, 16)}` : 'missing'} appVersion=${infoPlistVersion} kernel=${real.load && real.load.kernelVersion} runtime=${real.load && real.load.runtimeStatus}`);

const evidence = {
  schemaVersion: 1,
  kind: 'kernel-sdk-s10-evidence',
  generatedAt: new Date().toISOString(),
  rootPackageVersion: rootPkg.version,
  packages,
  changelogs,
  packaging: {
    command: 'npm run prebuild && npm run build:all && electron-builder --mac --arm64 --publish never',
    app: {
      path: path.relative(ROOT, appPath),
      infoPlistVersion,
      buildSubject: real.buildSubject || null,
    },
    dmg,
    simulatedLayout: simulated,
    realLayout: real,
  },
  externalPublish: {
    executed: false,
    reason: '用户明确：可以打安装包、做好版本控制，但不需要发布；所有包保持 private: true。',
  },
  limitations: [
    '本机 macOS arm64 完整 DMG 已重打并验证 packaged Resources 加载；x64 DMG 交叉构建因 Electron x64 下载超时未产出。',
    'Windows NSIS 未在 macOS 本机构建（跨平台出包留 CI/Windows 环境）。',
  ],
  gates: {
    allPass: checks.every((c) => c.ok),
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    failed: checks.filter((c) => !c.ok).map((c) => c.name),
    items: checks,
  },
  remainingExternal: [
    'G-03 Java client：本机无 Java Runtime（javac/java 不可用），源码就绪，未编译/运行（external-blocked）。',
    'G-09 协议正式 v1 冻结：当前仓内预览 @petri/kernel-sdk 1.0.0-preview.2；正式冻结与对外兼容承诺待发布裁决。',
    'G-10 真实线上 Provider / 公网实测：参考 adapter 仅注入 fetch 验证；线上待凭据/网络条件。',
    'G-04 独立仓 / npm 发布：未执行（用户明确不需要发布，包保持 private）。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
