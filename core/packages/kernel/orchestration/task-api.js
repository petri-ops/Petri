'use strict';

const crypto = require('crypto');
const { portError } = require('../ports/errors');
const { normalizeOrchestratorConfig, assertOrchestrator } = require('../ports/orchestrator');
const { assertChildPermission } = require('../ports/policy');
const { redactSensitiveValue } = require('../lib/redaction');
const { isSwarmOrchestration, runSwarmOrchestration } = require('./swarm.js');

const ORCHESTRATION_MODES = Object.freeze([
  'chain',
  'route',
  'parallel',
  'orchestrator-workers',
  'evaluator-optimizer',
]);
const DEFAULT_LIMITS = Object.freeze({ maxSubagents: 8, maxConcurrency: 2 });
const CONFLICT_POLICIES = Object.freeze(['first', 'last', 'fail']);

function emptyUsage() {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 };
}

function digestText(text) {
  return crypto.createHash('sha256').update(String(text == null ? '' : text), 'utf8').digest('hex');
}

function validateOrchestrationSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw portError('invalid_orchestration_spec', 'orchestration must be an object');
  }
  if (!Array.isArray(spec.subtasks) || spec.subtasks.length === 0) {
    throw portError('invalid_orchestration_spec', 'orchestration.subtasks must be a non-empty array');
  }
  const mode = spec.mode === undefined ? 'orchestrator-workers' : String(spec.mode);
  if (!ORCHESTRATION_MODES.includes(mode)) {
    throw portError('invalid_orchestration_mode', `Unsupported orchestration mode: ${mode}`, { mode });
  }
  const conflictPolicy = spec.conflictPolicy === undefined ? 'first' : String(spec.conflictPolicy);
  if (!CONFLICT_POLICIES.includes(conflictPolicy)) {
    throw portError('invalid_orchestration_spec', `Unsupported conflictPolicy: ${conflictPolicy}`);
  }
  const maxSubagents = spec.maxSubagents === undefined ? DEFAULT_LIMITS.maxSubagents : Number(spec.maxSubagents);
  const maxConcurrency = spec.maxConcurrency === undefined ? DEFAULT_LIMITS.maxConcurrency : Number(spec.maxConcurrency);
  if (!Number.isInteger(maxSubagents) || maxSubagents <= 0) {
    throw portError('invalid_orchestration_spec', 'maxSubagents must be a positive integer');
  }
  if (!Number.isInteger(maxConcurrency) || maxConcurrency <= 0) {
    throw portError('invalid_orchestration_spec', 'maxConcurrency must be a positive integer');
  }
  const seen = new Set();
  const subtasks = spec.subtasks.map((raw) => {
    if (!raw || typeof raw !== 'object') throw portError('invalid_orchestration_spec', 'subtask must be an object');
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) throw portError('invalid_orchestration_spec', 'subtask.id must be a non-empty string');
    if (seen.has(id)) throw portError('duplicate_subtask_id', `Duplicate subtask id: ${id}`, { id });
    seen.add(id);
    if (raw.permissions !== undefined && !Array.isArray(raw.permissions)) {
      throw portError('invalid_orchestration_spec', `subtask ${id} permissions must be an array`);
    }
    return {
      ...raw,
      id,
      goal: raw.goal === undefined ? '' : String(raw.goal),
      permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : undefined,
      maxSteps: Number.isInteger(raw.maxSteps) && raw.maxSteps > 0 ? raw.maxSteps : undefined,
    };
  });
  return { mode, subtasks, conflictPolicy, maxSubagents, maxConcurrency, route: spec.route };
}

function cloneSubtaskTask(parentTask, sub, { input, permissions }) {
  const messages = input === undefined
    ? (Array.isArray(sub.messages) ? sub.messages.map((m) => ({ ...m })) : undefined)
    : [{ role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) }];
  const task = {
    id: `${parentTask.id || 'task'}:${sub.id}`,
    parentTaskId: parentTask.id || null,
    goal: sub.goal || (input === undefined ? '' : String(input)),
    projectId: parentTask.projectId || sub.projectId || 'kernel',
    conversationId: `${parentTask.conversationId || parentTask.id || 'task'}:sub:${sub.id}`,
    tools: Array.isArray(sub.tools) ? sub.tools.slice() : (Array.isArray(parentTask.tools) ? parentTask.tools.slice() : []),
    requiresTools: sub.requiresTools !== undefined ? sub.requiresTools === true : parentTask.requiresTools === true,
    taskSpecRef: sub.taskSpecRef || parentTask.taskSpecRef,
    permissions: permissions || null,
  };
  if (messages) task.messages = messages;
  return task;
}

function cancellationsOf(subtasks, startIndex) {
  return subtasks.slice(startIndex).map((sub) => ({
    subtaskId: sub.id,
    status: 'cancelled',
    output: null,
    usage: emptyUsage(),
    trace: [],
    artifacts: [],
    error: { code: 'aborted', message: 'orchestration cancelled' },
  }));
}

