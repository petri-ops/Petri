/**
 * PETRI-SERVER-KERNEL-TOOLS-EXTEND HK-01：云端工具目录与 petri-server 工具对齐、
 * 只读 workspace 宿主回调、权限/幂等/超时/取消/结构化错误。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const Database = require_(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-host-tools-'));
const dataDir = path.join(tempRoot, 'data');
const workspaceDir = path.join(tempRoot, 'workspace');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(workspaceDir, 'scripts'), { recursive: true });
fs.writeFileSync(path.join(workspaceDir, 'notes.md'), '# Project\nTP53 is important.\nEGFR follows.\n');
fs.writeFileSync(path.join(workspaceDir, 'scripts', 'analysis.R'), 'print("hello")\n');
const dbPath = path.join(tempRoot, 'petri.db');
const boot = new Database(dbPath);
for (const file of fs.readdirSync(path.join(ROOT, 'src/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(ROOT, 'src/migrations', file), 'utf8'));
}
boot.close();
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = dataDir;
process.on('exit', () => { try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch { /* ignore */ } });

const dbMod = require_(path.join(ROOT, 'core/petri-server/db.js'));
const project = dbMod.createProject({ name: 'host-tools-test', description: '', modality: 'general', workspacePath: workspaceDir });
const catalog = require_(path.join(ROOT, 'core/shared-backend/kernel-protocol-tools.js'));
const { createHostToolRegistry } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-tools.js'));
const { createKernelProtocolService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/service.js'));
const { createProtocolApprovalService, fingerprintFor } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/approval.js'));
const { decideHostToolPolicy } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-policy.js'));
const { registerKernelProtocolRoutes } = require_(path.join(ROOT, 'core/petri-server/routes/kernel-protocol.js'));
const express = require_(path.join(ROOT, 'core/petri-server/node_modules/express'));
const { executeToolCall } = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-execution.js'));
const toolDefs = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));

const HOST_CTX = { projectId: project.id, userId: 'local-user' };
const READ_META = { taskId: 't-host', callId: 'call_host_1', idempotencyKey: 'idem-host-1', permissions: { granted: ['read'], required: 'read' }, timeoutMs: 5000 };

test('tools-catalog：云端目录与 petri-server 工具 schema 对齐，capability/风险元数据单源，危险工具不在暴露清单', () => {
  assert.deepEqual([...catalog.PROTOCOL_TOOL_NAMES].sort(), ['echo', 'process_status', 'process_stop', 'workspace_exec', 'workspace_exec_background', 'workspace_find', 'workspace_list', 'workspace_read', 'workspace_replace', 'workspace_search', 'workspace_write']);
  const descriptors = catalog.listProtocolToolDescriptors();
  assert.equal(descriptors.length, 11);
  const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]));
  for (const name of ['echo', 'workspace_list', 'workspace_find', 'workspace_search', 'workspace_read']) {
    const descriptor = byName.get(name);
    assert.equal(descriptor.contract.capability, 'read');
    assert.equal(descriptor.contract.idempotency, 'pure');
    assert.equal(descriptor.metadata.readOnly, true);
    assert.equal(descriptor.metadata.needsApproval, false);
    assert.equal(descriptor.metadata.riskTier, 'R0');
    assert.equal(descriptor.metadata.sideEffect, 'none');
  }
  for (const writeName of ['workspace_write', 'workspace_replace']) {
    const write = byName.get(writeName);
    assert.ok(write, `catalog missing ${writeName}`);
    assert.equal(write.contract.capability, 'write');
    assert.equal(write.contract.idempotency, 'keyed');
    assert.equal(write.metadata.capability, 'write');
    assert.equal(write.metadata.readOnly, false);
    assert.equal(write.metadata.needsApproval, true);
    assert.equal(write.metadata.riskTier, 'R2');
    assert.equal(write.metadata.sideEffect, 'workspace-write');
  }
  for (const execName of ['workspace_exec', 'workspace_exec_background', 'process_status', 'process_stop']) {
    const exec = byName.get(execName);
    assert.ok(exec, `catalog missing ${execName}`);
    assert.equal(exec.contract.capability, 'exec');
    assert.equal(exec.metadata.capability, 'exec');
    assert.equal(exec.metadata.readOnly, false);
    assert.equal(exec.metadata.destructive, true);
    assert.equal(exec.metadata.needsApproval, true);
    assert.equal(exec.metadata.riskTier, 'R3');
    assert.equal(exec.metadata.sideEffect, 'execution');
  }
  const defsByName = new Map(toolDefs.TOOL_DEFS.map((item) => [item.function.name, item.function]));
  for (const name of ['workspace_list', 'workspace_find', 'workspace_search', 'workspace_read', 'workspace_write', 'workspace_replace', 'workspace_exec', 'workspace_exec_background', 'process_status', 'process_stop']) {
    const entry = catalog.getProtocolToolCatalogEntry(name);
    const def = defsByName.get(name);
    assert.ok(entry, `catalog missing ${name}`);
    assert.ok(def, `petri-server def missing ${name}`);
    assert.equal(entry.description, def.description, `${name} description drift`);
    assert.deepEqual(entry.schema, def.parameters, `${name} schema drift`);
  }
  for (const dangerous of ['resident_task_create']) {
    assert.equal(catalog.getProtocolToolCatalogEntry(dangerous), null, `${dangerous} 不应进入云端最小目录`);
    assert.equal(catalog.PROTOCOL_TOOL_NAMES.includes(dangerous), false);
  }
});

