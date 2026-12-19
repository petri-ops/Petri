/**
 * W8-07/08 — helpers 顶层冻结 + std isPlainObject 单源收编（UPG-P0-04 域化后契约）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W8-08 std isPlainObject 语义与既有实现逐字一致', () => {
  const { isPlainObject } = require(path.join(ROOT, 'host/packages/std/is-plain-object.js'));
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject(Object.create(null)), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject('x'), false);
  // HOST-REFACTOR-BF C：旧路径薄 shim 已退场（helper 文件不存在），直接消费 kernel 真源
  assert.equal(fs.existsSync(path.join(ROOT, 'server/helpers/agent/json-schema-subset.js')), false, '旧 thin shim 应已退场');
  const caller = read('host/packages/kernel/agent/json-schema-subset.js');
  assert.match(caller, /require\('\.\.\/\.\.\/std\/is-plain-object'\)/);
  assert.doesNotMatch(caller, /^function isPlainObject\(/m);
});

test('W8-08 helpers + shared-backend 不再保留 isPlainObject 本地实现（24 份收编）', () => {
  const defRe = /^(?:function isPlainObject\s*\(|const isPlainObject\s*=)/m;
  const bad = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) { walk(rel); continue; }
      if (e.name.endsWith('.js') && defRe.test(read(rel))) bad.push(rel);
    }
  };
  for (const root of ['server/helpers', 'server/domain', 'server/compat', 'server/governance', 'libs/libcore']) walk(root);
  assert.deepEqual(bad, [], `仍存在本地 isPlainObject 实现（应 require std 单源）:\n  ${bad.join('\n  ')}`);
});

test('W8-07 helpers 顶层文件冻结基线在场（UPG-P0-04 域化后 ≤60）', () => {
  const b = JSON.parse(read('test/helpers-placement-baseline.json'));
  assert.ok(b.total <= 60, 'UPG-P0-04 上限：顶层 ≤60 入口');
  // S-07（2026-12-19）：helpers/trajectory-events.js 迁 agent-tools（helpers 不反向 require agent-tools）→ 顶层 60→59（只减不增）。
  assert.equal(b.total, 59, 'helpers 顶层冻结基线 59（S-07 只减不增）');
  assert.equal(b.files.length, b.total);
  assert.match(read('scripts/helpers-placement-ratchet.mjs'), /新增顶层文件/);
});
