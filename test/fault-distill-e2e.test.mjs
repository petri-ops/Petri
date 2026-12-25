/**
 * test/fault-distill-e2e.test.mjs — 本地可复跑的 5 类真实高频故障端到端自检回归集。
 *
 * 覆盖链路：真实触发 → 可操作提示 → extractIncidentDetail 保留真实 errorCode →
 * recordIncident 落 SQLite incidents（不塌陷为 handler_error）→
 * learning-loop.distillIncidentsToLessons 落 SQLite lessons →
 * createImprovementCandidates 产 pending_approval 候选（零自动发布、隐私校验通过）。
 *
 * 5 类故障：
 *   1) stale_file_sha256   （真实 workspace_write 缺 expectedSha256 覆写被拒）
 *   2) missing_binary      （真实 workspace_exec 执行不存在命令 → commandNotFoundHint）
 *   3) transient_timeout   （真实 workspace_exec 超时 → timedOut / error=timeout）
 *   4) os_sandbox_boundary （attachOsSandboxHint 命中沙箱拒写/断网，跨平台确定性）
 *   5) agent_run_failed    （真实 loop-orchestrator runLoop 上游错误 → fatal incident）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-fault-e2e-'));
const dbPath = path.join(tmpDir, 'petri.db');
const dataDir = path.join(tmpDir, 'data');
const wsDir = path.join(tmpDir, 'workspace');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(wsDir, { recursive: true });
fs.writeFileSync(path.join(wsDir, 'existing.txt'), 'original content\n', 'utf8');
fs.writeFileSync(path.join(wsDir, 'package.json'), JSON.stringify({ name: 'fx', scripts: { test: 'node -e 0' } }), 'utf8');

const Database = require_(path.join(ROOT, 'server/node_modules/better-sqlite3'));
const boot = new Database(dbPath);
for (const file of fs.readdirSync(path.join(ROOT, 'src/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(ROOT, 'src/migrations', file), 'utf8'));
}
boot.close();

process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = dataDir;
process.on('exit', () => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore cleanup delay */ }
});

const sqlite = require_(path.join(ROOT, 'server/db.js')).getDatabase();
const { createWorkspaceTools } = require_(path.join(ROOT, 'server/agent-tools/workspace-tools.js'));
const { issueExecutionToken } = require_(path.join(ROOT, 'server/domain/execution-admission.js'));
const { attachOsSandboxHint } = require_(path.join(ROOT, 'server/helpers/agent/os-sandbox.js'));
const { extractIncidentDetail } = require_(path.join(ROOT, 'server/agent-tools/tool-execution.js'));
const { recordIncident } = require_(path.join(ROOT, 'server/helpers/observability/incident-log.js'));
const { runLoop } = require_(path.join(ROOT, 'server/loop-orchestrator.js'));
const loop = require_(path.join(ROOT, 'server/helpers/learning/learning-loop.js'));

const workspaceTools = createWorkspaceTools({
  dbProvider: () => ({
    getProject: () => ({ id: 'p_fault_e2e', user_id: 'u_e2e', status: 'active', workspace_path: wsDir }),
  }),
});

const ctxFor = (convId) => ({ projectId: 'p_fault_e2e', userId: 'u_e2e', accessMode: 'full', conversationId: convId });

function issuedExecOpts(testCtx) {
  const issued = issueExecutionToken({
    taskId: `proj:${testCtx.projectId}`,
    fingerprint: 'tool:workspace_exec',
    ctxSnapshot: { tool: 'workspace_exec', accessMode: testCtx.accessMode },
  });
  return { executionAdmission: { token: issued.token, enforcement: 'enforce' } };
}

function recordToolFailure(tool, rawResult, conversationId) {
  const reason = (rawResult && (rawResult.error || rawResult.code)) || 'handler_error';
  const detail = extractIncidentDetail({ status: 'error', tool, terminationReason: reason }, rawResult);
  recordIncident({
    source: 'tool_failure',
    errorCode: detail.errorCode,
    tool,
    phase: 'iteration:1',
    message: detail.message,
    context: { conversationId, taskId: `task_${conversationId}` },
  });
  return detail;
}