test('tools-host：真实 workspace_list/find/search/read 经宿主回调执行（只读）', async () => {
  const tools = createHostToolRegistry();
  assert.equal(typeof tools.get('echo'), 'function');
  assert.equal(typeof tools.get('workspace_list'), 'function');
  assert.equal(typeof tools.get('workspace_write'), 'function');
  assert.equal(typeof tools.get('workspace_replace'), 'function');
  assert.equal(typeof tools.get('workspace_exec'), 'function');
  assert.equal(typeof tools.get('workspace_exec_background'), 'function');
  assert.equal(typeof tools.get('process_status'), 'function');
  assert.equal(typeof tools.get('process_stop'), 'function');
  assert.equal(tools.get('resident_task_create'), undefined);

  const listed = await tools.get('workspace_list')({}, READ_META, HOST_CTX);
  assert.equal(listed.ok, true);
  assert.ok(listed.data.entries.some((entry) => entry.path === 'notes.md'));
  assert.ok(listed.data.entries.some((entry) => entry.path === 'scripts'));

  const found = await tools.get('workspace_find')({ pattern: '*.md' }, { ...READ_META, idempotencyKey: 'idem-find' }, HOST_CTX);
  assert.equal(found.ok, true);
  assert.deepEqual(found.data.matches.map((item) => item.path), ['notes.md']);

  const searched = await tools.get('workspace_search')({ query: 'TP53' }, { ...READ_META, idempotencyKey: 'idem-search' }, HOST_CTX);
  assert.equal(searched.ok, true);
  assert.equal(searched.data.matches[0].path, 'notes.md');
  assert.equal(searched.data.matches[0].line, 2);

  const read = await tools.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-read' }, HOST_CTX);
  assert.equal(read.ok, true);
  assert.match(read.data.content, /TP53 is important/);
  assert.match(read.data.sha256, /^[0-9a-f]{64}$/);
  assert.equal(read.data.path, 'notes.md');

  const echo = await tools.get('echo')({ text: 'hi' }, { ...READ_META, idempotencyKey: 'idem-echo' }, HOST_CTX);
  assert.deepEqual(echo, { ok: true, data: { echoed: 'hi' } });
});

test('tools-host：结构化错误（文件缺失/项目缺失/权限拒绝/异常）', async () => {
  const tools = createHostToolRegistry();
  const missing = await tools.get('workspace_read')({ path: 'missing.md' }, { ...READ_META, idempotencyKey: 'idem-missing' }, HOST_CTX);
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'file_not_found');
  assert.equal(String(missing.message).includes(workspaceDir), false, '结构化错误不泄漏绝对工作区路径');

  const noProject = await tools.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-noproj' }, {});
  assert.equal(noProject.ok, false);
  assert.equal(noProject.error, 'project_required');

  const denied = await tools.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-denied', permissions: { granted: ['write'], required: 'read' } }, HOST_CTX);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'tool_permission_denied');

  const unknownProject = await tools.get('workspace_list')({}, { ...READ_META, idempotencyKey: 'idem-badproj' }, { projectId: 'p_missing', userId: 'local-user' });
  assert.equal(unknownProject.ok, false);
  assert.ok(['project_not_found', 'project_required'].includes(unknownProject.error));
});

