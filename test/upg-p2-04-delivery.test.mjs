/**
 * UPG-P2-04 交付体验收口 HK-01 — 更新说明/更新日志、回滚体验、安装包瘦身与发布流水接线。
 *
 * 红绿先行：先落本测试（预期红），再实现 release-notes / update-history / pack-prune
 * 与 updater/UI/workflow 接线（预期绿）。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const releaseNotes = require('../src/release-notes.js');
const history = require('../src/update-history.js');
const { parseLatestMacYaml, createMacOssUpdater } = require('../src/macos-oss-updater');
const { parseLatestWinYaml, createWindowsReleaseUpdater } = require('../src/windows-release-updater');
const prune = require('../build/pack-prune.js');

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
    `releaseDate: '2026-12-15T00:00:00.000Z'`,
  ];
  if (notes) {
    lines.push('releaseNotes: |');
    for (const line of notes.split('\n')) lines.push(`  ${line}`);
  }
  return `${lines.join('\n')}\n`;
}

function fakeFeedFetch({ manifest, payload, fileName }) {
  return async (url) => {
    const textUrl = String(url);
    if (textUrl.endsWith('.yml')) return new Response(manifest);
    if (textUrl.endsWith(fileName)) return new Response(payload);
    return new Response('missing', { status: 404 });
  };
}

test('release notes：解析 docs/releases/v0.0.5.md 并注入清单（保字段/幂等/版本不符拒绝）', () => {
  const doc = read('docs/releases/v0.0.5.md');
  const parsed = releaseNotes.parseReleaseDoc(doc);
  assert.equal(parsed.version, '0.0.5');
  assert.ok(parsed.notes.includes('通用 Agent 内核'), '应抽取本版范围要点');
  assert.ok(parsed.notes.length <= 1200, '更新说明须有长度上限');

  const manifest = read('acceptance/update-feed-github-releases/latest-mac.yml');
  const injected = releaseNotes.injectReleaseNotes(manifest, doc);
  const parsedManifest = parseLatestMacYaml(injected);
  assert.equal(parsedManifest.version, '0.0.5');
  assert.equal(parsedManifest.files.length, 2, '注入不得破坏 files');
  assert.ok(parsedManifest.releaseNotes.includes('通用 Agent 内核'), '解析后可见 releaseNotes');
  assert.equal(releaseNotes.injectReleaseNotes(injected, doc), injected, '重复注入必须幂等');

  const mismatch = manifest.replace('version: 0.0.5', 'version: 0.0.6');
  assert.throws(() => releaseNotes.injectReleaseNotes(mismatch, doc), /版本不一致/);
});

test('updater check 返回更新说明（mac/win 解析 block scalar 并截断净化）', async () => {
  const payload = Buffer.from('notes-payload');
  const notes = '- 第一条更新\n- 第二条更新';
  const macManifest = manifestText('0.0.6', 'Petri-0.0.6-arm64.dmg', payload, notes);
  const winManifest = manifestText('0.0.6', 'Petri-0.0.6-x64.exe', payload, notes);
  assert.equal(parseLatestMacYaml(macManifest).releaseNotes, notes);
  assert.equal(parseLatestWinYaml(winManifest).releaseNotes, notes);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p204-notes-'));
  try {
    const mac = createMacOssUpdater({
      currentVersion: '0.0.5', arch: 'arm64', downloadsDir: dir,
      feedUrl: 'https://updates.example.test/feed/',
      fetchImpl: fakeFeedFetch({ manifest: macManifest, payload, fileName: 'Petri-0.0.6-arm64.dmg' }),
      openPath: async () => '',
    });
    const macResult = await mac.check();
    assert.equal(macResult.hasUpdate, true);
    assert.equal(macResult.info.releaseNotes, notes);

    const win = createWindowsReleaseUpdater({
      currentVersion: '0.0.5', downloadsDir: dir,
      feedUrl: 'https://updates.example.test/feed/',
      fetchImpl: fakeFeedFetch({ manifest: winManifest, payload, fileName: 'Petri-0.0.6-x64.exe' }),
      openPath: async () => 0,
    });
    const winResult = await win.check();
    assert.equal(winResult.hasUpdate, true);
    assert.equal(winResult.info.releaseNotes, notes);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function runRollbackDrill(platform) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `petri-p204-rollback-${platform}-`));
  const opened = [];
  const ext = platform === 'win32' ? 'x64.exe' : 'arm64.dmg';
  const manifestName = platform === 'win32' ? 'latest-win.yml' : 'latest-mac.yml';
  const payload6 = Buffer.from(`payload-0.0.6-${platform}`);
  const payload7 = Buffer.from(`payload-0.0.7-${platform}`);
  const file6 = `Petri-0.0.6-${ext}`;
  const file7 = `Petri-0.0.7-${ext}`;
  const make = (currentVersion, version, file, payload, notes) => {
    const shared = {
      currentVersion,
      downloadsDir: dir,
      feedUrl: 'https://updates.example.test/feed/',
      fetchImpl: async (url) => {
        if (String(url).endsWith(manifestName)) {
          return new Response(manifestText(version, file, payload, notes));
        }
        if (String(url).endsWith(file)) return new Response(payload);
        return new Response('missing', { status: 404 });
      },
      openPath: async (target) => {
        opened.push({ platform, target });
        return platform === 'win32' ? 0 : '';
      },
    };
    return platform === 'win32'
      ? createWindowsReleaseUpdater(shared)
      : createMacOssUpdater({ ...shared, arch: 'arm64' });
  };
  try {
    const a = make('0.0.5', '0.0.6', file6, payload6, '- 0.0.6 更新说明');
    assert.equal((await a.check()).hasUpdate, true);
    const downloaded6 = await a.download();
    await a.install();
    assert.ok(fs.existsSync(downloaded6.path));

    const b = make('0.0.6', '0.0.7', file7, payload7, '- 0.0.7 更新说明');
    const check7 = await b.check();
    assert.equal(check7.hasUpdate, true);
    assert.equal(check7.info.releaseNotes, '- 0.0.7 更新说明');
    await b.download();
    await b.install();

    const c = make('0.0.7', '0.0.7', file7, payload7, '');
    const info = c.rollbackInfo();
    assert.equal(info.available, true);
    assert.equal(info.version, '0.0.6');
    const rolled = await c.rollback();
    assert.equal(rolled.ok, true);
    assert.equal(rolled.version, '0.0.6');
    assert.equal(rolled.path, downloaded6.path);
    assert.equal(opened.at(-1).target, downloaded6.path);

    // 篡改旧包：校验失败拒绝打开，不新增 openPath 调用
    fs.writeFileSync(downloaded6.path, Buffer.from('tampered'));
    const openedBefore = opened.length;
    const d = make('0.0.7', '0.0.7', file7, payload7, '');
    const refused = await d.rollback();
    assert.equal(refused.ok, false);
    assert.match(refused.error, /校验失败/);
    assert.equal(opened.length, openedBefore, '校验失败不得打开安装包');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('回滚演练（macOS/Windows）：0.0.5→0.0.6→0.0.7 后回滚到 0.0.6 已校验旧包，篡改拒绝', async () => {
  await runRollbackDrill('darwin');
  await runRollbackDrill('win32');
});

test('回滚安全：越界路径忽略、历史去重、无旧包时 unavailable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p204-history-'));
  const outside = path.join(os.tmpdir(), `petri-p204-outside-${Date.now()}.dmg`);
  try {
    fs.writeFileSync(outside, Buffer.from('outside'));
    const state = {
      schemaVersion: 1,
      entries: [
        { version: '0.0.5', path: outside, sha512: sha512(Buffer.from('outside')), size: 7, downloadedAt: '2026-12-01T00:00:00.000Z' },
      ],
    };
    fs.writeFileSync(history.historyPath(dir), JSON.stringify(state));
    assert.equal(history.rollbackCandidate(dir, '0.0.7', (a, b) => (a < b ? -1 : a > b ? 1 : 0)), null);

    const payload = Buffer.from('inside');
    const inside = path.join(dir, 'Petri-0.0.6-arm64.dmg');
    fs.writeFileSync(inside, payload);
    history.recordVerifiedDownload(dir, { version: '0.0.6', path: inside, sha512: sha512(payload), size: payload.length, downloadedAt: '2026-12-02T00:00:00.000Z' });
    history.recordVerifiedDownload(dir, { version: '0.0.6', path: inside, sha512: sha512(payload), size: payload.length, downloadedAt: '2026-12-02T00:00:00.000Z' });
    const stored = history.readHistory(dir);
    assert.equal(stored.entries.length, 1, '同版本同路径去重');
    const candidate = history.rollbackCandidate(dir, '0.0.7', (a, b) => (a < b ? -1 : a > b ? 1 : 0));
    assert.equal(candidate.version, '0.0.6');
    assert.equal(history.rollbackInfo(dir, '0.0.7', (a, b) => (a < b ? -1 : a > b ? 1 : 0)).available, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  }
});

test('安装包瘦身：pack-prune 移除 source map/lockfile（保留 LICENSE.md），builder/afterPack 接线', () => {
  assert.equal(prune.isPrunableFile('index.js.map'), true);
  assert.equal(prune.isPrunableFile('package-lock.json'), true);
  assert.equal(prune.isPrunableFile('LICENSE.md'), false);
  assert.equal(prune.isPrunableFile('index.js'), false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p204-prune-'));
  try {
    const payload = Buffer.alloc(64, 1);
    fs.writeFileSync(path.join(dir, 'index.js'), 'module.exports=1;');
    fs.writeFileSync(path.join(dir, 'index.js.map'), payload);
    fs.writeFileSync(path.join(dir, 'package-lock.json'), payload);
    fs.writeFileSync(path.join(dir, 'LICENSE.md'), 'license');
    const removed = prune.prunePayloadTree(dir);
    assert.equal(removed.removedFiles, 2);
    assert.equal(removed.removedBytes, 128);
    assert.equal(fs.existsSync(path.join(dir, 'index.js.map')), false);
    assert.equal(fs.existsSync(path.join(dir, 'package-lock.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'index.js')), true);
    assert.equal(fs.existsSync(path.join(dir, 'LICENSE.md')), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const builder = read('electron-builder.yml');
  assert.match(builder, /!\*\*\/\*\.map/);
  assert.match(builder, /!\*\*\/package-lock\.json/);
  const afterPack = read('build/afterPack.js');
  assert.match(afterPack, /pack-prune/);
  assert.match(afterPack, /prunePayloadTree/);
});

test('更新日志/发布流水接线：v0.0.7 未发布说明、CHANGELOG、脚本与 workflow 注入步骤', () => {
  const docText = read('docs/releases/v0.0.7.md');
  const doc = releaseNotes.parseReleaseDoc(docText);
  assert.equal(doc.version, '0.0.7');
  assert.match(docText, /未发布/);
  assert.match(doc.notes, /更新说明|回滚/);
  assert.match(read('CHANGELOG.md'), /0\.0\.7/);
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/upg-p2-04-release-notes.mjs')));
  for (const wf of ['.github/workflows/release.yml', '.github/workflows/release-windows.yml']) {
    assert.match(read(wf), /upg-p2-04-release-notes\.mjs/, `${wf} 含 release notes 注入步骤`);
  }
});

test('IPC/preload/UI 接线：updater.rollback 通道、类型与回滚/说明呈现', () => {
  const channels = require('../src/ipc/channels.js');
  assert.equal(channels.updater.rollback, 'updater:rollback');
  assert.match(read('src/preload.js'), /'updater:rollback'/);
  assert.match(read('src/ipc/auto-update.js'), /CHANNELS\.updater\.rollback/);
  assert.match(read('frontend/src/lib/electron.d.ts'), /rollback: \(\)/);
  assert.match(read('frontend/src/hooks/useAutoUpdate.ts'), /rollback/);
  assert.match(read('frontend/src/components/desktop/titlebar/UpdatePill.tsx'), /releaseNotes/);
});
