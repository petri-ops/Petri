/**
 * W8-09 — shared-backend barrel 收敛（RESULT-CORE-ORGANIZE）：原 39 导出中 37 个外部零消费，
 * 收敛为只导出 configure + initSharedBackend；agentWorkflow 不再经 module.exports 转手，
 * configure() 内部直接 require domain/agent-workflow（A-003 注入不变）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BARREL = path.join(ROOT, 'libs/libcore/index.js');

test('W8-09 barrel 仍导出 configure（消费者的唯一用途）', () => {
  const mod = require(BARREL);
  assert.equal(typeof mod.configure, 'function');
});

test('W8-09 agentWorkflow 由 configure 内部直引消费（A-003 注入不得删）', () => {
  const src = fs.readFileSync(BARREL, 'utf8');
  assert.match(src, /require\('\.\.\/\.\.\/host\/server\/domain\/agent-workflow'\)/);
  assert.match(src, /agentWorkflow\.configure\(\{ projectHarnessWorkflowJob/);
});

test('W8-09 导出面冻结（收敛后）：2 导出 configure + initSharedBackend', () => {
  const mod = require(BARREL);
  const keys = Object.keys(mod).sort();
  assert.deepEqual(keys, ['configure', 'initSharedBackend']);
});
