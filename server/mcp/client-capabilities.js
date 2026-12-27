'use strict';

/**
 * mcp/client-capabilities.js — MCP 客户端双向能力（roots / sampling / elicitation）。
 *
 * 本地主权 fail-closed 原则：
 *   - roots/list：只暴露真实存在且为绝对路径的已登记项目工作区（file:// URI，去重）。
 *   - sampling/createMessage：默认拒绝（防第三方 MCP server 静默烧 Token），
 *     仅当 mcp-server-policy 中该 server 显式 allowSampling === true 才放行；
 *     强制 maxTokens 与输入字符上限，调用全量落 memory_outbound_audit（不落原文）。
 *   - elicitation/create：默认无交互器时立即返回 { action: 'decline' }（诚实拒绝、不伪造用户同意、不挂起）；
 *     可选自定义 handler 或显式开启交互队列（带超时自动 decline）。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const logger = require('../logger');
const serverPolicy = require('../helpers/mcp/mcp-server-policy');
const memoryOutbound = require('../helpers/memory/memory-outbound');

const MAX_SAMPLING_TOKENS = 4096;
const MAX_SAMPLING_INPUT_CHARS = 32_000;
const DEFAULT_ELICIT_TIMEOUT_MS = 60_000;
const ALLOWED_ELICIT_ACTIONS = new Set(['accept', 'decline', 'cancel']);

/** @type {null | (() => Array<{ uri?: string, path?: string, name?: string }>)} */
let _rootsProvider = null;
/** @type {null | ((input: { role: string, messages: Array<{ role: string, content: string }>, temperature: number, maxTokens: number, telemetry: object }) => Promise<{ text?: string, model?: string }>)} */
let _samplingExecutor = null;
/** @type {null | ((req: { serverId: string, message: string, requestedSchema: object|null, mode: string }) => Promise<{ action: string, content?: object }>)} */
let _elicitationHandler = null;
let _interactiveQueueEnabled = false;

/** @type {Map<string, { id: string, serverId: string, message: string, requestedSchema: object|null, mode: string, createdAt: number, resolve: (val: object) => void, timer: ReturnType<typeof setTimeout> }>} */
const _pendingElicitations = new Map();

function buildClientCapabilities() {
  return {
    roots: { listChanged: true },
    sampling: {},
    elicitation: {},
  };
}

function _defaultRootsFromDb() {
  try {
    const db = require('../db').getDatabase();
    const rows = db.prepare(
      "SELECT id, name, workspace_path FROM projects WHERE workspace_path IS NOT NULL AND workspace_path != '' ORDER BY updated_at DESC LIMIT 100"
    ).all();
    return Array.isArray(rows)
      ? rows.map((row) => ({ path: String(row.workspace_path || ''), name: String(row.name || '') }))
      : [];
  } catch {
    return [];
  }
}

/** @returns {Array<{ uri: string, name: string }>} */
function resolveWorkspaceRoots() {
  let rawEntries = [];
  try {
    rawEntries = typeof _rootsProvider === 'function' ? _rootsProvider() : _defaultRootsFromDb();
  } catch {
    return [];
  }
  if (!Array.isArray(rawEntries)) return [];
  const seen = new Set();
  const roots = [];
  for (const entry of rawEntries) {
    if (!entry || typeof entry !== 'object') continue;
    let rawPath = typeof entry.path === 'string' ? entry.path.trim() : '';
    let uri = typeof entry.uri === 'string' ? entry.uri.trim() : '';
    if (!rawPath && uri.startsWith('file://')) {
      try {
        rawPath = require('node:url').fileURLToPath(uri);
      } catch {
        continue;
      }
    }
    if (!rawPath || !path.isAbsolute(rawPath)) continue;
    const resolved = path.resolve(rawPath);
    try {
      if (!fs.existsSync(resolved)) continue;
    } catch {
      continue;
    }
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    const finalUri = pathToFileURL(resolved).href;
    const name = typeof entry.name === 'string' && entry.name.trim()
      ? entry.name.trim().slice(0, 120)
      : path.basename(resolved);
    roots.push({ uri: finalUri, name });
  }
  return roots;
}

function _extractMessageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts = [];
    for (const block of content) {
      if (block && block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
    return parts.join('\n');
  }
  if (content && typeof content === 'object' && content.type === 'text' && typeof content.text === 'string') {
    return content.text;
  }
  return '';
}

