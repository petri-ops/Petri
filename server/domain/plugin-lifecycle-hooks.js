'use strict';

/**
 * plugin-lifecycle-hooks.js — 插件生命周期 Hook 注册与有界派发（M4-ECOSYSTEM-CLOSEOUT）。
 * - 仅开放 TurnEnded / Interrupt 两个受控事件；
 * - 支持声明式 plugin.json hooks（object / array 形态）与编程式 handler 注册；
 * - 脚本路径强制 realpath 包含校验（防目录穿越），env 经 child-env-sanitizer 剥离；
 * - 单钩子有界超时（默认 3s / 上限 10s），失败/超时仅记本地有界审计环，永不阻断主终态。
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const logger = require('../../vendor/kernel-adapters/lib/logger.js');
const { childEnv } = require('../../libs/libcore/child-env-sanitizer.js');

const LIFECYCLE_EVENTS = Object.freeze(['TurnEnded', 'Interrupt']);
const LIFECYCLE_EVENT_SET = new Set(LIFECYCLE_EVENTS);
const DEFAULT_HOOK_TIMEOUT_MS = 3_000;
const MAX_HOOK_TIMEOUT_MS = 10_000;
const MAX_AUDIT_ENTRIES = 100;

/**
 * @typedef {{
 *   id: string,
 *   pluginId: string,
 *   event: 'TurnEnded' | 'Interrupt',
 *   handler: ((payload: any) => any) | null,
 *   scriptPath: string | null,
 *   pluginDir: string | null,
 *   timeoutMs: number,
 *   source: 'declarative' | 'programmatic',
 * }} HookRecord
 */

/** @type {Map<string, HookRecord>} */
const hooks = new Map();
/** @type {Array<{ id: string, pluginId: string, event: string, status: 'ok' | 'error' | 'timeout', durationMs: number, error: string | null, at: string }>} */
const auditLog = [];
let nextHookSeq = 1;

/**
 * @param {unknown} value
 * @returns {number}
 */
function clampTimeoutMs(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_HOOK_TIMEOUT_MS;
  return Math.min(MAX_HOOK_TIMEOUT_MS, Math.max(50, Math.round(num)));
}

/**
 * @param {string} pluginDir
 * @param {string} relScript
 * @returns {{ ok: true, scriptPath: string, pluginRoot: string } | { ok: false, error: string }}
 */
function resolvePluginHookScript(pluginDir, relScript) {
  if (!pluginDir || typeof pluginDir !== 'string' || !relScript || typeof relScript !== 'string') {
    return { ok: false, error: 'hook_script_invalid' };
  }
  if (path.isAbsolute(relScript) || relScript.includes('\0')) {
    return { ok: false, error: 'hook_script_traversal' };
  }
  const normalizedRel = path.normalize(relScript);
  if (normalizedRel.startsWith('..') || normalizedRel.includes(`..${path.sep}`)) {
    return { ok: false, error: 'hook_script_traversal' };
  }
  const root = path.resolve(pluginDir);
  const candidate = path.resolve(root, normalizedRel);
  const relativeCheck = path.relative(root, candidate);
  if (!relativeCheck || relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
    return { ok: false, error: 'hook_script_traversal' };
  }
  if (fs.existsSync(root) && fs.existsSync(candidate)) {
    const realRoot = fs.realpathSync(root);
    const realCandidate = fs.realpathSync(candidate);
    const realRel = path.relative(realRoot, realCandidate);
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
      return { ok: false, error: 'hook_script_traversal' };
    }
    return { ok: true, scriptPath: realCandidate, pluginRoot: realRoot };
  }
  return { ok: true, scriptPath: candidate, pluginRoot: root };
}

/**
 * @param {{ id?: string, pluginId?: string, event?: string, handler?: ((payload: any) => any), script?: string, pluginDir?: string, timeoutMs?: number, source?: 'declarative' | 'programmatic' }} entry
 * @returns {{ ok: true, id: string } | { ok: false, error: string }}
 */