async function runBuiltinOrchestration(runAgentTask, task, options = {}) {
  const spec = validateOrchestrationSpec(task.orchestration);
  const parentPermissions = Array.isArray(task.permissions) ? task.permissions.slice() : null;
  if (spec.subtasks.length > spec.maxSubagents) {
    throw portError('orchestration_budget_exceeded', `subtasks ${spec.subtasks.length} exceeds maxSubagents ${spec.maxSubagents}`);
  }
  const childPermissions = new Map();
  for (const sub of spec.subtasks) {
    let permissions = parentPermissions;
    if (sub.permissions) {
      permissions = sub.permissions;
      if (parentPermissions) assertChildPermission(permissions, parentPermissions);
    }
    childPermissions.set(sub.id, permissions);
  }
  const subtasksById = new Map(spec.subtasks.map((sub) => [sub.id, sub]));
  const parentConfig = options.config || {};
  const parentSignal = parentConfig.signal || null;
  const parentTraceId = String(parentConfig.traceId || `trace_${task.id || 'task'}`);
  const childController = new AbortController();
  const onParentAbort = () => childController.abort();
  if (parentSignal) {
    if (parentSignal.aborted) childController.abort();
    else if (typeof parentSignal.addEventListener === 'function') parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  const emit = (type, payload = {}) => {
    if (options.events && typeof options.events.emit === 'function') {
      options.events.emit({
        type,
        taskId: task.id || 'task',
        traceId: parentTraceId,
        timestamp: new Date().toISOString(),
        payload: redactSensitiveValue(payload),
      });
    }
  };
  const runSubtask = async (sub, input) => {
    if (childController.signal.aborted) {
      return {
        subtaskId: sub.id,
        status: 'cancelled',
        output: null,
        usage: emptyUsage(),
        trace: [],
        artifacts: [],
        error: { code: 'aborted', message: 'orchestration cancelled' },
      };
    }
    emit('subtask_started', { subtaskId: sub.id });
    const childTask = cloneSubtaskTask(task, sub, { input, permissions: childPermissions.get(sub.id) });
    const childConfig = { ...parentConfig, traceId: `${parentTraceId}:sub:${sub.id}`, signal: childController.signal };
    if (sub.maxSteps) childConfig.maxSteps = sub.maxSteps;
    const result = await runAgentTask({ ...options, task: childTask, config: childConfig });
    emit('subtask_completed', { subtaskId: sub.id, status: result.status, usage: result.usage });
    return {
      subtaskId: sub.id,
      status: result.status,
      output: result.output,
      usage: result.usage,
      trace: Array.isArray(result.trace) ? result.trace : [],
      artifacts: Array.isArray(result.artifacts) ? result.artifacts : [],
      error: result.error || null,
    };
  };
  try {
    let results = [];
    if (spec.mode === 'route') {
      const routeId = spec.route !== undefined ? spec.route : task.route;
      const selected = typeof routeId === 'string'
        ? subtasksById.get(routeId)
        : spec.subtasks.find((sub) => sub.route === routeId) || spec.subtasks[0];
      if (!selected) throw portError('route_not_found', `No subtask matched route: ${String(routeId)}`);
      results = [await runSubtask(selected, undefined)];
    } else if (spec.mode === 'chain' || spec.mode === 'evaluator-optimizer') {
      let previous;
      for (const [index, sub] of spec.subtasks.entries()) {
        if (childController.signal.aborted) {
          results = results.concat(cancellationsOf(spec.subtasks, index));
          break;
        }
        const input = previous === undefined ? undefined : previous.output;
        const result = await runSubtask(sub, input);
        results.push(result);
        previous = result;
      }
    } else {
      const queue = spec.subtasks.slice();
      const collected = [];
      const workers = Array.from({ length: Math.min(spec.maxConcurrency, queue.length) }, async () => {
        while (queue.length) {
          if (childController.signal.aborted) break;
          const sub = queue.shift();
          if (!sub) break;
          collected.push(await runSubtask(sub, undefined));
        }
      });
      await Promise.all(workers);
      if (childController.signal.aborted) {
        for (const sub of spec.subtasks) {
          if (!collected.some((r) => r.subtaskId === sub.id)) {
            collected.push({ subtaskId: sub.id, status: 'cancelled', output: null, usage: emptyUsage(), trace: [], artifacts: [], error: { code: 'aborted', message: 'orchestration cancelled' } });
          }
        }
      }
      const order = new Map(spec.subtasks.map((sub, index) => [sub.id, index]));
      results = collected.slice().sort((a, b) => (order.get(a.subtaskId) || 0) - (order.get(b.subtaskId) || 0));
    }

    const usage = emptyUsage();
    for (const result of results) {
      usage.inputTokens += Number(result.usage && result.usage.inputTokens) || 0;
      usage.outputTokens += Number(result.usage && result.usage.outputTokens) || 0;
      usage.costCNY += Number(result.usage && result.usage.costCNY) || 0;
    }
    usage.totalTokens = usage.inputTokens + usage.outputTokens;

    const evidence = results.map((result) => ({
      subtaskId: result.subtaskId,
      status: result.status,
      outputDigest: digestText(result.output),
    }));
    const conflicts = [];
    const keyed = new Map();
    for (const result of results) {
      const sub = subtasksById.get(result.subtaskId);
      const key = sub && sub.outputKey ? String(sub.outputKey) : result.subtaskId;
      const existing = keyed.get(key);
      if (existing && existing.value !== result.output) {
        if (spec.conflictPolicy === 'fail') {
          throw portError('orchestration_conflict', `Conflicting outputs for key ${key}`, { key });
        }
        const chosen = spec.conflictPolicy === 'last' ? result.output : existing.value;
        conflicts.push({
          key,
          existingSubtaskId: existing.subtaskId,
          conflictingSubtaskId: result.subtaskId,
          policy: spec.conflictPolicy,
          resolved: chosen,
        });
        if (spec.conflictPolicy === 'last') keyed.set(key, { value: result.output, subtaskId: result.subtaskId });
      } else if (!existing) {
        keyed.set(key, { value: result.output, subtaskId: result.subtaskId });
      }
    }
    const completedOutputs = results
      .filter((result) => result.status === 'completed' && typeof result.output === 'string')
      .map((result) => result.output);
    let output;
    if (spec.mode === 'route' || spec.mode === 'chain' || spec.mode === 'evaluator-optimizer') {
      output = results.length ? (results[results.length - 1].output === undefined ? null : results[results.length - 1].output) : null;
    } else if (conflicts.length) {
      output = [...new Set([...keyed.values()].map((item) => item.value))].filter((value) => typeof value === 'string').join('\n\n');
    } else {
      output = completedOutputs.join('\n\n');
    }
    let status = 'completed';
    if (parentSignal && parentSignal.aborted) status = 'cancelled';
    else if (results.some((result) => result.status === 'cancelled')) {
      status = results.every((result) => result.status === 'cancelled') ? 'cancelled' : 'failed';
    } else if (results.some((result) => result.status === 'failed' || result.status === 'max_steps')) {
      status = 'failed';
    }
    const traceTree = {
      taskId: task.id || 'task',
      traceId: parentTraceId,
      mode: spec.mode,
      subtasks: results.map((result) => ({
        subtaskId: result.subtaskId,
        traceId: `${parentTraceId}:sub:${result.subtaskId}`,
        status: result.status,
        events: result.trace.length,
        error: result.error || null,
      })),
    };
    emit('orchestration_completed', { mode: spec.mode, status, subtasks: results.length, usage });
    return {
      status,
      output,
      steps: results.reduce((sum, result) => sum + result.trace.filter((event) => event.type === 'model_requested').length, 0),
      messages: [],
      iterations: [],
      loopRun: null,
      trace: [],
      traceTree,
      subtasks: results.map((result) => ({
        subtaskId: result.subtaskId,
        status: result.status,
        output: result.output,
        usage: result.usage,
        artifacts: result.artifacts,
        error: result.error,
        traceEvents: result.trace.length,
        traceTypes: result.trace.map((event) => event.type),
      })),
      artifacts: results.flatMap((result) => result.artifacts),
      usage,
      conflicts,
      evidence,
      orchestration: { mode: spec.mode, driver: 'builtin', subtasks: results.length, conflicts: conflicts.length },
    };
  } finally {
    if (parentSignal && typeof parentSignal.removeEventListener === 'function') parentSignal.removeEventListener('abort', onParentAbort);
  }
}

function createTaskApi({ runAgentTask, orchestratorConfig = true, orchestratorImpl = null } = {}) {
  if (typeof runAgentTask !== 'function') {
    throw portError('invalid_port', 'createTaskApi requires runAgentTask function', { port: 'Orchestrator' });
  }
  const config = normalizeOrchestratorConfig(orchestratorConfig);
  let custom = null;
  if (config.driver === 'custom') {
    assertOrchestrator(orchestratorImpl);
    custom = orchestratorImpl;
  }
  async function runTask(task, options = {}) {
    if (!task || typeof task !== 'object') throw portError('invalid_task', 'Task must be an object');
    const orchestration = task.orchestration;
    const swarmRequested = Boolean(orchestration && typeof orchestration === 'object' && !Array.isArray(orchestration) && isSwarmOrchestration(orchestration));
    if (swarmRequested) {
      if (!config.enabled) {
        const { orchestration: _orchestration, ...singleTask } = task;
        return runAgentTask({ ...options, task: singleTask });
      }
      if (custom) return custom.runTask(task, { ...options, orchestratorConfig: config });
      return runSwarmOrchestration(runAgentTask, task, options);
    }
    const hasOrchestration = Boolean(task.orchestration && Array.isArray(task.orchestration.subtasks) && task.orchestration.subtasks.length > 0);
    if (!config.enabled || !hasOrchestration) {
      if (!config.enabled && task.orchestration) {
        const { orchestration: _orchestration, ...singleTask } = task;
        return runAgentTask({ ...options, task: singleTask });
      }
      return runAgentTask({ ...options, task });
    }
    if (custom) return custom.runTask(task, { ...options, orchestratorConfig: config });
    return runBuiltinOrchestration(runAgentTask, task, options);
  }
  return { runTask, orchestratorConfig: config };
}

module.exports = {
  ORCHESTRATION_MODES,
  validateOrchestrationSpec,
  createTaskApi,
};
