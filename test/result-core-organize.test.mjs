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

test('Petri 自有共享库归位 libs/：libcore + shared-pack-assets + shared-telemetry；server 只留后端子域', () => {
  assert.equal(exists('host/shared-backend'), false, 'host/shared-backend 旧路径软链已删除');
  assert.equal(exists('host/shared-packages'), false, 'host/shared-packages 已迁入 libs/');
  assert.equal(exists('server/libcore'), false, 'libcore 已迁入 libs/libcore');
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'libs')).sort(), ['libcore', 'shared-pack-assets', 'shared-telemetry']);
  const top = fs.readdirSync(path.join(ROOT, 'server'));
  for (const z of ['domain', 'compat', 'governance']) {
    assert.ok(top.includes(z), `${z} 应为 server 实体子域`);
    assert.equal(fs.lstatSync(path.join(ROOT, 'server', z)).isSymbolicLink(), false, `${z} 不得是软链`);
    assert.ok(fs.readdirSync(path.join(ROOT, 'server', z)).length > 0, `${z} 非空`);
  }
});

test('barrel 导出面冻结：仅 configure（S-06 后 initSharedBackend 迁 server/boot）', () => {
  const mod = require(path.join(ROOT, 'libs/libcore/index.js'));
  assert.deepEqual(Object.keys(mod).sort(), ['configure']);
});

test('result-studio-* 模块已去 -studio 后缀并入 domain/result-*', () => {
  const leftovers = require('node:child_process').execSync(
    "ls server/domain/result-studio-*.js 2>/dev/null || true",
    { cwd: ROOT, encoding: 'utf8' }
  ).trim();
  assert.equal(leftovers, '', `仍有 result-studio-* 模块：${leftovers}`);
  for (const n of ['context', 'contracts', 'evidence-bundle', 'lifecycle', 'plugin-sdk',
    'private-path', 'qualification', 'repository', 'resource-summary', 'runtime-lease', 'schema', 'table-query']) {
    assert.ok(exists(`server/domain/result-${n}.js`), `domain/result-${n}.js 在场`);
  }
});

test('两个零引用死文件已删除', () => {
  assert.ok(!exists('server/domain/utility-host-contract.js'));
  assert.ok(!exists('server/compat/pack-semver.js'));
});

test('pack 与工具分类：packs/result 在场，result-studio 旧名退场', () => {
  assert.ok(exists('server/packs/result'), 'packs/result 在场');
  assert.ok(!exists('server/packs/result-studio'), 'packs/result-studio 不存在');
  // registry 拆分（LARGE-FILE-OPT W2B）：分类/契约校验原语在 tool-registry-builder.js，扫描面拼接不弱化。
  const registry = read('server/agent-tools/registry.js') + read('server/agent-tools/tool-registry-builder.js');
  assert.match(registry, /'result',\n/);
  assert.doesNotMatch(registry, /'result-studio',\n/);
  const defs = read('server/agent-tools/tool-defs.js');
  assert.match(defs, /'result': require\('\.\.\/packs\/result\/tool-defs'\)/);
});