function registerPluginLifecycleHook(entry) {
  if (!entry || typeof entry !== 'object') {
    return { ok: false, error: 'hook_invalid_entry' };
  }
  const event = String(entry.event || '');
  if (!LIFECYCLE_EVENT_SET.has(event)) {
    return { ok: false, error: 'hook_unknown_event' };
  }
  const pluginId = typeof entry.pluginId === 'string' && entry.pluginId.trim()
    ? entry.pluginId.trim().slice(0, 120)
    : 'anonymous-plugin';
  const id = typeof entry.id === 'string' && entry.id.trim()
    ? entry.id.trim().slice(0, 160)
    : `${pluginId}:${event}:${nextHookSeq++}`;

  const hasHandler = typeof entry.handler === 'function';
  let scriptPath = null;
  let pluginDir = null;
  if (!hasHandler) {
    const resolved = resolvePluginHookScript(entry.pluginDir || '', entry.script || '');
    if (resolved.ok === false) return { ok: false, error: resolved.error };
    scriptPath = resolved.scriptPath;
    pluginDir = resolved.pluginRoot;
  }

  hooks.set(id, {
    id,
    pluginId,
    event: /** @type {'TurnEnded' | 'Interrupt'} */ (event),
    handler: hasHandler ? /** @type {(payload: any) => any} */ (entry.handler) : null,
    scriptPath,
    pluginDir,
    timeoutMs: clampTimeoutMs(entry.timeoutMs),
    source: entry.source === 'declarative' ? 'declarative' : 'programmatic',
  });
  return { ok: true, id };
}

/**
 * @param {string} id
 * @returns {boolean}
 */
function unregisterPluginLifecycleHook(id) {
  return hooks.delete(String(id || ''));
}

/**
 * @param {string} [pluginId]
 */
function clearPluginLifecycleHooks(pluginId) {
  if (!pluginId) {
    hooks.clear();
    return;
  }
  for (const [id, rec] of hooks.entries()) {
    if (rec.pluginId === pluginId) hooks.delete(id);
  }
}

/**
 * @param {string} [event]
 */
function listPluginLifecycleHooks(event) {
  const out = [];
  for (const rec of hooks.values()) {
    if (event && rec.event !== event) continue;
    out.push({
      id: rec.id,
      pluginId: rec.pluginId,
      event: rec.event,
      mode: rec.handler ? 'handler' : 'script',
      timeoutMs: rec.timeoutMs,
      source: rec.source,
    });
  }
  return out;
}

/**
 * @param {number} [limit]
 */
function getLifecycleHookAuditLog(limit = 50) {
  const max = Math.max(1, Math.min(MAX_AUDIT_ENTRIES, Number(limit) || 50));
  return auditLog.slice(-max);
}

function resetLifecycleHookAuditLog() {
  auditLog.length = 0;
}

/**
 * 将已装载插件的声明式 `hooks` 字段同步进注册表（清理旧 declarative 项）。
 * 支持两种形态：{ TurnEnded: { script, timeoutMs }, Interrupt: ... } 与 Array<{ event, script, timeoutMs }>。
 * @param {Array<Record<string, any>>} plugins
 */
function syncDeclarativePluginHooks(plugins) {
  for (const [id, rec] of hooks.entries()) {
    if (rec.source === 'declarative') hooks.delete(id);
  }
  let registered = 0;
  let rejected = 0;
  for (const plugin of Array.isArray(plugins) ? plugins : []) {
    if (!plugin || typeof plugin !== 'object' || !plugin.hooks || !plugin.pluginDir) continue;
    const pluginId = typeof plugin.id === 'string' && plugin.id ? plugin.id : 'unknown-plugin';
    /** @type {Array<{ event: string, script?: string, timeoutMs?: number }>} */
    const specs = [];
    if (Array.isArray(plugin.hooks)) {
      for (const item of plugin.hooks) {
        if (item && typeof item === 'object') {
          specs.push({ event: String(item.event || ''), script: item.script, timeoutMs: item.timeoutMs });
        }
      }
    } else if (typeof plugin.hooks === 'object') {
      if (plugin.hooks.TurnEnded && typeof plugin.hooks.TurnEnded === 'object') {
        specs.push({ event: 'TurnEnded', script: plugin.hooks.TurnEnded.script, timeoutMs: plugin.hooks.TurnEnded.timeoutMs });
      }
      if (plugin.hooks.Interrupt && typeof plugin.hooks.Interrupt === 'object') {
        specs.push({ event: 'Interrupt', script: plugin.hooks.Interrupt.script, timeoutMs: plugin.hooks.Interrupt.timeoutMs });
      }
    }
    specs.forEach((spec, idx) => {
      const res = registerPluginLifecycleHook({
        id: `decl:${pluginId}:${spec.event}:${idx}`,
        pluginId,
        event: spec.event,
        script: spec.script,
        pluginDir: plugin.pluginDir,
        timeoutMs: spec.timeoutMs,
        source: 'declarative',
      });
      if (res.ok) registered += 1;
      else {
        rejected += 1;
        const errCode = res.ok === false ? res.error : 'unknown';
        logger.warn('[plugin-lifecycle-hooks] 跳过非法声明式钩子', { pluginId, event: spec.event, error: errCode });
      }
    });
  }
  return { registered, rejected };
}

