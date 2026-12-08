/**
 * Windows 应用内自动更新 HK-01 — 与 macOS updater 同构的契约测试。
 *
 * 背景：src/ipc/auto-update.js 硬平台门 process.platform !== "darwin" → Windows 永远 disabled。
 * 目标：win32 打包版复用同一 updater:check/download/install IPC（前端零改），
 * 从 latest-win.yml 读版本与 x64 exe 条目，SHA-512 校验后打开 NSIS 安装包。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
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

// ── W6-18（repair-roadmap-2026-12-07）download() 三用例补齐 ────────────────
// 此前 download() 只有「成功→install()」一条路（上方 60-81 隐式覆盖），
// 三条失败路径零覆盖：①HTTP 非 200；②size 不符；③sha512 不符。

test('W6-18 download(): HTTP 非 200 → 报错且不留半截文件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petri-win-updater-w618a-'));
  try {
    const u = createWindowsReleaseUpdater({
      currentVersion: '0.0.4', downloadsDir: dir,
      fetchImpl: async (url) => {
        if (String(url).includes('latest-win.yml')) {
          return { ok: true, text: async () => manifest, body: null };
        }
        return { ok: false, status: 503, body: null };
      },
      openPath: async () => 0,
    });
    await u.check();
    await assert.rejects(() => u.download(), /HTTP 503/);
    // 无半截 .part / .exe 残留
    const files = readdirSync(dir);
    assert.deepEqual(files, [], `失败后 downloadsDir 必须干净（实读 ${JSON.stringify(files)}）`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('W6-18 download(): size 不符 → 报错且清 .part', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petri-win-updater-w618b-'));
  try {
    // 声明 size=payload.length，实际 body 多一个字节 → transferred !== size
    const wrongPayload = Buffer.concat([payload, Buffer.from('!')]);
    const u = createWindowsReleaseUpdater({
      currentVersion: '0.0.4', downloadsDir: dir,
      fetchImpl: async (url) => {
        if (String(url).includes('latest-win.yml')) {
          return { ok: true, text: async () => manifest, body: null };
        }
        return { ok: true, status: 200, body: ReadableStream.from([wrongPayload]) };
      },
      openPath: async () => 0,
    });
    await u.check();
    await assert.rejects(() => u.download(), /大小与更新清单不一致/);
    const files = readdirSync(dir).filter((f) => f.includes('.part'));
    assert.deepEqual(files, [], '.part 必须清理');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('W6-18 download(): sha512 不符 → 报错并拒绝安装', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petri-win-updater-w618c-'));
  try {
    // W6-18：manifest 保持原 sha512（=hash(payload)），fetch 返回同 size 不同内容的
    // wrongContent → size 通过 + sha512 不匹配 = 校验失败（审查面：篡改更新包必须拒）。
    const wrongContent = Buffer.alloc(payload.length, 0xAA);
    const u = createWindowsReleaseUpdater({
      currentVersion: '0.0.4', downloadsDir: dir,
      fetchImpl: async (url) => {
        if (String(url).includes('latest-win.yml')) {
          return { ok: true, text: async () => manifest, body: null };
        }
        return { ok: true, status: 200, body: ReadableStream.from([wrongContent]) };
      },
      openPath: async () => 0,
    });
    await u.check();
    await assert.rejects(() => u.download(), /校验失败/);
    // 最终 .exe 不得在场（校验失败=拒绝写入目标名）
    const exes = readdirSync(dir).filter((f) => f.endsWith('.exe'));
    assert.deepEqual(exes, [], `校验失败后不得写入目标 .exe（实读 ${JSON.stringify(exes)}）`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('W6-17 check() 不再抹掉已下载状态（downloadedPath 保持）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petri-win-updater-w617-'));
  try {
    let opened = null;
    const u = createWindowsReleaseUpdater({
      currentVersion: '0.0.4', downloadsDir: dir,
      fetchImpl: async (url) => {
        if (String(url).includes('latest-win.yml')) {
          return { ok: true, text: async () => manifest, body: null };
        }
        return { ok: true, status: 200, body: ReadableStream.from([payload]) };
      },
      openPath: async (p) => { opened = p; return 0; },
    });
    await u.check();
    await u.download();
    // 二次 check()（模拟后台轮询）：W6-17 修前会把 downloadedPath 清 null → install() 报「请先下载更新」
    await u.check();
    const r = await u.install();
    assert.equal(r.opened, true, '二次 check 后 install 必须仍可执行（downloadedPath 保持）');
    assert.match(opened, /Petri-0.0.5-x64.exe$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
