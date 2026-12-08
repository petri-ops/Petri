/**
 * W8-07/08 — helpers 顶层冻结 + std isPlainObject 单源首批收编。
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
  const { isPlainObject } = require(path.join(ROOT, 'core/packages/std/is-plain-object.js'));
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject(Object.create(null)), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject('x'), false);
  const caller = read('core/petri-server/helpers/json-schema-subset.js');
  assert.match(caller, /require\('..\/..\/packages\/std\/is-plain-object'\)/);
  assert.doesNotMatch(caller, /^function isPlainObject\(/m);
});

test('W8-07 helpers 顶层文件冻结基线在场', () => {
  const b = JSON.parse(read('test/helpers-placement-baseline.json'));
  assert.ok(b.total >= 230);
  assert.equal(b.files.length, b.total);
  assert.match(read('scripts/helpers-placement-ratchet.mjs'), /新增顶层文件/);
});
