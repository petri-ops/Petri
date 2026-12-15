/**
 * TOOL-1 HK-01 — workspace_replace 协议目录开放 + 审批/幂等/超时/取消/安全/审计 + 协议 E2E。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Database = require_(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-tool1-'));
const dataDir = path.join(tmpRoot, 'data');
const workspaceDir = path.join(tmpRoot, 'workspace');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(workspaceDir, { recursive: true });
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
const project = dbMod.createProject({ name: 'tool1-workspace-replace', description: '', modality: 'general', workspacePath: workspaceDir });
const catalog = require_(path.join(ROOT, 'core/shared-backend/kernel-protocol-tools.js'));
const toolDefs = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
const { createHostToolRegistry } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-tools.js'));
const { createProtocolApprovalService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/approval.js'));
const { decideHostToolPolicy } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-policy.js'));
const { createKernelProtocolService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/service.js'));
const { createObservability } = require_(path.join(ROOT, 'core/packages/std/observability.js'));
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const HOST_CTX = { projectId: project.id, userId: 'local-user' };
const READ_META = { taskId: 't_read_base', callId: 'call_read_base', idempotencyKey: 'idem-read-base', permissions: { granted: ['read'], required: 'read' }, timeoutMs: 5000 };

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function writeMeta(taskId, callId, idempotencyKey, extra = {}) {
  return {
    taskId,
    callId,
    idempotencyKey,
    permissions: { granted: ['read', 'write'], required: 'write' },
    timeoutMs: 5000,
    ...extra,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPending(approvalService, taskId) {
  for (let i = 0; i < 160; i += 1) {
    const items = approvalService.list({ status: 'pending', taskId });
    if (items.length > 0) return items[0];
    await sleep(15);
  }
  throw new Error(`pending approval timeout for ${taskId}`);
}

function startLoopbackServer({ token, stateFile }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock', KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '5000' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('tool-1 loopback server startup timeout'));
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
      reject(new Error(`tool-1 loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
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

test('TOOL-1 目录与策略：workspace_replace 开放（write/R2/approval/keyed），与 Petri tool-defs 对齐，执行/后台工具仍关闭', () => {
  const names = [...catalog.PROTOCOL_TOOL_NAMES].sort();
  assert.deepEqual(names, ['echo', 'process_status', 'process_stop', 'workspace_exec', 'workspace_exec_background', 'workspace_find', 'workspace_list', 'workspace_read', 'workspace_replace', 'workspace_search', 'workspace_write']);
  const descriptors = catalog.listProtocolToolDescriptors();
  assert.equal(descriptors.length, 11);
  const entry = catalog.getProtocolToolCatalogEntry('workspace_replace');
  assert.ok(entry);
  assert.equal(entry.capability, 'write');
  assert.equal(entry.readOnly, false);
  assert.equal(entry.destructive, false);
  assert.equal(entry.needsApproval, true);
  assert.equal(entry.riskTier, 'R2');
  assert.equal(entry.sideEffect, 'workspace-write');
  assert.equal(entry.idempotency, 'keyed');
  const descriptor = descriptors.find((item) => item.name === 'workspace_replace');
  assert.equal(descriptor.contract.capability, 'write');
  assert.equal(descriptor.contract.idempotency, 'keyed');
  assert.equal(descriptor.metadata.riskTier, 'R2');
  assert.equal(descriptor.metadata.needsApproval, true);
  assert.equal(descriptor.metadata.sideEffect, 'workspace-write');
  const def = toolDefs.TOOL_DEFS.find((item) => item.function && item.function.name === 'workspace_replace');
  assert.ok(def);
  assert.equal(entry.description, def.function.description);
  assert.deepEqual(entry.schema, def.function.parameters);
  assert.deepEqual(entry.schema.required, ['path', 'oldText', 'newText']);
  assert.ok(entry.schema.properties.expectedSha256);
  assert.ok(entry.description.includes('expectedSha256'));
  for (const closed of ['resident_task_create']) {
    assert.equal(catalog.getProtocolToolCatalogEntry(closed), null, `${closed} 仍不在 TOOL-1 目录`);
  }
  const grantedWrite = { permissions: { granted: ['write'], required: 'write' } };
  const decision = decideHostToolPolicy({ entry, meta: grantedWrite, env: {}, approvalTtlMs: 1234 });
  assert.equal(decision.decision, 'approval');
  assert.equal(decision.approval.guardKey, 'tool:workspace_replace');
  assert.equal(decision.approval.scope, 'once');
  assert.equal(decision.approval.editable, false);
  assert.equal(decision.risk.riskTier, 'R2');
  const missing = decideHostToolPolicy({ entry, meta: { permissions: { granted: ['read'], required: 'write' } }, env: {} });
  assert.equal(missing.decision, 'deny');
  assert.equal(missing.code, 'tool_permission_denied');
});

test('TOOL-1 单工具：读后精确替换→审批→幂等重放→审计留痕（approval 结果/持久化/观测）', async () => {
  const logFile = path.join(tmpRoot, 'obs', 'replace.jsonl');
  const metricsFile = path.join(tmpRoot, 'obs', 'replace-metrics.json');
  const observability = createObservability({ service: 'tool-1-test', secrets: ['tool-secret-token'], logFile, metricsFile });
  const approvalSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' }, observability });
  const registry = createHostToolRegistry({ approvalService: approvalSvc, env: {}, observability });
  assert.equal(typeof registry.get('workspace_replace'), 'function');

  const fileName = 'replace-ok.txt';
  fs.writeFileSync(path.join(workspaceDir, fileName), 'alpha\nbeta\ngamma\n');
  const readResult = await registry.get('workspace_read')({ path: fileName }, READ_META, HOST_CTX);
  assert.equal(readResult.ok, true);
  const beforeSha = readResult.data.sha256;
  const meta = writeMeta('t_tool1_ok', 'call_replace_1', 'idem-replace-1');

  const pendingPromise = registry.get('workspace_replace')({
    path: fileName, oldText: 'beta', newText: 'BETA', expectedSha256: beforeSha,
  }, meta, HOST_CTX);
  const pending = await waitForPending(approvalSvc, 't_tool1_ok');
  assert.equal(pending.toolName, 'workspace_replace');
  assert.equal(pending.capability, 'write');
  assert.equal(pending.riskTier, 'R2');
  assert.equal(pending.sideEffect, 'workspace-write');
  assert.equal(pending.guardKey, 'tool:workspace_replace');
  assert.equal(pending.context.callId, 'call_replace_1');
  assert.match(pending.fingerprint, /^[0-9a-f]{32}$/);
  assert.equal(approvalSvc.decide({ requestId: pending.requestId, decision: 'approve', reason: 'tool1 approve', actor: 'local-user' }).ok, true);
  const replaced = await pendingPromise;
  assert.equal(replaced.ok, true);
  assert.equal(replaced.data.path, fileName);
  assert.equal(replaced.data.replacements, 1);
  assert.equal(replaced.data.previousSha256, beforeSha);
  assert.equal(fs.readFileSync(path.join(workspaceDir, fileName), 'utf8'), 'alpha\nBETA\ngamma\n');
  assert.equal(replaced.data.approval.requestId, pending.requestId);
  assert.equal(replaced.data.approval.status, 'approved');
  assert.equal(replaced.data.approval.capability, 'write');
  assert.equal(replaced.data.approval.riskTier, 'R2');
  assert.ok(approvalSvc.get(pending.requestId).consumedAt > 0);

  const replay = await registry.get('workspace_replace')({
    path: fileName, oldText: 'beta', newText: 'BETA', expectedSha256: beforeSha,
  }, meta, HOST_CTX);
  assert.deepEqual(replay, replaced, '同 taskId+callId+idempotencyKey 命中宿主缓存，不重复审批/执行');
  assert.equal(approvalSvc.list({ status: 'pending', taskId: 't_tool1_ok' }).length, 0);
  assert.equal(fs.readFileSync(path.join(workspaceDir, fileName), 'utf8'), 'alpha\nBETA\ngamma\n');

  const dbAudit = new Database(dbPath);
  try {
    const row = dbAudit.prepare("SELECT value_json FROM approval_persistence WHERE task_id = ? AND kind = 'protocol_approval' AND state_key = ?").get('t_tool1_ok', pending.requestId);
    assert.ok(row, 'protocol_approval 持久化行应存在');
    const value = JSON.parse(row.value_json);
    assert.equal(value.requestId, pending.requestId);
    assert.equal(value.toolName, 'workspace_replace');
    assert.equal(value.status, 'approved');
    assert.ok(value.consumedAt > 0);
  } finally {
    dbAudit.close();
  }

  const logs = readJsonl(logFile).filter((item) => item.taskId === 't_tool1_ok');
  assert.ok(logs.some((item) => item.event === 'approval_requested' && item.approvalId === pending.requestId && item.toolCallId === 'call_replace_1'));
  const resolvedLog = logs.find((item) => item.event === 'approval_resolved' && item.approvalId === pending.requestId);
  assert.ok(resolvedLog && resolvedLog.status === 'approved' && resolvedLog.traceId === 'trace_t_tool1_ok');
  assert.ok(logs.some((item) => item.event === 'tool_finished' && item.toolCallId === 'call_replace_1' && item.ok === true));
  const metrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));
  assert.ok(metrics.counts.approvals.approved >= 1);
  assert.ok(metrics.counts.tools.ok >= 1);
  assert.equal(fs.readFileSync(logFile, 'utf8').includes('tool-secret-token'), false);
});

test('TOOL-1 审批/安全全矩阵：缺失 expectedSha 早拒、拒绝/超时/取消、并发修改失败、旧文本非唯一、路径逃逸/敏感路径、dryRun', async () => {
  const approvalSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const registry = createHostToolRegistry({ approvalService: approvalSvc, env: {} });

  const missingFile = 'replace-missing-sha.txt';
  fs.writeFileSync(path.join(workspaceDir, missingFile), 'old\n');
  const missingSha = await registry.get('workspace_replace')({ path: missingFile, oldText: 'old', newText: 'new' }, writeMeta('t_tool1_missing_sha', 'call_ms_1', 'idem-ms-1'), HOST_CTX);
  assert.equal(missingSha.ok, false);
  assert.equal(missingSha.error, 'expected_sha256_required');
  assert.equal(approvalSvc.list({ status: 'pending', taskId: 't_tool1_missing_sha' }).length, 0, '缺 expectedSha 不得进入审批');
  assert.equal(fs.readFileSync(path.join(workspaceDir, missingFile), 'utf8'), 'old\n');

  const deniedFile = 'replace-denied.txt';
  fs.writeFileSync(path.join(workspaceDir, deniedFile), 'deny me\n');
  const deniedSha = sha256('deny me\n');
  const deniedPromise = registry.get('workspace_replace')({ path: deniedFile, oldText: 'deny', newText: 'accept', expectedSha256: deniedSha }, writeMeta('t_tool1_deny', 'call_dn_1', 'idem-dn-1'), HOST_CTX);
  const pendingDeny = await waitForPending(approvalSvc, 't_tool1_deny');
  assert.equal(approvalSvc.decide({ requestId: pendingDeny.requestId, decision: 'deny', reason: 'tool1 deny' }).ok, true);
  const denied = await deniedPromise;
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'approval_denied');
  assert.equal(fs.readFileSync(path.join(workspaceDir, deniedFile), 'utf8'), 'deny me\n');
  assert.equal(approvalSvc.get(pendingDeny.requestId).status, 'denied');

  const staleFile = 'replace-stale.txt';
  fs.writeFileSync(path.join(workspaceDir, staleFile), 'stale v1\n');
  const staleSha = sha256('stale v1\n');
  fs.writeFileSync(path.join(workspaceDir, staleFile), 'stale v2 external\n');
  const stalePromise = registry.get('workspace_replace')({ path: staleFile, oldText: 'stale', newText: 'fresh', expectedSha256: staleSha }, writeMeta('t_tool1_stale', 'call_st_1', 'idem-st-1'), HOST_CTX);
  const pendingStale = await waitForPending(approvalSvc, 't_tool1_stale');
  approvalSvc.decide({ requestId: pendingStale.requestId, decision: 'approve', reason: 'stale approve' });
  const stale = await stalePromise;
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'content_conflict');
  assert.equal(fs.readFileSync(path.join(workspaceDir, staleFile), 'utf8'), 'stale v2 external\n', '并发修改后不得覆盖');

  const dupFile = 'replace-dup.txt';
  fs.writeFileSync(path.join(workspaceDir, dupFile), 'dup dup\n');
  const dupSha = sha256('dup dup\n');
  const dupPromise = registry.get('workspace_replace')({ path: dupFile, oldText: 'dup', newText: 'x', expectedSha256: dupSha }, writeMeta('t_tool1_dup', 'call_dup_1', 'idem-dup-1'), HOST_CTX);
  const pendingDup = await waitForPending(approvalSvc, 't_tool1_dup');
  approvalSvc.decide({ requestId: pendingDup.requestId, decision: 'approve', reason: 'dup approve' });
  const dup = await dupPromise;
  assert.equal(dup.ok, false);
  assert.equal(dup.error, 'text_not_unique');
  assert.equal(fs.readFileSync(path.join(workspaceDir, dupFile), 'utf8'), 'dup dup\n');

  const dryFile = 'replace-dry.txt';
  fs.writeFileSync(path.join(workspaceDir, dryFile), 'dry-run\n');
  const drySha = sha256('dry-run\n');
  const dryPromise = registry.get('workspace_replace')({ path: dryFile, oldText: 'dry-run', newText: 'changed', expectedSha256: drySha, dryRun: true }, writeMeta('t_tool1_dry', 'call_dry_1', 'idem-dry-1'), HOST_CTX);
  const pendingDry = await waitForPending(approvalSvc, 't_tool1_dry');
  approvalSvc.decide({ requestId: pendingDry.requestId, decision: 'approve', reason: 'dry approve' });
  const dry = await dryPromise;
  assert.equal(dry.ok, true);
  assert.equal(dry.data.dryRun, true);
  assert.equal(fs.readFileSync(path.join(workspaceDir, dryFile), 'utf8'), 'dry-run\n', 'dryRun 不得落盘');
  assert.equal(dry.data.sha256, sha256('changed\n'));

  const outsidePath = path.join(tmpRoot, 'outside-replace.txt');
  const escapePromise = registry.get('workspace_replace')({ path: '../outside-replace.txt', oldText: 'a', newText: 'b', expectedSha256: '0'.repeat(64) }, writeMeta('t_tool1_escape', 'call_es_1', 'idem-es-1'), HOST_CTX);
  const pendingEscape = await waitForPending(approvalSvc, 't_tool1_escape');
  approvalSvc.decide({ requestId: pendingEscape.requestId, decision: 'approve', reason: 'escape approve' });
  const escape = await escapePromise;
  assert.equal(escape.ok, false);
  assert.equal(escape.error, 'path_escape');
  assert.equal(fs.existsSync(outsidePath), false);

  const sensitivePromise = registry.get('workspace_replace')({ path: '.env', oldText: 'a', newText: 'b', expectedSha256: '0'.repeat(64) }, writeMeta('t_tool1_sensitive', 'call_se_1', 'idem-se-1'), HOST_CTX);
  const pendingSensitive = await waitForPending(approvalSvc, 't_tool1_sensitive');
  approvalSvc.decide({ requestId: pendingSensitive.requestId, decision: 'approve', reason: 'sensitive approve' });
  const sensitive = await sensitivePromise;
  assert.equal(sensitive.ok, false);
  assert.equal(sensitive.error, 'sensitive_path');
  assert.equal(fs.existsSync(path.join(workspaceDir, '.env')), false);

  const timeoutSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '120' } });
  const timeoutRegistry = createHostToolRegistry({ approvalService: timeoutSvc, env: {} });
  const timeoutFile = 'replace-timeout.txt';
  fs.writeFileSync(path.join(workspaceDir, timeoutFile), 'timeout me\n');
  const timeoutResult = await timeoutRegistry.get('workspace_replace')({ path: timeoutFile, oldText: 'timeout', newText: 'late', expectedSha256: sha256('timeout me\n') }, writeMeta('t_tool1_timeout', 'call_to_1', 'idem-to-1'), HOST_CTX);
  assert.equal(timeoutResult.ok, false);
  assert.equal(timeoutResult.error, 'approval_timeout');
  assert.equal(fs.readFileSync(path.join(workspaceDir, timeoutFile), 'utf8'), 'timeout me\n');
  assert.equal(timeoutSvc.list({ status: 'all', taskId: 't_tool1_timeout' })[0].status, 'expired');

  const cancelSvc = createProtocolApprovalService({ env: { PETRI_KERNEL_PROTOCOL_APPROVAL_TIMEOUT_MS: '5000' } });
  const cancelRegistry = createHostToolRegistry({ approvalService: cancelSvc, env: {} });
  const cancelFile = 'replace-cancel.txt';
  fs.writeFileSync(path.join(workspaceDir, cancelFile), 'cancel me\n');
  const controller = new AbortController();
  const cancelPromise = cancelRegistry.get('workspace_replace')({ path: cancelFile, oldText: 'cancel', newText: 'cancelled', expectedSha256: sha256('cancel me\n') }, writeMeta('t_tool1_cancel', 'call_ca_1', 'idem-ca-1', { signal: controller.signal }), HOST_CTX);
  const pendingCancel = await waitForPending(cancelSvc, 't_tool1_cancel');
  controller.abort();
  const cancelResult = await cancelPromise;
  assert.equal(cancelResult.ok, false);
  assert.ok(['tool_cancelled', 'approval_cancelled'].includes(cancelResult.error));
  await sleep(80);
  assert.equal(cancelSvc.get(pendingCancel.requestId).status, 'cancelled');
  assert.equal(fs.readFileSync(path.join(workspaceDir, cancelFile), 'utf8'), 'cancel me\n');
});

test('TOOL-1 协议 E2E：真实 loopback + Petri service workspace_replace 审批通道/事件/持久化/观测留痕', { timeout: 60000 }, async () => {
  const token = crypto.randomBytes(18).toString('hex');
  const logFile = path.join(tmpRoot, 'obs', 'proto-replace.jsonl');
  const metricsFile = path.join(tmpRoot, 'obs', 'proto-replace-metrics.json');
  let server = null;
  try {
    server = await startLoopbackServer({ token, stateFile: path.join(tmpRoot, 'proto-state.json') });
    const observability = createObservability({ service: 'tool-1-e2e', secrets: [token], logFile, metricsFile });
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
    const filePath = 'proto-replace.txt';
    fs.writeFileSync(path.join(workspaceDir, filePath), 'one only\n');
    const expectedSha = sha256('one only\n');
    const taskId = 't_tool1_proto';
    const goal = JSON.stringify({ path: filePath, oldText: 'one', newText: 'two', expectedSha256: expectedSha });
    const runPromise = service.runTask({
      task: { id: taskId, goal, tools: ['workspace_replace'], permissions: ['read', 'write'] },
      context: { projectId: project.id, conversationId: 'c_tool1', maxSteps: 2 },
    });
    const pending = await waitForPending(service.approval, taskId);
    assert.equal(pending.toolName, 'workspace_replace');
    assert.equal(pending.capability, 'write');
    assert.equal(pending.riskTier, 'R2');
    assert.equal(pending.guardKey, 'tool:workspace_replace');
    assert.ok(pending.context && pending.context.callId, '审批上下文应带 toolCallId');
    const decided = service.approval.decide({ requestId: pending.requestId, decision: 'approve', reason: 'protocol e2e approve', actor: 'local-user' });
    assert.equal(decided.ok, true);
    const run = await runPromise;
    assert.equal(run.status, 'completed');
    assert.ok(run.hostToolCallbacks.includes('workspace_replace'));
    assert.equal(fs.readFileSync(path.join(workspaceDir, filePath), 'utf8'), 'two only\n');
    const toolCallEvent = run.events.find((event) => event.type === 'tool_call' && event.data && event.data.tool === 'workspace_replace');
    assert.ok(toolCallEvent, 'protocol 事件流应有 workspace_replace tool_call');
    assert.ok(toolCallEvent.data.callId);
    assert.match(toolCallEvent.data.idempotencyKey, /^[0-9a-f]{64}$/);
    assert.deepEqual(toolCallEvent.data.permissions, { granted: ['read', 'write'], required: 'write' });
    const toolResultEvent = run.events.find((event) => event.type === 'tool_result');
    assert.ok(toolResultEvent);
    assert.equal(toolResultEvent.data.ok, true);

    const dbAudit = new Database(dbPath);
    try {
      const row = dbAudit.prepare("SELECT value_json FROM approval_persistence WHERE task_id = ? AND kind = 'protocol_approval' AND state_key = ?").get(taskId, pending.requestId);
      assert.ok(row, 'protocol_approval 持久化行应存在（复用现有审批通道）');
      const stored = JSON.parse(row.value_json);
      assert.equal(stored.toolName, 'workspace_replace');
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
    assert.ok(logs.some((item) => item.event === 'tool_finished' && item.toolName === 'workspace_replace' && item.ok === true));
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