test('tools-host：幂等键缓存不重复执行、超时与取消结构化返回', async () => {
  let executions = 0;
  const countingRegistry = createHostToolRegistry({
    executeToolCall: async () => {
      executions += 1;
      return { status: 'success', data: { ok: true, path: 'notes.md', content: `call-${executions}`, sha256: 'a'.repeat(64) }, terminationReason: 'success' };
    },
  });
  const first = await countingRegistry.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-same' }, HOST_CTX);
  const second = await countingRegistry.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-same' }, HOST_CTX);
  const third = await countingRegistry.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-other' }, HOST_CTX);
  assert.equal(first.ok, true);
  assert.deepEqual(second, first);
  assert.equal(executions, 2, '相同 taskId:idempotencyKey 命中宿主缓存，不重复执行');
  assert.notEqual(third.data.content, first.data.content);

  const controlRegistry = createHostToolRegistry({
    extraTools: {
      hang: () => new Promise(() => {}),
      slowAbort: (args, meta) => new Promise((_, reject) => {
        meta.signal.addEventListener('abort', () => {
          const error = new Error('tool_cancel_requested');
          error.name = 'AbortError';
          reject(error);
        });
      }),
      boom: () => { throw new Error('boom'); },
    },
  });
  const timedOut = await controlRegistry.get('hang')({}, { ...READ_META, idempotencyKey: 'idem-timeout', timeoutMs: 40 }, HOST_CTX);
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error, 'tool_timeout');

  const controller = new AbortController();
  const cancelPromise = controlRegistry.get('slowAbort')({}, { ...READ_META, idempotencyKey: 'idem-cancel', timeoutMs: 5000, signal: controller.signal }, HOST_CTX);
  setTimeout(() => controller.abort(), 20);
  const cancelled = await cancelPromise;
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error, 'tool_cancelled');

  const preAborted = await controlRegistry.get('slowAbort')({}, { ...READ_META, idempotencyKey: 'idem-preabort', signal: AbortSignal.abort() }, HOST_CTX);
  assert.equal(preAborted.error, 'tool_cancelled');

  const thrown = await controlRegistry.get('boom')({}, { ...READ_META, idempotencyKey: 'idem-boom' }, HOST_CTX);
  assert.equal(thrown.ok, false);
  assert.equal(thrown.error, 'tool_failed');
  assert.match(thrown.message, /boom/);
});

