/**
 * RESULT-CORE-ORGANIZE-2026-12-18 — Result Studio 归位 + shared-backend 四区切分终态契约。
 *
 * 纯改名/目录重排包：锁定归位结果与红线（不回退到 result-studio 旧名、不破坏 barrel 收敛、
 * 不复活已删死文件、不重开 category 旧值）。改名等价性由各邻域既有契约测试兜底，本测试只守结构。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('前端目录：artifact-core 在场，result-studio 旧目录已退场', () => {
  assert.ok(exists('frontend/src/components/artifact-core/README.md'), 'artifact-core README 在场');
  assert.ok(!exists('frontend/src/components/result-studio'), 'result-studio 旧目录不存在');
  const rs = read('frontend/src/components/artifact-core/README.md');
  assert.match(rs, /产物内核|artifact/);
  assert.match(rs, /退役/);
});

test('前端代码面无残留 components/result-studio import 路径', () => {
  // 只查 import 语句里的路径，README 的历史注记与测试文件自身的字面量不算
  const grep = require('node:child_process').execSync(
    "grep -rn \"from ['\\\"]components/result-studio\\|from ['\\\"][^'\\\"]*components/result-studio\\|require(['\\\"][^'\\\"]*components/result-studio\" frontend/src --include='*.ts' --include='*.tsx' 2>/dev/null || true",
    { cwd: ROOT, encoding: 'utf8' }
  ).trim();
  assert.equal(grep, '', `仍有旧路径 import：${grep}`);
});

test('shared-backend 四区切分：根目录只剩 index.js + package.json + 四区', () => {
  const top = fs.readdirSync(path.join(ROOT, 'host/shared-backend'))
    .filter((n) => !n.startsWith('.'));
  assert.deepEqual(top.sort(), ['CHANGELOG.md', 'compat', 'core', 'domain', 'governance', 'index.js', 'package.json']);
  for (const z of ['core', 'domain', 'compat', 'governance']) {
    assert.ok(exists(`host/shared-backend/${z}`), `${z} 区在场`);
    assert.ok(fs.readdirSync(path.join(ROOT, 'host/shared-backend', z)).length > 0, `${z} 非空`);
  }
});

test('barrel 导出面冻结：仅 configure + initSharedBackend', () => {
  const mod = require(path.join(ROOT, 'host/shared-backend/index.js'));
  assert.deepEqual(Object.keys(mod).sort(), ['configure', 'initSharedBackend']);
});

test('result-studio-* 模块已去 -studio 后缀并入 domain/result-*', () => {
  const leftovers = require('node:child_process').execSync(
    "ls host/shared-backend/result-studio-*.js 2>/dev/null || true",
    { cwd: ROOT, encoding: 'utf8' }
  ).trim();
  assert.equal(leftovers, '', `仍有 result-studio-* 模块：${leftovers}`);
  for (const n of ['context', 'contracts', 'evidence-bundle', 'lifecycle', 'plugin-sdk',
    'private-path', 'qualification', 'repository', 'resource-summary', 'runtime-lease', 'schema', 'table-query']) {
    assert.ok(exists(`host/shared-backend/domain/result-${n}.js`), `domain/result-${n}.js 在场`);
  }
});

test('两个零引用死文件已删除', () => {
  assert.ok(!exists('host/shared-backend/domain/utility-host-contract.js'));
  assert.ok(!exists('host/shared-backend/compat/pack-semver.js'));
});

test('pack 与工具分类：packs/result 在场，result-studio 旧名退场', () => {
  assert.ok(exists('host/server/packs/result'), 'packs/result 在场');
  assert.ok(!exists('host/server/packs/result-studio'), 'packs/result-studio 不存在');
  const registry = read('host/server/agent-tools/registry.js');
  assert.match(registry, /'result',\n/);
  assert.doesNotMatch(registry, /'result-studio',\n/);
  const defs = read('host/server/agent-tools/tool-defs.js');
  assert.match(defs, /'result': require\('\.\.\/packs\/result\/tool-defs'\)/);
});
