'use strict';

const { portError } = require('../ports/errors');
const modelPort = require('../ports/model-provider');
const { validateOrchestrationSpec } = require('./task-api');

const PLANNER_VERSION = 1;
const PLANNER_SYSTEM_PROMPT = 'You are an orchestration planner. Return only JSON: {"mode":"parallel|chain|route|orchestrator-workers|evaluator-optimizer","subtasks":[{"id":"...","goal":"..."}]}. No other text.';

function extractPlanJson(content) {
  let text = String(content == null ? '' : content).trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    throw portError('invalid_plan', 'Planner output is not valid JSON');
  }
}

async function planTaskOrchestration({ modelProvider, task, config = {} } = {}) {
  if (!task || typeof task !== 'object') throw portError('invalid_plan_payload', 'Task is required for planning');
  modelPort.assertModelProvider(modelProvider);
  if (task.orchestration && Array.isArray(task.orchestration.subtasks) && task.orchestration.subtasks.length > 0) {
    return { source: 'provided', plan: validateOrchestrationSpec(task.orchestration) };
  }
  const goal = typeof task.goal === 'string' ? task.goal.trim() : '';
  if (!goal && !(Array.isArray(task.messages) && task.messages.length > 0)) {
    throw portError('invalid_plan_payload', 'task.goal is required for planning');
  }
  if (typeof modelProvider.complete !== 'function') {
    throw portError('capability_missing', 'ModelProvider.complete is required for planner', { capability: 'complete' });
  }
  let raw;
  try {
    raw = await modelProvider.complete({
      taskId: String(task.id || 'planning'),
      traceId: `plan_${String(task.id || 'task')}`,
      messages: [
        { role: 'system', content: String(config.plannerPrompt || PLANNER_SYSTEM_PROMPT) },
        { role: 'user', content: goal || JSON.stringify(task.messages) },
      ],
      tools: [],
      metadata: { purpose: 'orchestration_plan' },
    });
  } catch (error) {
    throw portError('planner_failed', error && error.message ? error.message : String(error));
  }
  const result = modelPort.normalizeModelResult(raw);
  const parsed = extractPlanJson(result.content);
  const spec = validateOrchestrationSpec(parsed);
  if (spec.subtasks.length > spec.maxSubagents) {
    throw portError('orchestration_budget_exceeded', `planned subtasks ${spec.subtasks.length} exceeds maxSubagents ${spec.maxSubagents}`);
  }
  return { source: 'model', plan: spec };
}

module.exports = {
  PLANNER_VERSION,
  PLANNER_SYSTEM_PROMPT,
  extractPlanJson,
  planTaskOrchestration,
};
