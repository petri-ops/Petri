#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s2.mjs — KERNEL-SDK-S2 Golden（编排 Task API + 第二宿主 CLI 跨宿主）。
 * 证据：acceptance/agent-kernel-sdk-s2/KERNEL-SDK-S2.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s2', 'KERNEL-SDK-S2.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s2-'));

function stubRunner() {
  const calls = [];
  const run = async ({ task }) => {
    calls.push({ id: task.id, goal: task.goal, messages: task.messages || [], permissions: task.permissions });
    const lastUser = (task.messages || []).filter((m) => m.role === 'user').slice(-1)[0];
    const input = lastUser ? String(lastUser.content) : String(task.goal || '');
    return {
      status: 'completed',
      output: `out:${task.id}:${input}`,
      steps: 1,
      messages: task.messages || [],
      iterations: [],
      loopRun: null,
      trace: [{ type: 'task_started' }, { type: 'task_completed' }],
      artifacts: [{ id: `art:${task.id}` }],
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, costCNY: 0.001 },
      error: null,
    };
  };
  return { run, calls };
}

function runCli(cliArgs) {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'core/packages/kernel-cli/cli.js'), ...cliArgs], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  let parsed = null;
  try { parsed = JSON.parse(String(res.stdout || '').trim().split('\n').slice(-1)[0]); } catch { parsed = null; }
  return { res, parsed };
}

