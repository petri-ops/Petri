/**
 * W8-09 — shared-backend barrel 收敛（RESULT-CORE-ORGANIZE）：原 39 导出中 37 个外部零消费，
 * 收敛为只导出 configure；agentWorkflow 不再经 module.exports 转手。
 * S-06（2026-12-19）：libs 纯共享层化——barrel 不再 require server/；initSharedBackend 迁
 * server/boot/init-shared-backend.js；projectHarnessWorkflowJob 注入改由 server/agent-runner.js 直调。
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

test('W8-09/S-06 barrel 不反向 require server；agent-workflow 注入由 server/agent-runner.js 直调', () => {
  const src = fs.readFileSync(BARREL, 'utf8');
  assert.ok(!/require\([^)]*server\//.test(src), 'barrel 不得 require server/');
  assert.ok(!/require\([^)]*agent-workflow/.test(src), 'barrel 不再 require agent-workflow');
  const runner = fs.readFileSync(path.join(ROOT, 'server/agent-runner.js'), 'utf8');
  assert.match(runner, /require\('\.\/domain\/agent-workflow'\)/);
  assert.match(runner, /agentWorkflow\.configure\(\{ projectHarnessWorkflowJob/);
});

test('W8-09 导出面冻结（收敛后）：仅 configure', () => {
  const mod = require(BARREL);
  const keys = Object.keys(mod).sort();
  assert.deepEqual(keys, ['configure']);
});
