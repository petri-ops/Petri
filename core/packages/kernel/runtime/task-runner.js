'use strict';

const { portError } = require('../ports/errors');
const modelPort = require('../ports/model-provider');
const toolPort = require('../ports/tool-registry');
const policyPort = require('../ports/policy');
const eventPort = require('../ports/events');
const memoryPort = require('../ports/memory');
const { redactSensitiveValue } = require('../lib/redaction');
const loopContract = require('../loop/loop-contract.js');

function cloneMessages(task) {
  if (Array.isArray(task.messages) && task.messages.length) {
    return task.messages.map((message) => ({ role: String(message.role || 'user'), content: message.content == null ? '' : message.content }));
  }
  return [{ role: 'user', content: String(task.goal == null ? '' : task.goal) }];
}

function resolveTools(toolRegistry, task) {
  if (!Array.isArray(task.tools) || task.tools.length === 0) return [];
  return task.tools.map((entry) => {
    const name = typeof entry === 'string' ? entry : entry && typeof entry.name === 'string' ? entry.name : '';
    if (!name) throw portError('tool_not_found', 'Task tool entry must have a name', { tool: entry });
    const existing = typeof entry === 'string' ? toolRegistry.getTool(name) : entry;
    if (!existing) throw portError('tool_not_found', `Tool not found: ${name}`, { tool: name });
    toolPort.assertToolDescriptor(existing);
    return existing;
  });
}

function normalizeTaskMessages(messages) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
    ...(Array.isArray(message.toolCalls) ? { toolCalls: message.toolCalls } : {}),
    ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    ...(message.name ? { name: message.name } : {}),
  }));
}

