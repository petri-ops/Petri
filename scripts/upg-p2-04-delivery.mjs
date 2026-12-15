#!/usr/bin/env node
/**
 * scripts/upg-p2-04-delivery.mjs — UPG-P2-04 交付体验收口 Golden 实测（离线/可复现）。
 *
 * ① 更新说明/更新日志：docs/releases/v0.0.5.md 解析 → 注入 latest-mac/win.yml → updater check 可见；
 *   CLI --inject/--optional 行为、幂等与版本不符拒绝。
 * ② 更新/回滚演练：临时下载目录 + 本地假 feed，macOS/Windows 各走 0.0.5→0.0.6→0.0.7，
 *   回滚选择已验证的 0.0.6 旧包并开包；篡改旧包被 SHA-512 校验拒绝。
 * ③ 安装包瘦身：source payload / 本机已打包 app payload 的 source map + lockfile 体积对比；
 *   electron-builder + afterPack 接线与 pack-prune 实测。
 * ④ 发布流水：package.json / workflow 注入步骤接线、v0.0.7 未发布说明与 CHANGELOG；本机 dist 清单断言（如在场）。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P2-04-DELIVERY.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-04-DELIVERY.json');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { parseReleaseDoc, injectReleaseNotes } = require(path.join(ROOT, 'src/release-notes.js'));
const { parseLatestMacYaml, createMacOssUpdater } = require(path.join(ROOT, 'src/macos-oss-updater.js'));
const { parseLatestWinYaml, createWindowsReleaseUpdater } = require(path.join(ROOT, 'src/windows-release-updater.js'));
const { isPrunableFile, prunePayloadTree } = require(path.join(ROOT, 'build/pack-prune.js'));

const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p204-delivery-'));

function sha512(payload) {
  return createHash('sha512').update(payload).digest('base64');
}

function manifestText(version, url, payload, notes = '') {
  const lines = [
    `version: ${version}`,
    'files:',
    `  - url: ${url}`,
    `    sha512: ${sha512(payload)}`,
    `    size: ${payload.length}`,
    "releaseDate: '2026-12-15T00:00:00.000Z'",
  ];
  if (notes) {
    lines.push('releaseNotes: |');
    for (const line of notes.split('\n')) lines.push(`  ${line}`);
  }
  return `${lines.join('\n')}\n`;
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function measureDir(dir) {
  const files = walkFiles(dir);
  let totalBytes = 0;
  let pruneEligibleBytes = 0;
  let pruneEligibleFiles = 0;
  const sample = [];
  for (const file of files) {
    const size = fs.statSync(file).size;
    totalBytes += size;
    if (isPrunableFile(path.basename(file))) {
      pruneEligibleBytes += size;
      pruneEligibleFiles += 1;
      if (sample.length < 5) sample.push(path.relative(dir, file));
    }
  }
  return { files: files.length, totalBytes, pruneEligibleBytes, pruneEligibleFiles, sample };
}

function measureSourcePayload() {
  const dirs = [
    'core/petri-server',
    'core/shared-backend',
    'core/packages',
    'frontend/dist',
    'resources/skills',
    'resources/built-in-packs',
  ];
  let totalBytes = 0;
  let pruneEligibleBytes = 0;
  let pruneEligibleFiles = 0;
  const detailPairs = dirs.map((rel) => {
    const present = fs.existsSync(path.join(ROOT, rel));
    const m = measureDir(path.join(ROOT, rel));
    totalBytes += m.totalBytes;
    pruneEligibleBytes += m.pruneEligibleBytes;
    pruneEligibleFiles += m.pruneEligibleFiles;
    return [rel, { present, files: m.files, totalBytes: m.totalBytes, pruneEligibleBytes: m.pruneEligibleBytes }];
  });
  const details = Object.fromEntries(detailPairs);
  return {
    scope: 'repo source payload dirs mirrored by electron-builder extraResources (core/petri-server, core/shared-backend, core/packages, frontend/dist, resources/skills, resources/built-in-packs)',
    dirs: details,
    totalBytes,
    pruneEligibleBytes,
    pruneEligibleFiles,
    projectedBytes: totalBytes - pruneEligibleBytes,
    savingsPct: totalBytes ? Number(((pruneEligibleBytes * 100) / totalBytes).toFixed(2)) : 0,
  };
}

try {
  // ── ① 更新说明/更新日志 ──────────────────────────────────────────────
  const doc005 = read('docs/releases/v0.0.5.md');
  const parsed005 = parseReleaseDoc(doc005);
  const macFeed = read('acceptance/update-feed-github-releases/latest-mac.yml');
  const winFeed = read('acceptance/update-feed-github-releases/latest-win.yml');
  const injectedMac = injectReleaseNotes(macFeed, doc005);
  const injectedWin = injectReleaseNotes(winFeed, doc005);
  const parsedMac = parseLatestMacYaml(injectedMac);
  const parsedWin = parseLatestWinYaml(injectedWin);
  const idempotent = injectReleaseNotes(injectedMac, doc005) === injectedMac;
  let mismatchRejected = false;
  try {
    injectReleaseNotes(macFeed.replace('version: 0.0.5', 'version: 0.0.6'), doc005);
  } catch (error) {
    mismatchRejected = /版本不一致/.test(error.message);
  }
  gate('release_notes_parsed', parsed005.version === '0.0.5' && parsed005.notes.includes('通用 Agent 内核') && parsed005.notes.includes('MCP 原生'),
    `version=${parsed005.version} bullets=${parsed005.bullets.length} notesLen=${parsed005.notes.length}`);
  gate('release_notes_injected_manifests', parsedMac.version === '0.0.5' && parsedMac.files.length === 2
    && parsedMac.releaseNotes.includes('通用 Agent 内核') && parsedWin.releaseNotes.includes('通用 Agent 内核')
    && idempotent && mismatchRejected,
    `macFiles=${parsedMac.files.length} winFiles=${parsedWin.files.length} idempotent=${idempotent} mismatchRejected=${mismatchRejected}`);

  const cliManifest = path.join(tmp, 'latest-mac.yml');
  fs.writeFileSync(cliManifest, macFeed);
  const cliInject = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts/upg-p2-04-release-notes.mjs'),
    '--inject', '--manifest', cliManifest, '--doc', path.join(ROOT, 'docs/releases/v0.0.5.md'),
  ], { encoding: 'utf8' });
  const cliManifestParsed = parseLatestMacYaml(fs.readFileSync(cliManifest, 'utf8'));
  const cliSkip = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts/upg-p2-04-release-notes.mjs'),
    '--inject', '--manifest', cliManifest, '--tag', 'v9.9.9', '--optional',
  ], { encoding: 'utf8' });
  gate('release_notes_cli', cliInject.status === 0 && cliManifestParsed.releaseNotes.includes('通用 Agent 内核')
    && cliSkip.status === 0 && /skipped/.test(cliSkip.stdout),
    `injectExit=${cliInject.status} skipExit=${cliSkip.status} skipOut=${String(cliSkip.stdout || '').trim()}`);

  // ── ② 更新/回滚演练（macOS & Windows，离线假 feed）──────────────────
  async function runDrill(platform) {
    const downloadsDir = path.join(tmp, `downloads-${platform}`);
    fs.mkdirSync(downloadsDir, { recursive: true });
    const opened = [];
    const ext = platform === 'win32' ? 'x64.exe' : 'arm64.dmg';
    const manifestName = platform === 'win32' ? 'latest-win.yml' : 'latest-mac.yml';
    const payload6 = Buffer.from(`p204-payload-0.0.6-${platform}`);
    const payload7 = Buffer.from(`p204-payload-0.0.7-${platform}`);
    const file6 = `Petri-0.0.6-${ext}`;
    const file7 = `Petri-0.0.7-${ext}`;
    const make = (currentVersion, version, file, payload, notes) => {
      const shared = {
        currentVersion,
        downloadsDir,
        feedUrl: 'https://updates.example.test/feed/',
        fetchImpl: async (url) => {
          if (String(url).endsWith(manifestName)) {
            return new Response(manifestText(version, file, payload, notes));
          }
          if (String(url).endsWith(file)) return new Response(payload);
          return new Response('missing', { status: 404 });
        },
        openPath: async (target) => {
          opened.push(target);
          return platform === 'win32' ? 0 : '';
        },
      };
      return platform === 'win32'
        ? createWindowsReleaseUpdater(shared)
        : createMacOssUpdater({ ...shared, arch: 'arm64' });
    };
    const a = make('0.0.5', '0.0.6', file6, payload6, '- 0.0.6 修复说明');
    const check6 = await a.check();
    const dl6 = await a.download();
    await a.install();
    const b = make('0.0.6', '0.0.7', file7, payload7, '- 0.0.7 更新说明\n- 支持回滚');
    const check7 = await b.check();
    await b.download();
    await b.install();
    const c = make('0.0.7', '0.0.7', file7, payload7, '');
    const info = c.rollbackInfo();
    const rolled = await c.rollback();
    const historyBeforeTamper = JSON.parse(fs.readFileSync(path.join(downloadsDir, '.petri-update-history.json'), 'utf8')).entries.length;
    fs.writeFileSync(dl6.path, Buffer.from('tampered'));
    const openedBefore = opened.length;
    const refused = await c.rollback();
    const historyAfterRefusal = JSON.parse(fs.readFileSync(path.join(downloadsDir, '.petri-update-history.json'), 'utf8')).entries.length;
    return {
      check6: { hasUpdate: check6.hasUpdate, version: check6.info?.version || '' },
      notes7: check7.info?.releaseNotes || '',
      downloaded: { v006: path.basename(dl6.path), v007: file7 },
      rollbackInfo: { available: info.available, version: info.version || '' },
      rollback: { ok: rolled.ok, version: rolled.version || '', openedV006: opened[opened.length - 1] === dl6.path },
      tamper: { ok: refused.ok, error: refused.error || '', openedUnchanged: opened.length === openedBefore },
      historyEntries: historyBeforeTamper,
      historyAfterRefusal,
      openedCount: opened.length,
    };
  }
  const macDrill = await runDrill('darwin');
  const winDrill = await runDrill('win32');
  const drillOk = (d) => d.check6.hasUpdate === true && d.check6.version === '0.0.6'
    && d.notes7.includes('更新说明') && d.notes7.includes('回滚')
    && d.rollbackInfo.available === true && d.rollbackInfo.version === '0.0.6'
    && d.rollback.ok === true && d.rollback.version === '0.0.6' && d.rollback.openedV006 === true
    && d.tamper.ok === false && /校验失败/.test(d.tamper.error) && d.tamper.openedUnchanged === true
    && d.historyEntries === 2 && d.historyAfterRefusal === 1;
  gate('upgrade_rollback_drill_macos', drillOk(macDrill),
    `check6=${macDrill.check6.version} rollback=${macDrill.rollbackInfo.version} openedV006=${macDrill.rollback.openedV006} tamperRefused=${!macDrill.tamper.ok}`);
  gate('upgrade_rollback_drill_windows', drillOk(winDrill),
    `check6=${winDrill.check6.version} rollback=${winDrill.rollbackInfo.version} openedV006=${winDrill.rollback.openedV006} tamperRefused=${!winDrill.tamper.ok}`);

  // ── ③ 安装包瘦身 ─────────────────────────────────────────────────────
  const sourcePayload = measureSourcePayload();
  const packagedResources = path.join(ROOT, 'dist/mac-arm64/Petri.app/Contents/Resources');
  let packagedApp = null;
  if (fs.existsSync(packagedResources)) {
    const measured = measureDir(packagedResources);
    packagedApp = {
      path: 'dist/mac-arm64/Petri.app/Contents/Resources',
      note: '本机既有 v0.0.5 打包产物（gitignored，信息性基线）；afterPack prune 适用于 app.asar(node_modules) + Resources/node_modules + core。',
      ...measured,
      projectedBytes: measured.totalBytes - measured.pruneEligibleBytes,
    };
  }
  const pruneFixtureDir = path.join(tmp, 'prune-fixture');
  fs.mkdirSync(pruneFixtureDir, { recursive: true });
  fs.writeFileSync(path.join(pruneFixtureDir, 'a.js'), '1');
  fs.writeFileSync(path.join(pruneFixtureDir, 'a.js.map'), Buffer.alloc(128, 7));
  fs.writeFileSync(path.join(pruneFixtureDir, 'package-lock.json'), Buffer.alloc(64, 7));
  fs.writeFileSync(path.join(pruneFixtureDir, 'LICENSE.md'), 'license');
  const pruneResult = prunePayloadTree(pruneFixtureDir);
  const builder = read('electron-builder.yml');
  const afterPack = read('build/afterPack.js');
  gate('package_prune_behavior', pruneResult.removedFiles === 2 && pruneResult.removedBytes === 192
    && !fs.existsSync(path.join(pruneFixtureDir, 'a.js.map')) && !fs.existsSync(path.join(pruneFixtureDir, 'package-lock.json'))
    && fs.existsSync(path.join(pruneFixtureDir, 'LICENSE.md'))
    && /!\*\*\/\*\.map/.test(builder) && /!\*\*\/package-lock\.json/.test(builder)
    && /pack-prune/.test(afterPack) && /prunePayloadTree/.test(afterPack),
    `fixtureRemoved=${pruneResult.removedFiles}/${pruneResult.removedBytes}B builderFilters=${/!\*\*\/\*\.map/.test(builder)} afterPackWired=${/prunePayloadTree/.test(afterPack)}`);
  gate('package_payload_compared', sourcePayload.pruneEligibleBytes > 0 && sourcePayload.projectedBytes < sourcePayload.totalBytes
    && (!packagedApp || (packagedApp.pruneEligibleBytes > 0 && packagedApp.projectedBytes < packagedApp.totalBytes)),
    `source ${sourcePayload.totalBytes}B → ${sourcePayload.projectedBytes}B (-${sourcePayload.pruneEligibleBytes}B/-${sourcePayload.savingsPct}%)`
    + (packagedApp ? `; packagedApp ${packagedApp.totalBytes}B → ${packagedApp.projectedBytes}B (-${packagedApp.pruneEligibleBytes}B)` : '; packagedApp absent'));

  // ── ④ 发布流水保持绿 ────────────────────────────────────────────────
  const doc007 = parseReleaseDoc(read('docs/releases/v0.0.7.md'));
  const releaseWorkflow = read('.github/workflows/release.yml');
  const winWorkflow = read('.github/workflows/release-windows.yml');
  const changelog = read('CHANGELOG.md');
  const assertArgs = [
    path.join(ROOT, 'scripts/release-manifest-assert.mjs'),
    '--dmg', path.join(ROOT, 'dist/Petri-0.0.5-arm64.dmg'),
    '--manifest', path.join(ROOT, 'dist/latest-mac.yml'),
  ];
  const hasDist = fs.existsSync(assertArgs[2]) && fs.existsSync(assertArgs[4]);
  let manifestAssert = { executed: false, pass: true, output: 'skipped: dist artifacts absent (packaged/CI lane)' };
  if (hasDist) {
    const res = spawnSync(process.execPath, assertArgs, { cwd: ROOT, encoding: 'utf8' });
    manifestAssert = { executed: true, pass: res.status === 0, output: String(res.stdout || res.stderr || '').trim().split('\n').slice(-1)[0] };
  }
  gate('release_pipeline_wired', doc007.version === '0.0.7'
    && /未发布/.test(read('docs/releases/v0.0.7.md')) && /0\.0\.7/.test(changelog)
    && /upg-p2-04-release-notes\.mjs/.test(releaseWorkflow) && /upg-p2-04-release-notes\.mjs/.test(winWorkflow),
    `doc007=${doc007.version} changelog007=${/0\.0\.7/.test(changelog)} workflowsWired=true`);
  gate('release_manifest_assert', manifestAssert.pass, manifestAssert.output);

  const evidence = {
    schemaVersion: 1,
    kind: 'upg-p2-04-delivery-evidence',
    generatedAt: new Date().toISOString(),
    classification: 'deterministic_local_offline_drill_no_network_no_signing_no_notarization',
    releaseNotes: {
      source: 'docs/releases/v0.0.5.md',
      version: parsed005.version,
      bullets: parsed005.bullets.length,
      notes: parsed005.notes,
      injection: { mac: { files: parsedMac.files.length, releaseNotes: parsedMac.releaseNotes }, win: { files: parsedWin.files.length, releaseNotes: parsedWin.releaseNotes }, idempotent, mismatchRejected },
      cli: { injectExit: cliInject.status, optionalSkipExit: cliSkip.status, optionalSkipOut: String(cliSkip.stdout || '').trim() },
    },
    drills: { macos: macDrill, windows: winDrill },
    packageSlim: {
      method: 'prune source maps + package-lock/npm-shrinkwrap from packaged node_modules/core at afterPack; electron-builder extraResources filters also exclude them. LICENSE/README (.md) preserved.',
      sourcePayload,
      packagedApp,
      fixture: pruneResult,
      builderFilters: ['!**/*.map', '!**/package-lock.json'],
    },
    releasePipeline: {
      cli: 'scripts/upg-p2-04-release-notes.mjs',
      doc007Version: doc007.version,
      doc007Status: doc007.status,
      workflowsWired: true,
      manifestAssert,
    },
    gates: {
      allPass: checks.every((c) => c.ok),
      passed: checks.filter((c) => c.ok).length,
      total: checks.length,
      failed: checks.filter((c) => !c.ok).map((c) => c.name),
      items: checks,
    },
    honestGaps: [
      '本包不启动签名/公证（G1 序列 5 等外部条件）；未签名首次打开/手动替换语义不变。',
      '更新/回滚演练用本地假 feed + 临时下载目录验证真实 updater 代码路径；未联网拉取 GitHub Releases，未重打完整安装包。',
      '包体对比为 payload 字节级（source payload + 本机既有 v0.0.5 打包 app 资源树）；DMG/NSIS 压缩后实际体积差需下次 owner 发令出包时实读。',
      '跨平台一致性回归（W11-03）等 macOS 真环境条件，本包按计划不硬做、登记 external-blocked。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
