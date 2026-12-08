/**
 * W8-09 — shared-backend barrel 失真：42 导出 22 无人引用，但 agentWorkflow 虽外部零引用，
 * 却被 configure() 内部消费（删除即静默断 A-003 注入）。本契约冻结现状 + 钉住内部消费。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BARREL = path.join(ROOT, 'core/shared-backend/index.js');

test('W8-09 barrel 仍导出 configure（两个消费者的唯一用途）', () => {
  const mod = require(BARREL);
  assert.equal(typeof mod.configure, 'function');
});

test('W8-09 agentWorkflow 虽外部零引用，configure 内部仍消费（不得删）', () => {
  const src = fs.readFileSync(BARREL, 'utf8');
  assert.match(src, /const \{ agentWorkflow \} = module\.exports/);
  assert.match(src, /agentWorkflow\.configure\(\{ projectHarnessWorkflowJob/);
});

test('W8-09 导出面冻结：当前 39 导出，新增需显式更新本契约', () => {
  const mod = require(BARREL);
  const keys = Object.keys(mod).sort();
  assert.equal(keys.length, 39, `导出面漂移：${keys.join(', ')}`);
  assert.ok(keys.includes('configure'));
  assert.ok(keys.includes('agentWorkflow'));
});