function _normalizeSamplingMessages(params) {
  const raw = params && Array.isArray(params.messages) ? params.messages : [];
  if (raw.length === 0) return { ok: false, error: 'mcp_sampling_messages_required' };
  const messages = [];
  let totalChars = 0;
  const sysPrompt = params && typeof params.systemPrompt === 'string' ? params.systemPrompt.trim() : '';
  if (sysPrompt) {
    const clipped = sysPrompt.slice(0, MAX_SAMPLING_INPUT_CHARS);
    messages.push({ role: 'system', content: clipped });
    totalChars += clipped.length;
  }
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'assistant' ? 'assistant' : 'user';
    const text = _extractMessageText(item.content);
    if (!text) continue;
    const remaining = MAX_SAMPLING_INPUT_CHARS - totalChars;
    if (remaining <= 0) break;
    const clipped = text.length > remaining ? text.slice(0, remaining) : text;
    messages.push({ role, content: clipped });
    totalChars += clipped.length;
  }
  if (messages.length === 0 || (messages.length === 1 && messages[0].role === 'system')) {
    return { ok: false, error: 'mcp_sampling_messages_required' };
  }
  return { ok: true, messages, totalChars };
}

/**
 * 处理 MCP sampling/createMessage 请求（默认拒绝，仅当服务策略显式 allowSampling=true 放行）。
 * @param {string} serverId
 * @param {Record<string, any>|null|undefined} params
 * @param {{ policyStore?: object, sqlite?: object|null }} [deps]
 */
async function handleSamplingRequest(serverId, params, deps = {}) {
  const policy = deps.policyStore
    ? serverPolicy.policyForServer(serverId, deps.policyStore)
    : serverPolicy.policyForServer(serverId);
  const auditSqlite = deps.sqlite !== undefined ? deps.sqlite : null;
  if (policy.allowSampling !== true) {
    memoryOutbound.logMemoryOutbound(auditSqlite, {
      userId: 'local',
      purpose: 'mcp_sampling',
      provider: 'mcp',
      model: null,
      chars: 0,
      count: 0,
      status: 'denied',
      detail: { serverId, reason: 'sampling_not_allowed' },
    });
    throw new Error('mcp_sampling_denied_by_policy');
  }
  const normalized = _normalizeSamplingMessages(params);
  if (!normalized.ok) {
    throw new Error(normalized.error);
  }
  const requestedTokens = Number(params && params.maxTokens);
  const maxTokens = Number.isFinite(requestedTokens) && requestedTokens > 0
    ? Math.min(Math.floor(requestedTokens), MAX_SAMPLING_TOKENS)
    : 512;
  const temperature = params && typeof params.temperature === 'number' && Number.isFinite(params.temperature)
    ? Math.max(0, Math.min(2, params.temperature))
    : 0.3;
  const callInput = {
    role: 'summary',
    messages: normalized.messages,
    temperature,
    maxTokens,
    telemetry: { kind: 'mcp_sampling', serverId },
  };
  try {
    const exec = _samplingExecutor || require('../helpers/model/model-tasks').callModelTask;
    const res = await exec(callInput);
    const model = String((res && res.model) || 'petri-local');
    const text = String((res && res.text) || '');
    memoryOutbound.logMemoryOutbound(auditSqlite, {
      userId: 'local',
      purpose: 'mcp_sampling',
      provider: 'mcp',
      model,
      chars: normalized.totalChars,
      count: normalized.messages.length,
      status: 'ok',
      detail: { serverId, maxTokens },
    });
    return {
      role: 'assistant',
      content: { type: 'text', text },
      model,
      stopReason: 'endTurn',
    };
  } catch (err) {
    memoryOutbound.logMemoryOutbound(auditSqlite, {
      userId: 'local',
      purpose: 'mcp_sampling',
      provider: 'mcp',
      model: null,
      chars: normalized.totalChars,
      count: normalized.messages.length,
      status: 'error',
      detail: { serverId, message: String((err && err.message) || err).slice(0, 200) },
    });
    throw err;
  }
}

function _normalizeElicitDecision(raw) {
  if (!raw || typeof raw !== 'object') return { action: 'decline' };
  const action = ALLOWED_ELICIT_ACTIONS.has(raw.action) ? raw.action : 'decline';
  if (action === 'accept' && raw.content && typeof raw.content === 'object' && !Array.isArray(raw.content)) {
    return { action: 'accept', content: raw.content };
  }
  return { action };
}

/**
 * 处理 MCP elicitation/create 请求（默认无交互器时诚实 decline，绝不伪造同意或挂起）。
 * @param {string} serverId
 * @param {Record<string, any>|null|undefined} params
 * @param {{ timeoutMs?: number }} [options]
 */