test('tools-service：service.runTask 把 context.projectId 绑定到宿主回调并回传结构化错误', async () => {
  const env = {
    PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
    KERNEL_PROTOCOL_HOST: '127.0.0.1',
    KERNEL_PROTOCOL_PORT: '1',
    KERNEL_PROTOCOL_TOKEN: 'fake-token-host-tools-test',
  };
  let capturedContext = null;
  const fakeClient = {
    runTaskWithEvents: async (task, options) => {
      const meta = { taskId: task.id, callId: 'call_svc_1', idempotencyKey: 'idem-svc-1', permissions: { granted: ['read'], required: 'read' }, timeoutMs: 5000 };
      const ok = await options.tools.workspace_read({ path: 'notes.md' }, meta);
      const missing = await options.tools.workspace_read({ path: 'missing.md' }, { ...meta, idempotencyKey: 'idem-svc-2' });
      capturedContext = { events: task.id };
      return {
        taskId: task.id,
        status: 'completed',
        output: 'OK',
        error: null,
        events: [{ type: 'task_started' }, { type: 'tool_call' }, { type: 'tool_result' }, { type: 'task_completed' }],
        lastSeq: 4,
        reconnectAttempts: 0,
        toolResults: { ok, missing },
      };
    },
  };
  const service = createKernelProtocolService({ env, clientFactory: () => fakeClient, hostToolRegistry: createHostToolRegistry({ executeToolCall }) });
  const run = await service.runTask({
    task: { id: 't_svc_real', goal: 'read', tools: ['workspace_read'], permissions: ['read'] },
    context: { projectId: project.id, conversationId: 'c_svc' },
  });
  assert.equal(run.status, 'completed');
  assert.equal(run.hostToolCallbacks.includes('workspace_read'), true);
  assert.ok(capturedContext);
  assert.equal(run.toolResults.ok.ok, true);
  assert.match(run.toolResults.ok.data.content, /TP53/);
  assert.equal(run.toolResults.missing.ok, false);
  assert.equal(run.toolResults.missing.error, 'file_not_found');
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPending(approvalService, taskId) {
  for (let i = 0; i < 120; i += 1) {
    const items = approvalService.list({ status: 'pending', taskId });
    if (items.length > 0) return items[0];
    await sleep(15);
  }
  throw new Error(`pending approval timeout for ${taskId}`);
}

test('tools-policy：只读 allow / 写与执行请求 approval / capability 上限 / deny 开关 / R3 显式审批', () => {
  const readEntry = catalog.getProtocolToolCatalogEntry('workspace_read');
  const writeEntry = catalog.getProtocolToolCatalogEntry('workspace_write');
  const replaceEntry = catalog.getProtocolToolCatalogEntry('workspace_replace');
  const grantedRead = { permissions: { granted: ['read'], required: 'read' } };
  const grantedWrite = { permissions: { granted: ['write'], required: 'write' } };

  assert.equal(decideHostToolPolicy({ entry: readEntry, meta: grantedRead, env: {} }).decision, 'allow');
  for (const [entry, name] of [[writeEntry, 'workspace_write'], [replaceEntry, 'workspace_replace']]) {
    const decision = decideHostToolPolicy({ entry, meta: grantedWrite, env: {}, approvalTtlMs: 1234 });
    assert.equal(decision.decision, 'approval');
    assert.equal(decision.approval.scope, 'once');
    assert.equal(decision.approval.guardKey, `tool:${name}`);
    assert.equal(decision.approval.ttlMs, 1234);
    assert.equal(decision.risk.capability, 'write');
    assert.equal(decision.risk.riskTier, 'R2');
    assert.equal(decision.risk.sideEffect, 'workspace-write');
  }

  const missingCapability = decideHostToolPolicy({ entry: writeEntry, meta: { permissions: { granted: ['read'], required: 'write' } }, env: {} });
  assert.equal(missingCapability.decision, 'deny');
  assert.equal(missingCapability.code, 'tool_permission_denied');

  const globalDenied = decideHostToolPolicy({ entry: writeEntry, meta: grantedWrite, env: { PETRI_KERNEL_PROTOCOL_TOOL_POLICY: 'deny' } });
  assert.equal(globalDenied.decision, 'deny');
  assert.equal(globalDenied.reason, 'mutating_tools_disabled');

  const r3 = decideHostToolPolicy({ entry: { name: 'danger', capability: 'exec', readOnly: false, destructive: true, riskTier: 'R3', sideEffect: 'execution' }, meta: { permissions: { granted: ['*'] } }, env: {} });
  assert.equal(r3.decision, 'approval');
  assert.equal(r3.reason, 'risk_tier_r3_requires_approval');
  assert.equal(r3.approval.guardKey, 'tool:danger');
  assert.equal(r3.risk.riskTier, 'R3');
  const r3Denied = decideHostToolPolicy({ entry: { name: 'danger', capability: 'exec', readOnly: false, destructive: true, riskTier: 'R3', sideEffect: 'execution' }, meta: { permissions: { granted: ['*'] } }, env: { PETRI_KERNEL_PROTOCOL_TOOL_POLICY: 'deny' } });
  assert.equal(r3Denied.decision, 'deny');
});

test('tools-approval-service：指纹/去重/决定/重启恢复/超时/取消/防篡改/一次性消费', async () => {
  const svc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const args = { path: 'approval-service.txt', content: 'content-a' };
  const taskId = 't_apr_service';
  const created = svc.create({ taskId, toolName: 'workspace_write', args, guardKey: 'tool:workspace_write', capability: 'write', riskTier: 'R2', sideEffect: 'workspace-write', context: { projectId: project.id } });
  assert.equal(created.ok, true);
  assert.equal(created.created, true);
  const req = created.request;
  assert.match(req.fingerprint, /^[0-9a-f]{32}$/);
  assert.equal(req.fingerprint, fingerprintFor('workspace_write', args));
  assert.equal(req.status, 'pending');
  assert.equal(req.inputEditable, false);
  assert.equal(Object.prototype.hasOwnProperty.call(req, 'args'), false, '审批记录不保存结构化原始 args 字段（只有脱敏有界 argsPreview）');
  assert.equal(typeof req.argsPreview, 'string');
  assert.equal(req.extraRawArgs, undefined);
  const dup = svc.create({ taskId, toolName: 'workspace_write', args, guardKey: 'tool:workspace_write' });
  assert.equal(dup.created, false);
  assert.equal(dup.request.requestId, req.requestId, '同 taskId+fingerprint+guardKey pending 幂等复用');

  const listed = svc.list({ status: 'pending', taskId });
  assert.ok(listed.some((item) => item.requestId === req.requestId));
  const approved = svc.decide({ requestId: req.requestId, decision: 'approve', actor: 'local-user', reason: 'unit-approve' });
  assert.equal(approved.ok, true);
  assert.equal(approved.request.status, 'approved');
  assert.equal(svc.decide({ requestId: req.requestId, decision: 'deny' }).error, 'approval_already_decided');

  const svcRestart = createProtocolApprovalService({ env: {} });
  const reloaded = svcRestart.get(req.requestId);
  assert.equal(reloaded.status, 'approved');
  assert.equal(reloaded.decidedBy, 'local-user');
  assert.equal(reloaded.decisionReason, 'unit-approve');
  assert.equal(reloaded.consumedAt, null);

  const tampered = svcRestart.consumeApproved(req.requestId, { toolName: 'workspace_write', args: { ...args, content: 'tampered' } });
  assert.equal(tampered.approved, false);
  assert.equal(tampered.errorCode, 'approval_fingerprint_mismatch');
  assert.equal(svcRestart.get(req.requestId).consumedAt, null, '指纹不匹配不得消耗审批');
  const consumed = svcRestart.consumeApproved(req.requestId, { toolName: 'workspace_write', args });
  assert.equal(consumed.approved, true);
  assert.ok(svcRestart.get(req.requestId).consumedAt > 0);
  const reused = svcRestart.consumeApproved(req.requestId, { toolName: 'workspace_write', args });
  assert.equal(reused.approved, false);
  assert.equal(reused.errorCode, 'approval_already_used');

  const pendingTask = 't_apr_restart_pending';
  const pendingCreated = svcRestart.create({ taskId: pendingTask, toolName: 'workspace_write', args: { path: 'pending.txt', content: 'p' }, guardKey: 'tool:workspace_write' });
  const svcThird = createProtocolApprovalService({ env: {} });
  assert.equal(svcThird.get(pendingCreated.request.requestId).status, 'pending', 'pending 审批跨实例/重启恢复');
  assert.equal(svcThird.decide({ requestId: pendingCreated.request.requestId, decision: 'deny', reason: 'deny-after-restart' }).ok, true);
  const svcFourth = createProtocolApprovalService({ env: {} });
  assert.equal(svcFourth.get(pendingCreated.request.requestId).status, 'denied');
  assert.equal(svcFourth.get(pendingCreated.request.requestId).decisionReason, 'deny-after-restart');

  const timeoutSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '110' } });
  const timeoutRes = await timeoutSvc.requestAndWait({ taskId: 't_apr_timeout', toolName: 'workspace_write', args: { path: 't.txt', content: 't' }, guardKey: 'tool:workspace_write' });
  assert.equal(timeoutRes.approved, false);
  assert.equal(timeoutRes.status, 'expired');
  assert.equal(timeoutRes.errorCode, 'approval_timeout');
  assert.equal(timeoutSvc.get(timeoutRes.requestId).status, 'expired');

  const cancelSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const controller = new AbortController();
  const cancelWait = cancelSvc.requestAndWait({ taskId: 't_apr_cancel', toolName: 'workspace_write', args: { path: 'c.txt', content: 'c' }, guardKey: 'tool:workspace_write' }, { signal: controller.signal });
  setTimeout(() => controller.abort(), 30);
  const cancelRes = await cancelWait;
  assert.equal(cancelRes.approved, false);
  assert.equal(cancelRes.status, 'cancelled');
  assert.equal(cancelRes.errorCode, 'approval_cancelled');
  assert.equal(cancelSvc.get(cancelRes.requestId).status, 'cancelled');
});