test('5 类真实故障端到端：触发 → 提示 → incident 真实错误码 → distill lessons → pending_approval 候选', async () => {
  // 1) stale_file_sha256（真实 workspace_write 传 overwrite:true 但缺 expectedSha256；3 次跨会话达 auto 置信阈值 ≥0.6）
  const shaRes1 = await workspaceTools.writeFile({ path: 'existing.txt', content: 'v2', overwrite: true }, ctxFor('c_sha_1'));
  const shaRes2 = await workspaceTools.writeFile({ path: 'existing.txt', content: 'v3', overwrite: true }, ctxFor('c_sha_2'));
  const shaRes3 = await workspaceTools.writeFile({ path: 'existing.txt', content: 'v4', overwrite: true }, ctxFor('c_sha_3'));
  assert.equal(shaRes1.ok, false);
  assert.equal(shaRes1.error, 'expected_sha256_required');
  const shaDetail1 = recordToolFailure('workspace_write', shaRes1, 'c_sha_1');
  recordToolFailure('workspace_write', shaRes2, 'c_sha_2');
  recordToolFailure('workspace_write', shaRes3, 'c_sha_3');
  assert.equal(shaDetail1.errorCode, 'expected_sha256_required');

  // 2) missing_binary（真实 workspace_exec 执行不存在命令；3 次跨会话达 auto 置信阈值 ≥0.6）
  const nfCtx1 = ctxFor('c_nf_1');
  const nfCtx2 = ctxFor('c_nf_2');
  const nfCtx3 = ctxFor('c_nf_3');
  const nfRes1 = await workspaceTools.executeCommand({ command: 'petri-missing-bin-e2e-xyz --check' }, nfCtx1, issuedExecOpts(nfCtx1));
  const nfRes2 = await workspaceTools.executeCommand({ command: 'petri-missing-bin-e2e-xyz --check' }, nfCtx2, issuedExecOpts(nfCtx2));
  const nfRes3 = await workspaceTools.executeCommand({ command: 'petri-missing-bin-e2e-xyz --check' }, nfCtx3, issuedExecOpts(nfCtx3));
  assert.equal(nfRes1.ok, false);
  assert.ok(nfRes1.commandNotFoundHint, '应挂 commandNotFoundHint');
  const nfDetail1 = recordToolFailure('workspace_exec', nfRes1, 'c_nf_1');
  recordToolFailure('workspace_exec', nfRes2, 'c_nf_2');
  recordToolFailure('workspace_exec', nfRes3, 'c_nf_3');
  assert.equal(nfDetail1.errorCode, 'command_not_found');

  // 3) transient_timeout（真实 workspace_exec 超时；3 次跨会话达 auto 置信阈值 ≥0.6）
  const toCtx1 = ctxFor('c_to_1');
  const toCtx2 = ctxFor('c_to_2');
  const toCtx3 = ctxFor('c_to_3');
  const toRes1 = await workspaceTools.executeCommand({ command: 'node -e "setTimeout(()=>{}, 5000)"', timeoutMs: 120 }, toCtx1, issuedExecOpts(toCtx1));
  const toRes2 = await workspaceTools.executeCommand({ command: 'node -e "setTimeout(()=>{}, 5000)"', timeoutMs: 120 }, toCtx2, issuedExecOpts(toCtx2));
  const toRes3 = await workspaceTools.executeCommand({ command: 'node -e "setTimeout(()=>{}, 5000)"', timeoutMs: 120 }, toCtx3, issuedExecOpts(toCtx3));
  assert.equal(toRes1.ok, false);
  assert.equal(toRes1.timedOut, true);
  const toDetail1 = recordToolFailure('workspace_exec', toRes1, 'c_to_1');
  recordToolFailure('workspace_exec', toRes2, 'c_to_2');
  recordToolFailure('workspace_exec', toRes3, 'c_to_3');
  assert.equal(toDetail1.errorCode, 'timeout');

  // 4) os_sandbox_boundary（跨平台确定性：attachOsSandboxHint 命中 Seatbelt/bwrap 拒绝特征）
  const sbRes1 = { ok: false, exitCode: 1, stderr: 'zsh:1: operation not permitted: /tmp/outside.txt' };
  const sbRes2 = { ok: false, exitCode: 1, stderr: 'zsh:1: operation not permitted: /tmp/outside.txt' };
  attachOsSandboxHint(sbRes1, { sandbox: 'seatbelt' });
  attachOsSandboxHint(sbRes2, { sandbox: 'seatbelt' });
  assert.match(sbRes1.osSandboxHint || '', /PETRI_OS_SANDBOX_ALLOW_NETWORK=1/);
  const sbDetail1 = recordToolFailure('workspace_exec', sbRes1, 'c_sb_1');
  recordToolFailure('workspace_exec', sbRes2, 'c_sb_2');
  assert.equal(sbDetail1.errorCode, 'os_sandbox_denied');

  // 5) agent_run_failed（真实 runLoop 上游错误分支 → task.failed + fatal incident）
  const emitted = [];
  const loopOut = await runLoop({
    messages: [{ role: 'user', content: 'run e2e fatal probe' }],
    toolCtx: { projectId: 'p_fault_e2e', conversationId: 'c_fatal_1', taskId: 'task_fatal_1' },
    shouldAbort: () => false,
    emitToolResult: () => {},
    emitAssistant: (evt) => emitted.push(evt),
    emitDone: () => {},
    callChatProvider: async () => ({ error: 'upstream_unavailable_503' }),
    config: {
      userId: 'u_e2e',
      _activeConv: { id: 'c_fatal_1' },
      providerName: 'mock',
      modelName: 'mock-model',
      context: { projectId: 'p_fault_e2e' },
      executionPolicy: { allowExecution: false },
      tools: [],
      contextWindow: 32000,
    },
    conversationState: {},
  });
  assert.equal(loopOut.providerFailureReason, 'upstream_unavailable_503');
  assert.ok(loopOut.fatalAgentError instanceof Error);
  assert.ok(emitted.some((e) => e && e.event === 'task.failed' && e.reasonCode === 'agent_run_failed'), '应发出 task.failed 终态');

  // 断言 SQLite incidents 未把任何工具失败压扁成 handler_error
  const errorCodes = sqlite.prepare('SELECT error_code, COUNT(*) AS c FROM incidents GROUP BY error_code').all();
  const codeMap = new Map(errorCodes.map((r) => [r.error_code, r.c]));
  assert.equal(codeMap.get('handler_error') || 0, 0, `不得塌陷为 handler_error: ${JSON.stringify(errorCodes)}`);
  assert.equal(codeMap.get('expected_sha256_required'), 3);
  assert.equal(codeMap.get('command_not_found'), 3);
  assert.equal(codeMap.get('timeout'), 3);
  assert.equal(codeMap.get('os_sandbox_denied'), 2);
  assert.equal(codeMap.get('agent_run_failed'), 1);

  // 蒸馏落库 + 二次幂等
  const d1 = loop.distillIncidentsToLessons({ sqlite });
  assert.equal(d1.ok, true);
  assert.equal(d1.incidents, 12);
  assert.equal(d1.stored, 5);
  assert.equal(d1.storeErrors, 0);

  const d2 = loop.distillIncidentsToLessons({ sqlite });
  assert.equal(d2.ok, true);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM lessons').get().n, 5, '重复蒸馏不得重复插行');

  // 候选生成与隐私承诺
  const created = loop.createImprovementCandidates({ dataDir, lessons: d1.lessons });
  assert.equal(created.all.length, 5);
  assert.ok(created.all.every((c) => c.status === 'pending_approval' && c.requiresHumanApproval === true && c.autoPublish === false));
  assert.equal(loop.verifyPrivacyPromise({ dataDir }).ok, true);

  // 逐家族核对 faultFamily / scope / status / action 与证据回指
  const byFamily = new Map(d1.lessons.map((l) => [l.faultFamily, l]));
  const storedFps = new Set(sqlite.prepare('SELECT DISTINCT fingerprint FROM incidents').all().map((r) => r.fingerprint));

  const sha = byFamily.get('stale_file_sha256');
  assert.ok(sha && sha.scope === 'auto' && sha.status === 'active');
  assert.match(sha.action, /expectedSha256/);
  assert.ok(storedFps.has(sha.sourceFingerprint));

  const nf = byFamily.get('missing_binary');
  assert.ok(nf && nf.scope === 'auto' && nf.status === 'active');
  assert.match(nf.action, /commandNotFoundHint/);
  assert.ok(storedFps.has(nf.sourceFingerprint));

  const to = byFamily.get('transient_timeout');
  assert.ok(to && to.scope === 'auto' && to.status === 'active');
  assert.match(to.action, /yield_ms/);
  assert.ok(storedFps.has(to.sourceFingerprint));

  const sb = byFamily.get('os_sandbox_boundary');
  assert.ok(sb && sb.scope === 'ack' && sb.status === 'needs_human');
  assert.match(sb.action, /PETRI_OS_SANDBOX_ALLOW_NETWORK=1/);
  assert.ok(storedFps.has(sb.sourceFingerprint));

  const fatal = byFamily.get('unknown_failure');
  assert.ok(fatal && fatal.scope === 'ack' && fatal.status === 'needs_human');
  assert.match(fatal.action, /checkpoint/);
  assert.ok(storedFps.has(fatal.sourceFingerprint));
});

