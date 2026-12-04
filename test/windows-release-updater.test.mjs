/**
 * Windows 应用内自动更新 HK-01 — 与 macOS updater 同构的契约测试。
 *
 * 背景：src/ipc/auto-update.js 硬平台门 process.platform !== "darwin" → Windows 永远 disabled。
 * 目标：win32 打包版复用同一 updater:check/download/install IPC（前端零改），
 * 从 latest-win.yml 读版本与 x64 exe 条目，SHA-512 校验后打开 NSIS 安装包。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  parseLatestWinYaml,
  createWindowsReleaseUpdater,
  selectExe,
} = require('../src/windows-release-updater');

const payload = Buffer.from('petri-nsis-fixture');
const sha512 = createHash('sha512').update(payload).digest('base64');
const manifest = `version: 0.0.5
files:
  - url: Petri-0.0.5-x64.exe
    sha512: ${sha512}
    size: ${payload.length}
releaseDate: '2026-12-04T08:00:00.000Z'
`;

test('parses latest-win.yml and selects the x64 exe', () => {
  const parsed = parseLatestWinYaml(manifest);
  assert.equal(parsed.version, '0.0.5');
  assert.match(selectExe(parsed.files).url, /-x64\.exe$/);
});

test('check() returns hasUpdate only when feed version is newer', async () => {
  const fetchImpl = async () => ({ ok: true, text: async () => manifest });
  const dir = mkdtempSync(join(tmpdir(), 'petri-win-updater-'));
  try {
    const newer = createWindowsReleaseUpdater({
      currentVersion: '0.0.4', downloadsDir: dir, fetchImpl, openPath: async () => 0,
    });
    const r = await newer.check();
    assert.equal(r.hasUpdate, true);
    assert.equal(r.info.version, '0.0.5');
    assert.match(r.info.downloadUrl, /Petri-0\.0\.5-x64\.exe$/);

    const same = createWindowsReleaseUpdater({
      currentVersion: '0.0.5', downloadsDir: dir, fetchImpl, openPath: async () => 0,
    });
    assert.equal((await same.check()).hasUpdate, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('install() opens the verified exe (NSIS wizard; no silent self-replace)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petri-win-updater-'));
  let opened = null;
  try {
    const u = createWindowsReleaseUpdater({
      currentVersion: '0.0.4', downloadsDir: dir,
      fetchImpl: async () => ({
        ok: true,
        text: async () => manifest,
        body: ReadableStream.from([payload]),
      }),
      openPath: async (p) => { opened = p; return 0; },
    });
    await u.check();
    await u.download();
    const r = await u.install();
    assert.equal(r.opened, true);
    assert.match(opened, /Petri-0\.0\.5-x64\.exe$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