async function runAgentTask({
  task,
  modelProvider,
  toolRegistry,
  policy,
  approval = null,
  events = null,
  memory = null,
  config = {},
} = {}) {
  if (!task || typeof task !== 'object') throw portError('invalid_task', 'Task must be an object');
  modelPort.assertModelProvider(modelProvider);
  toolPort.assertToolRegistry(toolRegistry);
  policyPort.assertPolicy(policy);
  if (approval) policyPort.assertApprovalHandler(approval);
  if (events) eventPort.assertEventSink(events);
  if (memory) memoryPort.assertMemory(memory);
  const maxSteps = Number.isInteger(config.maxSteps) && config.maxSteps > 0 ? config.maxSteps : 8;
  const taskId = String(task.id || config.taskId || 'task');
  const traceId = String(config.traceId || `trace_${taskId}`);
  const projectId = String(task.projectId || 'kernel');
  const conversationId = String(task.conversationId || taskId);
  const messages = cloneMessages(task);
  if (config.system) messages.unshift({ role: 'system', content: String(config.system) });
  const tools = resolveTools(toolRegistry, task);
  const capabilities = modelPort.getModelCapabilities(modelProvider);
  if ((tools.length > 0 || task.requiresTools === true) && capabilities.tools !== true) {
    throw portError('capability_missing', `ModelProvider ${modelProvider.id} missing capability: tools`, {
      port: modelPort.MODEL_PROVIDER_PORT_NAME,
      capability: 'tools',
    });
  }
  const loopRun = loopContract.buildLoopRun({
    loopRunId: config.loopRunId || `loop_${taskId}`,
    projectId,
    conversationId,
    taskSpecRef: String(task.taskSpecRef || `kernel-task:${taskId}`),
    loopStatus: 'running',
    automationMode: 'guided',
    executionIntent: 'task_execute',
    metadata: { source: '@petri/kernel', host: config.host || null },
  });
  const trace = [];
  const iterations = [];
  const artifacts = [];
  const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 };
  let step = 0;
  const signal = config.signal;
  const isAborted = () => Boolean(signal && signal.aborted);
  const emit = (type, payload = {}) => {
    const event = {
      type,
      taskId,
      traceId,
      step,
      timestamp: new Date().toISOString(),
      payload: redactSensitiveValue(payload),
    };
    trace.push(event);
    if (events) events.emit(event);
  };
  const addUsage = (rawUsage) => {
    if (!rawUsage || typeof rawUsage !== 'object') return;
    const input = Number(rawUsage.inputTokens);
    const output = Number(rawUsage.outputTokens);
    const cost = Number(rawUsage.costCNY);
    if (Number.isFinite(input) && input > 0) usage.inputTokens += input;
    if (Number.isFinite(output) && output > 0) usage.outputTokens += output;
    if (Number.isFinite(cost) && cost > 0) usage.costCNY += cost;
  };
  const finalize = (status, output, error = null) => ({
    status,
    output,
    error: error ? { code: error.code || 'kernel_error', message: error.message || String(error) } : null,
    steps: step,
    messages,
    iterations,
    loopRun,
    trace,
    artifacts,
    usage: { ...usage, totalTokens: usage.inputTokens + usage.outputTokens },
  });
  const toolDescriptors = tools.map((tool) => ({
    name: tool.name,
    description: typeof tool.description === 'string' ? tool.description : '',
    schema: tool.contract && tool.contract.schema ? tool.contract.schema : { type: 'object' },
  }));

  emit('task_started', { goal: String(task.goal || ''), tools: tools.map((tool) => tool.name) });

  while (step < maxSteps) {
    if (isAborted()) {
      emit('task_cancelled', { reason: 'abort_signal' });
      return finalize('cancelled', null);
    }
    step += 1;
    emit('model_requested', { model: capabilities.models[0] || null, messageCount: messages.length });
    let rawResult;
    try {
      if (typeof modelProvider.complete !== 'function') {
        throw portError('capability_missing', 'ModelProvider.complete is required by kernel runtime', {
          port: modelPort.MODEL_PROVIDER_PORT_NAME,
          capability: 'complete',
        });
      }
      rawResult = await modelProvider.complete({
        taskId,
        traceId,
        messages: normalizeTaskMessages(messages),
        tools: toolDescriptors,
        signal,
        metadata: { step, host: config.host || null },
      });
    } catch (error) {
      const normalizedError = error instanceof Error ? error : new Error(String(error));
      emit('task_failed', { phase: 'model', error: { code: normalizedError.code || 'provider_error', message: normalizedError.message } });
      return finalize('failed', null, normalizedError);
    }
    const result = modelPort.normalizeModelResult(rawResult);
    addUsage(result.usage);
    const toolCalls = result.toolCalls;
    const assistantMessage = { role: 'assistant', content: result.content };
    if (toolCalls.length) assistantMessage.toolCalls = toolCalls;
    messages.push(assistantMessage);

    const decision = toolCalls.length
      ? loopContract.buildDecision({ decision: 'continue', decisionReasonCode: 'NORMAL_PLAN_GENERATED', notes: null })
      : loopContract.buildDecision({ decision: 'complete', decisionReasonCode: 'GOAL_ACHIEVED', notes: null });
    const proposedAction = toolCalls.length
      ? loopContract.buildAction({
        actionType: 'run_tool',
        toolId: toolCalls[0].name,
        inputs: toolCalls[0].arguments,
        params: null,
        loopRunId: loopRun.loopRunId,
        sequence: step,
      })
      : loopContract.buildAction({ actionType: 'finalize', loopRunId: loopRun.loopRunId, sequence: step });
    iterations.push(loopContract.buildIteration({
      loopRunId: loopRun.loopRunId,
      sequence: step,
      observedStateDigest: loopContract.stableHash({ step, messageCount: messages.length, toolCallCount: toolCalls.length }),
      goalGapIds: toolCalls.length ? ['tool_execution'] : [],
      proposedAction,
      decision: decision.decision,
      decisionReasonCode: decision.decisionReasonCode,
      confidence: null,
      notes: null,
      publicConclusion: toolCalls.length ? '' : result.content,
      status: 'succeeded',
    }));

    if (toolCalls.length) {
      for (const call of toolCalls) {
        if (isAborted()) {
          emit('task_cancelled', { reason: 'abort_signal' });
          return finalize('cancelled', null);
        }
        const descriptor = tools.find((tool) => tool.name === call.name) || toolRegistry.getTool(call.name);
        if (!descriptor) {
          emit('tool_denied', { tool: call.name, error: 'tool_not_found' });
          messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ ok: false, error: 'tool_not_found' }) });
          continue;
        }
        toolPort.assertToolDescriptor(descriptor);
        const contract = toolPort.normalizeToolContract(descriptor.contract || {});
        emit('tool_called', { tool: call.name, arguments: call.arguments, contract: { idempotency: contract.idempotency, capability: contract.capability } });
        let policyResult;
        try {
          policyResult = policyPort.evaluatePolicy(policy, {
            taskId,
            step,
            traceId,
            tool: { name: descriptor.name, description: descriptor.description || '', contract },
            args: call.arguments,
            context: { taskId, step, traceId, permissions: Array.isArray(task.permissions) ? task.permissions : null },
          });
        } catch (error) {
          const normalizedError = error instanceof Error ? error : new Error(String(error));
          emit('task_failed', { phase: 'policy', error: { code: normalizedError.code || 'policy_error', message: normalizedError.message } });
          return finalize('failed', null, normalizedError);
        }
        let allowed = policyResult.decision === 'allow';
        if (policyResult.decision === 'approval') {
          if (!approval) {
            emit('tool_denied', { tool: call.name, error: 'approval_unavailable', reason: policyResult.reason });
          } else {
            const approvalResult = await policyPort.requestApprovalDecision(approval, {
              taskId,
              step,
              traceId,
              tool: { name: descriptor.name, contract },
              args: call.arguments,
              reason: policyResult.reason,
            });
            allowed = approvalResult.approved === true;
            if (!allowed) emit('tool_denied', { tool: call.name, error: 'permission_denied', reason: approvalResult.reason || policyResult.reason });
          }
        } else if (!allowed) {
          emit('tool_denied', { tool: call.name, error: 'permission_denied', reason: policyResult.reason });
        }
        if (!allowed) {
          messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ ok: false, error: 'permission_denied' }) });
          continue;
        }
        let rawToolResult;
        try {
          rawToolResult = await toolRegistry.execute(call.name, call.arguments, {
            taskId,
            step,
            traceId,
            contract,
            signal,
          });
        } catch (error) {
          rawToolResult = { ok: false, error: error && error.code ? String(error.code) : 'execution_failed' };
        }
        const toolResult = toolPort.normalizeToolResult(rawToolResult);
        if (toolResult.artifacts.length) {
          for (const artifact of toolResult.artifacts) artifacts.push(redactSensitiveValue(artifact));
        }
        emit('tool_result', { tool: call.name, ok: toolResult.ok, error: toolResult.error, data: toolResult.data });
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          name: call.name,
          content: JSON.stringify(toolResult.ok ? { ok: true, data: toolResult.data } : { ok: false, error: toolResult.error }),
        });
      }
      continue;
    }

    emit('task_completed', { output: result.content, steps: step, usage: { ...usage, totalTokens: usage.inputTokens + usage.outputTokens } });
    return finalize('completed', result.content);
  }

  emit('task_failed', { phase: 'loop', error: { code: 'max_steps_exceeded', message: `exceeded maxSteps=${maxSteps}` } });
  return finalize('max_steps', null);
}

module.exports = { runAgentTask };