test('file-tools 真实错误码 overwrite_required 与 content_conflict 均归入 stale_file_sha256', () => {
  const { distillLessons } = require_(path.join(ROOT, 'server/domain/lesson-distiller.js'));
  const rows = [
    { fingerprint: 'fp_ow', source: 'tool_failure', error_code: 'overwrite_required', normalized: 'overwrite_required', conversation_id: 'c1', created_at: '2026-12-25T00:00:00Z' },
    { fingerprint: 'fp_ow', source: 'tool_failure', error_code: 'overwrite_required', normalized: 'overwrite_required', conversation_id: 'c2', created_at: '2026-12-25T00:01:00Z' },
    { fingerprint: 'fp_cc', source: 'tool_failure', error_code: 'content_conflict', normalized: 'content_conflict', conversation_id: 'c1', created_at: '2026-12-25T00:00:00Z' },
    { fingerprint: 'fp_cc', source: 'tool_failure', error_code: 'content_conflict', normalized: 'content_conflict', conversation_id: 'c2', created_at: '2026-12-25T00:01:00Z' },
  ];
  const byFp = new Map(distillLessons(rows).map((l) => [l.sourceFingerprint, l]));
  assert.equal(byFp.get('fp_ow').faultFamily, 'stale_file_sha256');
  assert.equal(byFp.get('fp_cc').faultFamily, 'stale_file_sha256');
  assert.match(byFp.get('fp_ow').action, /expectedSha256/);
  assert.match(byFp.get('fp_cc').action, /expectedSha256/);
});

