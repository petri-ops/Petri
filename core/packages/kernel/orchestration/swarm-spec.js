'use strict';

/**
 * ORCH-2 swarm 扩展（Q5 路线 A）：在 Task API / 既有 payload.orchestration 组合内实现蜂群语义。
 *
 * - 对外仍只经 Task API（mode='swarm'），不改 protocol v1 schema / 不新增协议事件类型；
 * - 运行期动态生成子 Agent：Agent 结果中的结构化 spawn 指令（JSON / fenced JSON）解析后入队；
 * - Q5 硬上限：maxSubagents=12、maxConcurrency=3（请求只能收紧不能放宽 → min 夹紧）；
 * - 角色/任务分配、权限逐层交集、conflictPolicy 汇总、失败重试、预算/深度终止、取消级联、审计血缘。
 */

const crypto = require('crypto');
const { portError } = require('../ports/errors');

const SWARM_MODE = 'swarm';
const SWARM_HARD_LIMITS = Object.freeze({ maxSubagents: 12, maxConcurrency: 3 });
const SWARM_DEFAULT_MAX_RETRIES = 1;
const SWARM_DEFAULT_MAX_DEPTH = 2;
const CONFLICT_POLICIES = Object.freeze(['first', 'last', 'fail']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function emptyUsage() {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 };
}

function addUsage(target, raw) {
  if (!raw || typeof raw !== 'object') return;
  const input = Number(raw.inputTokens);
  const output = Number(raw.outputTokens);
  const cost = Number(raw.costCNY);
  if (Number.isFinite(input) && input > 0) target.inputTokens += input;
  if (Number.isFinite(output) && output > 0) target.outputTokens += output;
  if (Number.isFinite(cost) && cost > 0) target.costCNY += cost;
}

function digestText(text) {
  return crypto.createHash('sha256').update(String(text == null ? '' : text), 'utf8').digest('hex');
}

function intersectPermissions(parentPermissions, childPermissions) {
  const parent = [...new Set((Array.isArray(parentPermissions) ? parentPermissions : []).map(String))];
  const child = [...new Set((Array.isArray(childPermissions) ? childPermissions : []).map(String))];
  if (parent.length === 0) return [];
  if (parent.includes('*')) return child.length ? child : ['*'];
  if (child.includes('*')) return parent.slice();
  return child.filter((permission) => parent.includes(permission));
}

function isSwarmOrchestration(spec) {
  return Boolean(isPlainObject(spec) && (spec.mode === SWARM_MODE || spec.swarm !== undefined));
}

function validateRole(rawRole) {
  if (!isPlainObject(rawRole)) throw portError('invalid_orchestration_spec', 'swarm role must be an object');
  const id = typeof rawRole.id === 'string' ? rawRole.id.trim() : '';
  if (!id) throw portError('invalid_orchestration_spec', 'swarm role.id must be a non-empty string');
  if (rawRole.permissions !== undefined && !Array.isArray(rawRole.permissions)) {
    throw portError('invalid_orchestration_spec', `swarm role ${id} permissions must be an array`);
  }
  if (rawRole.tools !== undefined && !Array.isArray(rawRole.tools)) {
    throw portError('invalid_orchestration_spec', `swarm role ${id} tools must be an array`);
  }
  let maxRetries;
  if (rawRole.maxRetries !== undefined) {
    const parsed = Number(rawRole.maxRetries);
    if (!Number.isInteger(parsed) || parsed < 0) throw portError('invalid_orchestration_spec', `swarm role ${id} maxRetries must be a non-negative integer`);
    maxRetries = parsed;
  }
  let maxSteps;
  if (rawRole.maxSteps !== undefined) {
    const parsed = Number(rawRole.maxSteps);
    if (!Number.isInteger(parsed) || parsed <= 0) throw portError('invalid_orchestration_spec', `swarm role ${id} maxSteps must be a positive integer`);
    maxSteps = parsed;
  }
  return {
    id,
    instructions: rawRole.instructions === undefined || rawRole.instructions === null ? '' : String(rawRole.instructions),
    permissions: Array.isArray(rawRole.permissions) ? rawRole.permissions.map(String) : undefined,
    tools: Array.isArray(rawRole.tools) ? rawRole.tools.map(String) : undefined,
    maxSteps,
    maxRetries,
  };
}

