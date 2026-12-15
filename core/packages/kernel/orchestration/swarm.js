'use strict';

/**
 * ORCH-2 swarm 执行引擎（Task API mode='swarm' 扩展；spec/常量/校验在 swarm-spec.js）。
 */

const { portError } = require('../ports/errors');
const { redactSensitiveValue } = require('../lib/redaction');
const {
  SWARM_MODE,
  SWARM_HARD_LIMITS,
  SWARM_DEFAULT_MAX_RETRIES,
  SWARM_DEFAULT_MAX_DEPTH,
  isPlainObject,
  emptyUsage,
  addUsage,
  digestText,
  intersectPermissions,
  isSwarmOrchestration,
  validateSwarmSpec,
  parseSpawnDirectives,
} = require('./swarm-spec.js');

async function runSwarmOrchestration(runAgentTask, task, options = {}) {
  const spec = validateSwarmSpec(task.orchestration);
  const parentPermissions = [...new Set((Array.isArray(task.permissions) ? task.permissions : []).map(String))];
  const parentConfig = options.config || {};
  const parentSignal = parentConfig.signal || null;
  const parentTraceId = String(parentConfig.traceId || `trace_${task.id || 'task'}`);
  const parentMaxStepsRaw = Number(parentConfig.maxSteps);
  const parentMaxSteps = Number.isInteger(parentMaxStepsRaw) && parentMaxStepsRaw > 0 ? parentMaxStepsRaw : 8;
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

  const agentById = new Map();
  const allAgents = [];
  const seedAgents = [];
  const queue = [];
  const rejectedSpawns = [];
  let nextSeq = 0;
  let dynamicSeq = 0;
  let totalAgents = 0;
  let budgetExhausted = false;
  let terminationReason = null;

  function resolvePermissions(role, override) {
    let current = parentPermissions.slice();
    if (role && Array.isArray(role.permissions)) current = intersectPermissions(current, role.permissions);
    if (override !== undefined) {
      if (!Array.isArray(override)) throw portError('invalid_orchestration_spec', 'agent permissions must be an array');
      current = intersectPermissions(current, override);
    }
    return current;
  }

  function createAgentDescriptor(input) {
    const id = typeof input.id === 'string' ? input.id.trim() : '';
    if (!id) throw portError('invalid_swarm_agent', 'swarm agent id is required');
    if (agentById.has(id)) throw portError('duplicate_swarm_agent', `Duplicate swarm agent id: ${id}`, { agentId: id });
    const roleId = input.role ? String(input.role).trim() : null;
    let role = null;
    if (roleId) {
      role = spec.roleMap.get(roleId) || null;
      if (!role) throw portError('invalid_swarm_role', `Unknown swarm role: ${roleId}`, { roleId });
    }
    if (input.maxSteps !== undefined) {
      const parsed = Number(input.maxSteps);
      if (!Number.isInteger(parsed) || parsed <= 0) throw portError('invalid_orchestration_spec', 'agent maxSteps must be a positive integer');
    }
    if (input.maxRetries !== undefined) {
      const parsed = Number(input.maxRetries);
      if (!Number.isInteger(parsed) || parsed < 0) throw portError('invalid_orchestration_spec', 'agent maxRetries must be a non-negative integer');
    }
    const permissions = resolvePermissions(role, input.permissions);
    const toolsSource = Array.isArray(input.tools)
      ? input.tools
      : (role && Array.isArray(role.tools) ? role.tools : (Array.isArray(task.tools) ? task.tools : []));
    const tools = [...new Set(toolsSource.map(String).filter(Boolean))];
    const stepsSource = input.maxSteps !== undefined
      ? Number(input.maxSteps)
      : (role && role.maxSteps !== undefined ? role.maxSteps : undefined);
    const maxSteps = stepsSource !== undefined ? Math.min(stepsSource, parentMaxSteps) : undefined;
    const retriesSource = input.maxRetries !== undefined
      ? Number(input.maxRetries)
      : (role && role.maxRetries !== undefined ? role.maxRetries : spec.maxRetries);
    const agent = {
      id,
      seq: nextSeq,
      goal: input.goal === undefined || input.goal === null ? '' : String(input.goal),
      roleId: role ? role.id : null,
      role,
      permissions,
      tools,
      maxSteps,
      maxRetries: retriesSource,
      outputKey: typeof input.outputKey === 'string' && input.outputKey ? input.outputKey : null,
      messages: Array.isArray(input.messages) ? input.messages.map((message) => ({ ...message })) : undefined,
      parentAgentId: input.parentAgentId || null,
      depth: IntegerOrZero(input.depth),
      origin: input.origin || 'seed',
      attempts: 0,
      children: [],
    };
    nextSeq += 1;
    agentById.set(id, agent);
    allAgents.push(agent);
    if (agent.parentAgentId) {
      const parent = agentById.get(agent.parentAgentId);
      if (parent) parent.children.push(id);
    }
    return agent;
  }

  function IntegerOrZero(value) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
  }

  for (const sub of spec.subtasks) {
    const agent = createAgentDescriptor({
      id: sub.id,
      goal: sub.goal,
      role: sub.role,
      permissions: sub.permissions,
      tools: sub.tools,
      maxSteps: sub.maxSteps,
      maxRetries: sub.maxRetries,
      outputKey: sub.outputKey,
      messages: sub.messages,
      parentAgentId: null,
      depth: 0,
      origin: 'seed',
    });
    seedAgents.push(agent);
    queue.push(agent);
  }
  totalAgents = seedAgents.length;

  function buildAgentResult(agent, data) {
    const attempts = data.attempts || 0;
    return {
      subtaskId: agent.id,
      agentId: agent.id,
      seq: agent.seq,
      role: agent.roleId,
      parentAgentId: agent.parentAgentId,
      depth: agent.depth,
      origin: agent.origin,
      status: data.status,
      output: data.output === undefined ? null : data.output,
      usage: data.usage || emptyUsage(),
      artifacts: Array.isArray(data.artifacts) ? data.artifacts : [],
      error: data.error || null,
      attempts,
      retries: Math.max(0, attempts - 1),
      traceId: `${parentTraceId}:sub:${agent.id}`,
      traceEvents: data.traceEvents || 0,
      traceTypes: Array.isArray(data.traceTypes) ? data.traceTypes : [],
      steps: data.steps || 0,
      children: agent.children.slice(),
    };
  }

  async function runAgentAttempt(agent, attempt) {
    const childMessages = agent.messages
      ? agent.messages.map((message) => ({ ...message }))
      : [{ role: 'user', content: agent.goal }];
    if (agent.role && agent.role.instructions) {
      childMessages.unshift({ role: 'system', content: agent.role.instructions });
    }
    const childTask = {
      id: `${task.id || 'task'}:${agent.id}`,
      parentTaskId: task.id || null,
      goal: agent.goal,
      projectId: task.projectId || 'kernel',
      conversationId: `${task.conversationId || task.id || 'task'}:sub:${agent.id}`,
      tools: agent.tools.slice(),
      requiresTools: task.requiresTools === true,
      taskSpecRef: task.taskSpecRef,
      permissions: agent.permissions.slice(),
      roleId: agent.roleId,
      role: agent.roleId,
      swarmAgentId: agent.id,
      swarmParentAgentId: agent.parentAgentId,
      swarmDepth: agent.depth,
      swarmOrigin: agent.origin,
      messages: childMessages,
    };
    const childConfig = {
      ...parentConfig,
      traceId: `${parentTraceId}:sub:${agent.id}:attempt${attempt}`,
      signal: childController.signal,
      ...(agent.maxSteps ? { maxSteps: agent.maxSteps } : {}),
    };
    emit('subtask_started', { subtaskId: agent.id, role: agent.roleId, parentAgentId: agent.parentAgentId, depth: agent.depth, origin: agent.origin, attempt });
    try {
      return await runAgentTask({ ...options, task: childTask, config: childConfig });
    } catch (error) {
      return {
        status: 'failed',
        output: null,
        error: {
          code: error && error.code ? String(error.code) : 'swarm_agent_failed',
          message: error && error.message ? String(error.message) : String(error),
        },
        steps: 0,
        trace: [],
        artifacts: [],
        usage: emptyUsage(),
      };
    }
  }

  async function executeAgent(agent) {
    let attempts = 0;
    const usage = emptyUsage();
    let totalSteps = 0;
    let totalTraceEvents = 0;
    let traceTypes = [];
    let lastResult = null;
    let lastError = null;
    const maxAttempts = 1 + Math.max(0, Number.isInteger(agent.maxRetries) ? agent.maxRetries : 0);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (childController.signal.aborted) {
        return buildAgentResult(agent, {
          status: 'cancelled', output: null, error: { code: 'aborted', message: 'orchestration cancelled' }, usage, steps: totalSteps, traceEvents: totalTraceEvents, traceTypes, attempts,
        });
      }
      attempts = attempt;
      agent.attempts = attempt;
      const raw = await runAgentAttempt(agent, attempt);
      addUsage(usage, raw && raw.usage);
      totalSteps += raw && Number.isFinite(Number(raw.steps)) && Number(raw.steps) > 0 ? Number(raw.steps) : 0;
      const trace = Array.isArray(raw && raw.trace) ? raw.trace : [];
      totalTraceEvents += trace.length;
      traceTypes = trace.map((event) => (event && event.type ? String(event.type) : 'event'));
      lastResult = raw;
      if (raw && raw.status === 'completed') {
        usage.totalTokens = usage.inputTokens + usage.outputTokens;
        emit('subtask_completed', { subtaskId: agent.id, role: agent.roleId, parentAgentId: agent.parentAgentId, depth: agent.depth, origin: agent.origin, status: 'completed', attempts, usage });
        return buildAgentResult(agent, { status: 'completed', output: raw.output, error: null, usage, steps: totalSteps, traceEvents: totalTraceEvents, traceTypes, attempts, artifacts: raw.artifacts });
      }
      if (childController.signal.aborted || (raw && raw.status === 'cancelled')) {
        usage.totalTokens = usage.inputTokens + usage.outputTokens;
        emit('subtask_completed', { subtaskId: agent.id, role: agent.roleId, parentAgentId: agent.parentAgentId, depth: agent.depth, origin: agent.origin, status: 'cancelled', attempts, usage });
        return buildAgentResult(agent, { status: 'cancelled', output: raw ? raw.output : null, error: raw && raw.error ? raw.error : { code: 'aborted', message: 'orchestration cancelled' }, usage, steps: totalSteps, traceEvents: totalTraceEvents, traceTypes, attempts, artifacts: raw && raw.artifacts });
      }
      lastError = (raw && raw.error) || {
        code: raw && raw.status === 'max_steps' ? 'max_steps_exceeded' : 'swarm_agent_failed',
        message: `Swarm agent ${agent.id} ${raw && raw.status ? raw.status : 'failed'}`,
      };
    }
    usage.totalTokens = usage.inputTokens + usage.outputTokens;
    const finalStatus = lastResult && lastResult.status ? lastResult.status : 'failed';
    emit('subtask_completed', { subtaskId: agent.id, role: agent.roleId, parentAgentId: agent.parentAgentId, depth: agent.depth, origin: agent.origin, status: finalStatus, attempts, error: lastError });
    return buildAgentResult(agent, {
      status: finalStatus,
      output: lastResult ? lastResult.output : null,
      error: lastError,
      usage,
      steps: totalSteps,
      traceEvents: totalTraceEvents,
      traceTypes,
      attempts,
      artifacts: lastResult && lastResult.artifacts,
    });
  }

  let active = 0;
  const waiters = new Set();
  function wake() {
    for (const resolve of [...waiters]) resolve();
    waiters.clear();
  }
  function waitForWork() {
    return new Promise((resolve) => { waiters.add(resolve); });
  }

  function enqueueSpawnDirectives(sourceAgent, result) {
    if (!spec.dynamicSpawn || childController.signal.aborted) return;
    if (!result || result.status !== 'completed') return;
    for (const directive of parseSpawnDirectives(result.output)) {
      if (!isPlainObject(directive)) {
        rejectedSpawns.push({ parentAgentId: sourceAgent.id, reason: 'invalid_spawn_directive' });
        continue;
      }
      let requestedId = typeof directive.id === 'string' && directive.id.trim() ? directive.id.trim() : '';
      if (!requestedId) {
        dynamicSeq += 1;
        requestedId = `dynamic_${dynamicSeq}`;
      }
      const goal = directive.goal === undefined || directive.goal === null ? '' : String(directive.goal);
      if (!goal.trim()) {
        rejectedSpawns.push({ parentAgentId: sourceAgent.id, requestedId, reason: 'missing_goal' });
        continue;
      }
      const childDepth = sourceAgent.depth + 1;
      if (childDepth > spec.maxDepth) {
        rejectedSpawns.push({ parentAgentId: sourceAgent.id, requestedId, reason: 'max_depth' });
        if (!terminationReason) terminationReason = 'max_depth';
        continue;
      }
      if (totalAgents >= spec.maxSubagents) {
        rejectedSpawns.push({ parentAgentId: sourceAgent.id, requestedId, reason: 'max_subagents' });
        budgetExhausted = true;
        if (!terminationReason || terminationReason === 'max_depth') terminationReason = 'max_subagents';
        continue;
      }
      if (agentById.has(requestedId)) {
        rejectedSpawns.push({ parentAgentId: sourceAgent.id, requestedId, reason: 'duplicate_id' });
        continue;
      }
      try {
        const childAgent = createAgentDescriptor({
          id: requestedId,
          goal,
          role: directive.role,
          permissions: directive.permissions,
          tools: directive.tools,
          maxSteps: directive.maxSteps,
          maxRetries: directive.maxRetries,
          outputKey: directive.outputKey,
          messages: directive.messages,
          parentAgentId: sourceAgent.id,
          depth: childDepth,
          origin: 'dynamic',
        });
        totalAgents += 1;
        queue.push(childAgent);
        wake();
      } catch (error) {
        rejectedSpawns.push({
          parentAgentId: sourceAgent.id,
          requestedId,
          reason: error && error.code ? String(error.code) : 'invalid_spawn_directive',
          ...(error && error.message ? { message: String(error.message) } : {}),
        });
      }
    }
  }

  const completedResults = new Map();
  async function worker() {
    while (true) {
      if (childController.signal.aborted) break;
      if (queue.length === 0) {
        if (active === 0) break;
        await waitForWork();
        continue;
      }
      const agent = queue.shift();
      active += 1;
      let result;
      try {
        result = await executeAgent(agent);
      } catch (error) {
        result = buildAgentResult(agent, {
          status: 'failed',
          output: null,
          error: { code: error && error.code ? String(error.code) : 'swarm_agent_failed', message: error && error.message ? String(error.message) : String(error) },
          usage: emptyUsage(),
          attempts: agent.attempts,
        });
      }
      active -= 1;
      completedResults.set(agent.id, result);
      if (result && result.status === 'completed') enqueueSpawnDirectives(agent, result);
      wake();
    }
  }

  try {
    const workerCount = Math.max(1, spec.maxConcurrency);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    for (const agent of allAgents) {
      if (!completedResults.has(agent.id)) {
        completedResults.set(agent.id, buildAgentResult(agent, {
          status: 'cancelled',
          output: null,
          error: { code: 'aborted', message: 'orchestration cancelled' },
          usage: emptyUsage(),
          attempts: agent.attempts,
        }));
      }
    }
    const results = allAgents
      .map((agent) => completedResults.get(agent.id))
      .filter(Boolean)
      .sort((a, b) => a.seq - b.seq);

    const usage = emptyUsage();
    let totalSteps = 0;
    for (const result of results) {
      addUsage(usage, result.usage);
      totalSteps += result.steps || 0;
    }
    usage.totalTokens = usage.inputTokens + usage.outputTokens;

    const conflicts = [];
    const keyed = new Map();
    for (const result of results) {
      const agent = agentById.get(result.subtaskId);
      const key = agent && agent.outputKey ? String(agent.outputKey) : result.subtaskId;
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
    if (conflicts.length) {
      output = [...new Set([...keyed.values()].map((item) => item.value))].filter((value) => typeof value === 'string').join('\n\n');
    } else {
      output = completedOutputs.join('\n\n');
    }

    let status = 'completed';
    let error = null;
    if (parentSignal && parentSignal.aborted) {
      status = 'cancelled';
    } else if (budgetExhausted) {
      status = 'failed';
      error = { code: 'orchestration_budget_exceeded', message: `swarm exceeded maxSubagents ${spec.maxSubagents}` };
    } else if (terminationReason === 'max_depth') {
      status = 'failed';
      error = { code: 'swarm_depth_exceeded', message: `swarm exceeded maxDepth ${spec.maxDepth}` };
    } else {
      const failedResult = results.find((result) => result.status === 'failed' || result.status === 'max_steps');
      if (failedResult) {
        status = 'failed';
        error = failedResult.error || {
          code: failedResult.status === 'max_steps' ? 'max_steps_exceeded' : 'orchestration_failed',
          message: `Swarm agent ${failedResult.subtaskId} ${failedResult.status}`,
        };
      } else {
        const cancelledResults = results.filter((result) => result.status === 'cancelled');
        if (cancelledResults.length === results.length) status = 'cancelled';
        else if (cancelledResults.length > 0) {
          status = 'failed';
          error = { code: 'aborted', message: 'some swarm agents were cancelled' };
        }
      }
    }

    const lineage = allAgents
      .filter((agent) => agent.parentAgentId)
      .map((agent) => ({
        parentAgentId: agent.parentAgentId,
        childAgentId: agent.id,
        role: agent.roleId,
        depth: agent.depth,
        origin: agent.origin,
      }));
    const traceTree = {
      taskId: task.id || 'task',
      traceId: parentTraceId,
      mode: SWARM_MODE,
      subtasks: results.map((result) => ({
        subtaskId: result.subtaskId,
        traceId: result.traceId,
        status: result.status,
        events: result.traceEvents,
        attempts: result.attempts,
        role: result.role,
        parentAgentId: result.parentAgentId,
        depth: result.depth,
        origin: result.origin,
        error: result.error || null,
      })),
      lineage,
    };
    const evidence = results.map((result) => ({
      subtaskId: result.subtaskId,
      status: result.status,
      outputDigest: digestText(result.output),
      origin: result.origin,
      parentAgentId: result.parentAgentId,
      role: result.role,
      depth: result.depth,
      attempts: result.attempts,
    }));
    const orchestrationSummary = {
      mode: SWARM_MODE,
      driver: 'builtin',
      subtasks: results.length,
      conflicts: conflicts.length,
      seedAgents: seedAgents.length,
      dynamicAgents: results.filter((result) => result.origin === 'dynamic').length,
      totalAgents: results.length,
      maxDepthReached: results.reduce((max, result) => Math.max(max, result.depth || 0), 0),
      maxSubagents: spec.maxSubagents,
      maxConcurrency: spec.maxConcurrency,
      budgetExhausted,
      rejectedSpawns,
      ...(terminationReason ? { terminationReason } : {}),
    };
    emit('orchestration_completed', { mode: SWARM_MODE, status, agents: results.length, usage, dynamicAgents: orchestrationSummary.dynamicAgents, budgetExhausted });
    return {
      status,
      output,
      error,
      steps: totalSteps,
      messages: [],
      iterations: [],
      loopRun: null,
      trace: [],
      traceTree,
      subtasks: results,
      artifacts: results.flatMap((result) => result.artifacts || []),
      usage,
      conflicts,
      evidence,
      lineage,
      orchestration: orchestrationSummary,
      swarm: orchestrationSummary,
    };
  } finally {
    if (parentSignal && typeof parentSignal.removeEventListener === 'function') parentSignal.removeEventListener('abort', onParentAbort);
  }
}

module.exports = {
  SWARM_MODE,
  SWARM_HARD_LIMITS,
  SWARM_DEFAULT_MAX_RETRIES,
  SWARM_DEFAULT_MAX_DEPTH,
  isSwarmOrchestration,
  validateSwarmSpec,
  parseSpawnDirectives,
  runSwarmOrchestration,
  intersectPermissions,
};
