/**
 * KERNEL-SDK-S1 HK-01 — 内核包抽取 / ports / state / runtime / 零宿主依赖门禁。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadKernel() {
  return require(path.join(ROOT, 'core/packages/kernel/index.js'));
}

test('S1 内核包表面 + 旧路径薄 shim 同源（无第二份实现）', () => {
  const kernel = loadKernel();
  assert.equal(kernel.KERNEL_CONTRACT_VERSION, 1);
  assert.match(kernel.KERNEL_VERSION, /^\d+\.\d+\.\d+/);
  const desc = kernel.describeKernel();
  assert.equal(desc.name, '@petri/kernel');
  for (const port of ['ModelProvider', 'ToolRegistry', 'Policy', 'Storage', 'EventSink', 'Memory', 'Orchestrator']) {
    assert.ok(desc.ports.includes(port), `describeKernel 缺 port ${port}`);
  }
  assert.equal(desc.hostDependencyFree, true);
  assert.equal(kernel.loop.contract.LOOP_CONTRACT_VERSION, 1);
  assert.equal(typeof kernel.loop.controller.deriveObservedStateDigest, 'function');
  assert.equal(typeof kernel.harness.approvalTiers.classifyApprovalTier, 'function');
  assert.equal(typeof kernel.harness.artifactVerify.capturePreImage, 'function');
  assert.equal(typeof kernel.harness.harnessState.createHarnessRunState, 'function');
  assert.equal(typeof kernel.redaction.redactSensitiveValue, 'function');

  const oldLoopContract = require(path.join(ROOT, 'core/shared-backend/loop-contract.js'));
  assert.equal(oldLoopContract, kernel.loop.contract, '旧路径 shim 必须与内核同源（同一模块对象）');
  const oldRedaction = require(path.join(ROOT, 'core/shared-backend/redaction.js'));
  assert.equal(oldRedaction, kernel.redaction);
  const oldHarness = require(path.join(ROOT, 'core/petri-server/helpers/harness/approval-tiers.js'));
  assert.equal(oldHarness, kernel.harness.approvalTiers);

  for (const [rel, implementationMarker] of [
    ['core/shared-backend/loop-contract.js', 'LOOP_CONTRACT_VERSION'],
    ['core/shared-backend/loop-controller.js', 'deriveObservedStateDigest'],
    ['core/shared-backend/loop-checkpoint.js', 'buildIterationCheckpoint'],
    ['core/shared-backend/redaction.js', 'redactSensitiveText'],
    ['core/petri-server/helpers/harness/approval-tiers.js', 'classifyApprovalTier'],
    ['core/petri-server/helpers/harness/artifact-verify.js', 'capturePreImage'],
    ['core/petri-server/helpers/harness/harness-state.js', 'createHarnessRunState'],
  ]) {
    const text = read(rel);
    assert.ok(text.split('\n').length <= 4, `${rel} 应为薄 shim（≤4 行）`);
    assert.match(text, /module\.exports = require\(/);
    assert.ok(!text.includes(implementationMarker), `${rel} 不得保留实现（${implementationMarker}）`);
  }
});

test('S1 零宿主依赖门禁：默认内核包 PASS；注入 express/process.env 负例 FAIL', () => {
  const script = path.join(ROOT, 'scripts/kernel-boundary-check.mjs');
  const ok = spawnSync(process.execPath, [script, '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);
  const summary = JSON.parse(ok.stdout);
  assert.ok(summary.filesScanned > 0);
  assert.equal(summary.violations.length, 0);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kernel-boundary-'));
  try {
    fs.writeFileSync(path.join(tmp, 'bad.js'), "const express = require('express');\nconst x = process.env.SECRET;\nfetch('https://x');\n");
    const bad = spawnSync(process.execPath, [script, '--json', `--root=${tmp}`], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(bad.status, 1, '禁止依赖/环境/网络直连应 FAIL');
    const parsed = JSON.parse(bad.stdout);
    assert.ok(parsed.violations.some((v) => v.includes('express')));
    assert.ok(parsed.violations.some((v) => v.includes('process.env')));
    assert.ok(parsed.violations.some((v) => v.includes('fetch')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S1 ports 契约校验：正/负例、能力协商与权限收敛', () => {
  const ports = loadKernel().ports;
  assert.equal(ports.MODEL_PROVIDER_PORT_VERSION, 1);
  const provider = {
    id: 'mock',
    getCapabilities: () => ({ models: ['m1'], streaming: true, tools: true, vision: false, contextWindow: 8192 }),
    complete: async () => ({ content: 'ok' }),
  };
  assert.equal(ports.assertModelProvider(provider), true);
  const caps = ports.getModelCapabilities(provider);
  assert.equal(caps.tools, true);
  assert.equal(ports.assertModelCapability(provider, 'tools'), true);
  assert.throws(() => ports.assertModelCapability(provider, 'vision'), (err) => err.code === 'capability_missing');
  assert.throws(() => ports.assertModelProvider({ id: 'x' }), (err) => err.code === 'invalid_port');

  const registry = {
    listTools: () => [],
    getTool: () => null,
    execute: async () => ({ ok: true }),
  };
  assert.equal(ports.assertToolRegistry(registry), true);
  const contract = ports.normalizeToolContract({ idempotency: 'keyed', capability: 'write', schema: { type: 'object' } });
  assert.equal(contract.idempotency, 'keyed');
  assert.equal(contract.audit, true);
  assert.throws(() => ports.normalizeToolContract({ idempotency: 'sideways' }), (err) => err.code === 'invalid_tool_contract');

  const policy = { evaluate: () => ({ decision: 'allow', reason: 'read' }) };
  assert.equal(ports.assertPolicy(policy), true);
  assert.deepEqual(ports.evaluatePolicy(policy, { tool: { name: 'read' }, args: {}, context: {} }), { decision: 'allow', reason: 'read' });
  assert.throws(() => ports.evaluatePolicy({ evaluate: () => ({ decision: 'maybe' }) }, {}), (err) => err.code === 'invalid_policy_decision');
  assert.equal(ports.assertChildPermission(['read', 'write'], ['read', 'write']), true);
  assert.throws(() => ports.assertChildPermission(['read', 'write'], ['read']), (err) => err.code === 'permission_escalation');
  assert.equal(ports.assertApprovalHandler({ requestApproval: async () => ({ approved: true }) }), true);

  assert.equal(ports.assertStorage({ get() {}, set() {}, delete() {}, list() {} }), true);
  assert.throws(() => ports.assertStorage({}), (err) => err.code === 'invalid_port');
  assert.equal(ports.assertEventSink({ emit() {} }), true);
  assert.equal(ports.assertMemory({ search() {}, writeFact() {}, forget() {} }), true);
  assert.deepEqual(ports.normalizeOrchestratorConfig(), { enabled: true, driver: 'builtin' });
  assert.deepEqual(ports.normalizeOrchestratorConfig(false), { enabled: false, driver: 'builtin' });
  assert.deepEqual(ports.normalizeOrchestratorConfig({ enabled: true, driver: 'custom' }), { enabled: true, driver: 'custom' });
});

test('S1 state 导出/导入：版本化、校验和防篡改、脱敏、迁移器', () => {
  const { state } = loadKernel();
  const envelope = state.exportKernelState({
    sessions: [{ id: 's1' }],
    tasks: [{ id: 't1', status: 'done' }],
    checkpoints: [{ checkpointId: 'cp1' }],
    memories: [{ id: 'm1', text: 'fact' }],
    metadata: { host: 'petri', apiKey: 'super-secret-value' },
  });
  assert.equal(envelope.schemaVersion, 1);
  assert.equal(state.KERNEL_STATE_SCHEMA_VERSION, 1);
  assert.match(envelope.checksum, /^[a-f0-9]{64}$/);
  assert.equal(envelope.data.metadata.apiKey, '[REDACTED]');
  const round = state.importKernelState(JSON.parse(state.serializeKernelState(envelope)));
  assert.equal(round.schemaVersion, 1);
  assert.deepEqual(round.data, envelope.data);

  const tampered = JSON.parse(JSON.stringify(envelope));
  tampered.data.tasks[0].status = 'failed';
  assert.throws(() => state.importKernelState(tampered), (err) => err.code === 'state_checksum_mismatch');
  assert.throws(() => state.importKernelState({ ...envelope, schemaVersion: 99 }), (err) => err.code === 'unsupported_state_schema_version');

  const legacy = { schemaVersion: 0, kernelVersion: '0.0.1', data: { sessions: [], tasks: [], checkpoints: [], memories: [] } };
  assert.throws(() => state.importKernelState(legacy), (err) => err.code === 'missing_state_migration');
  const migrated = state.importKernelState(legacy, {
    migrations: [{ from: 0, to: 1, migrate: (env) => ({ ...env, data: { ...env.data, metadata: { migratedFrom: 0 } } }) }],
  });
  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.data.metadata.migratedFrom, 0);
});

test('S1 kernel runtime：模型→工具→审批/策略→事件/成本/loop 记录闭环（含脱敏）', async () => {
  const { runtime } = loadKernel();
  const events = [];
  const toolCalls = [];
  let turn = 0;
  const provider = {
    id: 'mock-provider',
    getCapabilities: () => ({ models: ['mock-1'], streaming: false, tools: true, vision: false, contextWindow: 8192, costProfile: { unit: 'test' } }),
    complete: async () => {
      turn += 1;
      if (turn === 1) {
        return {
          content: '',
          toolCalls: [{ id: 'call_1', name: 'echo', arguments: { text: 'hello', apiKey: 'secret-token' } }],
          usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 },
        };
      }
      return { content: 'done', toolCalls: [], usage: { inputTokens: 8, outputTokens: 4, costCNY: 0.0005 } };
    },
  };
  const tool = {
    name: 'echo',
    description: 'echo text',
    contract: { idempotency: 'pure', capability: 'read', schema: { type: 'object' }, errorModel: 'structured', audit: true, replay: 'auto' },
    execute: async (args) => {
      toolCalls.push(args);
      return { ok: true, data: { echoed: args.text }, artifacts: [{ id: 'art_1', kind: 'text' }] };
    },
  };
  const registry = {
    listTools: () => [tool],
    getTool: (name) => (name === 'echo' ? tool : null),
    execute: async (name, args, ctx) => {
      assert.equal(name, 'echo');
      assert.ok(ctx.taskId);
      return tool.execute(args, ctx);
    },
  };
  const policy = { evaluate: () => ({ decision: 'allow', reason: 'read_auto' }) };
  const result = await runtime.runAgentTask({
    task: { id: 'task-1', goal: 'echo hello', projectId: 'p1', conversationId: 'c1', tools: ['echo'] },
    modelProvider: provider,
    toolRegistry: registry,
    policy,
    events: { emit: (event) => events.push(event) },
    config: { maxSteps: 4 },
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.output, 'done');
  assert.equal(result.steps, 2);
  assert.equal(toolCalls.length, 1);
  assert.deepEqual(toolCalls[0], { text: 'hello', apiKey: 'secret-token' });
  assert.equal(result.usage.inputTokens, 18);
  assert.equal(result.usage.outputTokens, 9);
  assert.ok(Math.abs(result.usage.costCNY - 0.0015) < 1e-9);
  assert.deepEqual(result.artifacts.map((a) => a.id), ['art_1']);
  const types = result.trace.map((e) => e.type);
  for (const expected of ['task_started', 'model_requested', 'tool_called', 'tool_result', 'task_completed']) {
    assert.ok(types.includes(expected), `trace 缺 ${expected}`);
  }
  assert.ok(events.length >= result.trace.length - 1);
  assert.ok(!JSON.stringify(result.trace).includes('secret-token'), 'trace 事件必须脱敏');
  assert.ok(result.iterations.length >= 2, '应记录 loop iterations');
  assert.equal(result.loopRun.loopStatus, 'running');
  assert.match(result.loopRun.hash, /^[a-f0-9]{64}$/);

  // 能力协商：provider 无 tools 能力 → capability_missing
  const noToolsProvider = { id: 'no-tools', getCapabilities: () => ({ tools: false }), complete: async () => ({ content: 'x' }) };
  await assert.rejects(
    () => runtime.runAgentTask({ task: { id: 't2', goal: 'x', tools: ['echo'] }, modelProvider: noToolsProvider, toolRegistry: registry, policy, events: { emit() {} } }),
    (err) => err.code === 'capability_missing',
  );

  // 审批拒绝：不执行工具、记录 tool_denied，不泄漏权限
  let executed = 0;
  const denyingPolicy = { evaluate: () => ({ decision: 'approval', reason: 'write_requires_approval' }) };
  const denyResult = await runtime.runAgentTask({
    task: { id: 'task-2', goal: 'write', tools: ['echo'] },
    modelProvider: { id: 'p', getCapabilities: () => ({ tools: true }), complete: async () => ({ content: '', toolCalls: [{ id: 'c', name: 'echo', arguments: {} }], usage: { inputTokens: 1, outputTokens: 1 } }) },
    toolRegistry: { ...registry, execute: async () => { executed += 1; return { ok: true }; } },
    policy: denyingPolicy,
    approval: { requestApproval: async () => ({ approved: false, reason: 'owner_denied' }) },
    events: { emit() {} },
    config: { maxSteps: 1 },
  });
  assert.equal(executed, 0);
  assert.equal(denyResult.status, 'max_steps');
  assert.ok(denyResult.trace.some((e) => e.type === 'tool_denied' && e.payload.error === 'permission_denied'));

  // 取消信号
  const controller = new AbortController();
  controller.abort();
  const cancelled = await runtime.runAgentTask({
    task: { id: 'task-3', goal: 'x' },
    modelProvider: provider,
    toolRegistry: registry,
    policy,
    events: { emit() {} },
    config: { maxSteps: 2, signal: controller.signal },
  });
  assert.equal(cancelled.status, 'cancelled');
});

test('S1 宿主消费：Petri 生产代码直接 require 内核包（loop/harness 路径迁移）', () => {
  const anchors = [
    ['core/petri-server/db.js', 'packages/kernel/loop/loop-contract.js'],
    ['core/petri-server/routes/harness/loop.js', 'packages/kernel/loop/loop-contract.js'],
    ['core/petri-server/helpers/loop-orchestrator/post-turn.js', 'packages/kernel/loop/loop-contract.js'],
    ['core/petri-server/helpers/loop-orchestrator/run-persistence.js', 'packages/kernel/loop/loop-checkpoint.js'],
    ['core/petri-server/helpers/loop-orchestrator/provider-turn.js', 'packages/kernel/loop/loop-stall-resume.js'],
    ['core/petri-server/helpers/loop-orchestrator/harness-integration.js', 'packages/kernel/harness/harness-state.js'],
    ['core/petri-server/agent-tools/agent-tool-policy.js', 'packages/kernel/harness/approval-tiers.js'],
  ];
  for (const [rel, token] of anchors) {
    assert.ok(read(rel).includes(token), `${rel} 应直接消费 ${token}`);
  }
  assert.match(read('electron-builder.yml'), /core\/packages/);
});
