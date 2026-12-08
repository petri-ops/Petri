import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = process.cwd();
const builder = readFileSync(join(root, 'electron-builder.yml'), 'utf8');
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

test('publish config declares GitHub Releases as the update feed (OSS/ECS retired)', () => {
  assert.match(builder, /publish:\s*\n\s*provider: github\s*\n\s*owner: petri-ops\s*\n\s*repo: Petri/);
  assert.doesNotMatch(builder, /petri-uploads\.oss-cn-hangzhou|www\.biof3\.com\/updates/);
});

test('macOS build scripts choose architecture without locking it in the DMG target', () => {
  const macConfig = builder.slice(builder.indexOf('mac:'), builder.indexOf('\n# Windows'));
  assert.match(macConfig, /target:\s*\n\s*- dmg/);
  assert.doesNotMatch(macConfig, /arch:/);
  assert.doesNotMatch(builder, /target: zip/);
  assert.match(packageJson.scripts['build:mac'], /electron-builder --mac --arm64 --x64/);
  assert.doesNotMatch(packageJson.scripts['build:mac'], /--publish/);
  assert.match(packageJson.scripts['build:mac-arm64'], /electron-builder --mac --arm64$/);
  assert.match(packageJson.scripts['build:mac-x64'], /electron-builder --mac --x64$/);
});

// W6-22（2026-12-07）：OSS publisher 脚本已删（publish-macos-oss.mjs/sh）——
// 此前第三测校验 OSS SDK 上传序，OSS/ECS 更新源退役后脚本与校验同步退役。
