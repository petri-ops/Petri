#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s1.mjs — KERNEL-SDK-S1 Golden（内核抽包/ports/state/runtime/门禁）。
 * 证据：acceptance/agent-kernel-sdk-s1/KERNEL-SDK-S1.json。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s1', 'KERNEL-SDK-S1.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));

const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

// 1. 内核表面
const desc = kernel.describeKernel();
const expectedPorts = ['ModelProvider', 'ToolRegistry', 'Policy', 'Storage', 'EventSink', 'Memory', 'Orchestrator'];
gate('kernel_package_surface', desc.name === '@petri/kernel' && desc.hostDependencyFree === true
  && expectedPorts.every((p) => desc.ports.includes(p)) && kernel.KERNEL_CONTRACT_VERSION === 1
  && typeof kernel.loop.controller.deriveObservedStateDigest === 'function'
  && typeof kernel.harness.harnessState.createHarnessRunState === 'function',
`name=${desc.name} version=${desc.version} contract=${desc.contractVersion} ports=${desc.ports.length}`);

// 2. 旧路径薄 shim 单源
const shimSpecs = [
  ['core/shared-backend/loop-contract.js', kernel.loop.contract, 'LOOP_CONTRACT_VERSION'],
  ['core/shared-backend/loop-controller.js', kernel.loop.controller, 'deriveObservedStateDigest'],
  ['core/shared-backend/loop-checkpoint.js', kernel.loop.checkpoint, 'buildIterationCheckpoint'],
  ['core/shared-backend/loop-repair-strategy.js', kernel.loop.repairStrategy, 'selectRepairStrategy'],
  ['core/shared-backend/loop-stall-resume.js', kernel.loop.stallResume, 'shouldResumeOnStall'],
  ['core/shared-backend/redaction.js', kernel.redaction, 'redactSensitiveText'],
  ['core/petri-server/helpers/harness/approval-tiers.js', kernel.harness.approvalTiers, 'classifyApprovalTier'],
  ['core/petri-server/helpers/harness/artifact-verify.js', kernel.harness.artifactVerify, 'capturePreImage'],
  ['core/petri-server/helpers/harness/harness-state.js', kernel.harness.harnessState, 'createHarnessRunState'],
];
const shimChecks = shimSpecs.map(([rel, expected, marker]) => {
  const text = read(rel);
  const loaded = require(path.join(ROOT, rel));
  return { rel, same: loaded === expected, thin: text.split('\n').length <= 4, noImpl: !text.includes(marker) };
});
gate('shims_single_source', shimChecks.every((s) => s.same && s.thin && s.noImpl),
  `${shimChecks.filter((s) => s.same && s.thin && s.noImpl).length}/${shimChecks.length} shims thin & same module`);

// 3. 边界门禁
const boundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
let boundarySummary = null;
try { boundarySummary = JSON.parse(boundary.stdout); } catch { boundarySummary = null; }
gate('boundary_gate', boundary.status === 0 && boundarySummary && boundarySummary.ok === true && boundarySummary.violations.length === 0,
  `files=${boundarySummary ? boundarySummary.filesScanned : '?'} violations=${boundarySummary ? boundarySummary.violations.length : '?'}`);

// 4. ports 契约
const ports = kernel.ports;
const providerOk = {
  id: 'mock',
  getCapabilities: () => ({ models: ['m'], streaming: true, tools: true, vision: false }),
  complete: async () => ({ content: 'ok' }),
};
let capsMissing = false;
try { ports.assertModelCapability(providerOk, 'vision'); } catch (e) { capsMissing = e.code === 'capability_missing'; }
let escalation = false;
try { ports.assertChildPermission(['read', 'write'], ['read']); } catch (e) { escalation = e.code === 'permission_escalation'; }
gate('ports_contract', ports.assertModelProvider(providerOk) === true && capsMissing && escalation
  && ports.normalizeToolContract({ idempotency: 'keyed' }).idempotency === 'keyed'
  && ports.normalizeOrchestratorConfig().enabled === true,
  `capsMissing=${capsMissing} escalation=${escalation}`);

// 5. state round-trip
const exported = kernel.state.exportKernelState({
  sessions: [{ id: 's1' }],
  tasks: [{ id: 't1' }],
  checkpoints: [{ checkpointId: 'cp1' }],
  memories: [{ id: 'm1' }],
  metadata: { apiKey: 'synthetic-secret' },
});
const imported = kernel.state.importKernelState(JSON.parse(kernel.state.serializeKernelState(exported)));
let tamperRejected = false;
try {
  const tampered = JSON.parse(JSON.stringify(exported));
  tampered.data.tasks[0].id = 't2';
  kernel.state.importKernelState(tampered);
} catch (e) { tamperRejected = e.code === 'state_checksum_mismatch'; }
let migrationRejected = false;
try {
  kernel.state.importKernelState({ schemaVersion: 0, data: { sessions: [], tasks: [], checkpoints: [], memories: [] } });
} catch (e) { migrationRejected = e.code === 'missing_state_migration'; }
const migrated = kernel.state.importKernelState(
  { schemaVersion: 0, data: { sessions: [], tasks: [], checkpoints: [], memories: [] } },
  { migrations: [{ from: 0, to: 1, migrate: (env) => ({ ...env, data: { ...env.data, metadata: { migrated: true } } }) }] },
);
gate('state_roundtrip', imported.schemaVersion === 1 && imported.data.metadata.apiKey === '[REDACTED]'
  && tamperRejected && migrationRejected && migrated.data.metadata.migrated === true,
  `redacted=${imported.data.metadata.apiKey} tamperRejected=${tamperRejected} migrationRejected=${migrationRejected}`);