/**
 * @param {HookRecord} rec
 * @param {Record<string, any>} payload
 * @returns {Promise<{ status: 'ok' | 'error' | 'timeout', error: string | null }>}
 */
function executeHookWithTimeout(rec, payload) {
  if (rec.handler) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (out) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(out);
      };
      const timer = setTimeout(() => done({ status: 'timeout', error: `hook_timeout:${rec.timeoutMs}ms` }), rec.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      Promise.resolve()
        .then(() => rec.handler && rec.handler(payload))
        .then(() => done({ status: 'ok', error: null }))
        .catch((err) => done({ status: 'error', error: err && err.message ? err.message : String(err) }));
    });
  }
  if (!rec.scriptPath || !rec.pluginDir) {
    return Promise.resolve({ status: 'error', error: 'hook_script_missing' });
  }
  const scriptPath = rec.scriptPath;
  const pluginDir = rec.pluginDir;
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [scriptPath],
      {
        cwd: pluginDir,
        timeout: rec.timeoutMs,
        killSignal: 'SIGKILL',
        maxBuffer: 256 * 1024,
        env: {
          ...childEnv(),
          PETRI_HOOK_EVENT: rec.event,
          PETRI_HOOK_PAYLOAD: JSON.stringify(payload),
        },
      },
      (err) => {
        if (!err) {
          resolve({ status: 'ok', error: null });
          return;
        }
        if (err.killed) {
          resolve({ status: 'timeout', error: `hook_timeout:${rec.timeoutMs}ms` });
          return;
        }
        resolve({ status: 'error', error: err.message || 'hook_script_failed' });
      },
    );
    child.on('error', () => { /* 错误已在 execFile 回调归一化 */ });
  });
}

/**
 * 派发指定生命周期事件到所有匹配钩子（永不抛异常）。
 * @param {string} event
 * @param {Record<string, any>} [context]
 */
async function dispatchPluginLifecycleHooks(event, context = {}) {
  if (!LIFECYCLE_EVENT_SET.has(event)) {
    return { event, invoked: 0, results: [] };
  }
  const matched = [];
  for (const rec of hooks.values()) {
    if (rec.event === event) matched.push(rec);
  }
  if (matched.length === 0) {
    return { event, invoked: 0, results: [] };
  }
  const payload = { event, ...context, at: new Date().toISOString() };
  const results = await Promise.all(matched.map(async (rec) => {
    const start = Date.now();
    const outcome = await executeHookWithTimeout(rec, payload);
    const entry = {
      id: rec.id,
      pluginId: rec.pluginId,
      event: rec.event,
      status: outcome.status,
      durationMs: Math.max(0, Date.now() - start),
      error: outcome.error,
      at: new Date().toISOString(),
    };
    auditLog.push(entry);
    if (auditLog.length > MAX_AUDIT_ENTRIES) auditLog.splice(0, auditLog.length - MAX_AUDIT_ENTRIES);
    return entry;
  }));
  return { event, invoked: matched.length, results };
}

module.exports = {
  LIFECYCLE_EVENTS,
  DEFAULT_HOOK_TIMEOUT_MS,
  MAX_HOOK_TIMEOUT_MS,
  resolvePluginHookScript,
  registerPluginLifecycleHook,
  unregisterPluginLifecycleHook,
  clearPluginLifecycleHooks,
  listPluginLifecycleHooks,
  syncDeclarativePluginHooks,
  dispatchPluginLifecycleHooks,
  getLifecycleHookAuditLog,
  resetLifecycleHookAuditLog,
};
