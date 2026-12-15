'use strict';

/**
 * helpers/model/task-routing.js — UPG-P1-04 任务级路由/回退计划面。
 *
 * 复用既有 Model Gateway 角色绑定（model_role_bindings）与 fallback 绑定
 * （model_fallback_enabled / model_fallback_bindings），把「任务类型」映射到角色：
 *   plan → planner（可由用户绑强模型）
 *   execute → agent（可由用户绑便宜/快速模型）
 *   summary → summary（低成本摘要）
 *   report / explanation / chat / vision / embedding 同既有角色
 * 只读解析（不发请求、不落状态）；实际调用/回退仍由 ModelGateway 执行。
 */

const { roleForTaskKind } = require('./model-tasks');

const TASK_KINDS = Object.freeze([
  'plan', 'execute', 'summary', 'report', 'explanation', 'chat', 'vision', 'embedding',
]);

function taskRouteProfileSummary(resolved) {
  if (!resolved || resolved.error) return null;
  return {
    profileId: resolved.profile.id,
    provider: resolved.profile.provider,
    model: resolved.model || resolved.profile.model,
    label: resolved.profile.label || resolved.profile.id,
    capabilities: Array.isArray(resolved.capabilities) ? resolved.capabilities.slice() : [],
  };
}

/**
 * 解析某任务类型的路由（主模型 + 回退候选）。
 * @param {string} taskKind plan|execute|summary|report|explanation|chat|vision|embedding
 * @param {{gateway?:object, profileId?:string|null, config?:object}} [opts]
 */
function resolveTaskRoute(taskKind, opts = {}) {
  const role = roleForTaskKind(taskKind);
  if (!role) {
    return { ok: false, taskKind: String(taskKind || ''), error: 'unknown_task_kind', message: `未知任务类型：${taskKind}` };
  }
  const gateway = opts.gateway || require('../model-gateway').modelGateway;
  let config = opts.config;
  if (!config) {
    try { config = gateway.getConfig(); } catch { config = null; }
  }
  const primaryResolved = gateway.resolve(role, opts.profileId || undefined);
  if (!primaryResolved || primaryResolved.error) {
    return {
      ok: false,
      taskKind: String(taskKind),
      role,
      error: (primaryResolved && primaryResolved.error) || 'model_profile_not_found',
      message: (primaryResolved && primaryResolved.message) || '主模型解析失败',
    };
  }
  const fallbackEnabled = Boolean(config && config.fallbackEnabled === true);
  const roleFallbacks = config && config.fallbackBindings
    ? Object.getOwnPropertyDescriptor(config.fallbackBindings, role)?.value
    : null;
  const fallbackIds = fallbackEnabled && Array.isArray(roleFallbacks)
    ? Array.from(new Set(roleFallbacks.filter((id) => id && id !== primaryResolved.profile.id)))
    : [];
  const fallbacks = fallbackIds.map((id) => {
    const resolved = gateway.resolve(role, id);
    if (!resolved || resolved.error) {
      return { profileId: id, invalid: true, error: (resolved && resolved.error) || 'model_profile_not_found' };
    }
    return { ...taskRouteProfileSummary(resolved), invalid: false };
  });
  return {
    ok: true,
    taskKind: String(taskKind),
    role,
    primary: taskRouteProfileSummary(primaryResolved),
    fallbackEnabled,
    fallbacks,
  };
}

function describeTaskRoutes(opts = {}) {
  const routes = new Map();
  for (const kind of TASK_KINDS) {
    routes.set(kind, resolveTaskRoute(kind, opts));
  }
  return Object.fromEntries(routes.entries());
}

module.exports = {
  TASK_KINDS,
  resolveTaskRoute,
  describeTaskRoutes,
};