test('tools-write-approval：workspace_write 审批通过/幂等/拒绝/超时/取消/策略关闭', async () => {
  const approvalSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const registry = createHostToolRegistry({ approvalService: approvalSvc, env: {} });
  const writeMeta = (taskId, callId, idempotencyKey, extra = {}) => ({ taskId, callId, idempotencyKey, permissions: { granted: ['read', 'write'], required: 'write' }, timeoutMs: 5000, ...extra });

  const approvedPromise = registry.get('workspace_write')({ path: 'approval-approved.txt', content: 'approved-content\n' }, writeMeta('t_host_write_approve', 'call_wa_1', 'idem-wa-1'), HOST_CTX);
  const pendingApprove = await waitForPending(approvalSvc, 't_host_write_approve');
  assert.equal(pendingApprove.toolName, 'workspace_write');
  assert.equal(pendingApprove.capability, 'write');
  assert.equal(pendingApprove.riskTier, 'R2');
  assert.match(pendingApprove.fingerprint, /^[0-9a-f]{32}$/);
  assert.equal(approvalSvc.decide({ requestId: pendingApprove.requestId, decision: 'approve', reason: 'unit approved' }).ok, true);
  const approvedResult = await approvedPromise;
  assert.equal(approvedResult.ok, true);
  assert.equal(approvedResult.data.path, 'approval-approved.txt');
  assert.equal(approvedResult.data.approval.requestId, pendingApprove.requestId);
  assert.equal(approvedResult.data.approval.status, 'approved');
  assert.equal(fs.readFileSync(path.join(workspaceDir, 'approval-approved.txt'), 'utf8'), 'approved-content\n');
  assert.ok(approvalSvc.get(pendingApprove.requestId).consumedAt > 0);

  const replay = await registry.get('workspace_write')({ path: 'approval-approved.txt', content: 'approved-content\n' }, writeMeta('t_host_write_approve', 'call_wa_1', 'idem-wa-1'), HOST_CTX);
  assert.deepEqual(replay, approvedResult, '同 idempotencyKey 命中宿主缓存，不重复审批/执行');
  assert.equal(approvalSvc.list({ status: 'pending', taskId: 't_host_write_approve' }).length, 0);

  const deniedPromise = registry.get('workspace_write')({ path: 'approval-denied.txt', content: 'denied\n' }, writeMeta('t_host_write_deny', 'call_wd_1', 'idem-wd-1'), HOST_CTX);
  const pendingDeny = await waitForPending(approvalSvc, 't_host_write_deny');
  assert.equal(approvalSvc.decide({ requestId: pendingDeny.requestId, decision: 'deny', reason: 'unit denied' }).ok, true);
  const deniedResult = await deniedPromise;
  assert.equal(deniedResult.ok, false);
  assert.equal(deniedResult.error, 'approval_denied');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'approval-denied.txt')), false);
  assert.equal(approvalSvc.get(pendingDeny.requestId).status, 'denied');

  const timeoutSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '120' } });
  const timeoutRegistry = createHostToolRegistry({ approvalService: timeoutSvc, env: {} });
  const timeoutResult = await timeoutRegistry.get('workspace_write')({ path: 'approval-timeout.txt', content: 'late\n' }, writeMeta('t_host_write_timeout', 'call_wt_1', 'idem-wt-1'), HOST_CTX);
  assert.equal(timeoutResult.ok, false);
  assert.equal(timeoutResult.error, 'approval_timeout');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'approval-timeout.txt')), false);
  assert.equal(timeoutSvc.list({ status: 'all', taskId: 't_host_write_timeout' })[0].status, 'expired');

  const cancelSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const cancelRegistry = createHostToolRegistry({ approvalService: cancelSvc, env: {} });
  const controller = new AbortController();
  const cancelPromise = cancelRegistry.get('workspace_write')({ path: 'approval-cancel.txt', content: 'cancel\n' }, writeMeta('t_host_write_cancel', 'call_wc_1', 'idem-wc-1', { signal: controller.signal }), HOST_CTX);
  const pendingCancel = await waitForPending(cancelSvc, 't_host_write_cancel');
  controller.abort();
  const cancelResult = await cancelPromise;
  assert.equal(cancelResult.ok, false);
  assert.ok(['tool_cancelled', 'approval_cancelled'].includes(cancelResult.error));
  await sleep(80);
  assert.equal(cancelSvc.get(pendingCancel.requestId).status, 'cancelled');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'approval-cancel.txt')), false);

  const policyDenyRegistry = createHostToolRegistry({ approvalService: approvalSvc, env: { PETRI_KERNEL_PROTOCOL_TOOL_POLICY: 'deny' } });
  const policyDeny = await policyDenyRegistry.get('workspace_write')({ path: 'approval-policy-denied.txt', content: 'no\n' }, writeMeta('t_host_write_policy', 'call_wp_1', 'idem-wp-1'), HOST_CTX);
  assert.equal(policyDeny.ok, false);
  assert.equal(policyDeny.error, 'policy_denied');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'approval-policy-denied.txt')), false);

  const noApprovalRegistry = createHostToolRegistry({ env: {} });
  const noApproval = await noApprovalRegistry.get('workspace_write')({ path: 'approval-unavailable.txt', content: 'no\n' }, writeMeta('t_host_write_unavail', 'call_wu_1', 'idem-wu-1'), HOST_CTX);
  assert.equal(noApproval.ok, false);
  assert.equal(noApproval.error, 'approval_unavailable');
  assert.equal(fs.existsSync(path.join(workspaceDir, 'approval-unavailable.txt')), false);
});

