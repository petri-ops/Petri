/**
 * BLOCK-522 · ECS 更新源发布脚本双架构修复 HK-01。
 *
 * 真实缺陷：electron-builder 生成的 latest-mac.yml 把 x64 放在 files[] 首位，
 * 而 publish-macos-ecs.sh 取第一个 url 做 sha512 校验 + 只 scp arm64 DMG →
 * 校验 `manifest url mismatch` 恒红，脚本无法发布（源停版 v0.0.3 根因链之一）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = fs.readFileSync(path.join(ROOT, 'scripts/publish-macos-ecs.sh'), 'utf8');

test('manifest 校验按架构名匹配 arm64 条目，不取 files[] 第一个', () => {
  assert.ok(!/const url=\(m\.match\(\/url:\\s\*\(\\S\+\)\/\)\|\|\[\]\)\[1\];/.test(script), '不得取第一个 url');
  assert.ok(/arm64/.test(script), '须按 arm64 架构名匹配条目');
});

test('两个架构的 DMG 都上传到 ECS（x64 不能漏）', () => {
  const scpLines = script.split('\n').filter((l) => /^\s*scp\s/.test(l));
  assert.ok(scpLines.length >= 3, `scp 行数不足（需 2 dmg + manifest）: ${scpLines.length}`);
  assert.ok(script.includes('Petri-${VERSION}-x64.dmg'), '须含 x64 DMG 路径');
  assert.ok(script.includes('Petri-${VERSION}-arm64.dmg'), '须含 arm64 DMG 路径');
});
