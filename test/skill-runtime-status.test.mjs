/**
 * test/skill-runtime-status.test.mjs — SkillRuntime 9 状态 → 前端 4 状态映射契约。
 *
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-09：模块归位为 src/_skill-runtime-status.js
 * （导出 mapSkillRuntimeStatus，文件名随 src/main/ 同批 kebab-case）后补回单测——
 * 旧的同名下划线测试文件已在历史清理中出库，映射一度无测试守护。
 * 9 状态来源：host/packages/skill-sdk/src/runtime.js EXECUTION_STATES（只读对照，不改挂载包）。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = require(path.join(ROOT, 'src', '_skill-runtime-status.js'));

test('S-09 SkillRuntime 9 状态映射到前端 4 状态（pending / running / completed / failed）', () => {
  assert.equal(typeof mod.mapSkillRuntimeStatus, 'function');
  const NINE_STATES = ['created', 'validating_params', 'checking_dependencies', 'running', 'paused', 'recovering', 'complete', 'failed', 'cancelled'];
  assert.deepEqual(
    Object.fromEntries(NINE_STATES.map((s) => [s, mod.mapSkillRuntimeStatus(s)])),
    {
      created: 'pending',
      validating_params: 'pending',
      checking_dependencies: 'pending',
      running: 'running',
      paused: 'running',
      recovering: 'running',
      complete: 'completed',
      failed: 'failed',
      cancelled: 'failed', // UI 文案区分「已取消 / 失败」由下游按 cancelledFlag 渲染；status 仍受 4 态枚举硬约束
    },
  );
});

test('S-09 空值与未知状态保守归 failed（UI 不得误认为 running）', () => {
  for (const bad of [null, undefined, '', 0, {}, 'unknown-state']) {
    assert.equal(mod.mapSkillRuntimeStatus(bad), 'failed', String(bad));
  }
});
