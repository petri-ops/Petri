/**
 * P2 裁决项 — PETRI_EXEC_ADMISSION 默认翻硬为 enforce（=0 可回退 observe），
 * 且拦截器无 taskId 时按会话/项目作用域签发一次性凭据。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const {
  resolveExecutionAdmissionMode,
  consumeExecutionAdmission,
  issueExecutionToken,
  _resetConsumedNonces,
} = require(path.join(ROOT, 'server/domain/execution-admission.js'));

test('PETRI_EXEC_ADMISSION 默认 enforce；=0 或 observe 可回退 observe', () => {
  assert.equal(resolveExecutionAdmissionMode({}), 'enforce');
  assert.equal(resolveExecutionAdmissionMode({ PETRI_EXEC_ADMISSION: '1' }), 'enforce');
  assert.equal(resolveExecutionAdmissionMode({ PETRI_EXEC_ADMISSION: 'enforce' }), 'enforce');
  assert.equal(resolveExecutionAdmissionMode({ PETRI_EXEC_ADMISSION: '0' }), 'observe');
  assert.equal(resolveExecutionAdmissionMode({ PETRI_EXEC_ADMISSION: 'observe' }), 'observe');
});

test('consumeExecutionAdmission 默认无凭据直接拒执行，有效凭据一次消耗、重放拒绝', () => {
  _resetConsumedNonces();
  const prev = process.env.PETRI_EXEC_ADMISSION;
  try {
    delete process.env.PETRI_EXEC_ADMISSION;
    const missing = consumeExecutionAdmission({});
    assert.equal(missing.ok, false);
    assert.equal(missing.mode, 'enforce');
    assert.equal(missing.reason, 'execution_admission_missing');

    const { token } = issueExecutionToken({
      taskId: 'conv:c1',
      fingerprint: 'tool:workspace_exec',
      ctxSnapshot: { tool: 'workspace_exec', accessMode: 'full' },
    });
    const opts = {
      executionAdmission: {
        token,
        expect: { taskId: 'conv:c1', fingerprint: 'tool:workspace_exec', ctxSnapshot: { tool: 'workspace_exec', accessMode: 'full' } },
      },
    };
    const first = consumeExecutionAdmission(opts);
    assert.equal(first.ok, true);
    assert.equal(first.reason, 'execution_admission_consumed');
    const replay = consumeExecutionAdmission(opts);
    assert.equal(replay.ok, false);
    assert.equal(replay.reason, 'execution_token_replayed');

    process.env.PETRI_EXEC_ADMISSION = '0';
    const rolledBack = consumeExecutionAdmission({});
    assert.equal(rolledBack.ok, true);
    assert.equal(rolledBack.mode, 'observe');
    assert.equal(rolledBack.verdict, false);
  } finally {
    if (prev === undefined) delete process.env.PETRI_EXEC_ADMISSION;
    else process.env.PETRI_EXEC_ADMISSION = prev;
  }
});