test('workspace_exec 非零退出保留分类与 stdout，ENOENT 归 missing_path，取消噪声不进 lesson，scheduleAutoDistill 节流生效', async () => {
  const { distillLessons } = require_(path.join(ROOT, 'server/domain/lesson-distiller.js'));
  const execMissing = recordToolFailure('workspace_exec', { ok: false, exitCode: 1, stderr: 'ls: foo: No such file or directory' }, 'c_mf');
  assert.equal(execMissing.errorCode, 'missing_file');
  const execPy = recordToolFailure('workspace_exec', { ok: false, exitCode: 1, stderr: 'Traceback (most recent call last): ModuleNotFoundError: No module named x' }, 'c_py');
  assert.equal(execPy.errorCode, 'script_error');
  const execStdout = recordToolFailure('workspace_exec', { ok: false, exitCode: 2, stderr: '', stdout: 'lint failed: 3 errors' }, 'c_out');
  assert.equal(execStdout.errorCode, 'command_exit_2');
  assert.match(execStdout.message, /lint failed/);

  const lessons = distillLessons([
    { fingerprint: 'fp_enoent', source: 'tool_failure', error_code: 'ENOENT', tool: 'workspace_read', normalized: 'ENOENT: no such file', conversation_id: 'c1', created_at: '2026-12-25T00:00:00Z' },
    { fingerprint: 'fp_enoent', source: 'tool_failure', error_code: 'ENOENT', tool: 'workspace_read', normalized: 'ENOENT: no such file', conversation_id: 'c2', created_at: '2026-12-25T00:01:00Z' },
    { fingerprint: 'fp_cancel', source: 'tool_failure', error_code: 'request_canceled', tool: 'workspace_search', normalized: 'request_canceled', conversation_id: 'c1', created_at: '2026-12-25T00:02:00Z' },
    { fingerprint: 'fp_exec_old', source: 'tool_failure', error_code: 'handler_error', tool: 'workspace_exec', normalized: 'handler_error: Traceback (most recent call last): boom', conversation_id: 'c1', created_at: '2026-12-25T00:03:00Z' },
  ]);
  const byFp = new Map(lessons.map((l) => [l.sourceFingerprint, l]));
  assert.equal(byFp.has('fp_cancel'), false, '取消噪声不得进 lesson');
  assert.equal(byFp.get('fp_enoent').faultFamily, 'missing_path');
  assert.match(byFp.get('fp_enoent').title, /workspace_read/);
  assert.equal(byFp.get('fp_exec_old').faultFamily, 'command_failed');

  assert.equal(loop.scheduleAutoDistill({ sqlite, dataDir, minIntervalMs: 60_000 }), true);
  assert.equal(loop.scheduleAutoDistill({ sqlite, dataDir, minIntervalMs: 60_000 }), false, '并发/节流窗口内应跳过');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(loop.scheduleAutoDistill({ sqlite, dataDir, minIntervalMs: 60_000 }), false, '节流窗口内不重复触发');
});