async function handleElicitationRequest(serverId, params, options = {}) {
  const message = params && typeof params.message === 'string' ? params.message.trim() : '';
  if (!message) return { action: 'decline' };
  const requestedSchema = params && params.requestedSchema && typeof params.requestedSchema === 'object'
    ? params.requestedSchema
    : null;
  const mode = params && params.mode === 'url' ? 'url' : 'form';
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_ELICIT_TIMEOUT_MS;

  if (typeof _elicitationHandler === 'function') {
    let timer = null;
    try {
      const outcome = await Promise.race([
        Promise.resolve(_elicitationHandler({ serverId, message, requestedSchema, mode })),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ action: 'decline' }), timeoutMs);
          if (typeof timer.unref === 'function') timer.unref();
        }),
      ]);
      return _normalizeElicitDecision(outcome);
    } catch {
      return { action: 'decline' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (_interactiveQueueEnabled) {
    const id = `elicit_${crypto.randomBytes(8).toString('hex')}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (_pendingElicitations.delete(id)) {
          resolve({ action: 'decline' });
        }
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      _pendingElicitations.set(id, {
        id,
        serverId,
        message,
        requestedSchema,
        mode,
        createdAt: Date.now(),
        resolve,
        timer,
      });
    });
  }

  logger.info(`[mcp-capabilities] declined elicitation from ${serverId} (no interactive handler)`);
  return { action: 'decline' };
}

function listPendingElicitations() {
  return Array.from(_pendingElicitations.values()).map((item) => ({
    id: item.id,
    serverId: item.serverId,
    message: item.message,
    requestedSchema: item.requestedSchema,
    mode: item.mode,
    createdAt: item.createdAt,
  }));
}

/**
 * 应答挂起的 elicitation 请求。
 * @param {string} requestId
 * @param {{ action?: string, content?: object }} [decision]
 */
function resolvePendingElicitation(requestId, decision = {}) {
  const id = String(requestId || '').trim();
  const entry = _pendingElicitations.get(id);
  if (!entry) return { ok: false, error: 'not_found' };
  const action = String(decision && decision.action || '');
  if (!ALLOWED_ELICIT_ACTIONS.has(action)) {
    return { ok: false, error: 'invalid_action' };
  }
  clearTimeout(entry.timer);
  _pendingElicitations.delete(id);
  entry.resolve(_normalizeElicitDecision(decision));
  return { ok: true };
}

/**
 * 将客户端双向能力处理器挂载到 MCP Client 实例（须在 client.connect 之前调用）。
 * @param {any} client
 * @param {string} serverId
 * @param {{ ListRootsRequestSchema?: any, CreateMessageRequestSchema?: any, ElicitRequestSchema?: any }} schemas
 */
function attachClientCapabilities(client, serverId, schemas = {}) {
  if (!client || typeof client.setRequestHandler !== 'function') return;
  if (schemas.ListRootsRequestSchema) {
    client.setRequestHandler(schemas.ListRootsRequestSchema, async () => ({
      roots: resolveWorkspaceRoots(),
    }));
  }
  if (schemas.CreateMessageRequestSchema) {
    client.setRequestHandler(schemas.CreateMessageRequestSchema, async (req) => (
      handleSamplingRequest(serverId, req && req.params)
    ));
  }
  if (schemas.ElicitRequestSchema) {
    client.setRequestHandler(schemas.ElicitRequestSchema, async (req) => (
      handleElicitationRequest(serverId, req && req.params)
    ));
  }
}

function setRootsProvider(fn) {
  _rootsProvider = typeof fn === 'function' ? fn : null;
}

function setSamplingExecutor(fn) {
  _samplingExecutor = typeof fn === 'function' ? fn : null;
}

function setElicitationHandler(fn) {
  _elicitationHandler = typeof fn === 'function' ? fn : null;
}

function setInteractiveElicitationQueue(enabled) {
  _interactiveQueueEnabled = Boolean(enabled);
}

function _resetCapabilitiesForTests() {
  _rootsProvider = null;
  _samplingExecutor = null;
  _elicitationHandler = null;
  _interactiveQueueEnabled = false;
  for (const entry of _pendingElicitations.values()) {
    clearTimeout(entry.timer);
    entry.resolve({ action: 'cancel' });
  }
  _pendingElicitations.clear();
}

module.exports = {
  MAX_SAMPLING_TOKENS,
  MAX_SAMPLING_INPUT_CHARS,
  DEFAULT_ELICIT_TIMEOUT_MS,
  buildClientCapabilities,
  resolveWorkspaceRoots,
  handleSamplingRequest,
  handleElicitationRequest,
  listPendingElicitations,
  resolvePendingElicitation,
  attachClientCapabilities,
  setRootsProvider,
  setSamplingExecutor,
  setElicitationHandler,
  setInteractiveElicitationQueue,
  _resetCapabilitiesForTests,
};