function validateSwarmSpec(spec) {
  if (!isPlainObject(spec)) throw portError('invalid_orchestration_spec', 'orchestration must be an object');
  if (spec.mode !== undefined && spec.mode !== SWARM_MODE) {
    throw portError('invalid_orchestration_spec', 'swarm configuration requires mode="swarm"', { mode: spec.mode });
  }
  if (spec.swarm !== undefined && !isPlainObject(spec.swarm)) {
    throw portError('invalid_orchestration_spec', 'orchestration.swarm must be an object');
  }
  const swarmInput = isPlainObject(spec.swarm) ? spec.swarm : {};
  const conflictPolicy = spec.conflictPolicy === undefined ? 'first' : String(spec.conflictPolicy);
  if (!CONFLICT_POLICIES.includes(conflictPolicy)) {
    throw portError('invalid_orchestration_spec', `Unsupported conflictPolicy: ${conflictPolicy}`);
  }
  const maxSubagentsRaw = spec.maxSubagents === undefined ? SWARM_HARD_LIMITS.maxSubagents : Number(spec.maxSubagents);
  const maxConcurrencyRaw = spec.maxConcurrency === undefined ? SWARM_HARD_LIMITS.maxConcurrency : Number(spec.maxConcurrency);
  if (!Number.isInteger(maxSubagentsRaw) || maxSubagentsRaw <= 0) {
    throw portError('invalid_orchestration_spec', 'maxSubagents must be a positive integer');
  }
  if (!Number.isInteger(maxConcurrencyRaw) || maxConcurrencyRaw <= 0) {
    throw portError('invalid_orchestration_spec', 'maxConcurrency must be a positive integer');
  }
  const maxSubagents = Math.min(maxSubagentsRaw, SWARM_HARD_LIMITS.maxSubagents);
  const maxConcurrency = Math.min(maxConcurrencyRaw, SWARM_HARD_LIMITS.maxConcurrency);

  const rawRoles = swarmInput.roles === undefined ? [] : swarmInput.roles;
  if (!Array.isArray(rawRoles)) throw portError('invalid_orchestration_spec', 'swarm.roles must be an array');
  const roles = [];
  const roleMap = new Map();
  for (const rawRole of rawRoles) {
    const role = validateRole(rawRole);
    if (roleMap.has(role.id)) throw portError('duplicate_swarm_role', `Duplicate swarm role id: ${role.id}`, { roleId: role.id });
    roleMap.set(role.id, role);
    roles.push(role);
  }

  let maxRetries = SWARM_DEFAULT_MAX_RETRIES;
  if (swarmInput.maxRetries !== undefined) {
    const parsed = Number(swarmInput.maxRetries);
    if (!Number.isInteger(parsed) || parsed < 0) throw portError('invalid_orchestration_spec', 'swarm.maxRetries must be a non-negative integer');
    maxRetries = parsed;
  }
  let maxDepth = SWARM_DEFAULT_MAX_DEPTH;
  if (swarmInput.maxDepth !== undefined) {
    const parsed = Number(swarmInput.maxDepth);
    if (!Number.isInteger(parsed) || parsed < 0) throw portError('invalid_orchestration_spec', 'swarm.maxDepth must be a non-negative integer');
    maxDepth = parsed;
  }
  const dynamicSpawn = swarmInput.dynamicSpawn !== false;

  if (!Array.isArray(spec.subtasks) || spec.subtasks.length === 0) {
    throw portError('invalid_orchestration_spec', 'swarm orchestration.subtasks must be a non-empty array of seed agents');
  }
  const seen = new Set();
  const subtasks = spec.subtasks.map((raw) => {
    if (!isPlainObject(raw)) throw portError('invalid_orchestration_spec', 'subtask must be an object');
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) throw portError('invalid_orchestration_spec', 'subtask.id must be a non-empty string');
    if (seen.has(id)) throw portError('duplicate_subtask_id', `Duplicate subtask id: ${id}`, { id });
    seen.add(id);
    if (raw.permissions !== undefined && !Array.isArray(raw.permissions)) {
      throw portError('invalid_orchestration_spec', `subtask ${id} permissions must be an array`);
    }
    if (raw.tools !== undefined && !Array.isArray(raw.tools)) {
      throw portError('invalid_orchestration_spec', `subtask ${id} tools must be an array`);
    }
    let roleId = null;
    if (raw.role !== undefined && raw.role !== null && raw.role !== '') {
      roleId = String(raw.role).trim();
      if (!roleId || !roleMap.has(roleId)) throw portError('invalid_swarm_role', `Unknown swarm role: ${String(raw.role)}`, { roleId: raw.role });
    }
    let roleMaxRetries;
    if (raw.maxRetries !== undefined) {
      const parsed = Number(raw.maxRetries);
      if (!Number.isInteger(parsed) || parsed < 0) throw portError('invalid_orchestration_spec', `subtask ${id} maxRetries must be a non-negative integer`);
      roleMaxRetries = parsed;
    }
    let maxSteps;
    if (raw.maxSteps !== undefined) {
      const parsed = Number(raw.maxSteps);
      if (Number.isInteger(parsed) && parsed > 0) maxSteps = parsed;
    }
    return {
      id,
      goal: raw.goal === undefined ? '' : String(raw.goal),
      role: roleId,
      permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : undefined,
      tools: Array.isArray(raw.tools) ? raw.tools.map(String) : undefined,
      maxSteps,
      maxRetries: roleMaxRetries,
      outputKey: typeof raw.outputKey === 'string' && raw.outputKey ? raw.outputKey : undefined,
      messages: Array.isArray(raw.messages) ? raw.messages.map((message) => ({ ...message })) : undefined,
    };
  });
  if (subtasks.length > maxSubagents) {
    throw portError('orchestration_budget_exceeded', `swarm seed agents ${subtasks.length} exceeds maxSubagents ${maxSubagents}`);
  }
  return { mode: SWARM_MODE, subtasks, conflictPolicy, maxSubagents, maxConcurrency, roles, roleMap, maxRetries, maxDepth, dynamicSpawn };
}

function parseSpawnDirectives(output) {
  if (typeof output !== 'string' || !output.trim()) return [];
  const candidates = [output.trim()];
  for (const match of output.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) candidates.push(match[1].trim());
  }
  const first = output.indexOf('{');
  const last = output.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(output.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (isPlainObject(parsed) && Array.isArray(parsed.spawn)) return parsed.spawn;
    } catch { /* try next candidate */ }
  }
  return [];
}


module.exports = {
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
};
