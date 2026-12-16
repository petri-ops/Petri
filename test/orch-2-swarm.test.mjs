/**
 * ORCH-2 HK-01 — swarm 扩展（Q5 路线 A）：ADR/硬上限/运行期动态 spawn/角色/权限交集/汇总冲突/重试/预算耗尽/深度终止/取消/血缘 + 协议回环 E2E。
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
import {
  TASK_ORCHESTRATION_FEATURE,
  SWARM_MODE,
  SWARM_HARD_LIMITS,
  normalizeProtocolOrchestration,
} from '../scripts/kernel-protocol-orchestration.mjs';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kernel = require_(path.join(ROOT, 'host/packages/kernel/index.js'));
const { createHostProtocolClient } = require_(path.join(ROOT, 'host/packages/host-protocol/index.js'));
const swarmMod = require_(path.join(ROOT, 'host/packages/kernel/orchestration/swarm.js'));
const SERVER_SCRIPT = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const SCHEMA_PATH = path.join(ROOT, 'host/packages/kernel/sdk/protocol.v1.schema.json');
const FREEZE_PATH = path.join(ROOT, 'host/packages/kernel/sdk/protocol.v1.freeze.json');
const ALLOWED_EVENT_TYPES = new Set(['task_started', 'model_requested', 'tool_called', 'tool_call', 'tool_result', 'tool_denied', 'task_completed', 'task_failed', 'task_cancelled']);

function startServer({ token, stateFile }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_SCRIPT, '--port', '0', '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('orch-2 loopback server startup timeout'));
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
      reject(new Error(`orch-2 loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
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

function assertContiguous(events) {
  assert.deepEqual(events.map((event) => event.seq), Array.from({ length: events.length }, (_, index) => index + 1));
  for (const event of events) assert.ok(ALLOWED_EVENT_TYPES.has(event.type), `unexpected event type: ${event.type}`);
}

function okResult(task, extra = {}) {
  return {
    status: 'completed',
    output: `out:${task.id}`,
    steps: 1,
    trace: [{ type: 'model_requested' }, { type: 'task_completed' }],
    artifacts: [],
    usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 },
    error: null,
    ...extra,
  };
}

test('ORCH-2 ADR/Q5 规范化与硬上限：路线 A、swarm 12/3 夹紧、角色/权限、schema 不变', () => {
  const adr = fs.readFileSync(path.join(ROOT, 'docs/orch-2-swarm-adr-2026-12-15.md'), 'utf8');
  for (const needle of ['路线 A', 'PROTO-2', 'maxSubagents=12', 'maxConcurrency=3', '动态子 Agent', '可审计血缘', '不改 protocol v1']) {
    assert.ok(adr.includes(needle), `ADR missing ${needle}`);
  }
  assert.equal(kernel.orchestration.SWARM_MODE, 'swarm');
  assert.deepEqual({ ...kernel.orchestration.SWARM_HARD_LIMITS }, { maxSubagents: 12, maxConcurrency: 3 });
  assert.equal(SWARM_MODE, 'swarm');
  assert.deepEqual({ ...SWARM_HARD_LIMITS }, { maxSubagents: 12, maxConcurrency: 3 });
  assert.equal(kernel.orchestration.ORCHESTRATION_MODES.length, 5, '旧 5 模式列表保持兼容');

  const defaults = normalizeProtocolOrchestration({ swarm: { roles: [{ id: 'worker' }] }, subtasks: [{ id: 'seed', goal: 'g' }] });
  assert.equal(defaults.mode, 'swarm');
  assert.equal(defaults.maxSubagents, 12);
  assert.equal(defaults.maxConcurrency, 3);
  assert.equal(defaults.conflictPolicy, 'first');
  const loosened = normalizeProtocolOrchestration({ mode: 'swarm', maxSubagents: 99, maxConcurrency: 99, subtasks: [{ id: 'seed', goal: 'g' }] });
  assert.equal(loosened.maxSubagents, 12, '请求不能放宽 swarm maxSubagents 硬上限');
  assert.equal(loosened.maxConcurrency, 3, '请求不能放宽 swarm maxConcurrency 硬上限');
  const tightened = normalizeProtocolOrchestration({ mode: 'swarm', maxSubagents: 4, maxConcurrency: 1, subtasks: [{ id: 'seed', goal: 'g' }] });
  assert.equal(tightened.maxSubagents, 4);
  assert.equal(tightened.maxConcurrency, 1);
  const nonSwarm = normalizeProtocolOrchestration({ mode: 'parallel', maxSubagents: 99, maxConcurrency: 99, subtasks: [{ id: 'a' }] });
  assert.equal(nonSwarm.maxSubagents, 8, '非 swarm 保持 ORCH-1 硬上限 8/2');
  assert.equal(nonSwarm.maxConcurrency, 2);

  const roleNorm = normalizeProtocolOrchestration({
    mode: 'swarm',
    subtasks: [{ id: 'seed', goal: 'g', maxSteps: 99 }],
    swarm: { roles: [{ id: 'worker', permissions: ['read', 'exec'], maxSteps: 99 }] },
  }, { parentPermissions: ['read', 'write'], parentMaxSteps: 4 });
  assert.deepEqual(roleNorm.swarm.roles[0].permissions, ['read'], '角色权限与父任务取交集');
  assert.equal(roleNorm.swarm.roles[0].maxSteps, 4, '角色 maxSteps 受父约束');
  assert.equal(roleNorm.subtasks[0].maxSteps, 4);

  for (const bad of [
    { mode: 'swarm', swarm: [] , subtasks: [{ id: 'seed' }] },
    { mode: 'parallel', swarm: { roles: [] }, subtasks: [{ id: 'seed' }] },
    { mode: 'swarm', swarm: { roles: {} }, subtasks: [{ id: 'seed' }] },
  ]) {
    assert.throws(() => normalizeProtocolOrchestration(bad), (error) => error.code === 'invalid_orchestration_spec');
  }
  const specSrc = swarmMod.validateSwarmSpec({ mode: 'swarm', subtasks: [{ id: 's1', goal: 'g' }, { id: 's2', goal: 'g' }], maxSubagents: 99 });
  assert.equal(specSrc.maxSubagents, 12);
  assert.throws(() => swarmMod.validateSwarmSpec({ mode: 'swarm', subtasks: Array.from({ length: 13 }, (_, index) => ({ id: `s${index}`, goal: 'g' })), maxSubagents: 99 }), (error) => error.code === 'orchestration_budget_exceeded');
  assert.throws(() => swarmMod.validateSwarmSpec({ mode: 'swarm', subtasks: [{ id: 'seed', goal: 'g', role: 'ghost' }] }), (error) => error.code === 'invalid_swarm_role');
  assert.throws(() => swarmMod.validateSwarmSpec({ mode: 'swarm', subtasks: [{ id: 'a' }, { id: 'a' }] }), (error) => error.code === 'duplicate_subtask_id');
  assert.throws(() => swarmMod.validateSwarmSpec({ mode: 'swarm', subtasks: [{ id: 'seed', goal: 'g' }], maxSubagents: 1, ...{ subtasks: [{ id: 'a' }, { id: 'b' }] } }), (error) => error.code === 'orchestration_budget_exceeded');
  assert.equal(TASK_ORCHESTRATION_FEATURE, 'task_orchestration');
  const schemaSha = crypto.createHash('sha256').update(fs.readFileSync(SCHEMA_PATH)).digest('hex');
  assert.equal(schemaSha, JSON.parse(fs.readFileSync(FREEZE_PATH, 'utf8')).schemaSha256);
  assert.equal(schemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
});

test('ORCH-2 swarm 核心：运行期动态 spawn/角色/权限交集/并发/汇总/冲突/审计血缘', { timeout: 30000 }, async () => {
  const seen = [];
  let active = 0;
  let maxActive = 0;
  const api = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task, config }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      seen.push({ id: task.id, goal: task.goal, role: task.role, permissions: task.permissions, tools: task.tools, messages: task.messages, maxSteps: config.maxSteps });
      await new Promise((resolve) => setTimeout(resolve, 12));
      active -= 1;
      if (task.goal === 'seed') {
        return okResult(task, { output: JSON.stringify({ spawn: [{ id: 'dyn1', role: 'worker', goal: 'child1' }, { id: 'dyn2', role: 'worker', goal: 'child2', permissions: ['read', 'write', 'exec'] }] }) });
      }
      if (task.goal === 'child1') {
        return okResult(task, { output: JSON.stringify({ spawn: [{ id: 'dyn3', role: 'worker', goal: 'grandchild' }] }) });
      }
      return okResult(task, { output: `out:${task.goal}` });
    },
  });
  const result = await api.runTask({
    id: 'swarm-core',
    goal: 'root',
    tools: ['echo'],
    permissions: ['read', 'write'],
    orchestration: {
      mode: 'swarm',
      subtasks: [{ id: 'seed', goal: 'seed', role: 'planner' }],
      swarm: {
        roles: [
          { id: 'planner', instructions: 'plan the swarm', maxRetries: 0 },
          { id: 'worker', instructions: 'execute task', permissions: ['read'], tools: ['echo'], maxSteps: 99, maxRetries: 0 },
        ],
        maxRetries: 0,
        maxDepth: 2,
      },
    },
  }, { config: { maxSteps: 4 } });
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.subtasks.map((item) => item.subtaskId), ['seed', 'dyn1', 'dyn2', 'dyn3']);
  assert.deepEqual(result.subtasks.map((item) => item.origin), ['seed', 'dynamic', 'dynamic', 'dynamic']);
  assert.deepEqual(result.subtasks.map((item) => item.parentAgentId), [null, 'seed', 'seed', 'dyn1']);
  assert.deepEqual(result.subtasks.map((item) => item.depth), [0, 1, 1, 2]);
  assert.deepEqual(result.subtasks.map((item) => item.role), ['planner', 'worker', 'worker', 'worker']);
  assert.ok(result.subtasks.every((item) => item.status === 'completed' && item.attempts === 1));
  assert.deepEqual(result.lineage, [
    { parentAgentId: 'seed', childAgentId: 'dyn1', role: 'worker', depth: 1, origin: 'dynamic' },
    { parentAgentId: 'seed', childAgentId: 'dyn2', role: 'worker', depth: 1, origin: 'dynamic' },
    { parentAgentId: 'dyn1', childAgentId: 'dyn3', role: 'worker', depth: 2, origin: 'dynamic' },
  ]);
  assert.equal(result.traceTree.mode, 'swarm');
  assert.equal(result.traceTree.subtasks.length, 4);
  assert.deepEqual(result.traceTree.lineage, result.lineage);
  assert.equal(result.evidence.length, 4);
  assert.ok(result.evidence.every((item) => /^[0-9a-f]{64}$/.test(item.outputDigest)));
  assert.equal(result.orchestration.mode, 'swarm');
  assert.equal(result.orchestration.seedAgents, 1);
  assert.equal(result.orchestration.dynamicAgents, 3);
  assert.equal(result.orchestration.totalAgents, 4);
  assert.equal(result.orchestration.maxDepthReached, 2);
  assert.equal(result.orchestration.budgetExhausted, false);
  assert.equal(result.orchestration.maxSubagents, 12);
  assert.equal(result.orchestration.maxConcurrency, 3);
  assert.deepEqual(result.swarm, result.orchestration);
  assert.equal(result.usage.inputTokens, 40);
  assert.equal(result.usage.outputTokens, 20);
  assert.equal(result.usage.totalTokens, 60);
  assert.equal(result.conflicts.length, 0);
  assert.match(result.output, /out:child2/);
  assert.match(result.output, /out:grandchild/);
  assert.ok(maxActive <= 3, `并发不得超过硬上限 3（实际 ${maxActive}）`);
  assert.ok(maxActive >= 2, '动态子 Agent 应并发执行');
  const seedSeen = seen.find((item) => item.goal === 'seed');
  assert.equal(seedSeen.role, 'planner');
  assert.deepEqual(seedSeen.permissions, ['read', 'write']);
  assert.ok(seedSeen.messages.some((message) => message.role === 'system' && message.content === 'plan the swarm'));
  assert.deepEqual(seedSeen.tools, ['echo']);
  const dyn2Seen = seen.find((item) => item.goal === 'child2');
  assert.equal(dyn2Seen.role, 'worker');
  assert.deepEqual(dyn2Seen.permissions, ['read'], '动态 Agent 权限与父/角色交集（exec 被裁剪）');
  assert.deepEqual(dyn2Seen.tools, ['echo'], '动态 Agent 继承角色工具');
  assert.equal(dyn2Seen.maxSteps, 4, '动态 Agent maxSteps 受父 maxSteps 约束');

  // 汇总冲突策略：first / fail
  const conflictApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => okResult(task, { output: task.goal }),
  });
  const first = await conflictApi.runTask({
    id: 'swarm-conflict',
    goal: 'root',
    permissions: [],
    orchestration: {
      mode: 'swarm',
      conflictPolicy: 'first',
      subtasks: [{ id: 'a', goal: 'A', outputKey: 'shared' }, { id: 'b', goal: 'B', outputKey: 'shared' }],
      swarm: { maxRetries: 0 },
    },
  });
  assert.equal(first.conflicts.length, 1);
  assert.equal(first.conflicts[0].resolved, 'A');
  assert.equal(first.output, 'A');
  await assert.rejects(
    () => conflictApi.runTask({
      id: 'swarm-conflict-fail',
      goal: 'root',
      permissions: [],
      orchestration: { mode: 'swarm', conflictPolicy: 'fail', subtasks: [{ id: 'a', goal: 'A', outputKey: 'shared' }, { id: 'b', goal: 'B', outputKey: 'shared' }], swarm: { maxRetries: 0 } },
    }),
    (error) => error.code === 'orchestration_conflict',
  );
});

test('ORCH-2 重试/预算耗尽/深度终止/取消：失败重试、暂态恢复、硬上限预算、maxDepth、取消级联', { timeout: 30000 }, async () => {
  // 暂态失败重试成功（usage/steps 累计所有尝试）
  const attemptCounts = new Map();
  const retryApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => {
      const next = (attemptCounts.get(task.id) || 0) + 1;
      attemptCounts.set(task.id, next);
      if (task.goal === 'flaky' && next < 3) {
        return { status: 'failed', output: null, error: { code: 'transient', message: 'try again' }, steps: 1, trace: [], artifacts: [], usage: { inputTokens: 2, outputTokens: 1, costCNY: 0 } };
      }
      return okResult(task, { output: 'recovered', steps: 2, usage: { inputTokens: 3, outputTokens: 2, costCNY: 0 } });
    },
  });
  const recovered = await retryApi.runTask({
    id: 'swarm-retry',
    goal: 'g',
    permissions: [],
    orchestration: { mode: 'swarm', subtasks: [{ id: 'a', goal: 'flaky', maxRetries: 2 }], swarm: { maxRetries: 0 } },
  });
  assert.equal(recovered.status, 'completed');
  assert.equal(recovered.subtasks[0].attempts, 3);
  assert.equal(recovered.subtasks[0].retries, 2);
  assert.equal(recovered.subtasks[0].status, 'completed');
  assert.equal(recovered.subtasks[0].output, 'recovered');
  assert.equal(recovered.usage.inputTokens, 2 + 2 + 3);
  assert.equal(recovered.usage.outputTokens, 1 + 1 + 2);
  assert.equal(recovered.usage.totalTokens, 11);

  // 重试耗尽仍失败 → 父任务 failed，attempts 记录
  const failApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => ({ status: 'failed', output: null, error: { code: 'permanent_failure', message: 'bad' }, steps: 1, trace: [], artifacts: [], usage: { inputTokens: 1, outputTokens: 0, costCNY: 0 }, taskId: task.id }),
  });
  const exhausted = await failApi.runTask({
    id: 'swarm-perm-fail',
    goal: 'g',
    permissions: [],
    orchestration: { mode: 'swarm', subtasks: [{ id: 'a', goal: 'always-fail', maxRetries: 1 }], swarm: { maxRetries: 0 } },
  });
  assert.equal(exhausted.status, 'failed');
  assert.equal(exhausted.error.code, 'permanent_failure');
  assert.equal(exhausted.subtasks[0].attempts, 2);
  assert.equal(exhausted.subtasks[0].status, 'failed');

  // 预算耗尽：动态 spawn 超出 maxSubagents 硬上限 → 不越界、budgetExhausted、failed
  let maxRunning = 0;
  let running = 0;
  const budgetApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running -= 1;
      if (task.goal === 'seed') {
        return okResult(task, { output: JSON.stringify({ spawn: Array.from({ length: 5 }, (_, index) => ({ id: `d${index}`, goal: `g${index}` })) }) });
      }
      return okResult(task, { output: 'ok' });
    },
  });
  const budget = await budgetApi.runTask({
    id: 'swarm-budget',
    goal: 'g',
    permissions: [],
    orchestration: { mode: 'swarm', maxSubagents: 3, maxConcurrency: 99, subtasks: [{ id: 'seed', goal: 'seed' }], swarm: { maxRetries: 0 } },
  });
  assert.equal(budget.status, 'failed');
  assert.equal(budget.error.code, 'orchestration_budget_exceeded');
  assert.equal(budget.orchestration.budgetExhausted, true);
  assert.equal(budget.orchestration.maxConcurrency, 3, 'maxConcurrency 夹紧硬上限 3');
  assert.equal(budget.subtasks.length, 3, 'seed + 2 动态 Agent（不超预算）');
  assert.deepEqual(budget.subtasks.map((item) => item.subtaskId), ['seed', 'd0', 'd1']);
  assert.equal(budget.orchestration.rejectedSpawns.length, 3);
  assert.ok(budget.orchestration.rejectedSpawns.every((item) => item.reason === 'max_subagents'));
  assert.ok(maxRunning <= 3, `并发<=3（实际 ${maxRunning}）`);
  await assert.rejects(
    () => budgetApi.runTask({
      id: 'swarm-seed-budget',
      goal: 'g',
      permissions: [],
      orchestration: { mode: 'swarm', maxSubagents: 1, subtasks: [{ id: 'a', goal: 'a' }, { id: 'b', goal: 'b' }] },
    }),
    (error) => error.code === 'orchestration_budget_exceeded',
  );

  // 深度终止：maxDepth=1，孙级 spawn 被拒绝 → swarm_depth_exceeded
  const depthApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => {
      if (task.goal === 'seed') return okResult(task, { output: JSON.stringify({ spawn: [{ id: 'child', goal: 'child' }] }) });
      if (task.goal === 'child') return okResult(task, { output: JSON.stringify({ spawn: [{ id: 'grand', goal: 'grand' }] }) });
      return okResult(task, { output: 'ok' });
    },
  });
  const depth = await depthApi.runTask({
    id: 'swarm-depth',
    goal: 'g',
    permissions: [],
    orchestration: { mode: 'swarm', subtasks: [{ id: 'seed', goal: 'seed' }], swarm: { maxDepth: 1, maxRetries: 0 } },
  });
  assert.equal(depth.status, 'failed');
  assert.equal(depth.error.code, 'swarm_depth_exceeded');
  assert.deepEqual(depth.subtasks.map((item) => item.subtaskId), ['seed', 'child']);
  assert.equal(depth.orchestration.rejectedSpawns.length, 1);
  assert.equal(depth.orchestration.rejectedSpawns[0].reason, 'max_depth');

  // 取消：pre-aborted 全部 cancelled；运行中 abort 级联在途/排队子 Agent
  let calls = 0;
  const cancelApi = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task, config }) => {
      calls += 1;
      if (task.goal === 'seed') {
        return okResult(task, { output: JSON.stringify({ spawn: [{ id: 'c1', goal: 'wait' }, { id: 'c2', goal: 'wait' }] }) });
      }
      return new Promise((resolve) => {
        const finish = () => resolve({ status: 'cancelled', output: null, error: { code: 'aborted', message: 'cancelled' }, steps: 0, trace: [], artifacts: [], usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 } });
        if (config.signal.aborted) finish();
        else config.signal.addEventListener('abort', finish, { once: true });
      });
    },
  });
  const pre = new AbortController();
  pre.abort();
  const preCancelled = await cancelApi.runTask({
    id: 'swarm-cancel-pre',
    goal: 'g',
    permissions: [],
    orchestration: { mode: 'swarm', subtasks: [{ id: 'seed', goal: 'seed' }] },
  }, { config: { signal: pre.signal } });
  assert.equal(preCancelled.status, 'cancelled');
  assert.deepEqual(preCancelled.subtasks.map((item) => item.status), ['cancelled']);
  assert.equal(calls, 0);

  const mid = new AbortController();
  const midPromise = cancelApi.runTask({
    id: 'swarm-cancel-mid',
    goal: 'g',
    permissions: [],
    orchestration: { mode: 'swarm', maxConcurrency: 1, subtasks: [{ id: 'seed', goal: 'seed' }], swarm: { maxRetries: 0 } },
  }, { config: { signal: mid.signal } });
  setTimeout(() => mid.abort(), 30);
  const midCancelled = await midPromise;
  assert.equal(midCancelled.status, 'cancelled');
  assert.equal(midCancelled.subtasks.find((item) => item.subtaskId === 'seed').status, 'completed');
  assert.equal(midCancelled.subtasks.find((item) => item.subtaskId === 'c1').status, 'cancelled');
  assert.equal(midCancelled.subtasks.find((item) => item.subtaskId === 'c2').status, 'cancelled');
  assert.deepEqual(midCancelled.lineage.map((edge) => edge.childAgentId), ['c1', 'c2']);
});

test('ORCH-2 协议回环 E2E：payload.orchestration mode=swarm 经 loopback 触发动 spawn/血缘/预算', { timeout: 60000 }, async () => {
  const token = crypto.randomBytes(18).toString('hex');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-orch-2-'));
  let server = null;
  try {
    server = await startServer({ token, stateFile: path.join(tmp, 'state.json') });
    const client = createHostProtocolClient({ endpoint: { host: '127.0.0.1', port: server.port }, token });
    try {
      const caps = await client.capabilities();
      assert.equal(caps.features.includes('task_orchestration'), true);
      const seedGoal = JSON.stringify({ spawn: [{ id: 'dyn1', role: 'worker', goal: 'dyn-goal' }] });
      const streamed = await client.runTaskStream(
        { id: 'orch2-stream', goal: 'root', tools: [], permissions: ['read'] },
        { orchestration: { mode: 'swarm', subtasks: [{ id: 'seed', goal: seedGoal, role: 'planner' }], swarm: { roles: [{ id: 'planner' }, { id: 'worker' }], maxRetries: 0 } } },
      );
      assert.equal(streamed.status, 'completed');
      assertContiguous(streamed.events);
      assert.equal(streamed.events[0].type, 'task_started');
      assert.equal(streamed.events.at(-1).type, 'task_completed');
      const modelEvents = streamed.events.filter((event) => event.type === 'model_requested');
      assert.deepEqual([...new Set(modelEvents.map((event) => event.data.subtaskId))].sort(), ['dyn1', 'seed']);
      const terminal = streamed.events.at(-1);
      assert.equal(terminal.data.orchestration.mode, 'swarm');
      assert.equal(terminal.data.orchestration.seedAgents, 1);
      assert.equal(terminal.data.orchestration.dynamicAgents, 1);
      assert.equal(terminal.data.orchestration.totalAgents, 2);
      assert.equal(terminal.data.lineage.length, 1);
      assert.deepEqual(terminal.data.lineage[0], { parentAgentId: 'seed', childAgentId: 'dyn1', role: 'worker', depth: 1, origin: 'dynamic' });
      assert.equal(terminal.data.traceTree.mode, 'swarm');
      assert.equal(terminal.data.traceTree.subtasks.length, 2);
      assert.equal(terminal.data.swarm.dynamicAgents, 1);
      assert.match(streamed.output, /dyn-goal/);

      // 同步 runTask 返回完整 swarm 结果与血缘
      const sync = await client.runTask(
        { id: 'orch2-sync', goal: 'root', tools: [], permissions: ['read'] },
        {},
        { orchestration: { mode: 'swarm', subtasks: [{ id: 'seed', goal: seedGoal }], swarm: { roles: [{ id: 'worker' }], maxRetries: 0 }, maxSubagents: 99, maxConcurrency: 99 } },
      );
      assert.equal(sync.status, 'completed');
      assert.equal(sync.orchestration.mode, 'swarm');
      assert.equal(sync.orchestration.maxSubagents, 12, '协议请求 maxSubagents=99 夹紧 12');
      assert.equal(sync.orchestration.maxConcurrency, 3, '协议请求 maxConcurrency=99 夹紧 3');
      assert.deepEqual(sync.subtasks.map((item) => item.subtaskId), ['seed', 'dyn1']);
      assert.deepEqual(sync.subtasks.map((item) => item.origin), ['seed', 'dynamic']);
      assert.deepEqual(sync.lineage, [{ parentAgentId: 'seed', childAgentId: 'dyn1', role: 'worker', depth: 1, origin: 'dynamic' }]);
      assert.equal(sync.traceTree.mode, 'swarm');
      assert.equal(sync.evidence.length, 2);
      assert.ok(sync.usage.totalTokens > 0);

      // 协议预算耗尽：maxSubagents 收紧为 1，seed 尝试 spawn → failed budget_exhausted
      const budget = await client.runTaskStream(
        { id: 'orch2-budget', goal: 'root', tools: [], permissions: ['read'] },
        { orchestration: { mode: 'swarm', maxSubagents: 1, subtasks: [{ id: 'seed', goal: seedGoal }], swarm: { maxRetries: 0 } } },
      );
      assert.equal(budget.status, 'failed');
      assert.equal(budget.error.code, 'orchestration_budget_exceeded');
      assertContiguous(budget.events);
      assert.equal(budget.events.at(-1).type, 'task_failed');
      assert.equal(budget.events.at(-1).data.swarm.budgetExhausted, true);
      assert.equal(budget.events.at(-1).data.orchestration.rejectedSpawns[0].reason, 'max_subagents');
      assert.equal(budget.events.at(-1).data.subtasks.length, 1);

      // 协议动态 12 上限：1 seed + 11 dynamic 成功（请求 99 被夹紧 12）
      const elevenGoal = JSON.stringify({ spawn: Array.from({ length: 11 }, (_, index) => ({ id: `w${index}`, goal: `task-${index}` })) });
      const maxed = await client.runTaskStream(
        { id: 'orch2-max', goal: 'root', tools: [], permissions: [] },
        { orchestration: { mode: 'swarm', maxSubagents: 99, maxConcurrency: 99, subtasks: [{ id: 'seed', goal: elevenGoal }], swarm: { maxRetries: 0 } } },
      );
      assert.equal(maxed.status, 'completed');
      assert.equal(maxed.events.at(-1).data.orchestration.totalAgents, 12);
      assert.equal(maxed.events.at(-1).data.orchestration.dynamicAgents, 11);
    } finally {
      await client.close();
    }
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
