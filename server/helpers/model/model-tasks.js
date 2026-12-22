'use strict';

/**
 * helpers/model/model-tasks.js — 小型任务型模型调用（非流式 summary/explanation/report 等）。
 *
 * UPG-P1-04：
 *   - taskKind → 网关角色路由（强模型规划 planner / 执行与摘要 agent·summary 可由角色绑定区分）；
 *   - 进程内确定性响应缓存（同 role/profile/model/messages/temperature 等重复请求零外呼零成本）；
 *   - 失败/错误响应不缓存；未注入网关时行为与既有路径一致。
 */

const crypto = require('node:crypto');

const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 10 * 60 * 1000;
const _responseCache = new Map();
const _cacheStats = { hits: 0, misses: 0 };

const TASK_KIND_TO_ROLE = Object.freeze({
  plan: 'planner',
  planner: 'planner',
  execute: 'agent',
  agent: 'agent',
  chat: 'chat',
  summary: 'summary',
  report: 'report',
  explanation: 'explanation',
  vision: 'vision',
  embedding: 'embedding',
});

function roleForTaskKind(taskKind) {
  const key = String(taskKind || '').trim().toLowerCase();
  const role = Object.getOwnPropertyDescriptor(TASK_KIND_TO_ROLE, key)?.value;
  return role || null;
}

function pruneResponseCache(now = Date.now()) {
  for (const [key, entry] of _responseCache.entries()) {
    if (!entry || entry.expiresAt <= now) _responseCache.delete(key);
  }
  while (_responseCache.size > CACHE_MAX_ENTRIES) {
    const oldest = _responseCache.keys().next().value;
    if (oldest === undefined) break;
    _responseCache.delete(oldest);
  }
}

function responseCacheKey({ role, profileId, body, telemetry }) {
  const userId = telemetry && telemetry.userId ? String(telemetry.userId) : '';
  const payload = JSON.stringify({ role: role || null, profileId: profileId || null, userId, body });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function readResponseCache(key) {
  const entry = _responseCache.get(key);
  if (!entry) { _cacheStats.misses += 1; return null; }
  if (entry.expiresAt <= Date.now()) {
    _responseCache.delete(key);
    _cacheStats.misses += 1;
    return null;
  }
  _responseCache.delete(key);
  _responseCache.set(key, entry);
  _cacheStats.hits += 1;
  return entry.response;
}

function writeResponseCache(key, response) {
  pruneResponseCache();
  _responseCache.set(key, { response, expiresAt: Date.now() + CACHE_TTL_MS });
}

function getModelTaskCacheStats() {
  pruneResponseCache();
  return { entries: _responseCache.size, hits: _cacheStats.hits, misses: _cacheStats.misses, ttlMs: CACHE_TTL_MS, maxEntries: CACHE_MAX_ENTRIES };
}

function clearModelTaskCache() {
  _responseCache.clear();
  _cacheStats.hits = 0;
  _cacheStats.misses = 0;
}

function responseText(response) {
  if (!response || response.error) return '';
  const message = response.choices && response.choices[0] && response.choices[0].message;
  return String((message && message.content) || '').trim();
}

function parseJsonText(text) {
  const source = String(text || '').trim();
  if (!source) return null;
  try {
    return JSON.parse(source);
  } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  const objectMatch = source.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      return JSON.parse(objectMatch[0]);
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  }
  const arrayMatch = source.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    try {
      return JSON.parse(arrayMatch[0]);
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  }
  return null;
}

async function callModelTask({
  role,
  taskKind,
  messages,
  temperature,
  maxTokens,
  responseFormat,
  telemetry,
  profileId,
  parameters,
  gateway,
}) {
  const effectiveRole = role || (taskKind ? roleForTaskKind(taskKind) : 'chat');
  const body = {
    ...(parameters || {}),
    messages: Array.isArray(messages) ? messages : [],
    stream: false,
  };
  if (temperature !== undefined) body.temperature = temperature;
  if (maxTokens !== undefined) body.max_tokens = maxTokens;
  if (responseFormat !== undefined) body.response_format = responseFormat;
  const cacheDisabled = telemetry && (telemetry.cache === false || telemetry.noCache === true);
  const cacheKey = cacheDisabled ? null : responseCacheKey({
    role: effectiveRole, profileId: profileId || null, body, telemetry,
  });
  if (cacheKey) {
    const cached = readResponseCache(cacheKey);
    if (cached) {
      return { response: cached, text: responseText(cached), error: cached && cached.error, cached: true };
    }
  }
  const targetGateway = gateway || require('../model-gateway').modelGateway;
  const response = await targetGateway.chat({ role: effectiveRole, profileId, body, telemetry });
  if (cacheKey && response && !response.error) writeResponseCache(cacheKey, response);
  return { response, text: responseText(response), error: response && response.error, cached: false };
}

module.exports = {
  callModelTask,
  responseText,
  parseJsonText,
  roleForTaskKind,
  getModelTaskCacheStats,
  clearModelTaskCache,
  TASK_KIND_TO_ROLE,
};
