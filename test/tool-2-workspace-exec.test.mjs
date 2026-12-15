/**
 * TOOL-2 HK-01 — workspace_exec 执行类工具 + 后台进程生命周期（审批/幂等/超时/取消/安全/审计/协议 E2E）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Database = require_(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-tool2-'));
const dataDir = path.join(tmpRoot, 'data');
const workspaceDir = path.join(tmpRoot, 'workspace');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(workspaceDir, 'sub'), { recursive: true });
fs.mkdirSync(path.join(workspaceDir, '.git'), { recursive: true });
fs.writeFileSync(path.join(workspaceDir, 'notes.md'), '# notes\n');
const dbPath = path.join(tmpRoot, 'petri.db');
const boot = new Database(dbPath);
for (const file of fs.readdirSync(path.join(ROOT, 'src/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(ROOT, 'src/migrations', file), 'utf8'));
}
boot.close();
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = dataDir;
process.on('exit', () => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ } });

const dbMod = require_(path.join(ROOT, 'core/petri-server/db.js'));
const project = dbMod.createProject({ name: 'tool2-workspace-exec', description: '', modality: 'general', workspacePath: workspaceDir });
const catalog = require_(path.join(ROOT, 'core/shared-backend/kernel-protocol-tools.js'));
const toolDefs = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
const workspaceInternals = require_(path.join(ROOT, 'core/petri-server/agent-tools/workspace-tools/internals.js'));
const { createHostToolRegistry } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-tools.js'));
const { createProtocolApprovalService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/approval.js'));
const { decideHostToolPolicy } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-policy.js'));
const { createKernelProtocolService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/service.js'));
const { createObservability } = require_(path.join(ROOT, 'core/packages/std/observability.js'));
const hostRuntime = require_(path.join(ROOT, 'core/packages/host-runtime/index.js'));
const hostSdk = require_(path.join(ROOT, 'core/packages/host-sdk/index.js'));
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const HOST_CTX = { projectId: project.id, userId: 'local-user', conversationId: 'conv_tool2' };
const EXEC_NAMES = ['workspace_exec', 'workspace_exec_background', 'process_status', 'process_stop'];

const spawnedProcessIds = [];

after(async () => {
  for (const processId of spawnedProcessIds) {
    try {
      const record = workspaceInternals.backgroundProcesses.get(processId);
      if (record && record.pid) {
        try { process.kill(-record.pid, 'SIGKILL'); } catch { try { process.kill(record.pid, 'SIGKILL'); } catch { /* gone */ } }
      }
      workspaceInternals.backgroundProcesses.delete(processId);
    } catch { /* best effort */ }
  }
});

function execMeta(taskId, callId, idempotencyKey, extra = {}) {
  return {
    taskId,
    callId,
    idempotencyKey,
    permissions: { granted: ['read', 'write', 'exec'], required: 'exec' },
    timeoutMs: 8000,
    ...extra,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPending(approvalService, taskId) {
  for (let i = 0; i < 200; i += 1) {
    const items = approvalService.list({ status: 'pending', taskId });
    if (items.length > 0) return items[0];
    await sleep(15);
  }
  throw new Error(`pending approval timeout for ${taskId}`);
}

async function callWithApproval(registry, approvalService, tool, args, meta, hostCtx = HOST_CTX, { expected } = {}) {
  const pendingPromise = registry.get(tool)(args, meta, hostCtx);
  const pending = await waitForPending(approvalService, meta.taskId);
  if (expected) expected(pending);
  const decided = approvalService.decide({ requestId: pending.requestId, decision: 'approve', reason: 'tool2 unit approve', actor: 'local-user' });
  assert.equal(decided.ok, true);
  const result = await pendingPromise;
  return { result, pending };
}

async function waitFor(check, timeoutMs = 5000, intervalMs = 25) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await sleep(intervalMs);
  }
}

function createSqliteDriver() {
  return {
    open(databasePath, options = {}) {
      const raw = new Database(databasePath, { readonly: options.readOnly === true });
      if (options.busyTimeoutMs) raw.pragma(`busy_timeout = ${Math.floor(options.busyTimeoutMs)}`);
      return {
        exec(sql) { raw.exec(sql); },
        prepare(sql) {
          const stmt = raw.prepare(sql);
          return {
            run: (...params) => stmt.run(...params),
            get: (...params) => stmt.get(...params),
            all: (...params) => stmt.all(...params),
          };
        },
        transaction(fn) { return raw.transaction(fn)(); },
        backup(destinationPath) { return raw.backup(destinationPath); },
        pragma(statement) { return raw.pragma(statement); },
        close() { raw.close(); },
      };
    },
  };
}

