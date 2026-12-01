/**
 * item97 / Wave_0A 门禁去噪与 DB 隔离契约（HK-01 红绿先行）。
 *
 * 六项 Done means 的机械守护：K1 DB 隔离、surface 只读、closeout 去阻塞、
 * lint-ledger 缓存隔离、closeout 口令、K3/K4 历史数值断言活源化。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const pkg = JSON.parse(read('package.json'));

test('HK-01-1: post-h9-k1 行为测试用迁移过的临时 DB，PETRI_DB_PATH 先于 registry 动态 import 设置', () => {
  const src = read('test/post-h9-k1-mainline.test.mjs');
  assert.match(src, /bootstrapIsolatedDb/, '必须有隔离 DB helper');
  assert.match(src, /src\/migrations/, '隔离 DB 必须跑迁移建表，不能用空库');
  const envAt = src.indexOf('process.env.PETRI_DB_PATH');
  const importAt = src.indexOf('core/petri-server/mcp/registry.js');
  assert.ok(envAt > 0 && importAt > envAt, 'PETRI_DB_PATH 必须在 import registry 之前设置');
});

test('HK-01-2: quality:surface 默认只读校验，两个脚本都识别 --check 且不写产物', () => {
  const script = pkg.scripts['quality:surface'];
  assert.match(script, /functional-surface-audit\.mjs --worktree --check/);
  assert.match(script, /block357-capability-map\.mjs --check/);
  const surface = read('scripts/functional-surface-audit.mjs');
  assert.match(surface, /CHECK/, 'surface 脚本必须识别 --check');
  assert.match(surface, /if \(!CHECK\)[\s\S]{0,200}writeFileSync\(OUT_JSON,/, '--check 下不得写 surface-matrix.json');
  const map = read('scripts/block357-capability-map.mjs');
  assert.match(map, /argv\.includes\('--check'\)/, 'capability-map 必须识别 --check');
  assert.match(map, /--check[\s\S]{0,160}未写盘/, '--check 下走只读校验分支');
});

test('HK-01-3: closeout 不再阻塞 quality:ear / quality:perf / 存量红的 quality:surface', () => {
  const closeout = pkg.scripts.closeout;
  for (const name of ['quality:ear', 'quality:perf', 'quality:surface']) {
    assert.doesNotMatch(closeout, new RegExp(`--gate ${name.replace(':', ':')}\\b`), `${name} 不得作为阻塞门`);
    assert.match(closeout, new RegExp(`--report ${name}\\b`), `${name} 应降级为报告级（红着走但被看见）`);
  }
});

test('HK-01-4: lint-ledger-verify 用独立 eslint 缓存，不与 quality:lint 共用', () => {
  const src = read('scripts/lint-ledger-verify.mjs');
  assert.match(src, /petri-eslint-ledger/, '必须用独立 cache-location');
  assert.doesNotMatch(pkg.scripts['quality:lint'], /petri-eslint-ledger/, 'quality:lint 保持原缓存路径');
});

test('HK-01-5: closeout-gates 收口口令 = G0 永久 maintained · G1 进行中', () => {
  const src = read('.agents/skills/petri-dev-infra/scripts/closeout-gates.mjs');
  assert.match(src, /G0 永久 maintained · G1 进行中/);
  assert.doesNotMatch(src, /G0 开发期常态 · 不外推 packaged\/Provider\/GA/);
});

test('HK-01-6: K3/K4 过时历史数值断言改为活源一致', () => {
  const k3 = read('test/post-h9-k3-experience.test.mjs');
  assert.doesNotMatch(k3, /debt, 29\)|counts\['live-missing'\], 15\)/);
  const k4 = read('test/post-h9-k4-architecture.test.mjs');
  assert.doesNotMatch(k4, /archDebt\.cycles, 12\)|knipKeys: 421|unmappedRemaining <= 90/);
});
