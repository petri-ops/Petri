/**
 * 更新源切换 HK-01 — 默认源从 ECS（www.biof3.com）切到 GitHub Releases。
 *
 * 背景：ECS 静态源随时下线，产物真源是 GitHub Release v0.0.5。
 * GitHub 的 releases/latest/download/ 路径下清单与产物同域（github.com），
 * 现有 resolveArtifactUrl 同源门天然满足，无需放宽任何安全约束。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const mac = require('../src/macos-oss-updater');
const win = require('../src/windows-release-updater');

const EXPECTED_FEED = 'https://github.com/petri-ops/Petri/releases/latest/download/';

test('macOS 默认更新源指向 GitHub Releases latest/download', () => {
  assert.equal(mac.DEFAULT_FEED_URL, EXPECTED_FEED);
});

test('Windows 默认更新源指向 GitHub Releases latest/download', () => {
  assert.equal(win.DEFAULT_WIN_FEED_URL, EXPECTED_FEED);
});

test('GitHub Releases 清单与产物相对路径在同一 origin，同源门放行', () => {
  const artifact = mac.resolveArtifactUrl(EXPECTED_FEED, 'Petri-0.0.5-arm64.dmg');
  assert.equal(artifact, `${EXPECTED_FEED}Petri-0.0.5-arm64.dmg`);
  const parsed = new URL(artifact);
  assert.equal(parsed.protocol, 'https:');
  assert.equal(parsed.origin, new URL(EXPECTED_FEED).origin);
});