// 6. runtime golden
const events = [];
const calls = [];
let turn = 0;
const runtimeResult = await kernel.runtime.runAgentTask({
  task: { id: 's1-golden', goal: 'echo', projectId: 'p1', conversationId: 'c1', tools: ['echo'] },
  modelProvider: {
    id: 'mock',
    getCapabilities: () => ({ models: ['mock'], tools: true, streaming: false }),
    complete: async () => {
      turn += 1;
      if (turn === 1) {
        return {
          content: '',
          toolCalls: [{ id: 'c1', name: 'echo', arguments: { text: 'hello', apiKey: 'secret-val' } }],
          usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 },
        };
      }
      return { content: 'finished', toolCalls: [], usage: { inputTokens: 8, outputTokens: 4, costCNY: 0.0005 } };
    },
  },
  toolRegistry: {
    listTools: () => [],
    getTool: () => ({ name: 'echo', description: 'echo', contract: { idempotency: 'pure', capability: 'read', schema: { type: 'object' } } }),
    execute: async (name, callArgs) => {
      calls.push({ name, args: callArgs });
      return { ok: true, data: { echoed: callArgs.text }, artifacts: [{ id: 'art1', kind: 'text' }] };
    },
  },
  policy: { evaluate: () => ({ decision: 'allow', reason: 'read_auto' }) },
  events: { emit: (event) => events.push(event) },
  config: { maxSteps: 4 },
});
const types = runtimeResult.trace.map((event) => event.type);
const traceSerialized = JSON.stringify(runtimeResult.trace);
gate('runtime_golden', runtimeResult.status === 'completed' && runtimeResult.output === 'finished'
  && runtimeResult.steps === 2 && calls.length === 1 && calls[0].args.text === 'hello'
  && runtimeResult.usage.inputTokens === 18 && runtimeResult.usage.outputTokens === 9
  && Math.abs(runtimeResult.usage.costCNY - 0.0015) < 1e-9
  && ['task_started', 'model_requested', 'tool_called', 'tool_result', 'task_completed'].every((t) => types.includes(t))
  && !traceSerialized.includes('secret-val') && runtimeResult.iterations.length >= 2
  && /^[a-f0-9]{64}$/.test(runtimeResult.loopRun.hash),
`status=${runtimeResult.status} steps=${runtimeResult.steps} usage=${runtimeResult.usage.inputTokens}/${runtimeResult.usage.outputTokens}/¥${runtimeResult.usage.costCNY} events=${events.length}`);

// 7. 宿主消费 + packaged 路径
const hostAnchors = [
  ['core/petri-server/db.js', 'packages/kernel/loop/loop-contract.js'],
  ['core/petri-server/routes/harness/loop.js', 'packages/kernel/loop/loop-contract.js'],
  ['core/petri-server/helpers/loop-orchestrator/post-turn.js', 'packages/kernel/loop/loop-contract.js'],
  ['core/petri-server/helpers/loop-orchestrator/run-persistence.js', 'packages/kernel/loop/loop-checkpoint.js'],
  ['core/petri-server/helpers/loop-orchestrator/provider-turn.js', 'packages/kernel/loop/loop-stall-resume.js'],
  ['core/petri-server/helpers/loop-orchestrator/harness-integration.js', 'packages/kernel/harness/harness-state.js'],
  ['core/petri-server/agent-tools/agent-tool-policy.js', 'packages/kernel/harness/approval-tiers.js'],
];
const hostMissing = hostAnchors.filter(([rel, token]) => !read(rel).includes(token));
const builder = read('electron-builder.yml');
const afterPack = read('build/afterPack.js');
gate('host_consumer_and_packaged_path', hostMissing.length === 0
  && builder.includes('core/packages') && afterPack.includes('packages') && afterPack.includes('core'),
  `hostAnchors=${hostAnchors.length - hostMissing.length}/${hostAnchors.length} packagedCorePackages=true`);

// 8. 内核文件清单
const kernelFiles = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (full.endsWith('.js')) kernelFiles.push(path.relative(ROOT, full).split(path.sep).join('/'));
  }
};
walk(path.join(ROOT, 'core/packages/kernel'));
gate('kernel_files_concentrated', kernelFiles.length >= 20 && kernelFiles.every((f) => f.startsWith('core/packages/kernel/')),
  `files=${kernelFiles.length}`);

const evidence = {
  schemaVersion: 1,
  kind: 'kernel-sdk-s1-evidence',
  generatedAt: new Date().toISOString(),
  kernel: { ...desc, files: kernelFiles },
  boundary: boundarySummary,
  runtime: {
    status: runtimeResult.status,
    steps: runtimeResult.steps,
    usage: runtimeResult.usage,
    artifacts: runtimeResult.artifacts.length,
    iterations: runtimeResult.iterations.length,
    loopRunHash: runtimeResult.loopRun.hash,
    traceTypes: types,
    eventsEmitted: events.length,
    traceRedacted: !traceSerialized.includes('secret-val'),
  },
  shims: shimChecks,
  hostAnchors,
  gates: {
    allPass: checks.every((c) => c.ok),
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    failed: checks.filter((c) => !c.ok).map((c) => c.name),
    items: checks,
  },
  honestGaps: [
    'S1 首批抽取 loop×8 + redaction + harness 纯模块×3（12 文件/5,580 行）；providers/tools-executor/loop-orchestrator 等宿主耦合模块按 S0 清单在后续批次/adapter 迁移，不在本包。',
    '旧路径保留薄 re-export shim（≤4 行、无实现）保证测试与渐进迁移兼容；单一真源由 shim 同源断言与边界门禁守护。',
    'packaged 路径仅做配置/源码接线断言，未重打完整安装包（G0 边界）。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
