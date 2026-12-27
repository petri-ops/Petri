/**
 * P2 裁决项 — PETRI_EXEC_ADMISSION 默认翻硬为 enforce（=0 可回退 observe），
 * 且拦截器无 taskId 时按会话/项目作用域签发一次性凭据。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 隔离后台进程 pid 持久化目录，避免测试污染仓根 background-processes.json。
const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-exec-adm-data-'));
process.env.PETRI_LOCAL_DATA_DIR = tmpDataDir;
process.on('exit', () => { try { fs.rmSync(tmpDataDir, { recursive: true, force: true }); } catch {} });

const {
  resolveExecutionAdmissionMode,
  consumeExecutionAdmission,
  issueExecutionToken,
  _resetConsumedNonces,
} = require(path.join(ROOT, 'server/domain/execution-admission.js'));
const { createProcessTools } = require(path.join(ROOT, 'server/agent-tools/workspace-tools/process-tools.js'));
const { createSshWorkspaceSurface } = require(path.join(ROOT, 'server/agent-tools/workspace-ssh-surface.js'));
const workspaceGateway = require(path.join(ROOT, 'server/helpers/tools/workspace-gateway.js'));

function makeTokenOpts(tool = 'workspace_exec_background') {
  const { token } = issueExecutionToken({
    taskId: 'conv:c1',
    fingerprint: `tool:${tool}`,
    ctxSnapshot: { tool, accessMode: 'full' },
  });
  return {
    executionAdmission: {
      token,
      expect: { taskId: 'conv:c1', fingerprint: `tool:${tool}`, ctxSnapshot: { tool, accessMode: 'full' } },
    },
  };
}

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

    const opts = makeTokenOpts('workspace_exec');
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

test('local execBackground 默认拒绝无凭据调用，有效凭据放行一次并拒绝重放', async (t) => {
  _resetConsumedNonces();
  const prev = process.env.PETRI_EXEC_ADMISSION;
  delete process.env.PETRI_EXEC_ADMISSION;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-bg-adm-'));
  t.after(() => {
    if (prev === undefined) delete process.env.PETRI_EXEC_ADMISSION;
    else process.env.PETRI_EXEC_ADMISSION = prev;
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  });
  const tools = createProcessTools({
    withWorkspace: async (_ctx, fn) => fn({ root }),
    platform: 'darwin',
    shellInvocation: (cmd) => ({ executable: process.execPath, args: ['-e', `void ${JSON.stringify(cmd)}`] }),
  });
  const ctx = { accessMode: 'full', projectId: 'p1', userId: 'u1', conversationId: 'c1' };
  const denied = await tools.execBackground({ command: 'echo hi' }, ctx, {});
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'execution_admission_denied');
  assert.equal(denied.executionAdmission?.reason, 'execution_admission_missing');

  const opts = makeTokenOpts('workspace_exec_background');
  const ok = await tools.execBackground({ command: 'echo hi' }, ctx, opts);
  assert.equal(ok.ok, true);
  assert.equal(ok.executionAdmission?.reason, 'execution_admission_consumed');
  const replay = await tools.execBackground({ command: 'echo hi' }, ctx, opts);
  assert.equal(replay.ok, false);
  assert.equal(replay.error, 'execution_admission_denied');
  assert.equal(replay.executionAdmission?.reason, 'execution_token_replayed');
  if (ok.processId) await tools.processStop({ processId: ok.processId }, ctx);
});

test('SSH executeCommand / execBackground / createResidentTask 强制准入且重试不二次消耗', async (t) => {
  _resetConsumedNonces();
  const prev = process.env.PETRI_EXEC_ADMISSION;
  delete process.env.PETRI_EXEC_ADMISSION;
  const origResolve = workspaceGateway.resolveWorkspaceBackend;
  let bgAttempts = 0;
  const backend = {
    kind: 'ssh',
    exec: async () => ({ code: 0, stdout: 'ok\n', stderr: '', timedOut: false, truncated: false }),
    execBackground: async () => {
      bgAttempts += 1;
      if (bgAttempts === 2) {
        const err = new Error('mux timeout');
        err.classified = { kind: 'timeout', retryable: true };
        throw err;
      }
      return { pid: 4242 };
    },
    mkdir: async () => {},
    write: async () => {},
  };
  workspaceGateway.resolveWorkspaceBackend = () => ({ backend, root: '/remote/proj' });
  t.after(() => {
    workspaceGateway.resolveWorkspaceBackend = origResolve;
    if (prev === undefined) delete process.env.PETRI_EXEC_ADMISSION;
    else process.env.PETRI_EXEC_ADMISSION = prev;
  });

  const surface = createSshWorkspaceSurface({
    getProject: () => ({ id: 'p_ssh', user_id: 'u1', workspace_kind: 'ssh', ssh_host: 'test-ssh', remote_path: '/remote/proj' }),
    authorizeProject: () => true,
    assertProjectG0Compatible: () => {},
    commandVerdict: () => ({ ok: true }),
    sensitiveSegments: [],
    dbProvider: () => ({}),
  });
  const ctx = { accessMode: 'full', projectId: 'p_ssh', userId: 'u1', conversationId: 'c1' };

  const execDenied = await surface.executeCommand({ command: 'ls' }, ctx, {});
  assert.equal(execDenied.ok, false);
  assert.equal(execDenied.code, 'execution_admission_denied');

  const execOpts = makeTokenOpts('workspace_exec');
  const execOk = await surface.executeCommand({ command: 'ls' }, ctx, execOpts);
  assert.equal(execOk.ok, true);
  assert.equal(execOk.executionAdmission?.reason, 'execution_admission_consumed');
  const execReplay = await surface.executeCommand({ command: 'ls' }, ctx, execOpts);
  assert.equal(execReplay.code, 'execution_admission_denied');

  const bgDenied = await surface.execBackground({ command: 'sleep 1' }, ctx, {});
  assert.equal(bgDenied.code, 'execution_admission_denied');
  const bgOk = await surface.execBackground({ command: 'sleep 1' }, ctx, makeTokenOpts('workspace_exec_background'));
  assert.equal(bgOk.ok, true);
  assert.equal(bgOk.executionAdmission?.reason, 'execution_admission_consumed');

  const resDenied = await surface.createResidentTask({ intent: 'train', command: 'echo 1' }, ctx, {});
  assert.equal(resDenied.code, 'execution_admission_denied');
  // 第 2 次 bgAttempts 模拟隧道超时触发传输重试，第 3 次成功且不得触发 token 重放拒绝
  const resOk = await surface.createResidentTask({ intent: 'train', command: 'echo 1' }, ctx, makeTokenOpts('resident_task_create'));
  assert.equal(resOk.ok, true);
  assert.equal(bgAttempts, 3);
});
