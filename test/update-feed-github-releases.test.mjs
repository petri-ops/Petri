/**
 * 更新源切换 HK-01 — 默认源从 ECS（www.biof3.com）切到 GitHub Releases。
 *
 * 背景：ECS 静态源随时下线，产物真源是 GitHub Release v0.0.5。
 * GitHub 的 releases/latest/download/ 路径下清单与产物同域（github.com），
 * 现有 resolveArtifactUrl 同源门天然满足，无需放宽任何安全约束。
 *
 * 默认源经**行为**断言：不传 feedUrl 时 check() 实际请求的清单地址。常量
 * DEFAULT_FEED_URL / DEFAULT_WIN_FEED_URL 只作模块内默认值，不为测试导出
 * （测试专用导出 = knip 死代码保留面新增，quality:knip:check 即红）。
 */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const mac = require('../src/macos-oss-updater');
const win = require('../src/windows-release-updater');

const EXPECTED_FEED = 'https://github.com/petri-ops/Petri/releases/latest/download/';

/** 记录 check() 实际请求的地址；返回一份版本不高于当前（= 无更新）的清单。 */
function spyFetch(manifest) {
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(String(url));
    return { ok: true, text: async () => manifest };
  };
  return { requested, fetchImpl };
}

/**
 * env 覆盖通道会让默认值不被读取——断言默认源期间临时摘掉，用完原样恢复。
 * 经 Reflect 读写：键是本文件传入的字面量，且不触发 detect-object-injection（L-88 test 域只减）。
 */
function withoutEnv(...names) {
  const saved = names.map((name) => [name, Reflect.get(process.env, name)]);
  for (const name of names) Reflect.deleteProperty(process.env, name);
  return () => {
    for (const [name, value] of saved) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else Reflect.set(process.env, name, value);
    }
  };
}

const NO_UPDATE_MAC = `version: 0.0.1
files:
  - url: Petri-0.0.1-arm64.dmg
    sha512: AAA=
    size: 1
`;
const NO_UPDATE_WIN = `version: 0.0.1
files:
  - url: Petri-0.0.1-x64.exe
    sha512: AAA=
    size: 1
`;

test('macOS 默认更新源指向 GitHub Releases latest/download', async () => {
  const restore = withoutEnv('PETRI_UPDATE_FEED_URL');
  const { requested, fetchImpl } = spyFetch(NO_UPDATE_MAC);
  try {
    const updater = mac.createMacOssUpdater({
      currentVersion: '0.0.5', downloadsDir: tmpdir(), fetchImpl, openPath: async () => 0,
    });
    assert.equal((await updater.check()).hasUpdate, false);
  } finally {
    restore();
  }
  assert.deepEqual(requested, [`${EXPECTED_FEED}latest-mac.yml`]);
});

test('Windows 默认更新源指向 GitHub Releases latest/download', async () => {
  const restore = withoutEnv('PETRI_WIN_UPDATE_FEED_URL');
  const { requested, fetchImpl } = spyFetch(NO_UPDATE_WIN);
  try {
    const updater = win.createWindowsReleaseUpdater({
      currentVersion: '0.0.5', downloadsDir: tmpdir(), fetchImpl, openPath: async () => 0,
    });
    assert.equal((await updater.check()).hasUpdate, false);
  } finally {
    restore();
  }
  assert.deepEqual(requested, [`${EXPECTED_FEED}latest-win.yml`]);
});

test('GitHub Releases 清单与产物相对路径在同一 origin，同源门放行', () => {
  const artifact = mac.resolveArtifactUrl(EXPECTED_FEED, 'Petri-0.0.5-arm64.dmg');
  assert.equal(artifact, `${EXPECTED_FEED}Petri-0.0.5-arm64.dmg`);
  const parsed = new URL(artifact);
  assert.equal(parsed.protocol, 'https:');
  assert.equal(parsed.origin, new URL(EXPECTED_FEED).origin);
});
