/**
 * ORCH-1 协议编排请求规范化（protocol payload.orchestration → Task API orchestration 形状）。
 *
 * Q4 拍板：
 *  - payload.orchestration 可选嵌套对象（mode/subtasks/maxSubagents/maxConcurrency/conflictPolicy/route）
 *  - mode 缺省 orchestrator-workers；conflictPolicy 缺省 first
 *  - 硬上限 maxSubagents=8 / maxConcurrency=2（请求只能收紧不能放宽 → 服务端取 min）
 *  - 子任务 maxSteps 继承父任务并受父 maxSteps 约束；子任务 permissions 与父任务取交集
 *  - 不改 protocol v1 schema
 */

export const TASK_ORCHESTRATION_FEATURE = 'task_orchestration';
export const ORCHESTRATION_HARD_LIMITS = Object.freeze({ maxSubagents: 8, maxConcurrency: 2 });
export const ORCHESTRATION_DEFAULT_MODE = 'orchestrator-workers';
export const ORCHESTRATION_DEFAULT_CONFLICT_POLICY = 'first';
export const SWARM_MODE = 'swarm';
export const SWARM_HARD_LIMITS = Object.freeze({ maxSubagents: 12, maxConcurrency: 3 });
export const SWARM_DEFAULT_MAX_RETRIES = 1;
export const SWARM_DEFAULT_MAX_DEPTH = 2;

function orchestrationError(code, message, details = {}) {
  const error = new Error(message || code);
  error.code = code;
  error.details = details;
  return error;
}

export function intersectTaskPermissions(parentPermissions, childPermissions) {
  const parent = [...new Set((Array.isArray(parentPermissions) ? parentPermissions : []).map(String))];
  const child = [...new Set((Array.isArray(childPermissions) ? childPermissions : []).map(String))];
  if (parent.length === 0) return [];
  if (parent.includes('*')) return child.length ? child : ['*'];
  if (child.includes('*')) return parent.slice();
  return child.filter((permission) => parent.includes(permission));
}

export function normalizeProtocolOrchestration(raw, options = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw orchestrationError('invalid_orchestration_spec', 'orchestration must be an object');
  }
  if (raw.swarm !== undefined && (!raw.swarm || typeof raw.swarm !== 'object' || Array.isArray(raw.swarm))) {
    throw orchestrationError('invalid_orchestration_spec', 'orchestration.swarm must be an object');
  }
  const swarmRequested = raw.mode === SWARM_MODE || raw.swarm !== undefined;
  if (swarmRequested && raw.swarm !== undefined && raw.mode !== undefined && raw.mode !== SWARM_MODE) {
    throw orchestrationError('invalid_orchestration_spec', 'swarm configuration requires mode="swarm"', { mode: raw.mode });
  }
  const baseHardLimits = swarmRequested ? SWARM_HARD_LIMITS : ORCHESTRATION_HARD_LIMITS;
  const hardLimits = options.hardLimits && typeof options.hardLimits === 'object'
    ? { ...baseHardLimits, ...options.hardLimits }
    : baseHardLimits;
  const parentPermissions = Array.isArray(options.parentPermissions) ? options.parentPermissions.map(String) : [];
  const parentMaxStepsRaw = Number(options.parentMaxSteps);
  const parentMaxSteps = Number.isInteger(parentMaxStepsRaw) && parentMaxStepsRaw > 0 ? parentMaxStepsRaw : 8;

  const maxSubagentsRaw = raw.maxSubagents === undefined ? hardLimits.maxSubagents : Number(raw.maxSubagents);
  const maxConcurrencyRaw = raw.maxConcurrency === undefined ? hardLimits.maxConcurrency : Number(raw.maxConcurrency);
  if (!Number.isInteger(maxSubagentsRaw) || maxSubagentsRaw <= 0) {
    throw orchestrationError('invalid_orchestration_spec', 'maxSubagents must be a positive integer', { field: 'maxSubagents', value: raw.maxSubagents });
  }
  if (!Number.isInteger(maxConcurrencyRaw) || maxConcurrencyRaw <= 0) {
    throw orchestrationError('invalid_orchestration_spec', 'maxConcurrency must be a positive integer', { field: 'maxConcurrency', value: raw.maxConcurrency });
  }
  const maxSubagents = Math.min(maxSubagentsRaw, hardLimits.maxSubagents);
  const maxConcurrency = Math.min(maxConcurrencyRaw, hardLimits.maxConcurrency);

  let subtasks = raw.subtasks;
  if (Array.isArray(raw.subtasks)) {
    subtasks = raw.subtasks.map((subtask) => {
      if (!subtask || typeof subtask !== 'object' || Array.isArray(subtask)) return subtask;
      const next = { ...subtask };
      if (next.permissions !== undefined) {
        if (!Array.isArray(next.permissions)) {
          throw orchestrationError('invalid_orchestration_spec', 'subtask permissions must be an array', { subtaskId: String(next.id || '') });
        }
        next.permissions = intersectTaskPermissions(parentPermissions, next.permissions);
      }
      if (next.maxSteps !== undefined) {
        const parsedSteps = Number(next.maxSteps);
        if (Number.isInteger(parsedSteps) && parsedSteps > 0) next.maxSteps = Math.min(parsedSteps, parentMaxSteps);
        else delete next.maxSteps;
      }
      return next;
    });
  }

  const normalized = {
    ...raw,
    mode: swarmRequested ? SWARM_MODE : (raw.mode === undefined ? ORCHESTRATION_DEFAULT_MODE : raw.mode),
    conflictPolicy: raw.conflictPolicy === undefined ? ORCHESTRATION_DEFAULT_CONFLICT_POLICY : raw.conflictPolicy,
    maxSubagents,
    maxConcurrency,
  };
  if (subtasks !== undefined) normalized.subtasks = subtasks;
  if (swarmRequested && raw.swarm !== undefined) {
    const swarmInput = { ...raw.swarm };
    if (swarmInput.roles !== undefined) {
      if (!Array.isArray(swarmInput.roles)) throw orchestrationError('invalid_orchestration_spec', 'swarm.roles must be an array');
      swarmInput.roles = swarmInput.roles.map((role) => {
        if (!role || typeof role !== 'object' || Array.isArray(role)) return role;
        const nextRole = { ...role };
        if (nextRole.permissions !== undefined) {
          if (!Array.isArray(nextRole.permissions)) {
            throw orchestrationError('invalid_orchestration_spec', 'swarm role permissions must be an array');
          }
          nextRole.permissions = intersectTaskPermissions(parentPermissions, nextRole.permissions);
        }
        if (nextRole.maxSteps !== undefined) {
          const parsedSteps = Number(nextRole.maxSteps);
          if (Number.isInteger(parsedSteps) && parsedSteps > 0) nextRole.maxSteps = Math.min(parsedSteps, parentMaxSteps);
          else delete nextRole.maxSteps;
        }
        return nextRole;
      });
    }
    normalized.swarm = swarmInput;
  }
  return normalized;
}

