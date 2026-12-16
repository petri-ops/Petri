/**
 * KERNEL-SDK-S2 HK-01 — 编排 Task API（默认开/可关/可换）+ 第二宿主 CLI 跨宿主验证。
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
const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));

function makeRunner() {
  const calls = [];
  const runner = async ({ task }) => {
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
      trace: [{ type: 'task_started', payload: { taskId: task.id } }, { type: 'task_completed', payload: {} }],
      artifacts: [{ id: `art:${task.id}`, kind: 'text' }],
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, costCNY: 0.001 },
      error: null,
    };
  };
  return { runner, calls };
}

test('S2 编排 Task API：chain/parallel/route/evaluator-optimizer + traceTree/成本归集', async () => {
  const orch = kernel.orchestration;
  assert.ok(orch && typeof orch.createTaskApi === 'function');
  assert.deepEqual([...orch.ORCHESTRATION_MODES].sort(), ['chain', 'evaluator-optimizer', 'orchestrator-workers', 'parallel', 'route'].sort());
  const { runner, calls } = makeRunner();
  const api = orch.createTaskApi({ runAgentTask: runner });
  assert.deepEqual(api.orchestratorConfig, { enabled: true, driver: 'builtin' });

  const chain = await api.runTask({
    id: 'parent-chain',
    goal: 'root',
    permissions: ['read'],
    orchestration: {
      mode: 'chain',
      subtasks: [{ id: 'a', goal: 'step-a' }, { id: 'b', goal: 'step-b' }],
    },
  });
  assert.equal(chain.status, 'completed');
  assert.equal(chain.orchestration.mode, 'chain');
  assert.equal(chain.subtasks.length, 2);
  assert.equal(chain.subtasks[0].output, 'out:parent-chain:a:step-a');
  assert.equal(chain.subtasks[1].output, 'out:parent-chain:b:out:parent-chain:a:step-a');
  assert.equal(chain.output, chain.subtasks[1].output);
  assert.equal(chain.usage.inputTokens, 20);
  assert.equal(chain.usage.outputTokens, 10);
  assert.ok(Math.abs(chain.usage.costCNY - 0.002) < 1e-9);
  assert.equal(chain.traceTree.subtasks.length, 2);
  assert.ok(chain.traceTree.subtasks.every((s) => s.events === 2 && s.traceId.startsWith('trace_parent-chain:sub:')));
  assert.ok(chain.evidence.every((item) => item.outputDigest && item.outputDigest.length === 64));

  const parallel = await api.runTask({
    id: 'parent-par',
    goal: 'root',
    orchestration: {
      mode: 'parallel',
      maxConcurrency: 2,
      subtasks: [{ id: 'x', goal: 'x' }, { id: 'y', goal: 'y' }, { id: 'z', goal: 'z' }],
    },
  });
  assert.equal(parallel.subtasks.length, 3);
  assert.equal(parallel.subtasks.map((s) => s.subtaskId).join(','), 'x,y,z');
  assert.match(parallel.output, /out:parent-par:x:x/);
  assert.match(parallel.output, /out:parent-par:z:z/);

  const routed = await api.runTask({
    id: 'parent-route',
    goal: 'root',
    route: 'b',
    orchestration: {
      mode: 'route',
      route: 'b',
      subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }],
    },
  });
  assert.equal(routed.subtasks.length, 1);
  assert.equal(routed.subtasks[0].subtaskId, 'b');
  assert.equal(routed.output, 'out:parent-route:b:b');

  const evalOpt = await api.runTask({
    id: 'parent-eval',
    goal: 'root',
    orchestration: {
      mode: 'evaluator-optimizer',
      subtasks: [{ id: 'worker', goal: 'draft' }, { id: 'evaluator', goal: 'review' }],
    },
  });
  assert.equal(evalOpt.subtasks[1].output, 'out:parent-eval:evaluator:out:parent-eval:worker:draft');
  assert.equal(evalOpt.output, evalOpt.subtasks[1].output);

  // 子任务上下文隔离：父 messages 不下发给子任务
  calls.length = 0;
  await api.runTask({
    id: 'parent-iso',
    goal: 'root',
    messages: [{ role: 'user', content: 'PARENT_SECRET_MESSAGE' }],
    orchestration: { mode: 'parallel', subtasks: [{ id: 'child', goal: 'child-goal' }] },
  });
  assert.equal(calls.length, 1);
  assert.ok(!JSON.stringify(calls[0]).includes('PARENT_SECRET_MESSAGE'));
});

test('S2 编排约束：权限收敛、预算、重复 id、冲突裁决、取消、可关、可换', async () => {
  const { runner } = makeRunner();
  const api = kernel.orchestration.createTaskApi({ runAgentTask: runner });

  await assert.rejects(
    () => api.runTask({
      id: 'p-ep', goal: 'g', permissions: ['read'],
      orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a', permissions: ['read', 'write'] }] },
    }),
    (err) => err.code === 'permission_escalation',
  );
  await assert.rejects(
    () => api.runTask({ id: 'p-budget', goal: 'g', orchestration: { mode: 'parallel', maxSubagents: 1, subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] } }),
    (err) => err.code === 'orchestration_budget_exceeded',
  );
  await assert.rejects(
    () => api.runTask({ id: 'p-dup', goal: 'g', orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }, { id: 'a', goal: 'b' }] } }),
    (err) => err.code === 'duplicate_subtask_id',
  );
  await assert.rejects(
    () => api.runTask({ id: 'p-mode', goal: 'g', orchestration: { mode: 'swarm-bad', subtasks: [{ id: 'a', goal: 'a' }] } }),
    (err) => err.code === 'invalid_orchestration_mode',
  );

  const conflict = await api.runTask({
    id: 'p-conflict', goal: 'g',
    orchestration: {
      mode: 'parallel',
      conflictPolicy: 'first',
      subtasks: [{ id: 'a', goal: 'x', outputKey: 'shared' }, { id: 'b', goal: 'y', outputKey: 'shared' }],
    },
  });
  assert.equal(conflict.conflicts.length, 1);
  assert.equal(conflict.conflicts[0].resolved, 'out:p-conflict:a:x');
  await assert.rejects(
    () => api.runTask({
      id: 'p-conflict-fail', goal: 'g',
      orchestration: { mode: 'parallel', conflictPolicy: 'fail', subtasks: [{ id: 'a', goal: 'x', outputKey: 'shared' }, { id: 'b', goal: 'y', outputKey: 'shared' }] },
    }),
    (err) => err.code === 'orchestration_conflict',
  );

  const controller = new AbortController();
  controller.abort();
  const cancelled = await api.runTask({
    id: 'p-cancel', goal: 'g',
    orchestration: { mode: 'chain', subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] },
  }, { config: { signal: controller.signal } });
  assert.equal(cancelled.status, 'cancelled');

  // 可关：orchestration=false → 单 Agent 跑 task 本身，不派发子任务
  let singleCalls = 0;
  const offApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => {
      singleCalls += 1;
      return { status: 'completed', output: `single:${task.id}:${task.goal}`, steps: 1, messages: [], iterations: [], loopRun: null, trace: [], artifacts: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costCNY: 0 }, error: null };
    },
    orchestratorConfig: false,
  });
  const offResult = await offApi.runTask({
    id: 'p-off', goal: 'simple',
    orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }] },
  });
  assert.equal(singleCalls, 1);
  assert.equal(offResult.output, 'single:p-off:simple');
  assert.equal(offResult.subtasks, undefined);

  // 可换：custom driver 被调用
  let customCalled = 0;
  const customApi = kernel.orchestration.createTaskApi({
    runAgentTask: runner,
    orchestratorConfig: { enabled: true, driver: 'custom' },
    orchestratorImpl: { runTask: async (task) => { customCalled += 1; return { status: 'completed', output: `custom:${task.id}`, subtasks: [], usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 } }; } },
  });
  const customRes = await customApi.runTask({ id: 'p-custom', goal: 'g', orchestration: { mode: 'parallel', subtasks: [{ id: 'a', goal: 'a' }] } });
  assert.equal(customCalled, 1);
  assert.equal(customRes.output, 'custom:p-custom');
  assert.throws(() => kernel.orchestration.createTaskApi({ runAgentTask: runner, orchestratorConfig: { enabled: true, driver: 'custom' } }), (err) => err.code === 'invalid_port');
});

function runCli(args, env = {}) {
  return spawnSync(process.execPath, [path.join(ROOT, 'host/packages/kernel-cli/cli.js'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 30000,
  });
}

test('S2 第二宿主 CLI：独立宿主跑通单任务/编排/状态导出，跨宿主同 Golden', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kernel-cli-'));
  try {
    const store = path.join(tmp, 'store.json');
    const stateOut = path.join(tmp, 'state.json');
    const single = runCli(['--goal', 'echo hello', '--tools', 'echo', '--auto-approve', '--json', '--store', store, '--state-out', stateOut]);
    assert.equal(single.status, 0, single.stderr || single.stdout);
    const out = JSON.parse(single.stdout.trim().split('\n').slice(-1)[0]);
    assert.equal(out.host, 'kernel-cli');
    assert.equal(out.kernelVersion, kernel.KERNEL_VERSION);
    assert.equal(out.status, 'completed');
    assert.equal(out.output, 'echo:echo hello');
    assert.equal(out.steps, 2);
    assert.equal(out.toolCalls, 1);
    assert.equal(out.usage.inputTokens > 0, true);
    assert.ok(out.traceTypes.includes('tool_called'));

    assert.ok(fs.existsSync(store));
    const stored = JSON.parse(fs.readFileSync(store, 'utf8'));
    assert.ok(Array.isArray(stored.tasks) && stored.tasks.length >= 1);
    assert.ok(fs.existsSync(stateOut));
    const stateEnvelope = JSON.parse(fs.readFileSync(stateOut, 'utf8'));
    assert.equal(stateEnvelope.schemaVersion, 1);
    const imported = kernel.state.importKernelState(stateEnvelope);
    assert.ok(imported.data.tasks.length >= 1);

    const orchestration = JSON.stringify({
      mode: 'parallel',
      subtasks: [
        { id: 'a', goal: 'echo a' },
        { id: 'b', goal: 'echo b' },
      ],
    });
    const orchOut = runCli(['--goal', 'root', '--tools', 'echo', '--auto-approve', '--json', '--store', store, '--orchestration', orchestration]);
    assert.equal(orchOut.status, 0, orchOut.stderr || orchOut.stdout);
    const orchResult = JSON.parse(orchOut.stdout.trim().split('\n').slice(-1)[0]);
    assert.equal(orchResult.status, 'completed');
    assert.equal(orchResult.orchestration.mode, 'parallel');
    assert.equal(orchResult.subtasks.length, 2);
    assert.equal(orchResult.toolCalls, 2);
    assert.ok(orchResult.traceTree.subtasks.length === 2);

    const offOut = runCli(['--goal', 'echo solo', '--tools', 'echo', '--auto-approve', '--json', '--store', store, '--no-orchestrator', '--orchestration', orchestration]);
    assert.equal(offOut.status, 0, offOut.stderr || offOut.stdout);
    const offResult = JSON.parse(offOut.stdout.trim().split('\n').slice(-1)[0]);
    assert.equal(offResult.status, 'completed');
    assert.equal(offResult.subtasks, undefined);

    // 审批默认拒绝（无 --auto-approve）：写类工具不执行
    const deny = runCli(['--goal', 'write note', '--tools', 'echo', '--json', '--store', store]);
    assert.equal(deny.status, 0, deny.stderr || deny.stdout);
    const denyResult = JSON.parse(deny.stdout.trim().split('\n').slice(-1)[0]);
    assert.equal(denyResult.status, 'completed');
    assert.equal(denyResult.toolCalls, 0);
    assert.ok(denyResult.traceTypes.includes('tool_denied'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S2 第二宿主独立性：CLI 只 require 内核包 + node 内置，不碰 Petri server/Express/Electron/DB', () => {
  const cli = read('host/packages/kernel-cli/cli.js');
  assert.ok(!/require\([^)]*(petri-server|shared-backend|express|electron|better-sqlite3)/.test(cli));
  assert.ok(cli.includes('../kernel/index.js') || cli.includes('../kernel'));
  assert.ok(fs.existsSync(path.join(ROOT, 'host/packages/kernel-cli/package.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'host/packages/kernel/orchestration/task-api.js')));
});