try {
  const orch = kernel.orchestration;
  const { run, calls } = stubRunner();
  const api = orch.createTaskApi({ runAgentTask: run });

  // 1. 模式 + traceTree + 成本归集
  const chain = await api.runTask({ id: 'p-chain', goal: 'root', orchestration: { mode: 'chain', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } });
  const parallel = await api.runTask({ id: 'p-par', goal: 'root', orchestration: { mode: 'parallel', maxConcurrency: 2, subtasks: [{ id: 'x', goal: 'x' }, { id: 'y', goal: 'y' }] } });
  const route = await api.runTask({ id: 'p-route', goal: 'root', orchestration: { mode: 'route', route: 'b', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } });
  const evalOpt = await api.runTask({ id: 'p-eval', goal: 'root', orchestration: { mode: 'evaluator-optimizer', subtasks: [{ id: 'w', goal: 'draft' }, { id: 'e', goal: 'review' }] } });
  gate('orchestration_modes', chain.status === 'completed' && chain.subtasks.length === 2
    && chain.subtasks[1].output.endsWith(chain.subtasks[0].output)
    && chain.usage.inputTokens === 20 && Math.abs(chain.usage.costCNY - 0.002) < 1e-9
    && chain.traceTree.subtasks.length === 2 && chain.evidence.every((e) => /^[a-f0-9]{64}$/.test(e.outputDigest))
    && parallel.subtasks.length === 2 && parallel.output.includes('out:p-par:x:x') && parallel.output.includes('out:p-par:y:y')
    && route.subtasks.length === 1 && route.subtasks[0].subtaskId === 'b'
    && evalOpt.subtasks[1].output.endsWith(evalOpt.subtasks[0].output),
  `chain=${chain.status} parallel=${parallel.subtasks.length} route=${route.subtasks[0].subtaskId} evalOpt=${evalOpt.subtasks.length}`);

  // 2. 权限收敛/预算/重复 id/非法模式
  const rejects = [];
  for (const [task, code] of [
    [{ id: 'e1', goal: 'g', permissions: ['read'], orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a', permissions: ['read', 'write'] }] } }, 'permission_escalation'],
    [{ id: 'e2', goal: 'g', orchestration: { mode: 'parallel', maxSubagents: 1, subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } }, 'orchestration_budget_exceeded'],
    [{ id: 'e3', goal: 'g', orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }, { id: 'a', goal: 'b' }] } }, 'duplicate_subtask_id'],
    [{ id: 'e4', goal: 'g', orchestration: { mode: 'bad-mode', subtasks: [{ id: 'a', goal: 'a' }] } }, 'invalid_orchestration_mode'],
  ]) {
    let actual = 'no-error';
    try { await api.runTask(task); } catch (error) { actual = error.code || 'error'; }
    rejects.push({ expected: code, actual, ok: actual === code });
  }
  gate('orchestration_constraints', rejects.every((r) => r.ok), rejects.map((r) => `${r.expected}=${r.actual}`).join(','));

  // 3. 冲突裁决/取消/可关/可换 + 上下文隔离
  const conflict = await api.runTask({ id: 'p-c', goal: 'g', orchestration: { mode: 'parallel', conflictPolicy: 'first', subtasks: [{ id: 'a', goal: 'x', outputKey: 'k' }, { id: 'b', goal: 'y', outputKey: 'k' }] } });
  let conflictFail = false;
  try { await api.runTask({ id: 'p-cf', goal: 'g', orchestration: { mode: 'parallel', conflictPolicy: 'fail', subtasks: [{ id: 'a', goal: 'x', outputKey: 'k' }, { id: 'b', goal: 'y', outputKey: 'k' }] } }); } catch (e) { conflictFail = e.code === 'orchestration_conflict'; }
  const ctrl = new AbortController(); ctrl.abort();
  const cancelled = await api.runTask({ id: 'p-x', goal: 'g', orchestration: { mode: 'chain', subtasks: [{ id: 'a', goal: 'a' }] } }, { config: { signal: ctrl.signal } });
  let singleCalls = 0;
  const offApi = orch.createTaskApi({ runAgentTask: async ({ task }) => { singleCalls += 1; return { status: 'completed', output: `single:${task.goal}`, steps: 1, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 }, trace: [], artifacts: [] }; }, orchestratorConfig: false });
  const off = await offApi.runTask({ id: 'p-off', goal: 'simple', orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }] } });
  let customCalls = 0;
  const customApi = orch.createTaskApi({ runAgentTask: run, orchestratorConfig: { enabled: true, driver: 'custom' }, orchestratorImpl: { runTask: async (task) => { customCalls += 1; return { status: 'completed', output: `custom:${task.id}` }; } } });
  const custom = await customApi.runTask({ id: 'p-custom', goal: 'g', orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }] } });
  calls.length = 0;
  await api.runTask({ id: 'p-iso', goal: 'root', messages: [{ role: 'user', content: 'PARENT_SECRET' }], orchestration: { mode: 'parallel', subtasks: [{ id: 'c', goal: 'child' }] } });
  const isolated = !JSON.stringify(calls).includes('PARENT_SECRET');
  gate('conflict_cancel_disable_replace_isolation', conflict.conflicts.length === 1 && conflictFail
    && cancelled.status === 'cancelled' && singleCalls === 1 && off.output === 'single:simple' && off.subtasks === undefined
    && customCalls === 1 && custom.output === 'custom:p-custom' && isolated,
  `conflict=${conflict.conflicts.length} cancel=${cancelled.status} disabledSingle=${singleCalls} custom=${customCalls} isolated=${isolated}`);

  // 4. CLI 单任务（跨宿主 parity）
  const store = path.join(tmp, 'store.json');
  const stateOut = path.join(tmp, 'state.json');
  const single = runCli(['--goal', 'echo hello', '--tools', 'echo', '--auto-approve', '--json', '--store', store, '--state-out', stateOut]);
  const singleOut = single.parsed;
  const directProvider = {
    id: 'parity-mock',
    getCapabilities: () => ({ models: ['mock-1'], tools: true, streaming: false }),
    complete: async ({ messages, tools, metadata }) => {
      const last = messages[messages.length - 1] || {};
      const userIds = messages.filter((m) => m.role === 'user');
      const goal = userIds.length ? String(userIds[userIds.length - 1].content || '') : '';
      if (last.role === 'tool') {
        const parsed = JSON.parse(String(last.content || '{}'));
        if (parsed && parsed.ok && parsed.data && typeof parsed.data.echoed === 'string') return { content: `echo:${parsed.data.echoed}`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
        return { content: `denied:${goal}`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
      }
      if (Array.isArray(tools) && tools.length) {
        const toolName = tools.some((t) => t.name === 'echo') ? 'echo' : tools[0].name;
        return { content: '', toolCalls: [{ id: `call_${metadata && metadata.step ? metadata.step : 1}`, name: toolName, arguments: { text: goal } }], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
      }
      return { content: `done:${goal}`, usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
    },
  };
  const direct = await kernel.runtime.runAgentTask({
    task: { id: 'parity-direct', goal: 'echo hello', projectId: 'kernel-cli', conversationId: 'kernel-cli', tools: ['echo'], permissions: ['read', 'write'] },
    modelProvider: directProvider,
    toolRegistry: {
      listTools: () => [],
      getTool: (name) => (name === 'echo' ? { name: 'echo', contract: { idempotency: 'pure', capability: 'read', schema: { type: 'object' } } } : null),
      execute: async (name, callArgs) => ({ ok: true, data: { echoed: String(callArgs.text || '') }, artifacts: [] }),
    },
    policy: { evaluate: () => ({ decision: 'allow', reason: 'parity' }) },
    events: { emit() {} },
    config: { maxSteps: 8, host: 'kernel-cli', traceId: 'trace_parity-direct' },
  });
  const directToolCalls = direct.trace.filter((e) => e.type === 'tool_result').length;
  gate('cli_golden_cross_host', single.res.status === 0 && singleOut && singleOut.host === 'kernel-cli'
    && singleOut.kernelVersion === kernel.KERNEL_VERSION && singleOut.status === direct.status
    && singleOut.output === direct.output && singleOut.steps === direct.steps
    && singleOut.toolCalls === directToolCalls && singleOut.usage.costCNY === direct.usage.costCNY
    && singleOut.toolCalls === 1 && singleOut.steps === 2,
  `cli=${singleOut ? `${singleOut.status}:${singleOut.output}:tools=${singleOut.toolCalls}` : 'parse-fail'} direct=${direct.status}:${direct.output}:tools=${directToolCalls}`);

  // 5. CLI 编排
  const orchestration = JSON.stringify({ mode: 'parallel', subtasks: [{ id: 'a', goal: 'echo a' }, { id: 'b', goal: 'echo b' }] });
  const orchCli = runCli(['--goal', 'root', '--tools', 'echo', '--auto-approve', '--json', '--store', store, '--orchestration', orchestration]);
  const offCli = runCli(['--goal', 'echo solo', '--tools', 'echo', '--auto-approve', '--json', '--store', store, '--no-orchestrator', '--orchestration', orchestration]);
  const denyCli = runCli(['--goal', 'write note', '--tools', 'echo', '--json', '--store', store]);
  gate('cli_orchestration', orchCli.res.status === 0 && orchCli.parsed && orchCli.parsed.status === 'completed'
    && orchCli.parsed.orchestration.mode === 'parallel' && orchCli.parsed.subtasks.length === 2
    && orchCli.parsed.toolCalls === 2 && orchCli.parsed.traceTree.subtasks.length === 2
    && offCli.parsed && offCli.parsed.status === 'completed' && offCli.parsed.subtasks === undefined
    && denyCli.parsed && denyCli.parsed.status === 'completed' && denyCli.parsed.toolCalls === 0
    && denyCli.parsed.traceTypes.includes('tool_denied'),
  `orch=${orchCli.parsed ? `${orchCli.parsed.status}/${orchCli.parsed.subtasks.length}/${orchCli.parsed.toolCalls}` : 'fail'} offSub=${offCli.parsed ? String(offCli.parsed.subtasks) : 'fail'} denyTools=${denyCli.parsed ? denyCli.parsed.toolCalls : 'fail'}`);

  // 6. state portability
  const envelope = JSON.parse(fs.readFileSync(stateOut, 'utf8'));
  const imported = kernel.state.importKernelState(envelope);
  const storedPlain = JSON.parse(fs.readFileSync(store, 'utf8'));
  gate('state_portability', envelope.schemaVersion === 1 && /^[a-f0-9]{64}$/.test(envelope.checksum)
    && imported.data.tasks.length >= 1 && imported.data.tasks[0].id === 'cli-'.concat(imported.data.tasks[0].id.slice(4))
    && storedPlain.tasks.length >= 1 && envelope.data.metadata.host === 'kernel-cli',
  `stateSchema=${envelope.schemaVersion} tasks=${imported.data.tasks.length} checksum=${Boolean(envelope.checksum)}`);

  // 7. CLI 宿主独立性
  const cliSrc = read('core/packages/kernel-cli/cli.js');
  gate('cli_host_independent', !/require\([^)]*(?:petri-server|shared-backend|express|electron|better-sqlite3)/.test(cliSrc)
    && cliSrc.includes("require('../kernel/index.js')")
    && fs.existsSync(path.join(ROOT, 'core/packages/kernel-cli/package.json')),
  'only @petri/kernel + node builtins');

  // 8. 共享 ports 契约 + 边界门禁
  const boundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const boundarySummary = JSON.parse(boundary.stdout || '{}');
  const desc = kernel.describeKernel();
  gate('shared_contract_and_boundary', desc.ports.includes('Orchestrator') && desc.hostDependencyFree === true
    && boundary.status === 0 && boundarySummary.ok === true && boundarySummary.violations.length === 0
    && boundarySummary.filesScanned >= 30,
  `ports=${desc.ports.length} boundaryFiles=${boundarySummary.filesScanned} violations=${boundarySummary.violations ? boundarySummary.violations.length : '?'}`);

  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-s2-evidence',
    generatedAt: new Date().toISOString(),
    orchestration: {
      modes: [...orch.ORCHESTRATION_MODES],
      chain: { status: chain.status, subtasks: chain.subtasks.length, usage: chain.usage },
      parallel: { status: parallel.status, subtasks: parallel.subtasks.length },
      route: { status: route.status, selected: route.subtasks.map((s) => s.subtaskId) },
      evaluatorOptimizer: { status: evalOpt.status, subtasks: evalOpt.subtasks.length },
      constraints: rejects,
      conflict: conflict.conflicts,
      cancelled: cancelled.status,
      disabledSingleCalls: singleCalls,
      customCalls,
      contextIsolated: isolated,
      traceTree: chain.traceTree,
    },
    secondHost: {
      host: 'kernel-cli',
      cliPath: 'core/packages/kernel-cli/cli.js',
      single: singleOut,
      directRuntime: { status: direct.status, output: direct.output, steps: direct.steps, toolCalls: directToolCalls, usage: direct.usage },
      orchestration: orchCli.parsed,
      disabledOrchestration: { status: offCli.parsed ? offCli.parsed.status : null, hasSubtasks: Boolean(offCli.parsed && offCli.parsed.subtasks) },
      deniedDefault: denyCli.parsed ? { status: denyCli.parsed.status, toolCalls: denyCli.parsed.toolCalls, traceTypes: denyCli.parsed.traceTypes } : null,
      stateEnvelopeSchema: envelope.schemaVersion,
      stateChecksum: Boolean(envelope.checksum),
    },
    boundary: boundarySummary,
    gates: {
      allPass: checks.every((c) => c.ok),
      passed: checks.filter((c) => c.ok).length,
      total: checks.length,
      failed: checks.filter((c) => !c.ok).map((c) => c.name),
      items: checks,
    },
    honestGaps: [
      'S2 第二宿主使用 mock ModelProvider（确定性脚本化）；真实 Provider 依赖外部凭据/网络，条件到位再测并如实登记（不伪造）。',
      'LLM 驱动的自动规划（由模型自行拆分 subtasks）未在本包启用：编排 spec 由任务/宿主提供（模式覆盖 chain/route/parallel/orchestrator-workers/evaluator-optimizer），后续可接模型规划器。',
      'CLI 为最小 demo（echo 工具 + 文件存储），不追求完整产品功能；S3 对外 SDK 面另行推进。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