test('tools-approval-routes：本地审批通道 list/get/decide 与错误映射', async () => {
  const approvalSvc = createProtocolApprovalService({ env: {} });
  const env = {
    PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
    KERNEL_PROTOCOL_HOST: '127.0.0.1',
    KERNEL_PROTOCOL_PORT: '1',
    KERNEL_PROTOCOL_TOKEN: 'fake-token-approval-route-test',
  };
  const service = createKernelProtocolService({ env, clientFactory: () => ({}), approvalService: approvalSvc });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: 'local-user', role: 'admin' }; next(); });
  registerKernelProtocolRoutes(app, { service });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const taskId = 't_route_approval';
    const created = approvalSvc.create({ taskId, toolName: 'workspace_write', args: { path: 'route.txt', content: 'route\n' }, guardKey: 'tool:workspace_write', capability: 'write', riskTier: 'R2', sideEffect: 'workspace-write', context: { projectId: project.id } });
    const requestId = created.request.requestId;

    const listRes = await fetch(`${base}/api/kernel-protocol/approvals?status=pending&taskId=${taskId}`);
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.equal(list.ok, true);
    assert.ok(list.approvals.some((item) => item.requestId === requestId));
    assert.equal(JSON.stringify(list).includes('route\\n'), false, '列表不返回原始参数正文');

    const getRes = await fetch(`${base}/api/kernel-protocol/approvals/${requestId}`);
    assert.equal(getRes.status, 200);
    assert.equal((await getRes.json()).approval.requestId, requestId);

    const editRes = await fetch(`${base}/api/kernel-protocol/approvals/${requestId}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', updatedInput: { path: 'route2.txt', content: 'x' } }),
    });
    assert.equal(editRes.status, 400);
    assert.equal((await editRes.json()).error, 'approval_updated_input_not_allowed');

    const decideRes = await fetch(`${base}/api/kernel-protocol/approvals/${requestId}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', reason: 'route approve' }),
    });
    assert.equal(decideRes.status, 200);
    const decided = await decideRes.json();
    assert.equal(decided.ok, true);
    assert.equal(decided.approval.status, 'approved');

    const again = await fetch(`${base}/api/kernel-protocol/approvals/${requestId}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'deny' }),
    });
    assert.equal(again.status, 409);
    assert.equal((await again.json()).error, 'approval_already_decided');

    const missing = await fetch(`${base}/api/kernel-protocol/approvals/apr_missing`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, 'approval_not_found');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