function startLoopbackServer({ token, stateFile }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock', KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '10000' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('tool-2 loopback server startup timeout'));
    }, 15000);
    if (typeof timer.unref === 'function') timer.unref();
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        let message = null;
        try { message = JSON.parse(line); } catch { message = null; }
        if (message && message.event === 'listening' && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ child, port: message.port });
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`tool-2 loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
    });
  });
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) { resolve(); return; }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve();
    }, 3000);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
  });
}

function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return Boolean(error && error.code === 'EPERM'); }
}

test('TOOL-2 目录与策略：四个执行类工具统一 R3/destructive/显式审批，schema 对齐 tool-defs，任务权限不可绕过', () => {
  const names = [...catalog.PROTOCOL_TOOL_NAMES].sort();
  assert.deepEqual(names, ['echo', 'process_status', 'process_stop', 'workspace_exec', 'workspace_exec_background', 'workspace_find', 'workspace_list', 'workspace_read', 'workspace_replace', 'workspace_search', 'workspace_write']);
  const descriptors = catalog.listProtocolToolDescriptors();
  assert.equal(descriptors.length, 11);
  const defsByName = new Map(toolDefs.TOOL_DEFS.map((item) => [item.function.name, item.function]));
  for (const name of EXEC_NAMES) {
    const entry = catalog.getProtocolToolCatalogEntry(name);
    assert.ok(entry, `catalog missing ${name}`);
    assert.equal(entry.capability, 'exec');
    assert.equal(entry.readOnly, false);
    assert.equal(entry.destructive, true);
    assert.equal(entry.needsApproval, true);
    assert.equal(entry.riskTier, 'R3');
    assert.equal(entry.sideEffect, 'execution');
    assert.ok(['keyed', 'pure'].includes(entry.idempotency));
    const descriptor = descriptors.find((item) => item.name === name);
    assert.equal(descriptor.contract.capability, 'exec');
    assert.equal(descriptor.metadata.riskTier, 'R3');
    assert.equal(descriptor.metadata.destructive, true);
    assert.equal(descriptor.metadata.needsApproval, true);
    assert.equal(descriptor.metadata.sideEffect, 'execution');
    const def = defsByName.get(name);
    assert.ok(def, `petri-server def missing ${name}`);
    assert.equal(entry.description, def.description, `${name} description drift`);
    assert.deepEqual(entry.schema, def.parameters, `${name} schema drift`);

    const approved = decideHostToolPolicy({ entry, meta: { permissions: { granted: ['exec'], required: 'exec' } }, env: {}, approvalTtlMs: 2345 });
    assert.equal(approved.decision, 'approval', `${name} 必须显式审批`);
    assert.equal(approved.reason, 'risk_tier_r3_requires_approval');
    assert.equal(approved.approval.guardKey, `tool:${name}`);
    assert.equal(approved.approval.scope, 'once');
    assert.equal(approved.approval.editable, false);
    assert.equal(approved.approval.ttlMs, 2345);
    assert.equal(approved.risk.riskTier, 'R3');
    assert.equal(approved.risk.destructive, true);

    const wildcard = decideHostToolPolicy({ entry, meta: { permissions: { granted: ['*'] } }, env: {} });
    assert.equal(wildcard.decision, 'approval', `${name} 任务权限 * 不能绕过审批`);
    const missing = decideHostToolPolicy({ entry, meta: { permissions: { granted: ['read', 'write'], required: 'exec' } }, env: {} });
    assert.equal(missing.decision, 'deny');
    assert.equal(missing.code, 'tool_permission_denied');
    const denyPolicy = decideHostToolPolicy({ entry, meta: { permissions: { granted: ['*'] } }, env: { PETRI_KERNEL_PROTOCOL_TOOL_POLICY: 'deny' } });
    assert.equal(denyPolicy.decision, 'deny');
    assert.equal(denyPolicy.reason, 'mutating_tools_disabled');
  }
  assert.equal(catalog.getProtocolToolCatalogEntry('resident_task_create'), null, '驻留任务仍不在目录');
});

test('TOOL-2 前台 exec：审批/幂等/环境白名单/cwd 限定/输出脱敏/非零退出/超时进程树/取消/安全早拒', { timeout: 60000 }, async () => {
  const logFile = path.join(tmpRoot, 'obs', 'exec.jsonl');
  const metricsFile = path.join(tmpRoot, 'obs', 'exec-metrics.json');
  const observability = createObservability({ service: 'tool-2-test', secrets: ['tool2-secret-token'], logFile, metricsFile });
  const approvalSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' }, observability });
  const registry = createHostToolRegistry({ approvalService: approvalSvc, env: {}, observability });
  for (const name of EXEC_NAMES) assert.equal(typeof registry.get(name), 'function');

  const meta = execMeta('t_tool2_fg', 'call_fg_1', 'idem-fg-1');
  const { result: ran, pending } = await callWithApproval(registry, approvalSvc, 'workspace_exec', { command: 'pwd', cwd: 'sub', timeoutMs: 3000 }, meta, HOST_CTX, {
    expected: (p) => {
      assert.equal(p.toolName, 'workspace_exec');
      assert.equal(p.capability, 'exec');
      assert.equal(p.riskTier, 'R3');
      assert.equal(p.sideEffect, 'execution');
      assert.equal(p.guardKey, 'tool:workspace_exec');
      assert.equal(p.context.callId, 'call_fg_1');
    },
  });
  assert.equal(ran.ok, true);
  assert.equal(ran.data.cwd, 'sub');
  assert.equal(ran.data.exitCode, 0);
  assert.equal(ran.data.signal, null);
  assert.equal(ran.data.timedOut, false);
  assert.equal(typeof ran.data.durationMs, 'number');
  assert.equal(ran.data.stdout.trim(), fs.realpathSync(path.join(workspaceDir, 'sub')));
  assert.equal(ran.data.approval.requestId, pending.requestId);
  assert.equal(ran.data.approval.riskTier, 'R3');
  assert.equal(ran.data.approval.capability, 'exec');
  assert.ok(approvalSvc.get(pending.requestId).consumedAt > 0);
  const replay = await registry.get('workspace_exec')({ command: 'pwd', cwd: 'sub', timeoutMs: 3000 }, meta, HOST_CTX);
  assert.deepEqual(replay, ran, '同 idempotencyKey 命中缓存不重复审批/执行');
  assert.equal(approvalSvc.list({ status: 'pending', taskId: 't_tool2_fg' }).length, 0);

  const logs = readJsonl(logFile).filter((item) => item.taskId === 't_tool2_fg');
  assert.ok(logs.some((item) => item.event === 'approval_requested' && item.approvalId === pending.requestId && item.toolCallId === 'call_fg_1'));
  assert.ok(logs.some((item) => item.event === 'approval_resolved' && item.approvalId === pending.requestId && item.status === 'approved'));
  assert.ok(logs.some((item) => item.event === 'tool_finished' && item.toolCallId === 'call_fg_1' && item.ok === true));
  const metrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));
  assert.ok(metrics.counts.tools.ok >= 1);
  assert.ok(metrics.counts.approvals.approved >= 1);

  // 环境变量白名单：只保留运行必需变量，自定义变量/PETRI_* 不继承。
  const prevSecret = process.env.PETRI_TOOL2_SECRET;
  const prevCustom = process.env.TOOL2_EXTRA_FLAG;
  process.env.PETRI_TOOL2_SECRET = 'env-secret-value';
  process.env.TOOL2_EXTRA_FLAG = 'custom-keep';
  try {
    const { result: envResult } = await callWithApproval(registry, approvalSvc, 'workspace_exec', {
      command: 'printf "%s|%s|%s" "${PETRI_TOOL2_SECRET:-none}" "${TOOL2_EXTRA_FLAG:-none}" "${PATH:+has-path}"',
      timeoutMs: 3000,
    }, execMeta('t_tool2_env', 'call_env_1', 'idem-env-1'));
    assert.equal(envResult.ok, true);
    assert.equal(envResult.data.stdout, 'none|none|has-path');
  } finally {
    if (prevSecret === undefined) delete process.env.PETRI_TOOL2_SECRET; else process.env.PETRI_TOOL2_SECRET = prevSecret;
    if (prevCustom === undefined) delete process.env.TOOL2_EXTRA_FLAG; else process.env.TOOL2_EXTRA_FLAG = prevCustom;
  }

  // 命令参数/结果脱敏（审批预览 + 结果输出）。
  const secretCommand = "printf 'TOKEN=supersecret123 Bearer abc.def'";
  let previewText = '';
  const { result: redacted } = await callWithApproval(registry, approvalSvc, 'workspace_exec', {
    command: secretCommand, timeoutMs: 3000,
  }, execMeta('t_tool2_redact', 'call_red_1', 'idem-red-1'), HOST_CTX, {
    expected: (p) => { previewText = p.argsPreview; },
  });
  assert.equal(redacted.ok, true);
  assert.equal(previewText.includes('supersecret123'), false, '审批预览不得含原始 secret 值');
  assert.equal(previewText.includes('abc.def'), false, '审批预览不得含原始 Bearer 值');
  assert.ok(previewText.includes('[REDACTED]'));
  assert.equal(redacted.data.stdout.includes('supersecret123'), false, '结果 stdout 必须脱敏');
  assert.equal(redacted.data.stdout.includes('abc.def'), false, '结果 stdout 不得含 Bearer 凭据');
  assert.ok(redacted.data.stdout.includes('[REDACTED]'));

  // 非零退出：结构化 error + 退出码保留。
  const { result: failed } = await callWithApproval(registry, approvalSvc, 'workspace_exec', {
    command: 'exit 7', timeoutMs: 3000,
  }, execMeta('t_tool2_exit', 'call_exit_1', 'idem-exit-1'));
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'command_failed');
  assert.equal(failed.data.exitCode, 7);

  // 前置安全拒绝（不进入审批）：cwd 逃逸/敏感目录、命令敏感段与 ../ 逃逸。
  for (const [args, code, taskId] of [
    [{ command: 'pwd', cwd: '../outside' }, 'path_escape', 't_tool2_escape_cwd'],
    [{ command: 'pwd', cwd: '.git' }, 'sensitive_path', 't_tool2_sensitive_cwd'],
    [{ command: 'cat .env' }, 'sensitive_path', 't_tool2_sensitive_cmd'],
    [{ command: 'cat ../outside/secret.txt' }, 'path_escape', 't_tool2_escape_cmd'],
    [{ command: '   ' }, 'invalid_arguments', 't_tool2_invalid_cmd'],
  ]) {
    const res = await registry.get('workspace_exec')(args, execMeta(taskId, `call_${taskId}`, `idem_${taskId}`), HOST_CTX);
    assert.equal(res.ok, false, `${taskId} 应拒绝`);
    assert.equal(res.error, code, `${taskId} 错误码`);
    assert.equal(approvalSvc.list({ status: 'pending', taskId }).length, 0, `${taskId} 不得进入审批`);
  }

  // 超时 + 进程树终止：后台子进程必须随超时一并被终止。
  const treeMarker = path.join(workspaceDir, 'tree-child.pid');
  const { result: timedOut } = await callWithApproval(registry, approvalSvc, 'workspace_exec', {
    command: 'sleep 30 & echo $! > tree-child.pid; wait', timeoutMs: 450,
  }, execMeta('t_tool2_timeout', 'call_timeout_1', 'idem-timeout-1'));
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error, 'tool_timeout');
  assert.equal(timedOut.data.timedOut, true);
  assert.ok(await waitFor(() => fs.existsSync(treeMarker), 1500), 'child pid 文件应已写入');
  const treePid = Number(fs.readFileSync(treeMarker, 'utf8').trim());
  assert.ok(Number.isInteger(treePid) && treePid > 0);
  assert.ok(await waitFor(() => !isAlive(treePid), 2500), '超时必须终止整个进程树（无孤儿）');

  // 取消：审批通过后 abort 信号终止命令并返回 tool_cancelled。
  const cancelMarker = path.join(workspaceDir, 'cancel-child.pid');
  const controller = new AbortController();
  const cancelPromise = registry.get('workspace_exec')({
    command: 'sleep 30 & echo $! > cancel-child.pid; wait', timeoutMs: 5000,
  }, execMeta('t_tool2_cancel', 'call_cancel_1', 'idem-cancel-1', { signal: controller.signal }), HOST_CTX);
  const pendingCancel = await waitForPending(approvalSvc, 't_tool2_cancel');
  assert.equal(approvalSvc.decide({ requestId: pendingCancel.requestId, decision: 'approve', reason: 'then cancel' }).ok, true);
  assert.ok(await waitFor(() => fs.existsSync(cancelMarker), 1500), '取消前 child pid 文件应已写入');
  const cancelPid = Number(fs.readFileSync(cancelMarker, 'utf8').trim());
  controller.abort();
  const cancelled = await cancelPromise;
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error, 'tool_cancelled');
  assert.ok(await waitFor(() => !isAlive(cancelPid), 2500), '取消必须终止整个进程树');
  assert.equal(fs.readFileSync(logFile, 'utf8').includes('tool2-secret-token'), false, '日志不得泄漏 token');
});

test('TOOL-2 审批矩阵：拒绝/审批超时/审批取消/策略拒绝/审批通道不可用（均不执行命令）', { timeout: 30000 }, async () => {
  const approvalSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const registry = createHostToolRegistry({ approvalService: approvalSvc, env: {} });

  const denyMarker = path.join(workspaceDir, 'deny-marker.txt');
  const denyPromise = registry.get('workspace_exec')({ command: 'touch deny-marker.txt' }, execMeta('t_tool2_deny', 'call_deny_1', 'idem-deny-1'), HOST_CTX);
  const pendingDeny = await waitForPending(approvalSvc, 't_tool2_deny');
  assert.equal(approvalSvc.decide({ requestId: pendingDeny.requestId, decision: 'deny', reason: 'unit deny' }).ok, true);
  const denied = await denyPromise;
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'approval_denied');
  assert.equal(fs.existsSync(denyMarker), false);
  assert.equal(approvalSvc.get(pendingDeny.requestId).status, 'denied');

  const timeoutMarker = path.join(workspaceDir, 'approval-timeout-marker.txt');
  const timeoutSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '120' } });
  const timeoutRegistry = createHostToolRegistry({ approvalService: timeoutSvc, env: {} });
  const timedOut = await timeoutRegistry.get('workspace_exec')({ command: 'touch approval-timeout-marker.txt' }, execMeta('t_tool2_appr_timeout', 'call_at_1', 'idem-at-1'), HOST_CTX);
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error, 'approval_timeout');
  assert.equal(fs.existsSync(timeoutMarker), false);
  assert.equal(timeoutSvc.list({ status: 'all', taskId: 't_tool2_appr_timeout' })[0].status, 'expired');

  const cancelMarker = path.join(workspaceDir, 'approval-cancel-marker.txt');
  const controller = new AbortController();
  const cancelPromise = registry.get('workspace_exec')({ command: 'touch approval-cancel-marker.txt' }, execMeta('t_tool2_appr_cancel', 'call_ac_1', 'idem-ac-1', { signal: controller.signal }), HOST_CTX);
  await waitForPending(approvalSvc, 't_tool2_appr_cancel');
  controller.abort();
  const cancelled = await cancelPromise;
  assert.equal(cancelled.ok, false);
  assert.ok(['approval_cancelled', 'tool_cancelled'].includes(cancelled.error));
  await sleep(80);
  assert.equal(fs.existsSync(cancelMarker), false);

  const expiredSvc = createProtocolApprovalService({ env: {} });
  expiredSvc.decide({ requestId: 'apr_missing', decision: 'approve' });
  const deniedPolicyRegistry = createHostToolRegistry({ approvalService: approvalSvc, env: { PETRI_KERNEL_PROTOCOL_TOOL_POLICY: 'deny' } });
  const policyDenied = await deniedPolicyRegistry.get('workspace_exec')({ command: 'touch policy-marker.txt' }, execMeta('t_tool2_policy', 'call_pol_1', 'idem-pol-1'), HOST_CTX);
  assert.equal(policyDenied.ok, false);
  assert.equal(policyDenied.error, 'policy_denied');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'policy-marker.txt')), false);

  const noApprovalRegistry = createHostToolRegistry({ env: {} });
  const unavailable = await noApprovalRegistry.get('workspace_exec')({ command: 'touch unavailable-marker.txt' }, execMeta('t_tool2_unavail', 'call_un_1', 'idem-un-1'), HOST_CTX);
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.error, 'approval_unavailable');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'unavailable-marker.txt')), false);
});

test('TOOL-2 后台生命周期：后台启动/查询/停止 + orphaned 回收 + host-runtime.toolJobs 记录', { timeout: 60000 }, async () => {
  const runtimeDir = path.join(tmpRoot, 'host-runtime-jobs');
  const runtime = hostRuntime.createHostRuntime({ dataDir: runtimeDir, driver: createSqliteDriver() });
  await runtime.migrate();
  const approvalSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const registry = createHostToolRegistry({ approvalService: approvalSvc, env: {}, toolJobs: runtime.toolJobs });
  try {
    const bgTask = 't_tool2_bg';
    const bgMeta = execMeta(bgTask, 'call_bg_1', 'idem-bg-1');
    const { result: started, pending: bgPending } = await callWithApproval(registry, approvalSvc, 'workspace_exec_background', {
      command: 'printf bg-hello; sleep 30',
    }, bgMeta, HOST_CTX, {
      expected: (p) => {
        assert.equal(p.toolName, 'workspace_exec_background');
        assert.equal(p.capability, 'exec');
        assert.equal(p.riskTier, 'R3');
        assert.equal(p.sideEffect, 'execution');
      },
    });
    assert.equal(started.ok, true);
    assert.match(started.data.processId, /^bg-/);
    assert.equal(typeof started.data.pid, 'number');
    assert.equal(started.data.status, 'running');
    assert.match(started.data.logPath, /^\.petri-agent-tmp\/.+\.log$/);
    assert.equal(started.data.approval.requestId, bgPending.requestId);
    assert.equal(started.data.approval.riskTier, 'R3');
    spawnedProcessIds.push(started.data.processId);

    const jobsAfterStart = await runtime.toolJobs.listByTask(bgTask);
    const jobRow = jobsAfterStart.find((job) => job.callId === 'call_bg_1');
    assert.ok(jobRow, '后台启动应写入 host-runtime.toolJobs');
    assert.equal(jobRow.tool, 'workspace_exec_background');
    assert.equal(jobRow.status, 'running');
    assert.equal(jobRow.pid, started.data.pid);
    assert.equal(jobRow.metadata.processId, started.data.processId);
    assert.equal(jobRow.metadata.logPath, started.data.logPath);

    const bgReplay = await registry.get('workspace_exec_background')({ command: 'printf bg-hello; sleep 30' }, bgMeta, HOST_CTX);
    assert.deepEqual(bgReplay, started, '背景启动幂等重放不重复拉起进程');
    assert.equal((await runtime.toolJobs.listByTask(bgTask)).length, 1);

    await sleep(200);
    const { result: statusResult, pending: statusPending } = await callWithApproval(registry, approvalSvc, 'process_status', {
      processId: started.data.processId,
    }, execMeta(bgTask, 'call_status_1', 'idem-status-1'), HOST_CTX, {
      expected: (p) => {
        assert.equal(p.toolName, 'process_status');
        assert.equal(p.riskTier, 'R3');
        assert.equal(p.capability, 'exec');
      },
    });
    assert.equal(statusResult.ok, true);
    assert.equal(statusResult.data.process.processId, started.data.processId);
    assert.equal(statusResult.data.process.status, 'running');
    assert.match(statusResult.data.process.logTail, /bg-hello/);
    assert.equal(statusResult.data.approval.requestId, statusPending.requestId);

    const { result: stopResult } = await callWithApproval(registry, approvalSvc, 'process_stop', {
      processId: started.data.processId,
    }, execMeta(bgTask, 'call_stop_1', 'idem-stop-1'), HOST_CTX, {
      expected: (p) => {
        assert.equal(p.toolName, 'process_stop');
        assert.equal(p.riskTier, 'R3');
      },
    });
    assert.equal(stopResult.ok, true);
    assert.match(stopResult.data.status, /^(stopping|stopped)$/);

    let finalStatus = null;
    for (let i = 0; i < 12; i += 1) {
      await sleep(100);
      if (!isAlive(started.data.pid)) break;
    }
    assert.equal(isAlive(started.data.pid), false, 'process_stop 必须终止后台进程树');
    const { result: afterStop } = await callWithApproval(registry, approvalSvc, 'process_status', {
      processId: started.data.processId,
    }, execMeta(bgTask, 'call_status_2', 'idem-status-2'));
    finalStatus = afterStop.data.process.status;
    assert.ok(['stopped', 'exited', 'cancelled'].includes(finalStatus), `后台进程状态应收敛，实际 ${finalStatus}`);
    assert.equal(afterStop.data.process.signal, 'SIGTERM');

    const jobsAfterStop = await runtime.toolJobs.listByTask(bgTask);
    const updatedJob = jobsAfterStop.find((job) => job.callId === 'call_bg_1');
    assert.equal(updatedJob.status, 'cancelled', 'process_status 应把后台 job 收敛为 cancelled');
    assert.ok(updatedJob.finishedAt, '终结 job 应有 finishedAt');

    // 重复停止：已结束/孤儿状态返回 alreadyStopped。
    const { result: repeatStop } = await callWithApproval(registry, approvalSvc, 'process_stop', {
      processId: started.data.processId,
    }, execMeta(bgTask, 'call_stop_2', 'idem-stop-2'));
    assert.equal(repeatStop.ok, true);
    assert.equal(repeatStop.data.alreadyStopped, true);

    // orphaned 回收：记录仍在但系统进程已消失 → 状态翻 orphaned，stop 视为已停止。
    const orphanId = `bg-orphan-${crypto.randomBytes(3).toString('hex')}`;
    workspaceInternals.backgroundProcesses.set(orphanId, {
      id: orphanId,
      sessionKey: 'conv:conv_tool2',
      projectId: project.id,
      userId: 'local-user',
      command: 'sleep 999',
      cwd: '.',
      shell: '/bin/sh',
      pid: 2147483640,
      child: null,
      detachedGroup: true,
      logPath: path.join(workspaceDir, '.petri-agent-tmp', `${orphanId}.log`),
      logRelativePath: `.petri-agent-tmp/${orphanId}.log`,
      startedAt: Date.now() - 1000,
      endedAt: null,
      status: 'running',
      exitCode: null,
      signal: null,
      stoppedByUser: false,
      spawnError: null,
    });
    try {
      const { result: orphanStatus } = await callWithApproval(registry, approvalSvc, 'process_status', {
        processId: orphanId,
      }, execMeta('t_tool2_orphan', 'call_orphan_status', 'idem-orphan-status'));
      assert.equal(orphanStatus.ok, true);
      assert.equal(orphanStatus.data.process.status, 'orphaned');
      const { result: orphanStop } = await callWithApproval(registry, approvalSvc, 'process_stop', {
        processId: orphanId,
      }, execMeta('t_tool2_orphan', 'call_orphan_stop', 'idem-orphan-stop'));
      assert.equal(orphanStop.ok, true);
      assert.equal(orphanStop.data.alreadyStopped, true);
      assert.equal(orphanStop.data.status, 'orphaned');
    } finally {
      workspaceInternals.backgroundProcesses.delete(orphanId);
    }

    const unknownStatus = await callWithApproval(registry, approvalSvc, 'process_status', {
      processId: 'bg-does-not-exist',
    }, execMeta('t_tool2_unknown', 'call_unknown_status', 'idem-unknown-status'));
    assert.equal(unknownStatus.result.ok, false);
    assert.equal(unknownStatus.result.error, 'not_found');
  } finally {
    await runtime.close();
  }
});

test('TOOL-2 第二宿主 job 接线：host-sdk 后台作业事件写入 host-runtime.toolJobs 并可查询/停止', { timeout: 30000 }, async () => {
  const dir = path.join(tmpRoot, 'sdk-tooljobs');
  const workspace = path.join(dir, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  const sdk = hostSdk.createHostSdk({
    host: { name: 'tool2-sdk-host' },
    protocol: { endpoint: { port: 1 }, token: 'tool2-sdk-token' },
    runtime: { dataDir: path.join(dir, 'data'), driver: createSqliteDriver() },
    policy: { defaultDecision: 'approval' },
    approval: { presenter: { async requestApproval() { return { approved: true, reason: 'tool2-sdk approve' }; } } },
    tools: { resolveWorkspace: () => ({ workspaceId: 'w', root: workspace }) },
    autoConnect: false,
  });
  try {
    await sdk.start();
    const bg = await sdk.toolDispatcher.dispatch({
      callId: 'call_sdk_bg', tool: 'workspace_exec_background', arguments: { command: 'sleep 30' },
    }, { taskId: 't_sdk_tooljobs' });
    assert.equal(bg.ok, true);
    assert.match(bg.data.jobId, /^job_/);
    assert.ok(await waitFor(async () => {
      const jobs = await sdk.runtime.toolJobs.listByTask('t_sdk_tooljobs');
      return jobs.some((job) => job.tool === 'workspace_exec_background' && job.status === 'running' && job.metadata.jobId === bg.data.jobId);
    }, 2500), 'host-sdk 应把后台 job 事件写入 runtime.toolJobs');

    const status = await sdk.toolDispatcher.dispatch({
      callId: 'call_sdk_status', tool: 'process_status', arguments: { jobId: bg.data.jobId },
    }, { taskId: 't_sdk_tooljobs' });
    assert.equal(status.ok, true);
    assert.equal(status.data.status, 'running');

    const stopped = await sdk.toolDispatcher.dispatch({
      callId: 'call_sdk_stop', tool: 'process_stop', arguments: { jobId: bg.data.jobId },
    }, { taskId: 't_sdk_tooljobs' });
    assert.equal(stopped.ok, true);
    assert.equal(stopped.data.status, 'cancelled');
    assert.ok(await waitFor(async () => {
      const jobs = await sdk.runtime.toolJobs.listByTask('t_sdk_tooljobs');
      return jobs.some((job) => job.tool === 'workspace_exec_background' && job.status === 'cancelled' && job.metadata.jobId === bg.data.jobId);
    }, 2500), 'process_stop 后 runtime.toolJobs 应翻 cancelled');
  } finally {
    await sdk.close();
  }
});

test('TOOL-2 协议 E2E：真实 loopback + Petri service workspace_exec 审批通道/事件/持久化/观测留痕', { timeout: 60000 }, async () => {
  const token = crypto.randomBytes(18).toString('hex');
  const logFile = path.join(tmpRoot, 'obs', 'proto-exec.jsonl');
  const metricsFile = path.join(tmpRoot, 'obs', 'proto-exec-metrics.json');
  let server = null;
  try {
    server = await startLoopbackServer({ token, stateFile: path.join(tmpRoot, 'proto-state.json') });
    const observability = createObservability({ service: 'tool-2-e2e', secrets: [token], logFile, metricsFile });
    const service = createKernelProtocolService({
      env: {
        PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
        KERNEL_PROTOCOL_HOST: '127.0.0.1',
        KERNEL_PROTOCOL_PORT: String(server.port),
        KERNEL_PROTOCOL_TOKEN: token,
        KERNEL_PROTOCOL_RECONNECT_MAX_ATTEMPTS: '2',
        KERNEL_PROTOCOL_RECONNECT_DELAY_MS: '20',
      },
      observability,
    });
    const taskId = 't_tool2_proto';
    const goal = JSON.stringify({ command: 'printf proto-exec', timeoutMs: 3000 });
    const runPromise = service.runTask({
      task: { id: taskId, goal, tools: ['workspace_exec'], permissions: ['read', 'write', 'exec'] },
      context: { projectId: project.id, conversationId: 'c_tool2_proto', maxSteps: 2 },
    });
    const pending = await waitForPending(service.approval, taskId);
    assert.equal(pending.toolName, 'workspace_exec');
    assert.equal(pending.capability, 'exec');
    assert.equal(pending.riskTier, 'R3');
    assert.equal(pending.sideEffect, 'execution');
    assert.equal(pending.guardKey, 'tool:workspace_exec');
    assert.ok(pending.context && pending.context.callId, '审批上下文应带 toolCallId');
    assert.equal(service.approval.decide({ requestId: pending.requestId, decision: 'approve', reason: 'tool2 protocol approve', actor: 'local-user' }).ok, true);
    const run = await runPromise;
    assert.equal(run.status, 'completed');
    assert.ok(run.hostToolCallbacks.includes('workspace_exec'));

    const toolCallEvent = run.events.find((event) => event.type === 'tool_call' && event.data && event.data.tool === 'workspace_exec');
    assert.ok(toolCallEvent, 'protocol 事件流应有 workspace_exec tool_call');
    assert.ok(toolCallEvent.data.callId);
    assert.match(toolCallEvent.data.idempotencyKey, /^[0-9a-f]{64}$/);
    assert.deepEqual(toolCallEvent.data.permissions, { granted: ['read', 'write', 'exec'], required: 'exec' });
    const toolResultEvent = run.events.find((event) => event.type === 'tool_result');
    assert.ok(toolResultEvent);
    assert.equal(toolResultEvent.data.ok, true);

    const dbAudit = new Database(dbPath);
    try {
      const row = dbAudit.prepare("SELECT value_json FROM approval_persistence WHERE task_id = ? AND kind = 'protocol_approval' AND state_key = ?").get(taskId, pending.requestId);
      assert.ok(row, 'protocol_approval 持久化行应存在');
      const stored = JSON.parse(row.value_json);
      assert.equal(stored.toolName, 'workspace_exec');
      assert.equal(stored.riskTier, 'R3');
      assert.equal(stored.status, 'approved');
      assert.ok(stored.consumedAt > 0);
    } finally {
      dbAudit.close();
    }

    const logs = readJsonl(logFile).filter((item) => item.taskId === taskId);
    const requestedLog = logs.find((item) => item.event === 'approval_requested');
    const resolvedLog = logs.find((item) => item.event === 'approval_resolved');
    assert.ok(requestedLog && requestedLog.approvalId === pending.requestId && requestedLog.toolCallId);
    assert.ok(resolvedLog && resolvedLog.status === 'approved' && resolvedLog.traceId === `trace_${taskId}`);
    assert.ok(logs.some((item) => item.event === 'tool_finished' && item.toolName === 'workspace_exec' && item.ok === true));
    const finishedLog = logs.find((item) => item.event === 'task_finished');
    assert.ok(finishedLog && finishedLog.status === 'completed');
    const metrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));
    assert.ok(metrics.counts.approvals.approved >= 1);
    assert.ok(metrics.counts.tools.ok >= 1);
    assert.ok(metrics.tasks.recent.some((item) => item.taskId === taskId && item.approvals.some((apr) => apr.approvalId === pending.requestId && apr.status === 'approved')));
    const allOutput = `${fs.readFileSync(logFile, 'utf8')}\n${fs.readFileSync(metricsFile, 'utf8')}`;
    assert.equal(allOutput.includes(token), false, '日志/指标不得泄漏 token');
  } finally {
    if (server) await stopChild(server.child);
  }
});
