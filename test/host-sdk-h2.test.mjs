/**
 * HOST-SDK-H2 HK-01：@petri/host-policy + @petri/host-tools 公共 API、
 * 策略/审批/准入、manifest/registry/workspace 工具包/dispatcher、旧路径薄 shim 与边界门禁。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

const hostPolicy = require(path.join(ROOT, 'core/packages/host-policy/index.js'));
const hostTools = require(path.join(ROOT, 'core/packages/host-tools/index.js'));

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeApprovalStore() {
  const records = new Map();
  return {
    records,
    save(request) { records.set(request.requestId, structuredClone(request)); },
    get(requestId) {
      const item = records.get(requestId);
      return item ? structuredClone(item) : null;
    },
    listPending(taskId) {
      return [...records.values()]
        .filter((item) => item.status === 'pending' && (!taskId || item.taskId === taskId))
        .map((item) => structuredClone(item));
    },
    delete(requestId) { records.delete(requestId); },
  };
}

function manifestFor(name, overrides = {}) {
  const base = {
    manifestVersion: 1,
    name,
    description: `test tool ${name}`,
    inputSchema: { type: 'object' },
    source: { kind: 'host', id: 'h2-test' },
    permission: {
      capability: 'read',
      readOnly: true,
      destructive: false,
      needsApproval: false,
      concurrentSafe: true,
      riskTier: 'R0',
      sideEffect: 'none',
    },
    idempotency: { mode: 'pure', keyStrategy: 'none' },
    execution: { timeoutMs: 1000, cancellable: true, concurrentSafe: true },
    errorModel: 'tool-contract-v2',
    audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
  };
  return { ...base, ...overrides };
}

test('H2 包面与边界：0.x 元数据/导出/文档、冻结 schema 未改、边界门禁正负例与旧路径薄 shim', async () => {
  for (const [rel, name, description] of [
    ['core/packages/host-policy', '@petri/host-policy', '规则引擎/审批/准入'],
    ['core/packages/host-tools', '@petri/host-tools', 'manifest/registry/workspace pack/dispatcher'],
  ]) {
    const pkg = readJson(`${rel}/package.json`);
    assert.equal(pkg.name, name);
    assert.equal(pkg.version, '1.0.0');
    assert.equal(pkg.private, true);
    assert.equal(pkg.main, 'index.js');
    assert.equal(pkg.types, 'index.d.ts');
    assert.equal(pkg.exports['.'].default, './index.js');
    assert.ok(fs.readFileSync(path.join(ROOT, rel, 'README.md'), 'utf8').includes(description) || fs.readFileSync(path.join(ROOT, rel, 'README.md'), 'utf8').length > 80);
    assert.ok(fs.readFileSync(path.join(ROOT, rel, 'CHANGELOG.md'), 'utf8').includes('0.1.0-preview.0'));
  }
  assert.equal(typeof hostPolicy.createPolicyEngine, 'function');
  assert.equal(typeof hostPolicy.applyTrustCeiling, 'function');
  assert.equal(typeof hostPolicy.createApprovalService, 'function');
  assert.equal(typeof hostPolicy.createExecutionAdmissionService, 'function');
  assert.equal(hostPolicy.HOST_POLICY_API_VERSION, 1);
  assert.deepEqual([...hostPolicy.POLICY_DECISIONS], ['allow', 'approval', 'deny']);
  assert.deepEqual([...hostPolicy.APPROVAL_STATUSES], ['pending', 'approved', 'denied', 'expired', 'cancelled']);
  assert.deepEqual([...hostPolicy.TRUST_LEVELS], ['inherit', 'trusted', 'untrusted']);
  assert.deepEqual([...hostPolicy.ACCESS_MODES], ['read', 'plan', 'workspace-write', 'full']);
  assert.equal(typeof hostTools.defineTool, 'function');
  assert.equal(typeof hostTools.validateToolManifest, 'function');
  assert.equal(typeof hostTools.structuredToolError, 'function');
  assert.equal(typeof hostTools.normalizeToolResult, 'function');
  assert.equal(typeof hostTools.describeExternalToolContract, 'function');
  assert.equal(typeof hostTools.createToolRegistry, 'function');
  assert.equal(typeof hostTools.toKernelToolRegistry, 'function');
  assert.equal(typeof hostTools.createWorkspaceToolPack, 'function');
  assert.equal(typeof hostTools.createProtocolToolDispatcher, 'function');
  assert.equal(hostTools.HOST_TOOLS_API_VERSION, 1);
  assert.equal(hostTools.HOST_TOOL_MANIFEST_VERSION, 1);
  assert.equal(hostTools.TOOL_CONTRACT_VERSION, '2.0');
  assert.deepEqual([...hostTools.TOOL_ERROR_CODES], ['invalid_arguments', 'unknown_tool', 'permission_denied', 'approval_required', 'tool_cancelled', 'tool_failed', 'timeout', 'external_error']);

  const freeze = readJson('core/packages/kernel/sdk/protocol.v1.freeze.json');
  const schemaSha = sha256Hex(fs.readFileSync(path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json')));
  assert.equal(schemaSha, freeze.schemaSha256, 'protocol v1 schema 冻结 sha 不得变化');
  assert.equal(schemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');

  const policyShim = read('core/petri-server/kernel-protocol/host-policy.js');
  assert.ok(policyShim.includes('packages/host-policy'), 'Petri host-policy 旧路径为 thin shim');
  assert.equal(read('core/petri-server/kernel-protocol/approval.js').includes('packages/host-policy/lib/'), false, 'Petri 宿主适配不得依赖 host-policy 内部实现');
  const toolsShim = read('core/petri-server/kernel-protocol/host-tools.js');
  assert.ok(toolsShim.includes('packages/host-tools'), 'Petri host-tools 旧路径为 thin shim');
  assert.equal(/function\s+wrapHandler/.test(toolsShim), false, '旧 host-tools 不再保留旧 wrapHandler 实现');
  const packagesSources = [
    'core/packages/host-policy/index.js',
    'core/packages/host-policy/lib/policy.js',
    'core/packages/host-policy/lib/approval.js',
    'core/packages/host-policy/lib/admission.js',
    'core/packages/host-tools/index.js',
    'core/packages/host-tools/lib/dispatcher.js',
    'core/packages/host-tools/lib/workspace-pack.js',
  ].map(read).join('\n');
  assert.equal(/require\(['"][^'"]*(?:petri-server|shared-backend|express|better-sqlite3)[^'"]*['"]\)/.test(packagesSources), false, '新包不得依赖 Petri 服务端/DB/Express');
  assert.equal(/process\.env/.test(packagesSources), false, '新包除受控 node-adapters 外不读 process.env');

  const boundary = await import(pathToFileURL(path.join(ROOT, 'scripts/host-sdk-boundary-check.mjs')).href);
  const current = boundary.scanHostSdkBoundary();
  assert.equal(current.ok, true, JSON.stringify(current.violations));
  assert.deepEqual(current.violations, []);
  assert.ok(current.filesScanned >= 19, `expected >=19 host sdk files, got ${current.filesScanned}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-h2-boundary-'));
  try {
    const badDir = path.join(tmp, 'core/packages/host-policy');
    const adapterDir = path.join(tmp, 'core/packages/host-tools/lib');
    fs.mkdirSync(badDir, { recursive: true });
    fs.mkdirSync(adapterDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'bad.js'), "const db = require('../../petri-server/db');\nconst secret = process.env.PETRI_SECRET;\n");
    fs.writeFileSync(path.join(adapterDir, 'node-adapters.js'), "const base = process.env.PATH;\n");
    const negative = boundary.scanHostSdkBoundary(tmp);
    assert.equal(negative.ok, false);
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden relative require')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden token process.env')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden token PETRI_* env')));
    assert.equal(negative.violations.some((v) => v.includes('node-adapters.js')), false, 'node-adapters 是唯一受控 process.env 例外');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('host-policy：规则引擎优先级/动作/信任天花板/能力上限/默认决策/审计回调', () => {
  assert.equal(hostPolicy.applyTrustCeiling('workspace-write', 'untrusted'), 'read');
  assert.equal(hostPolicy.applyTrustCeiling('full', 'untrusted'), 'read');
  assert.equal(hostPolicy.applyTrustCeiling('read', 'untrusted'), 'read');
  assert.equal(hostPolicy.applyTrustCeiling('workspace-write', 'trusted'), 'workspace-write');
  assert.equal(hostPolicy.applyTrustCeiling('full', 'inherit'), 'full');

  const records = [];
  const readManifest = manifestFor('read_tool', {
    permission: { capability: 'workspace.read', readOnly: true, destructive: false, needsApproval: false, riskTier: 'R0', sideEffect: 'none' },
  });
  const writeManifest = manifestFor('write_tool', {
    permission: { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: true, riskTier: 'R2', sideEffect: 'workspace-write' },
  });
  const dangerManifest = manifestFor('danger_tool', {
    permission: { capability: 'workspace.exec', readOnly: false, destructive: true, needsApproval: true, riskTier: 'R3', sideEffect: 'execution' },
  });
  const observeManifest = manifestFor('observe_tool', {
    permission: { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: false, riskTier: 'R1', sideEffect: 'state-write' },
  });
  const engine = hostPolicy.createPolicyEngine({
    rules: [
      { id: 'allow-read', priority: 10, match: { readOnly: true }, action: 'allow', reason: 'read-ok' },
      { id: 'observe-tool', priority: 15, match: { toolName: 'observe_tool' }, action: 'observe', reason: 'watch' },
      { id: 'ask-write', priority: 20, match: { toolName: 'write_tool' }, action: 'ask', requireApprovalScope: 'task', inputEditable: true, reason: 'write-ask' },
      { id: 'deny-danger', priority: 30, match: { riskTier: ['R3'] }, action: 'deny', reason: 'danger' },
    ],
    defaultDecision: 'approval',
    defaultApprovalTtlMs: 123456,
    onDecision: (record) => records.push(record),
    admission: { mode: 'enforce' },
  });
  assert.equal(engine.admission.mode, 'enforce');

  const readDecision = engine.decide({ taskId: 't1', tool: { name: 'read_tool', manifest: readManifest }, args: {}, context: { grantedPermissions: ['workspace.read'] } });
  assert.equal(readDecision.decision, 'allow');
  assert.equal(readDecision.code, 'policy_allow');
  assert.equal(readDecision.reason, 'read-ok');
  assert.equal(readDecision.matchedRuleId, 'allow-read');
  assert.equal(readDecision.risk.capability, 'workspace.read');
  assert.equal(readDecision.risk.readOnly, true);
  assert.deepEqual(engine.evaluate({ taskId: 't1', tool: { name: 'read_tool', manifest: readManifest }, args: {} }), { decision: 'allow', reason: 'read-ok' });

  const writeDecision = engine.decide({ taskId: 't1', tool: { name: 'write_tool', manifest: writeManifest }, args: {} });
  assert.equal(writeDecision.decision, 'approval');
  assert.equal(writeDecision.code, 'policy_ask');
  assert.equal(writeDecision.approval.scope, 'task');
  assert.equal(writeDecision.approval.editable, true);
  assert.equal(writeDecision.approval.ttlMs, 123456);
  assert.equal(writeDecision.approval.guardKey, 'tool:write_tool');

  const dangerDecision = engine.decide({ taskId: 't1', tool: { name: 'danger_tool', manifest: dangerManifest }, args: {} });
  assert.equal(dangerDecision.decision, 'deny');
  assert.equal(dangerDecision.reason, 'danger');
  assert.equal(dangerDecision.code, 'policy_rule_denied');

  const observeDecision = engine.decide({ taskId: 't1', tool: { name: 'observe_tool', manifest: observeManifest }, args: {} });
  assert.equal(observeDecision.decision, 'allow');
  assert.equal(observeDecision.observation, true);
  assert.equal(observeDecision.code, 'policy_observe');

  const capped = engine.decide({
    taskId: 't1', tool: { name: 'read_tool', manifest: readManifest }, args: {},
    context: { grantedPermissions: ['workspace.write'] },
  });
  assert.equal(capped.decision, 'deny');
  assert.equal(capped.code, 'capability_not_granted');
  const wildcard = engine.decide({
    taskId: 't1', tool: { name: 'read_tool', manifest: readManifest }, args: {},
    context: { grantedPermissions: ['*'] },
  });
  assert.equal(wildcard.decision, 'allow');
  assert.equal(records.length >= 6, true);
  assert.equal(typeof records[0].at, 'string');
  assert.equal(records[0].input.tool.name, 'read_tool');

  const untrusted = engine.decide({
    taskId: 't1', tool: { name: 'write_tool', manifest: writeManifest }, args: {},
    context: { accessMode: 'workspace-write', trustLevel: 'untrusted' },
  });
  assert.equal(untrusted.decision, 'deny');
  assert.equal(untrusted.code, 'trust_ceiling_read_only');
  const readMode = engine.decide({
    taskId: 't1', tool: { name: 'write_tool', manifest: writeManifest }, args: {},
    context: { accessMode: 'read', trustLevel: 'trusted' },
  });
  assert.equal(readMode.decision, 'deny');
  assert.equal(readMode.code, 'access_mode_read_only');

  const defaultEngine = hostPolicy.createPolicyEngine();
  const defaultRead = defaultEngine.decide({ tool: { name: 'read_tool', manifest: readManifest }, args: {} });
  assert.equal(defaultRead.decision, 'allow');
  assert.equal(defaultRead.code, 'policy_allow');
  assert.equal(defaultRead.reason, 'default_allow');
  const defaultWrite = defaultEngine.decide({ tool: { name: 'write_tool', manifest: writeManifest }, args: {} });
  assert.equal(defaultWrite.decision, 'approval');
  assert.equal(defaultWrite.approval.scope, 'once');
  assert.equal(defaultWrite.approval.editable, true);
  assert.equal(defaultWrite.approval.ttlMs, 600000);
  assert.equal(defaultWrite.approval.guardKey, 'tool:write_tool');

  assert.throws(() => hostPolicy.createPolicyEngine({ rules: [{ id: 'bad', match: {}, action: 'bogus' }] }), (error) => error.code === 'policy_rule_invalid');
  assert.throws(() => hostPolicy.createPolicyEngine({ rules: [{ id: 'bad2', match: { riskTier: ['R9'] }, action: 'allow' }] }), (error) => error.code === 'policy_rule_invalid');
  assert.throws(() => engine.decide({}), (error) => error.code === 'invalid_policy_input');

  let now = 1000;
  const admission = hostPolicy.createExecutionAdmissionService({ mode: 'enforce', ttlMs: 100, clock: () => now });
  const issued = admission.issue({ taskId: 't1', fingerprint: 'fp1', ctxSnapshot: { a: 1 } });
  assert.equal(issued.token.v, 1);
  assert.equal(issued.token.taskId, 't1');
  assert.equal(issued.token.fingerprint, 'fp1');
  assert.match(issued.tokenHash, /^[0-9a-f]{64}$/);
  assert.equal(admission.inspect({ token: issued.token, taskId: 't1', fingerprint: 'fp1', ctxSnapshot: { a: 1 } }).ok, true);
  assert.equal(admission.inspect({ token: issued.token, taskId: 't2' }).reason, 'execution_admission_task_mismatch');
  assert.equal(admission.inspect({ token: issued.token, fingerprint: 'fp2' }).reason, 'execution_admission_fingerprint_mismatch');
  assert.equal(admission.inspect({ token: issued.token, ctxSnapshot: { a: 2 } }).reason, 'execution_admission_ctx_rewritten');
  const consumed = admission.consume({ token: issued.token, taskId: 't1', fingerprint: 'fp1', ctxSnapshot: { a: 1 } });
  assert.equal(consumed.ok, true);
  assert.equal(consumed.verdict, true);
  assert.equal(consumed.reason, 'execution_admission_consumed');
  const replay = admission.consume({ token: issued.token, taskId: 't1', fingerprint: 'fp1', ctxSnapshot: { a: 1 } });
  assert.equal(replay.ok, false);
  assert.equal(replay.verdict, false);
  assert.equal(replay.reason, 'execution_admission_replayed');
  const second = admission.issue({ taskId: 't1', fingerprint: 'fp2' });
  now += 500;
  assert.equal(admission.inspect({ token: second.token }).reason, 'execution_admission_expired');
  const observe = hostPolicy.createExecutionAdmissionService({ mode: 'observe', clock: () => now });
  const observeIssued = observe.issue({ taskId: 't1', fingerprint: 'fp1' });
  assert.equal(observe.consume({ token: observeIssued.token }).ok, true);
  assert.equal(observe.consume({ token: observeIssued.token }).ok, true);
  assert.equal(observe.consume({ token: observeIssued.token }).verdict, false);
  assert.throws(() => admission.issue({ fingerprint: 'fp' }), (error) => error.code === 'invalid_policy_input');
});

test('host-policy：审批服务创建/去重/编辑生效指纹/拒绝/过期/取消/超时/presenter/asApprovalHandler', async () => {
  const store = makeApprovalStore();
  const events = [];
  let now = 1_700_000_000_000;
  const service = hostPolicy.createApprovalService({
    store,
    clock: () => now,
    onEvent: (event) => events.push(event),
    defaultTtlMs: 60000,
    idGenerator: (prefix) => `${prefix}_fixed`,
  });
  const args = { path: 'a.txt', token: 'super-secret-token' };
  const created = await service.create({
    taskId: 't1', toolName: 'workspace_write', args, guardKey: 'g1', scope: 'once',
    inputEditable: true, context: { projectId: 'p1' },
  });
  assert.match(created.requestId, /^apr_/);
  assert.equal(created.status, 'pending');
  assert.match(created.fingerprint, /^[0-9a-f]{32}$/);
  assert.equal(created.effectiveFingerprint, created.fingerprint);
  assert.equal(created.inputEditable, true);
  assert.equal(created.createdAt, new Date(now).toISOString());
  assert.equal(created.expiresAt, new Date(now + 60000).toISOString());
  assert.equal(created.originalArgs.token, '[REDACTED]');
  assert.equal(JSON.stringify(created).includes('super-secret-token'), false, '审批请求不得泄漏敏感参数');
  assert.deepEqual(events.map((event) => event.type), ['approval_requested']);

  const duplicate = await service.create({ taskId: 't1', toolName: 'workspace_write', args, guardKey: 'g1' });
  assert.equal(duplicate.requestId, created.requestId);
  assert.equal(store.records.size, 1);
  assert.equal((await service.listPending('t1')).length, 1);
  assert.equal((await service.get(created.requestId)).requestId, created.requestId);

  const updatedInput = { path: 'b.txt', token: 'another-secret' };
  const approved = await service.decide({
    requestId: created.requestId, decision: 'approved', scope: 'task', updatedInput,
    reason: 'looks good', actor: 'tester',
  });
  assert.equal(approved.status, 'approved');
  assert.equal(approved.decision, 'approved');
  assert.equal(approved.effectiveArgs.token, '[REDACTED]');
  assert.notEqual(approved.effectiveFingerprint, created.fingerprint);
  assert.equal(approved.decidedBy, 'tester');
  const resolution = await service.wait(created.requestId);
  assert.equal(resolution.ok, true);
  assert.equal(resolution.status, 'approved');
  assert.equal(resolution.approved, true);
  assert.equal(resolution.updatedInput.path, 'b.txt');
  assert.equal(resolution.effectiveFingerprint, approved.effectiveFingerprint);
  assert.deepEqual(events.map((event) => event.type), ['approval_requested', 'approval_resolved']);
  await assert.rejects(() => service.decide({ requestId: created.requestId, decision: 'denied' }), (error) => error.code === 'approval_already_decided');
  await assert.rejects(() => service.decide({ requestId: 'apr_missing', decision: 'approved' }), (error) => error.code === 'approval_not_found');

  const locked = await service.create({ taskId: 't1', toolName: 'workspace_write', args: { path: 'c.txt' }, inputEditable: false });
  await assert.rejects(() => service.decide({ requestId: locked.requestId, decision: 'approved', updatedInput: { path: 'd.txt' } }), (error) => error.code === 'approval_updated_input_not_allowed');
  await assert.rejects(() => service.decide({ requestId: locked.requestId, decision: 'approved', scope: 'always' }), (error) => error.code === 'approval_scope_not_allowed');
  const denied = await service.decide({ requestId: locked.requestId, decision: 'denied', reason: 'nope' });
  assert.equal(denied.status, 'denied');
  const deniedResolution = await service.wait(locked.requestId);
  assert.equal(deniedResolution.ok, false);
  assert.equal(deniedResolution.status, 'denied');
  assert.equal(deniedResolution.reason, 'nope');

  const expiring = await service.create({ taskId: 't_expire', toolName: 'workspace_write', args: { path: 'e.txt' }, ttlMs: 10 });
  now += 1000;
  const expiredView = await service.get(expiring.requestId);
  assert.equal(expiredView.status, 'expired');
  await assert.rejects(() => service.decide({ requestId: expiring.requestId, decision: 'approved' }), (error) => error.code === 'approval_expired');

  const cancelA = await service.create({ taskId: 't_cancel', toolName: 'workspace_write', args: { path: 'f1.txt' } });
  const cancelB = await service.create({ taskId: 't_cancel', toolName: 'workspace_write', args: { path: 'f2.txt' } });
  await service.cancelTask('t_cancel', 'task cancelled by test');
  assert.equal((await service.wait(cancelA.requestId)).status, 'cancelled');
  assert.equal((await service.wait(cancelB.requestId)).status, 'cancelled');
  assert.equal((await service.listPending('t_cancel')).length, 0);

  await assert.rejects(() => service.create({ taskId: '', toolName: 'x' }), (error) => error.code === 'invalid_policy_input');

  const timeoutStore = makeApprovalStore();
  const timeoutService = hostPolicy.createApprovalService({ store: timeoutStore, defaultTtlMs: 5000 });
  const timeoutPending = await timeoutService.create({ taskId: 't_wait_timeout', toolName: 'workspace_write', args: { path: 'g.txt' } });
  const timedOut = await timeoutService.wait(timeoutPending.requestId, { timeoutMs: 25 });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.status, 'expired');

  const presenterStore = makeApprovalStore();
  let presented = null;
  const presenterService = hostPolicy.createApprovalService({
    store: presenterStore,
    presenter: {
      async requestApproval(presentation) {
        presented = presentation;
        return { approved: true, reason: 'presenter ok', actor: 'presenter', updatedInput: { path: 'presenter.txt' } };
      },
    },
  });
  const presenterResolution = await presenterService.requestAndWait({
    taskId: 't_presenter', toolName: 'workspace_write', args: { path: 'original.txt' }, inputEditable: true,
  });
  assert.equal(presenterResolution.ok, true);
  assert.equal(presenterResolution.updatedInput.path, 'presenter.txt');
  assert.equal(presented.inputEditable, true);
  assert.equal(presented.toolName, 'workspace_write');
  assert.equal(presented.argsPreview.token, undefined);

  const failingPresenterService = hostPolicy.createApprovalService({
    store: makeApprovalStore(),
    presenter: { async requestApproval() { throw new Error('presenter exploded'); } },
  });
  const failedResolution = await failingPresenterService.requestAndWait({ taskId: 't_fail', toolName: 'workspace_write', args: {} });
  assert.equal(failedResolution.ok, false);
  assert.equal(failedResolution.status, 'denied');
  assert.equal(failedResolution.reason, 'presenter_failed');

  const abortController = new AbortController();
  const abortService = hostPolicy.createApprovalService({
    store: makeApprovalStore(),
    presenter: { requestApproval: () => new Promise(() => {}) },
  });
  const abortPromise = abortService.requestAndWait({ taskId: 't_abort', toolName: 'workspace_write', args: {} }, { signal: abortController.signal });
  setTimeout(() => abortController.abort(), 15);
  const abortedResolution = await abortPromise;
  assert.equal(abortedResolution.ok, false);
  assert.equal(abortedResolution.status, 'cancelled');
  assert.equal((await abortService.listPending('t_abort')).length, 0);

  const autoService = hostPolicy.createApprovalService({
    store: makeApprovalStore(),
    presenter: { async requestApproval() { return { approved: true }; } },
  });
  const handler = autoService.asApprovalHandler();
  const handlerResult = await handler.requestApproval({ taskId: 't_handler', tool: { name: 'workspace_write' }, args: { path: 'h.txt' } });
  assert.deepEqual(handlerResult, { approved: true, reason: 'approved' });
  const auto2 = hostPolicy.createApprovalService({
    store: makeApprovalStore(),
    presenter: { async requestApproval() { return { approved: false, reason: 'no way' }; } },
  });
  const deniedHandler = await auto2.asApprovalHandler().requestApproval({ taskId: 't_handler2', tool: { name: 'workspace_write' }, args: {} });
  assert.equal(deniedHandler.approved, false);
  assert.equal(deniedHandler.reason, 'no way');
});

test('host-tools：manifest 校验、注册表、结果规范化、外部工具保守契约与 kernel port 适配', async () => {
  const base = manifestFor('echo');
  const checked = hostTools.validateToolManifest({ ...base, unknownTopLevel: 'ignored' });
  assert.equal(checked.ok, true);
  assert.equal(checked.manifest.name, 'echo');
  assert.equal(Object.prototype.hasOwnProperty.call(checked.manifest, 'unknownTopLevel'), false);
  assert.equal(hostTools.validateToolManifest({ ...base, manifestVersion: 2 }).errors.includes('manifestVersion_invalid'), true);
  assert.equal(hostTools.validateToolManifest({ ...base, name: 'bad name!' }).errors.includes('name_invalid'), true);
  assert.equal(hostTools.validateToolManifest({ ...base, permission: undefined }).errors.includes('permission_missing'), true);
  assert.equal(hostTools.validateToolManifest({ ...base, permission: { ...base.permission, riskTier: 'R9' } }).errors.includes('permission.riskTier_invalid'), true);
  assert.equal(hostTools.validateToolManifest({ ...base, execution: { ...base.execution, timeoutMs: 0 } }).errors.includes('execution.timeoutMs_invalid'), true);
  assert.equal(hostTools.validateToolManifest({ ...base, errorModel: 'v1' }).errors.includes('errorModel_invalid'), true);
  assert.equal(hostTools.validateToolManifest({ ...base, audit: { eventTypes: [], replayable: true } }).errors.includes('audit.eventTypes_invalid'), true);
  assert.throws(() => hostTools.defineTool(base, null), (error) => error.code === 'invalid_tool_manifest');

  const err = hostTools.structuredToolError({ code: 'timeout', message: 'late' });
  assert.equal(err.retryable, true);
  assert.equal(hostTools.structuredToolError({ code: 'permission_denied' }).retryable, false);
  assert.equal(hostTools.structuredToolError({ code: 'nonsense' }).code, 'tool_failed');
  assert.equal(err.details, null);

  assert.deepEqual(hostTools.normalizeToolResult({ ok: true, data: { a: 1 } }), { ok: true, data: { a: 1 }, error: null, artifacts: [] });
  const legacyTimeout = hostTools.normalizeToolResult({ ok: false, error: 'tool_timeout', message: 'slow' });
  assert.equal(legacyTimeout.error.code, 'timeout');
  assert.equal(legacyTimeout.error.message, 'slow');
  const legacyDenied = hostTools.normalizeToolResult({ ok: false, error: 'tool_permission_denied' });
  assert.equal(legacyDenied.error.code, 'permission_denied');
  const normalizedBad = hostTools.normalizeToolResult('not-an-object');
  assert.equal(normalizedBad.ok, false);
  assert.equal(normalizedBad.error.code, 'tool_failed');
  const withArtifacts = hostTools.normalizeToolResult({ ok: true, data: {}, artifacts: [{ path: 'a.txt' }, { nope: true }], meta: { durationMs: 3 } });
  assert.equal(withArtifacts.artifacts.length, 1);
  assert.equal(withArtifacts.meta.durationMs, 3);

  const ext = hostTools.describeExternalToolContract({ name: 'mcp.search', kind: 'mcp', schema: { type: 'object' } });
  assert.equal(ext.name, 'mcp.search');
  assert.equal(ext.source.kind, 'mcp');
  assert.equal(ext.permission.capability, 'mcp.call');
  assert.equal(ext.permission.readOnly, false);
  assert.equal(ext.permission.needsApproval, true);
  assert.equal(ext.permission.riskTier, 'R2');
  assert.equal(ext.permission.sideEffect, 'state-write');
  assert.equal(ext.idempotency.mode, 'non-idempotent');
  assert.equal(ext.audit.replayable, false);
  assert.equal(ext.execution.timeoutMs, 60000);
  const extRead = hostTools.describeExternalToolContract({ name: 'pack.read', kind: 'pack', permission: { readOnly: true, capability: 'pack.read' } });
  assert.equal(extRead.permission.capability, 'pack.read');
  assert.equal(extRead.idempotency.mode, 'pure');
  assert.equal(extRead.permission.sideEffect, 'external-request');
  assert.equal(extRead.audit.replayable, true);

  let captured = null;
  const echo = hostTools.defineTool(base, async (args, context) => {
    captured = { args, context };
    return { ok: true, data: { echoed: args.text } };
  });
  assert.throws(() => hostTools.createToolRegistry([echo, echo]), (error) => error.code === 'invalid_tool_manifest');
  assert.throws(() => hostTools.createToolRegistry([{ manifest: { ...base, name: 'invalid name' }, execute: () => ({ ok: true }) }]), (error) => error.code === 'invalid_tool_manifest');
  const aborting = hostTools.defineTool(manifestFor('abort_tool'), async () => {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  });
  const failing = hostTools.defineTool(manifestFor('fail_tool'), async () => { throw new Error('ka-boom'); });
  const timeoutErr = hostTools.defineTool(manifestFor('timeout_tool'), async () => {
    throw Object.assign(new Error('slow'), { code: 'timeout' });
  });
  const registry = hostTools.createToolRegistry([echo, aborting, failing, timeoutErr]);
  assert.equal(registry.apiVersion, 1);
  assert.equal(registry.listTools().length, 4);
  assert.equal(registry.getManifest('echo').name, 'echo');
  assert.equal(registry.getTool('echo').manifest.name, 'echo');
  assert.equal(registry.getTool('missing'), null);
  const unknown = await registry.execute('missing', {}, { taskId: 't1' });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'unknown_tool');
  const result = await registry.execute('echo', { text: 'hi' }, { taskId: 't1', callId: 'c1', timeoutMs: 500, grantedPermissions: ['read'], metadata: { k: 'v' } });
  assert.equal(result.ok, true);
  assert.equal(result.data.echoed, 'hi');
  assert.equal(captured.args.text, 'hi');
  assert.equal(captured.context.taskId, 't1');
  assert.equal(captured.context.callId, 'c1');
  assert.equal(captured.context.timeoutMs, 500);
  assert.deepEqual([...captured.context.grantedPermissions], ['read']);
  assert.equal((await registry.execute('abort_tool', {}, { taskId: 't1' })).error.code, 'tool_cancelled');
  const failed = await registry.execute('fail_tool', {}, { taskId: 't1' });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'tool_failed');
  assert.equal(failed.error.message, 'ka-boom');
  assert.equal((await registry.execute('timeout_tool', {}, { taskId: 't1' })).error.code, 'timeout');

  const kernelRegistry = hostTools.toKernelToolRegistry(registry);
  assert.equal(kernelRegistry.listTools().length, 4);
  const descriptor = kernelRegistry.getTool('echo');
  assert.equal(descriptor.name, 'echo');
  assert.equal(descriptor.contract.capability, 'read');
  assert.equal(descriptor.contract.idempotency, 'pure');
  assert.equal(descriptor.contract.errorModel, 'structured');
  assert.equal(kernelRegistry.getTool('missing'), null);
  const kernelResult = await kernelRegistry.execute('echo', { text: 'kernel' }, { taskId: 't2', callId: 'c2' });
  assert.equal(kernelResult.ok, true);
  assert.equal(kernelResult.data.echoed, 'kernel');
});

test('host-tools workspace pack：10 工具、路径/符号链接/敏感段安全、读写替换、搜索执行与后台进程', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-h2-ws-'));
  const ws = path.join(root, 'workspace');
  const outside = path.join(root, 'outside');
  try {
    fs.mkdirSync(path.join(ws, 'sub'), { recursive: true });
    fs.mkdirSync(path.join(ws, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(ws, '.git'), { recursive: true });
    fs.mkdirSync(path.join(ws, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(ws, 'blocked'), { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(ws, 'a.txt'), 'line1\nTP53 line2\nline3\n');
    fs.writeFileSync(path.join(ws, 'sub', 'b.md'), '# Doc\nTP53 here\n');
    fs.writeFileSync(path.join(ws, '.hidden.txt'), 'hidden\n');
    fs.writeFileSync(path.join(ws, '.env'), 'SECRET=1\n');
    fs.writeFileSync(path.join(ws, '.git', 'config'), '[core]\n');
    fs.writeFileSync(path.join(ws, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
    fs.writeFileSync(path.join(ws, 'scripts', 'run.R'), 'print("x")\n');
    fs.writeFileSync(path.join(ws, 'blocked', 'secret.txt'), 'blocked\n');
    fs.writeFileSync(path.join(ws, 'binary.bin'), Buffer.from([0, 1, 2, 3]));
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside\n');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outside, path.join(ws, 'link-out'), 'dir');
      fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(ws, 'link-file.txt'), 'file');
      symlinkCreated = true;
    } catch { /* platform may not allow symlinks */ }

    const pack = hostTools.createWorkspaceToolPack({
      resolveWorkspace: (context) => {
        if (!context.workspaceId) return null;
        return context.workspaceId === 'ro'
          ? { workspaceId: 'ro', root: ws, readOnly: true }
          : { workspaceId: 'w', root: ws, deniedPaths: ['blocked'] };
      },
      commandPolicy: { extraDeny: [{ pattern: /forbidden/, reason: 'extra-deny' }] },
    });
    assert.deepEqual(pack.map((tool) => tool.manifest.name), [
      'workspace_list', 'workspace_find', 'workspace_search', 'workspace_read', 'workspace_write',
      'workspace_replace', 'workspace_exec', 'workspace_exec_background', 'process_status', 'process_stop',
    ]);
    const writeManifest = pack.find((tool) => tool.manifest.name === 'workspace_write').manifest;
    assert.equal(writeManifest.permission.needsApproval, true);
    assert.equal(writeManifest.permission.readOnly, false);
    assert.equal(writeManifest.permission.riskTier, 'R2');
    assert.equal(writeManifest.permission.sideEffect, 'workspace-write');
    const execManifest = pack.find((tool) => tool.manifest.name === 'workspace_exec').manifest;
    assert.equal(execManifest.permission.destructive, true);
    assert.equal(execManifest.permission.riskTier, 'R2');

    const registry = hostTools.createToolRegistry(pack);
    const call = (name, args, extra = {}) => registry.execute(name, args, { taskId: 't_ws', workspaceId: 'w', ...extra });

    const listed = await call('workspace_list', { path: '.' });
    assert.equal(listed.ok, true);
    const names = listed.data.entries.map((entry) => entry.name);
    assert.ok(names.includes('a.txt'));
    assert.ok(names.includes('sub'));
    assert.equal(names.includes('.hidden.txt'), false);
    assert.equal(names.includes('.env'), false);
    assert.equal(names.includes('.git'), false);
    assert.equal(names.includes('link-out'), false);
    if (symlinkCreated) assert.equal(names.includes('link-file.txt'), false);
    const listedHidden = await call('workspace_list', { path: '.', includeHidden: true });
    assert.equal(listedHidden.data.entries.some((entry) => entry.name === '.hidden.txt'), true);
    assert.equal(listedHidden.data.entries.some((entry) => entry.name === '.env'), false);
    assert.equal(listedHidden.data.entries.some((entry) => entry.name === '.git'), false);

    const found = await call('workspace_find', { pattern: '*.md' });
    assert.equal(found.ok, true);
    assert.deepEqual(found.data.matches.map((item) => item.path), ['sub/b.md']);
    const foundR = await call('workspace_find', { pattern: '*.R' });
    assert.deepEqual(foundR.data.matches.map((item) => item.path), ['scripts/run.R']);
    const searched = await call('workspace_search', { query: 'tp53' });
    assert.equal(searched.ok, true);
    const matchB = searched.data.matches.find((item) => item.path === 'sub/b.md');
    assert.ok(matchB);
    assert.equal(matchB.line, 2);
    const searchedFile = await call('workspace_search', { query: 'TP53', path: 'sub/b.md', caseSensitive: true });
    assert.deepEqual(searchedFile.data.matches.map((item) => item.path), ['sub/b.md']);
    const searchedCase = await call('workspace_search', { query: 'tp53', caseSensitive: true });
    assert.equal(searchedCase.data.matches.length, 0);

    const readPart = await call('workspace_read', { path: 'a.txt', startLine: 2, maxLines: 1 });
    assert.equal(readPart.ok, true);
    assert.equal(readPart.data.content, 'TP53 line2');
    assert.equal(readPart.data.startLine, 2);
    assert.equal(readPart.data.endLine, 2);
    assert.match(readPart.data.sha256, /^[0-9a-f]{64}$/);
    assert.equal(readPart.data.path, 'a.txt');
    const readBeyond = await call('workspace_read', { path: 'a.txt', startLine: 99 });
    assert.equal(readBeyond.ok, true);
    assert.equal(readBeyond.data.content, '');
    const binary = await call('workspace_read', { path: 'binary.bin' });
    assert.equal(binary.ok, false);
    assert.equal(binary.error.details.reason, 'not_a_text_file');

    for (const [relPath, reason] of [
      ['../outside/secret.txt', 'path_escape'],
      ['/etc/passwd', 'absolute_path_not_allowed'],
      ['.git/config', 'sensitive_path'],
      ['blocked/secret.txt', 'sensitive_path'],
      ['missing.txt', 'file_not_found'],
    ]) {
      const res = await call('workspace_read', { path: relPath });
      assert.equal(res.ok, false, `${relPath} must fail`);
      assert.equal(res.error.details.reason, reason, `${relPath} reason`);
    }
    const sensitiveEnv = await call('workspace_read', { path: '.env' });
    assert.equal(sensitiveEnv.ok, false);
    assert.equal(sensitiveEnv.error.details.reason, 'sensitive_path');
    if (symlinkCreated) {
      const escapeDir = await call('workspace_read', { path: 'link-out/secret.txt' });
      assert.equal(escapeDir.ok, false);
      assert.equal(escapeDir.error.details.reason, 'path_escape');
      const escapeFile = await call('workspace_read', { path: 'link-file.txt' });
      assert.equal(escapeFile.ok, false);
      assert.equal(escapeFile.error.details.reason, 'path_escape');
    }
    const outsideList = await call('workspace_list', {});
    assert.equal(outsideList.ok, true, 'workspace_list 默认根可访问');

    const dryCreate = await call('workspace_write', { path: 'new.txt', content: 'hello', dryRun: true });
    assert.equal(dryCreate.ok, true);
    assert.equal(dryCreate.data.created, true);
    assert.equal(dryCreate.data.dryRun, true);
    assert.equal(fs.existsSync(path.join(ws, 'new.txt')), false);
    const createdFile = await call('workspace_write', { path: 'new.txt', content: 'hello' });
    assert.equal(createdFile.ok, true);
    assert.equal(createdFile.data.created, true);
    assert.equal(fs.readFileSync(path.join(ws, 'new.txt'), 'utf8'), 'hello');
    assert.equal(createdFile.data.sha256, sha256Hex('hello'));
    const overwriteDenied = await call('workspace_write', { path: 'new.txt', content: 'next' });
    assert.equal(overwriteDenied.ok, false);
    assert.equal(overwriteDenied.error.details.reason, 'overwrite_required');
    const wrongSha = await call('workspace_write', { path: 'new.txt', content: 'next', overwrite: true, expectedSha256: '0'.repeat(64) });
    assert.equal(wrongSha.ok, false);
    assert.equal(wrongSha.error.details.reason, 'expected_sha256_mismatch');
    const dryOverwrite = await call('workspace_write', { path: 'new.txt', content: 'next', overwrite: true, expectedSha256: sha256Hex('hello'), dryRun: true });
    assert.equal(dryOverwrite.ok, true);
    assert.equal(dryOverwrite.data.created, false);
    assert.equal(fs.readFileSync(path.join(ws, 'new.txt'), 'utf8'), 'hello');
    const overwritten = await call('workspace_write', { path: 'new.txt', content: 'next line', overwrite: true, expectedSha256: sha256Hex('hello') });
    assert.equal(overwritten.ok, true);
    assert.equal(fs.readFileSync(path.join(ws, 'new.txt'), 'utf8'), 'next line');
    const nested = await call('workspace_write', { path: 'nested/dir/ok.txt', content: 'nested' });
    assert.equal(nested.ok, true);
    assert.equal(fs.readFileSync(path.join(ws, 'nested', 'dir', 'ok.txt'), 'utf8'), 'nested');

    fs.writeFileSync(path.join(ws, 'replace.txt'), 'foo bar foo\n');
    const replaced = await call('workspace_replace', { path: 'replace.txt', oldText: 'foo', newText: 'baz' });
    assert.equal(replaced.ok, true);
    assert.equal(replaced.data.replacements, 2);
    assert.equal(fs.readFileSync(path.join(ws, 'replace.txt'), 'utf8'), 'baz bar baz\n');
    const replaceDry = await call('workspace_replace', { path: 'replace.txt', oldText: 'baz', newText: 'qux', dryRun: true });
    assert.equal(replaceDry.ok, true);
    assert.equal(replaceDry.data.dryRun, true);
    assert.equal(fs.readFileSync(path.join(ws, 'replace.txt'), 'utf8'), 'baz bar baz\n');
    const replaceMissing = await call('workspace_replace', { path: 'replace.txt', oldText: 'missing', newText: 'x' });
    assert.equal(replaceMissing.ok, false);
    assert.equal(replaceMissing.error.details.reason, 'old_text_not_found');

    const readOnlyWrite = await call('workspace_write', { path: 'ro.txt', content: 'no' }, { workspaceId: 'ro' });
    assert.equal(readOnlyWrite.ok, false);
    assert.equal(readOnlyWrite.error.code, 'permission_denied');
    assert.equal(readOnlyWrite.error.details.reason, 'read_only');
    const readOnlyExec = await call('workspace_exec', { command: 'echo hi' }, { workspaceId: 'ro' });
    assert.equal(readOnlyExec.ok, false);
    assert.equal(readOnlyExec.error.details.reason, 'read_only');
    const noWorkspace = await registry.execute('workspace_list', {}, { taskId: 't_none' });
    assert.equal(noWorkspace.ok, false);
    assert.equal(noWorkspace.error.details.reason, 'workspace_unavailable');

    const secretBefore = process.env.PETRI_TEST_SECRET;
    process.env.PETRI_TEST_SECRET = 'secret-env-value';
    try {
      const envExec = await call('workspace_exec', { command: "printf '%s' \"${PETRI_TEST_SECRET:-none}\"" });
      assert.equal(envExec.ok, true);
      assert.equal(envExec.data.code, 0);
      assert.equal(envExec.data.stdout, 'none', 'workspace_exec 不得继承 PETRI_* 环境变量');
    } finally {
      if (secretBefore === undefined) delete process.env.PETRI_TEST_SECRET;
      else process.env.PETRI_TEST_SECRET = secretBefore;
    }
    const echoExec = await call('workspace_exec', { command: 'echo hi-exec' });
    assert.equal(echoExec.ok, true);
    assert.equal(echoExec.data.stdout.trim(), 'hi-exec');
    assert.deepEqual(echoExec.data.riskWarnings, []);
    const blockedExec = await call('workspace_exec', { command: 'echo forbidden' });
    assert.equal(blockedExec.ok, false);
    assert.equal(blockedExec.error.details.reason, 'command_blocked');
    const riskyExec = await call('workspace_exec', { command: 'echo sudo-test' });
    assert.equal(riskyExec.ok, true);
    const timedOutExec = await call('workspace_exec', { command: 'sleep 2', timeoutMs: 100 });
    assert.equal(timedOutExec.ok, false);
    assert.equal(timedOutExec.error.code, 'timeout');
    assert.equal(timedOutExec.error.details.reason, 'timeout');

    const strictPack = hostTools.createWorkspaceToolPack({
      resolveWorkspace: () => ({ workspaceId: 'strict', root: ws }),
      commandPolicy: { strictDenylist: true },
    });
    const strictRegistry = hostTools.createToolRegistry(strictPack);
    const strictBlocked = await strictRegistry.execute('workspace_exec', { command: 'sudo echo hi' }, { taskId: 't_strict', workspaceId: 'strict' });
    assert.equal(strictBlocked.ok, false);
    assert.equal(strictBlocked.error.details.reason, 'command_blocked');

    const smallPack = hostTools.createWorkspaceToolPack({
      resolveWorkspace: () => ({ workspaceId: 'small', root: ws }),
      limits: { maxReadBytes: 4, maxWriteBytes: 4 },
    });
    const smallRegistry = hostTools.createToolRegistry(smallPack);
    const tooBigRead = await smallRegistry.execute('workspace_read', { path: 'a.txt' }, { taskId: 't_small', workspaceId: 'small' });
    assert.equal(tooBigRead.ok, false);
    assert.equal(tooBigRead.error.details.reason, 'too_large');
    const tooBigWrite = await smallRegistry.execute('workspace_write', { path: 'x.txt', content: '12345' }, { taskId: 't_small', workspaceId: 'small' });
    assert.equal(tooBigWrite.ok, false);
    assert.equal(tooBigWrite.error.details.reason, 'too_large');

    const bg = await call('workspace_exec_background', { command: 'sleep 5' });
    assert.equal(bg.ok, true);
    assert.match(bg.data.jobId, /^job_/);
    assert.equal(bg.data.status, 'running');
    const statusRunning = await call('process_status', { jobId: bg.data.jobId });
    assert.equal(statusRunning.ok, true);
    assert.equal(statusRunning.data.status, 'running');
    const stopped = await call('process_stop', { jobId: bg.data.jobId });
    assert.equal(stopped.ok, true);
    assert.equal(stopped.data.status, 'cancelled');
    const statusAfter = await call('process_status', { jobId: bg.data.jobId });
    assert.equal(statusAfter.data.status, 'cancelled');
    const listProcesses = await call('process_status', {});
    assert.ok(listProcesses.data.processes.some((item) => item.jobId === bg.data.jobId));
    const missingJob = await call('process_status', { jobId: 'job_missing' });
    assert.equal(missingJob.ok, false);
    assert.equal(missingJob.error.details.reason, 'process_not_found');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('host-tools dispatcher：校验/权限/策略/审批/编辑参数/幂等/超时/取消/截断/审计事件', async () => {
  const policy = hostPolicy.createPolicyEngine({
    rules: [
      { id: 'allow-read', priority: 10, match: { readOnly: true }, action: 'allow', reason: 'read-ok' },
      { id: 'observe-tool', priority: 15, match: { toolName: 'observe_tool' }, action: 'observe', reason: 'observe-ok' },
      { id: 'ask-write', priority: 20, match: { toolName: 'write_tool' }, action: 'ask', requireApprovalScope: 'once', inputEditable: true, reason: 'write-ask' },
      { id: 'deny-danger', priority: 30, match: { riskTier: ['R3'] }, action: 'deny', reason: 'danger denied' },
    ],
    defaultDecision: 'approval',
  });
  const writeManifest = manifestFor('write_tool', {
    permission: { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: true, riskTier: 'R2', sideEffect: 'workspace-write' },
  });
  let writeCalls = 0;
  let lastWriteArgs = null;
  const writeTool = hostTools.defineTool(writeManifest, async (args) => {
    writeCalls += 1;
    lastWriteArgs = args;
    return { ok: true, data: { args } };
  });
  const readManifest = manifestFor('read_tool');
  let readCalls = 0;
  const readTool = hostTools.defineTool(readManifest, async () => {
    readCalls += 1;
    return { ok: true, data: { read: true } };
  });
  const dangerManifest = manifestFor('danger_tool', {
    permission: { capability: 'workspace.exec', readOnly: false, destructive: true, needsApproval: true, riskTier: 'R3', sideEffect: 'execution' },
  });
  let dangerCalls = 0;
  const dangerTool = hostTools.defineTool(dangerManifest, async () => {
    dangerCalls += 1;
    return { ok: true, data: {} };
  });
  const observeManifest = manifestFor('observe_tool', {
    permission: { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: false, riskTier: 'R1', sideEffect: 'state-write' },
  });
  const observeTool = hostTools.defineTool(observeManifest, async () => ({ ok: true, data: { observed: true } }));
  const registry = hostTools.createToolRegistry([writeTool, readTool, dangerTool, observeTool]);

  const approvalStore = makeApprovalStore();
  const approvalEvents = [];
  const approvals = hostPolicy.createApprovalService({
    store: approvalStore,
    onEvent: (event) => approvalEvents.push(event),
    presenter: {
      async requestApproval(presentation) {
        assert.equal(presentation.toolName, 'write_tool');
        assert.equal(presentation.inputEditable, true);
        return { approved: true, reason: 'presenter approved', updatedInput: { path: 'b.txt' } };
      },
    },
  });
  const auditEntries = [];
  const events = [];
  const dispatcher = hostTools.createProtocolToolDispatcher({
    registry,
    policy,
    approval: approvals,
    audit: { append: (entry) => auditEntries.push(entry) },
    onEvent: (event) => events.push(event),
  });

  const invalid = await dispatcher.dispatch({ tool: 'read_tool', arguments: {} }, { taskId: 't1' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'invalid_arguments');
  const unknown = await dispatcher.dispatch({ callId: 'c_u', tool: 'nope', arguments: {} }, { taskId: 't1' });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'unknown_tool');
  const permission = await dispatcher.dispatch({
    callId: 'c_p', tool: 'read_tool', arguments: {}, permissions: { granted: ['write'], required: 'read' },
  }, { taskId: 't1' });
  assert.equal(permission.ok, false);
  assert.equal(permission.error.code, 'permission_denied');
  assert.equal(permission.error.message, 'Host callback lacks permission: read');
  assert.equal(permission.error.details.reason, 'missing_permission');
  const wildcard = await dispatcher.dispatch({
    callId: 'c_w', tool: 'read_tool', arguments: {}, permissions: { granted: ['*'], required: 'read' },
  }, { taskId: 't1' });
  assert.equal(wildcard.ok, true);
  assert.ok(readCalls >= 1);

  const denied = await dispatcher.dispatch({ callId: 'c_d', tool: 'danger_tool', arguments: {} }, { taskId: 't1' });
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, 'permission_denied');
  assert.equal(denied.error.details.reason, 'danger denied');
  assert.equal(dangerCalls, 0);
  assert.equal(events.some((event) => event.type === 'tool_denied' && event.callId === 'c_d'), true);

  const writeResult = await dispatcher.dispatch({ callId: 'c_wr', tool: 'write_tool', arguments: { path: 'a.txt', token: 'secret-write' } }, { taskId: 't_wr' });
  assert.equal(writeResult.ok, true);
  assert.equal(writeCalls, 1);
  assert.equal(lastWriteArgs.path, 'b.txt', '审批 updatedInput 替换执行参数');
  assert.equal(lastWriteArgs.token, undefined);
  assert.equal(writeResult.data.args.path, 'b.txt');
  assert.equal(approvalEvents.some((event) => event.type === 'approval_requested'), true);
  assert.equal(approvalEvents.some((event) => event.type === 'approval_resolved' && event.request.status === 'approved'), true);
  const writeAudit = auditEntries.filter((entry) => entry.tool === 'write_tool' && entry.type === 'tool_result').at(-1);
  assert.equal(writeAudit.ok, true);
  assert.equal(writeAudit.approval.status, 'approved');
  assert.ok(writeAudit.approval.requestId);
  assert.ok(writeAudit.approval.effectiveFingerprint);

  const observed = await dispatcher.dispatch({ callId: 'c_obs', tool: 'observe_tool', arguments: {} }, { taskId: 't_obs' });
  assert.equal(observed.ok, true);
  assert.equal(observed.data.observed, true);
  const observeAudit = auditEntries.filter((entry) => entry.tool === 'observe_tool' && entry.type === 'tool_result').at(-1);
  assert.equal(observeAudit.policy.observation, true);

  const noApproval = hostTools.createProtocolToolDispatcher({ registry, policy });
  const unavailable = await noApproval.dispatch({ callId: 'c_na', tool: 'write_tool', arguments: { path: 'x' } }, { taskId: 't_na' });
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.error.code, 'permission_denied');
  assert.equal(unavailable.error.details.reason, 'approval_unavailable');

  for (const [status, expectedReason] of [['denied', 'approval_denied'], ['expired', 'approval_expired'], ['cancelled', 'approval_cancelled']]) {
    const stubDispatcher = hostTools.createProtocolToolDispatcher({
      registry,
      policy,
      approval: { async requestAndWait() { return { ok: false, status, reason: `stub ${status}` }; } },
    });
    const stubResult = await stubDispatcher.dispatch({ callId: `c_${status}`, tool: 'write_tool', arguments: { path: 'x' } }, { taskId: 't_stub' });
    assert.equal(stubResult.ok, false);
    assert.equal(stubResult.error.code, 'permission_denied');
    assert.equal(stubResult.error.details.reason, expectedReason);
  }

  const throwingPolicy = hostTools.createProtocolToolDispatcher({
    registry,
    policy: { decide() { throw new Error('policy boom'); } },
  });
  const policyError = await throwingPolicy.dispatch({ callId: 'c_pe', tool: 'read_tool', arguments: {} }, { taskId: 't_pe' });
  assert.equal(policyError.ok, false);
  assert.equal(policyError.error.code, 'permission_denied');
  assert.equal(policyError.error.details.reason, 'policy_error');

  let idemCalls = 0;
  const idemManifest = manifestFor('idem_tool', { idempotency: { mode: 'keyed', keyStrategy: 'hash(name+args)' } });
  const idemTool = hostTools.defineTool(idemManifest, async () => {
    idemCalls += 1;
    return { ok: true, data: { count: idemCalls } };
  });
  const idemRegistry = hostTools.createToolRegistry([idemTool]);
  const claimMap = new Map();
  const claimFailures = [];
  const claimStore = {
    async claim(key) {
      if (key === 'busy-key') return { claimed: false };
      if (claimMap.has(key)) return { claimed: false, value: claimMap.get(key) };
      claimMap.set(key, null);
      return { claimed: true };
    },
    async complete(key, value) { claimMap.set(key, value); },
    async fail(key, error) { claimMap.delete(key); claimFailures.push({ key, error }); },
  };
  const claimDispatcher = hostTools.createProtocolToolDispatcher({ registry: idemRegistry, idempotencyStore: claimStore });
  const firstCall = await claimDispatcher.dispatch({ callId: 'c_i1', tool: 'idem_tool', arguments: { x: 1 } }, { taskId: 't_i' });
  const secondCall = await claimDispatcher.dispatch({ callId: 'c_i2', tool: 'idem_tool', arguments: { x: 1 } }, { taskId: 't_i' });
  assert.equal(firstCall.ok, true);
  assert.equal(secondCall.ok, true);
  assert.equal(secondCall.data.count, 1);
  assert.equal(idemCalls, 1, '幂等命中不重复执行');
  const busy = await claimDispatcher.dispatch({ callId: 'c_busy', tool: 'idem_tool', arguments: { x: 2 }, idempotencyKey: 'busy-key' }, { taskId: 't_i' });
  assert.equal(busy.ok, false);
  assert.equal(busy.error.code, 'tool_failed');
  assert.equal(busy.error.details.reason, 'in_progress_or_indeterminate');
  assert.equal(busy.error.retryable, false);

  const denyClaimMap = new Map();
  let denyFailCount = 0;
  const denyClaimDispatcher = hostTools.createProtocolToolDispatcher({
    registry: idemRegistry,
    policy: { decide: () => ({ decision: 'deny', reason: 'blocked', code: 'policy_rule_denied' }) },
    idempotencyStore: {
      claim(key) { denyClaimMap.set(key, null); return { claimed: true }; },
      complete(key) { denyClaimMap.delete(key); },
      fail(key) { denyClaimMap.delete(key); denyFailCount += 1; },
    },
  });
  const deniedClaim = await denyClaimDispatcher.dispatch({ callId: 'c_dc', tool: 'idem_tool', arguments: { x: 3 } }, { taskId: 't_i' });
  assert.equal(deniedClaim.ok, false);
  assert.equal(denyClaimMap.size, 0, '策略拒绝需释放幂等 claim');
  assert.equal(denyFailCount, 1);
  assert.equal(idemCalls, 1);

  let getSetCalls = 0;
  const getSetManifest = manifestFor('idempotent_tool', { idempotency: { mode: 'idempotent', keyStrategy: 'state-based' } });
  const getSetTool = hostTools.defineTool(getSetManifest, async () => {
    getSetCalls += 1;
    return { ok: true, data: { n: getSetCalls } };
  });
  const getSetStoreMap = new Map();
  const getSetDispatcher = hostTools.createProtocolToolDispatcher({
    registry: hostTools.createToolRegistry([getSetTool]),
    idempotencyStore: {
      get(key) { return getSetStoreMap.get(key); },
      set(key, value) { getSetStoreMap.set(key, value); },
    },
  });
  const gs1 = await getSetDispatcher.dispatch({ callId: 'c_g1', tool: 'idempotent_tool', arguments: { a: 1 } }, { taskId: 't_g' });
  const gs2 = await getSetDispatcher.dispatch({ callId: 'c_g2', tool: 'idempotent_tool', arguments: { a: 1 } }, { taskId: 't_g' });
  assert.equal(gs1.ok, true);
  assert.equal(gs2.ok, true);
  assert.equal(getSetCalls, 1);
  const cachedFailureStore = new Map();
  cachedFailureStore.set('nf-key', { ok: false, data: null, error: { code: 'tool_failed', message: 'prior failure', retryable: true, details: null }, artifacts: [] });
  let nonIdemCalls = 0;
  const nonIdemTool = hostTools.defineTool(manifestFor('non_idem_tool', { idempotency: { mode: 'non-idempotent', keyStrategy: 'explicit-confirmation' } }), async () => {
    nonIdemCalls += 1;
    return { ok: true, data: {} };
  });
  const nonIdemDispatcher = hostTools.createProtocolToolDispatcher({
    registry: hostTools.createToolRegistry([nonIdemTool]),
    idempotencyStore: { get(key) { return cachedFailureStore.get(key); }, set() {} },
  });
  const nonIdemResult = await nonIdemDispatcher.dispatch({ callId: 'c_n', tool: 'non_idem_tool', arguments: {}, idempotencyKey: 'nf-key' }, { taskId: 't_n' });
  assert.equal(nonIdemResult.ok, false);
  assert.equal(nonIdemResult.error.details.reason, 'in_progress_or_indeterminate');
  assert.equal(nonIdemCalls, 0);

  let timeoutAborted = false;
  const hangManifest = manifestFor('hang_tool', { execution: { timeoutMs: 5000, cancellable: true, concurrentSafe: true } });
  const hangTool = hostTools.defineTool(hangManifest, (_args, context) => new Promise(() => {
    context.signal.addEventListener('abort', () => { timeoutAborted = true; });
  }));
  const hangDispatcher = hostTools.createProtocolToolDispatcher({ registry: hostTools.createToolRegistry([hangTool]) });
  const timedOut = await hangDispatcher.dispatch({ callId: 'c_to', tool: 'hang_tool', arguments: {}, timeoutMs: 30 }, { taskId: 't_to' });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error.code, 'timeout');
  assert.equal(timedOut.error.details.reason, 'timeout');
  assert.equal(timedOut.error.details.timeoutMs, 30);
  await sleep(10);
  assert.equal(timeoutAborted, true);

  let externalExecuted = false;
  let sawAbort = false;
  const slowManifest = manifestFor('slow_abort_tool', { execution: { timeoutMs: 5000, cancellable: true, concurrentSafe: true } });
  const slowTool = hostTools.defineTool(slowManifest, (_args, context) => new Promise((_resolve, reject) => {
    externalExecuted = true;
    const onAbort = () => {
      sawAbort = true;
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    };
    if (context.signal.aborted) onAbort();
    else context.signal.addEventListener('abort', onAbort, { once: true });
  }));
  const slowDispatcher = hostTools.createProtocolToolDispatcher({ registry: hostTools.createToolRegistry([slowTool]) });
  const controller = new AbortController();
  const cancelPromise = slowDispatcher.dispatch({ callId: 'c_ca', tool: 'slow_abort_tool', arguments: {} }, { taskId: 't_ca', signal: controller.signal });
  setTimeout(() => controller.abort(), 15);
  const cancelled = await cancelPromise;
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error.code, 'tool_cancelled');
  assert.equal(externalExecuted, true);
  assert.equal(sawAbort, true);
  const preAborted = await slowDispatcher.dispatch({ callId: 'c_pre', tool: 'slow_abort_tool', arguments: {} }, { taskId: 't_ca', signal: AbortSignal.abort() });
  assert.equal(preAborted.ok, false);
  assert.equal(preAborted.error.code, 'tool_cancelled');

  const throwingTool = hostTools.defineTool(manifestFor('throw_tool'), async () => {
    throw Object.assign(new Error('explicit deny'), { code: 'permission_denied' });
  });
  const invalidReturnTool = hostTools.defineTool(manifestFor('invalid_return_tool'), async () => 'not-a-result');
  const bigTool = hostTools.defineTool(manifestFor('big_tool'), async () => ({ ok: true, data: { big: 'x'.repeat(1000) } }));
  const miscRegistry = hostTools.createToolRegistry([throwingTool, invalidReturnTool, bigTool]);
  const miscDispatcher = hostTools.createProtocolToolDispatcher({ registry: miscRegistry, maxOutputBytes: 120 });
  const explicitDeny = await miscDispatcher.dispatch({ callId: 'c_ed', tool: 'throw_tool', arguments: {} }, { taskId: 't_m' });
  assert.equal(explicitDeny.ok, false);
  assert.equal(explicitDeny.error.code, 'permission_denied');
  assert.equal(explicitDeny.error.message, 'explicit deny');
  const invalidReturn = await miscDispatcher.dispatch({ callId: 'c_ir', tool: 'invalid_return_tool', arguments: {} }, { taskId: 't_m' });
  assert.equal(invalidReturn.ok, false);
  assert.equal(invalidReturn.error.code, 'tool_failed');
  const truncated = await miscDispatcher.dispatch({ callId: 'c_big', tool: 'big_tool', arguments: {} }, { taskId: 't_m' });
  assert.equal(truncated.ok, true);
  assert.equal(truncated.meta.truncated, true);
  assert.equal(truncated.data.truncated, true);
  assert.ok(Buffer.byteLength(truncated.data.preview, 'utf8') <= 120);

  const redactAudit = [];
  const redactEvents = [];
  const redactDispatcher = hostTools.createProtocolToolDispatcher({
    registry: hostTools.createToolRegistry([readTool]),
    audit: { append: (entry) => redactAudit.push(entry) },
    onEvent: (event) => redactEvents.push(event),
  });
  await redactDispatcher.dispatch({ callId: 'c_red', tool: 'read_tool', arguments: { path: 'a.txt', password: 'secret-audit-value' } }, { taskId: 't_red' });
  const callAudit = redactAudit.find((entry) => entry.type === 'tool_call');
  assert.equal(callAudit.arguments.password, '[REDACTED]');
  assert.equal(JSON.stringify(redactAudit).includes('secret-audit-value'), false, '审计不得泄漏敏感参数');
  assert.deepEqual(redactEvents.map((event) => event.type), ['tool_call', 'tool_result']);

  const resilientDispatcher = hostTools.createProtocolToolDispatcher({
    registry: hostTools.createToolRegistry([readTool]),
    audit: { append: () => { throw new Error('audit down'); } },
    onEvent: () => { throw new Error('event down'); },
  });
  const resilientResult = await resilientDispatcher.dispatch({ callId: 'c_res', tool: 'read_tool', arguments: {} }, { taskId: 't_res' });
  assert.equal(resilientResult.ok, true);
  assert.equal(resilientResult.data.read, true);
});
