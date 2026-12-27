/**
 * mcp/client-manager.js — MCP 客户端连接管理器（stdio）
 *
 * BLOCK-156 P2（D3 裁决：v1 仅 stdio）。应用作为 MCP client 连接第三方
 * MCP server（本地子进程），工具发现/调用供 P3 投影进 agent 工具集。
 *
 * 进程归属（架构裁决）：本管理器住在 petri-server 后端进程——MCP 连接必须
 * 与 agent 工具执行同进程（P3 callTool 进程内直达，零跨进程通道）。
 *
 * SDK ESM-only：CJS 侧动态 import()（先例 src/mcp-server.js:13-16）。
 * 全部 API 返回 { ok, error? } 形状不抛异常（R1 护栏：连接失败降级为
 * 状态错误，绝不阻塞内建工具注册或后端其它路径）。
 */

'use strict';

const crypto = require('node:crypto');
// BLOCK-511 S3.1c — 子进程环境凭据剥离单源
const { sanitizeChildEnv } = require('../../libs/libcore/child-env-sanitizer');
const logger = require('../logger');
const settings = require('../helpers/mcp/mcp-settings');
const oauthProvider = require('./oauth-provider');
const oauthStore = require('../helpers/mcp/mcp-oauth-store');
const clientCapabilities = require('./client-capabilities');

const CONNECT_TIMEOUT_MS = 20_000;
const LIST_TOOLS_TIMEOUT_MS = 10_000;
const CALL_TOOL_TIMEOUT_MS = 60_000;
const MAX_LIST_PAGES = 20;

async function _listAllTools(client) {
  const collected = [];
  const seenCursors = new Set();
  let cursor;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const params = cursor ? { cursor } : undefined;
    const res = await _withTimeout(client.listTools(params), LIST_TOOLS_TIMEOUT_MS, 'list_tools');
    if (Array.isArray(res && res.tools)) collected.push(...res.tools);
    const next = res && typeof res.nextCursor === 'string' && res.nextCursor ? res.nextCursor : null;
    if (!next || seenCursors.has(next)) break;
    seenCursors.add(next);
    cursor = next;
  }
  return collected;
}

/** @type {Map<string, {
 *   status: 'connecting'|'connected'|'disconnected'|'error'|'auth_required'|'authorizing',
 *   tools: Array<object>, error: string|null, client: object|null, connectedAt: number|null,
 *   transport: 'stdio'|'http'|'sse', lastErrorAt: number|null, authStartedAt: number|null
 * }>} */
const _sessions = new Map();

/** 模块级 SDK 动态加载缓存（ESM 单例）。 */
let _sdkPromise = null;
async function _loadSdk() {
  if (!_sdkPromise) {
    _sdkPromise = (async () => {
      const [{ Client }, { StdioClientTransport }] = await Promise.all([
        import('@modelcontextprotocol/sdk/client/index.js'),
        import('@modelcontextprotocol/sdk/client/stdio.js'),
      ]);
      // BLOCK-163 W3 P3（CAP-3）— streamable HTTP 传输（SDK ≥1.x 内建，零新增依赖；
      // 加载失败不拖累 stdio——仅 http 传输按需 import）
      let StreamableHTTPClientTransport = null;
      try {
        ({ StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js'));
      } catch { /* 旧 SDK 无此传输：http 配置在 connect 时诚实报错 */ }
      // BLOCK-258 Q8-REM — 旧版 SSE 传输（SDK 1.29 自带，eventsource 已随 SDK 依赖，零新增依赖）
      let SSEClientTransport = null;
      try {
        ({ SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js'));
      } catch { /* 旧 SDK 无此传输：sse 配置在 connect 时诚实报错 */ }
      // BLOCK-239 — 授权需求判定用 SDK 的 UnauthorizedError（缺失时回退消息匹配）
      let UnauthorizedError = null;
      try {
        ({ UnauthorizedError } = await import('@modelcontextprotocol/sdk/client/auth.js'));
      } catch { /* 旧 SDK 无 auth 模块 */ }
      // 双向能力请求 Schema（roots / sampling / elicitation；缺失时诚实跳过）
      let ListRootsRequestSchema = null;
      let CreateMessageRequestSchema = null;
      let ElicitRequestSchema = null;
      try {
        ({ ListRootsRequestSchema, CreateMessageRequestSchema, ElicitRequestSchema } = await import('@modelcontextprotocol/sdk/types.js'));
      } catch { /* 旧 SDK 无对应 schema */ }
      return {
        Client,
        StdioClientTransport,
        StreamableHTTPClientTransport,
        SSEClientTransport,
        UnauthorizedError,
        ListRootsRequestSchema,
        CreateMessageRequestSchema,
        ElicitRequestSchema,
      };
    })().catch((e) => {
      _sdkPromise = null; // 失败不缓存——下次重试
      throw e;
    });
  }
  return _sdkPromise;
}

function _session(id) {
  if (!_sessions.has(id)) {
    _sessions.set(id, {
      status: 'disconnected', tools: [], error: null, client: null, connectedAt: null,
      transport: 'stdio', lastErrorAt: null, authStartedAt: null,
    });
  }
  return _sessions.get(id);
}

function _withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label}_timeout_${ms}ms`)), ms)),
  ]);
}

/** 连接一个 server（按 settings 内配置）。 */
async function connectServer(id) {
  const cfg = settings.getMcpServer(id);
  if (!cfg) return { ok: false, error: 'server_not_found' };
  const sess = _session(id);
  if (sess.status === 'connected') return { ok: true, alreadyConnected: true };
  if (sess.status === 'connecting') return { ok: false, error: 'connect_in_progress' };

  // 已有半死连接先收尾
  await _closeQuietly(id);

  sess.status = 'connecting';
  sess.error = null;
  let UnauthorizedError = null;
  try {
    const sdk = await _loadSdk();
    UnauthorizedError = sdk.UnauthorizedError;
    const { Client, StdioClientTransport } = sdk;
    const client = new Client({ name: 'petri-desktop', version: '0.1.0' }, {
      capabilities: clientCapabilities.buildClientCapabilities(),
    });
    clientCapabilities.attachClientCapabilities(client, id, sdk);
    // BLOCK-163/258 — 三传输：stdio 子进程；http=StreamableHTTP；sse=旧版 SSE（均支持自定义 headers）。
    let transport;
    if (isRemoteConfig(cfg)) {
      // BLOCK-239 — 有 token 才挂 provider（刷新/复用）；无 token 不自动生成
      // 授权 URL，避免启动 autoConnect 时为所有未授权 server 造 pending 状态。
      const useAuth = oauthStore.hasTokens(id);
      transport = createRemoteTransport(
        sdk,
        cfg,
        id,
        useAuth ? oauthProvider.createOAuthProvider(id) : null,
      );
    } else {
      // BLOCK-434（M5-2 接线）：stdio 启动前过判据单源，见 adjudicateStdioConfig。
      const verdict = adjudicateStdioConfig({
        command: cfg.command,
        args: cfg.args,
        allowlistEnv: process.env.PETRI_MCP_COMMAND_ALLOWLIST,
      });
      if (!verdict.ok) {
        const error = Object.assign(new Error(`mcp_command_rejected: ${verdict.reasonCode}`), {
          reasonCode: verdict.reasonCode,
          status: verdict.status,
        });
        throw error;
      }
      // BLOCK-511 S3.1c — stdio 子进程环境过共用凭据剥离（服务器自身 env 合并后同剥）；
      // 连接日志只写被剥除的变量名，不写值。
      const { env: childEnv, stripped } = sanitizeChildEnv({ ...process.env, ...(cfg.env || {}) });
      if (stripped.length) logger.warn(`[mcp-client] stripped env keys for ${cfg.id || cfg.command}: ${stripped.join(', ')}`);
      transport = new StdioClientTransport({
        command: cfg.command,
        args: cfg.args || [],
        env: childEnv,
      });
    }
    await _withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, 'connect');
    sess.client = client;
    sess.transport = cfg.transport === 'http' ? 'http' : cfg.transport === 'sse' ? 'sse' : 'stdio';
    sess.status = 'connected';
    sess.connectedAt = Date.now();
    // 连接即拉一次工具清单（货架预览 + P3 投影数据源；支持 nextCursor 分页）
    sess.tools = await _listAllTools(client).catch((e) => {
      sess.error = `list_tools_failed: ${e.message}`;
      return [];
    });
    return { ok: true, toolCount: sess.tools.length };
  } catch (e) {
    const authRequired = isAuthRequired(e, UnauthorizedError);
    sess.status = authRequired ? 'auth_required' : 'error';
    sess.error = authRequired
      ? 'authorization_required'
      : (e && e.message ? String(e.message) : String(e));
    sess.lastErrorAt = Date.now();
    sess.client = null;
    sess.authStartedAt = null;
    return { ok: false, error: authRequired ? 'authorization_required' : sess.error };
  }
}

function isAuthRequired(error, UnauthorizedErrorClass) {
  if (UnauthorizedErrorClass && error instanceof UnauthorizedErrorClass) return true;
  if (error && error.name === 'UnauthorizedError') return true;
  const message = String((error && error.message) || error || '');
  // 仅认明确的授权语义；不把裸 401 当“需授权”（SSE/自定义 Header 的 401 不是 OAuth）。
  return /unauthorized|missing authorization|invalid_token|www-authenticate/i.test(message);
}

function isRemoteConfig(cfg) {
  return cfg && (cfg.transport === 'http' || cfg.transport === 'sse');
}

/** BLOCK-258 — 远程传输工厂（HTTP/SSE 共用自定义 headers；有 token 才挂 authProvider）。 */
function createRemoteTransport(sdk, cfg, id, authProvider) {
  if (!cfg.url || !/^https?:\/\//.test(cfg.url)) {
    throw new Error(cfg.transport === 'sse' ? 'sse_url_required' : 'http_url_required');
  }
  const headers = cfg.headers && Object.keys(cfg.headers).length > 0 ? cfg.headers : null;
  const options = {
    ...(authProvider ? { authProvider } : {}),
    ...(headers ? { requestInit: { headers } } : {}),
  };
  if (cfg.transport === 'sse') {
    if (!sdk.SSEClientTransport) throw new Error('sse_transport_unavailable_in_sdk');
    return new sdk.SSEClientTransport(new URL(cfg.url), options);
  }
  if (!sdk.StreamableHTTPClientTransport) throw new Error('http_transport_unavailable_in_sdk');
  return new sdk.StreamableHTTPClientTransport(new URL(cfg.url), options);
}

function safeStateEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

/**
 * BLOCK-239 — 开始 OAuth 授权。返回 redirect（含 authorizationUrl）或 connected。
 * 不自己打开浏览器；由路由把 URL 交给 UI。
 */
async function beginAuthorization(id, options = {}) {
  const cfg = settings.getMcpServer(id);
  if (!cfg) return { ok: false, error: 'server_not_found' };
  if (!isRemoteConfig(cfg)) return { ok: false, error: 'oauth_requires_remote' };
  const sess = _session(id);
  if (sess.status === 'connected') return { ok: true, status: 'connected', toolCount: sess.tools.length };

  await _closeQuietly(id);
  sess.status = 'authorizing';
  sess.error = null;
  sess.authStartedAt = Date.now();

  let client = null;
  let UnauthorizedError = null;
  try {
    const sdk = await _loadSdk();
    UnauthorizedError = sdk.UnauthorizedError;
    const { Client } = sdk;
    const provider = oauthProvider.createOAuthProvider(id, { redirectBase: options.redirectBase });
    client = new Client({ name: 'petri-desktop', version: '0.1.0' }, {
      capabilities: clientCapabilities.buildClientCapabilities(),
    });
    clientCapabilities.attachClientCapabilities(client, id, sdk);
    const transport = createRemoteTransport(sdk, cfg, id, provider);
    await _withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, 'connect');
    sess.client = client;
    sess.transport = cfg.transport === 'sse' ? 'sse' : 'http';
    sess.status = 'connected';
    sess.connectedAt = Date.now();
    sess.authStartedAt = null;
    sess.tools = await _listAllTools(client).catch((e) => {
      sess.error = `list_tools_failed: ${e.message}`;
      return [];
    });
    return { ok: true, status: 'connected', toolCount: sess.tools.length };
  } catch (e) {
    const authRequired = isAuthRequired(e, UnauthorizedError);
    const authorizationUrl = authRequired ? oauthProvider.authorizationUrlFor(id) : null;
    if (client) {
      try { await client.close(); } catch { /* 部分连接关闭失败不掩盖主错误 */ }
    }
    if (authRequired && authorizationUrl) {
      sess.status = 'authorizing';
      sess.error = null;
      sess.client = null;
      return { ok: true, status: 'redirect', authorizationUrl };
    }
    sess.status = 'error';
    sess.error = authRequired
      ? 'authorization_url_missing'
      : (e && e.message ? String(e.message) : String(e));
    sess.lastErrorAt = Date.now();
    sess.authStartedAt = null;
    return { ok: false, error: sess.error };
  }
}

/**
 * BLOCK-239 — 回调完成授权：校验 state → finishAuth（SDK 换 token 并 saveTokens）
 * → 重连。失败只返回可读错误码，不把 code/token 写日志。
 */
async function completeAuthorization(id, code, state) {
  const cfg = settings.getMcpServer(id);
  if (!cfg) return { ok: false, error: 'server_not_found' };
  if (!isRemoteConfig(cfg)) return { ok: false, error: 'oauth_requires_remote' };
  const pending = oauthProvider.pendingFor(id);
  const sess = _session(id);
  if (!pending) {
    sess.status = 'error';
    sess.error = 'authorization_pending_missing';
    return { ok: false, error: sess.error };
  }
  if (!safeStateEqual(pending.state, state)) {
    sess.status = 'error';
    sess.error = 'authorization_state_invalid';
    return { ok: false, error: sess.error };
  }

  let transport = null;
  try {
    const sdk = await _loadSdk();
    const provider = oauthProvider.createOAuthProvider(id, { redirectBase: pending.redirectBase });
    transport = createRemoteTransport(sdk, cfg, id, provider);
    await _withTimeout(transport.finishAuth(String(code)), CONNECT_TIMEOUT_MS, 'finish_auth');
  } catch {
    if (transport) {
      try { await transport.close(); } catch { /* already closed */ }
    }
    sess.status = 'error';
    sess.error = 'authorization_exchange_failed';
    sess.lastErrorAt = Date.now();
    return { ok: false, error: sess.error };
  }
  try { await transport.close(); } catch { /* already closed */ }
  oauthStore.clearPending(id);
  const conn = await connectServer(id);
  if (!conn.ok) return conn;
  return { ok: true, toolCount: conn.toolCount };
}

async function _closeQuietly(id) {
  const sess = _sessions.get(id);
  if (sess && sess.client) {
    try {
      await sess.client.close();
    } catch { /* 对端已死等场景静默 */ }
  }
  if (sess) {
    sess.client = null;
  }
}

/** 断开一个 server。 */
async function disconnectServer(id) {
  if (!_sessions.has(id)) return { ok: false, error: 'server_not_connected' };
  await _closeQuietly(id);
  const sess = _session(id);
  sess.status = 'disconnected';
  sess.tools = [];
  sess.error = null;
  sess.connectedAt = null;
  sess.authStartedAt = null;
  return { ok: true };
}

/**
 * BLOCK-258 — 本地撤销授权（账号切换 = 撤销后重新授权）。
 * 断开连接并清 tokens/pending/verifier；默认保留动态注册的 clientInformation。
 * 只做本地撤销：服务端 access/refresh token 在过期前仍可能有效（如实声明）。
 */
async function revokeAuthorization(id, options = {}) {
  const cfg = settings.getMcpServer(id);
  if (!cfg) return { ok: false, error: 'server_not_found' };
  if (!isRemoteConfig(cfg)) return { ok: false, error: 'oauth_requires_remote' };
  await _closeQuietly(id);
  const sess = _session(id);
  sess.status = 'disconnected';
  sess.tools = [];
  sess.error = null;
  sess.connectedAt = null;
  sess.authStartedAt = null;
  const forgetClient = options.forgetClient === true;
  const result = forgetClient ? oauthStore.removeServer(id) : oauthStore.clearCredentials(id);
  if (!result.ok) return { ok: false, error: result.error || 'revoke_failed' };
  return { ok: true, revoked: true, removed: result.removed !== false, clientForgotten: forgetClient };
}

/** 调用某 server 的工具（P3 投影 handler 的执行通道）。 */
async function callServerTool(id, toolName, args = {}, options = {}) {
  const sess = _sessions.get(id);
  if (!sess || sess.status !== 'connected' || !sess.client) {
    return { ok: false, error: 'server_not_connected' };
  }
  // BLOCK-204（W5）— 逐工具超时（不传=既有 60s 常量，行为不变）
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : CALL_TOOL_TIMEOUT_MS;
  try {
    const result = await _withTimeout(
      sess.client.callTool({ name: toolName, arguments: args ?? {} }),
      timeoutMs,
      'call_tool',
    );
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e && e.message ? String(e.message) : String(e) };
  }
}

/** BLOCK-445 — MCP App 资源读取：把 tools/call 结果里的 _meta.ui.resourceUri 拉成 HTML。 */
async function readResource(id, uri) {
  const sess = _sessions.get(id);
  if (!sess || sess.status !== 'connected' || !sess.client) {
    return { ok: false, error: 'server_not_connected' };
  }
  const text = String(uri || '');
  if (!text || text.length > 2048) return { ok: false, error: 'invalid_resource_uri' };
  try {
    const result = await _withTimeout(
      sess.client.readResource({ uri: text }),
      LIST_TOOLS_TIMEOUT_MS,
      'read_resource',
    );
    const contents = Array.isArray(result && result.contents) ? result.contents : [];
    const first = contents.find((c) => typeof c.text === 'string');
    if (!first) return { ok: false, error: 'resource_has_no_text_content' };
    return { ok: true, uri: text, mimeType: first.mimeType || 'text/html', text: first.text };
  } catch (e) {
    return { ok: false, error: e && e.message ? String(e.message) : String(e) };
  }
}

/**
 * 列出已连接 server 的资源清单（MCP resources/list）。
 * @param {string} id
 * @param {{ cursor?: string }} [options]
 */
async function listResources(id, { cursor } = {}) {
  const sess = _sessions.get(id);
  if (!sess || sess.status !== 'connected' || !sess.client) {
    return { ok: false, error: 'server_not_connected', resources: [] };
  }
  try {
    const res = await _withTimeout(
      sess.client.listResources(cursor ? { cursor: String(cursor) } : undefined),
      LIST_TOOLS_TIMEOUT_MS,
      'list_resources',
    );
    return {
      ok: true,
      resources: Array.isArray(res && res.resources) ? res.resources : [],
      nextCursor: (res && res.nextCursor) || null,
    };
  } catch (e) {
    return { ok: false, error: e && e.message ? String(e.message) : String(e), resources: [] };
  }
}

/**
 * 列出已连接 server 的提示词模板（MCP prompts/list）。
 * @param {string} id
 * @param {{ cursor?: string }} [options]
 */
async function listPrompts(id, { cursor } = {}) {
  const sess = _sessions.get(id);
  if (!sess || sess.status !== 'connected' || !sess.client) {
    return { ok: false, error: 'server_not_connected', prompts: [] };
  }
  try {
    const res = await _withTimeout(
      sess.client.listPrompts(cursor ? { cursor: String(cursor) } : undefined),
      LIST_TOOLS_TIMEOUT_MS,
      'list_prompts',
    );
    return {
      ok: true,
      prompts: Array.isArray(res && res.prompts) ? res.prompts : [],
      nextCursor: (res && res.nextCursor) || null,
    };
  } catch (e) {
    return { ok: false, error: e && e.message ? String(e.message) : String(e), prompts: [] };
  }
}

/** 获取已连接 server 的指定提示词模板（MCP prompts/get）。 */
async function getPrompt(id, name, args = {}) {
  const sess = _sessions.get(id);
  if (!sess || sess.status !== 'connected' || !sess.client) {
    return { ok: false, error: 'server_not_connected' };
  }
  const promptName = String(name || '').trim();
  if (!promptName) return { ok: false, error: 'prompt_name_required' };
  if (args !== undefined && (args === null || typeof args !== 'object' || Array.isArray(args))) {
    return { ok: false, error: 'prompt_arguments_invalid' };
  }
  try {
    const res = await _withTimeout(
      sess.client.getPrompt({ name: promptName, arguments: args || {} }),
      LIST_TOOLS_TIMEOUT_MS,
      'get_prompt',
    );
    return {
      ok: true,
      description: (res && res.description) || null,
      messages: Array.isArray(res && res.messages) ? res.messages : [],
    };
  } catch (e) {
    return { ok: false, error: e && e.message ? String(e.message) : String(e) };
  }
}

/** 已连接 server 的工具清单。 */
function listServerTools(id) {
  const sess = _sessions.get(id);
  if (!sess || sess.status !== 'connected') return { ok: false, error: 'server_not_connected', tools: [] };
  return { ok: true, tools: sess.tools };
}

/** 全量状态视图（settings ∪ 运行态；无配置引用的孤儿会话也如实透出）。 */
function getStatuses() {
  const configured = settings.listMcpServers();
  const rows = configured.map((cfg) => {
    const sess = _sessions.get(cfg.id);
    // BLOCK-221（Q8）— 凭据脱敏：env/headers 值是第三方 server 的 token（落盘密文、
    // 读侧已还原明文），绝不随状态面出 HTTP。只透键名与数量。
    const { env, headers, ...rest } = cfg;
    const remote = cfg.transport === 'http' || cfg.transport === 'sse';
    const auth = remote
      ? (oauthStore.hasTokens(cfg.id) ? 'authorized'
        : (sess && (sess.status === 'auth_required' || sess.status === 'authorizing')) ? 'required'
          : 'unknown')
      : null;
    return {
      ...rest,
      envKeys: env ? Object.keys(env).sort() : [],
      envCount: env ? Object.keys(env).length : 0,
      headerKeys: headers ? Object.keys(headers).sort() : [],
      headerCount: headers ? Object.keys(headers).length : 0,
      status: sess ? sess.status : 'disconnected',
      error: sess ? sess.error : null,
      toolCount: sess ? sess.tools.length : 0,
      connectedAt: sess ? sess.connectedAt : null,
      // CAP-3 健康面：传输类型 + 最近错误时间戳透出。
      // BLOCK-239 — 未连接/授权失败时也要如实显示**配置的**传输；sess.transport
      // 在成功连接前仍是默认 stdio，不能拿它覆盖远程配置。
      transport: cfg.transport === 'http' ? 'http'
        : cfg.transport === 'sse' ? 'sse'
          : (sess ? (sess.transport || 'stdio') : 'stdio'),
      lastErrorAt: sess ? sess.lastErrorAt : null,
      // BLOCK-239 — 只透授权状态，不出现 token/client_secret
      ...(auth ? { auth } : {}),
    };
  });
  return rows;
}

/** 连接全部 autoConnect=true 的 server（fire-and-forget，永不抛）。 */
async function autoConnectConfigured() {
  for (const cfg of settings.listMcpServers()) {
    if (cfg.autoConnect === false) continue;
    void connectServer(cfg.id).catch(() => { /* connectServer 自带降级 */ });
  }
}

/** 通知所有已连接 server：客户端 roots 清单已变化（best-effort）。 */
async function notifyRootsChanged() {
  let notified = 0;
  let failed = 0;
  for (const sess of _sessions.values()) {
    if (!sess || sess.status !== 'connected' || !sess.client) continue;
    const client = /** @type {any} */ (sess.client);
    if (typeof client.sendRootsListChanged !== 'function') continue;
    try {
      await client.sendRootsListChanged();
      notified += 1;
    } catch {
      failed += 1;
    }
  }
  return { notified, failed };
}

/** 进程退出前收尾（best-effort）。 */
async function closeAll() {
  for (const id of Array.from(_sessions.keys())) {
    await _closeQuietly(id);
    _sessions.get(id).status = 'disconnected';
  }
}

/** 测试钩子。 */
function _resetForTests() {
  _sessions.clear();
  _sdkPromise = null;
}

/**
 * BLOCK-434（M5-2 接线）— stdio 启动配置判据：把 M5 的 adjudicateMcpCommand 接到真实 spawn 点。
 *   ① 注入硬化（恒生效）：command/args 不得含 shell 元字符；
 *   ② 命令白名单（显式生效）：allowlistEnv 设置时按该清单 fail-closed；未设置时保持既有语义
 *      （默认拒绝会改变产品能力面，属 U 类待裁决项，不在本包静默收窄）。
 * @param {{ command?: string, args?: string[], allowlistEnv?: string }} [input]
 */
function adjudicateStdioConfig({ command, args, allowlistEnv } = {}) {
  const { adjudicateMcpCommand } = require('../helpers/agent/security-boundaries');
  const commandText = String(command || '').trim();
  if (!commandText) {
    return { ok: false, reasonCode: 'MCP_COMMAND_EMPTY', status: 400 };
  }
  if (/[;&|`$\r\n]/.test(commandText)) {
    return { ok: false, reasonCode: 'MCP_COMMAND_SHELL_METACHAR', status: 400 };
  }
  const explicit = String(allowlistEnv || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowlisted = explicit.length > 0
    ? explicit
    : [commandText.split(/[\\/]/).pop()];
  return adjudicateMcpCommand({ command: commandText, args: Array.isArray(args) ? args : [], allowlisted });
}

module.exports = {
  adjudicateStdioConfig,
  connectServer,
  beginAuthorization,
  completeAuthorization,
  revokeAuthorization,
  disconnectServer,
  callServerTool,
  readResource,
  listResources,
  listPrompts,
  getPrompt,
  listServerTools,
  getStatuses,
  autoConnectConfigured,
  notifyRootsChanged,
  resolveWorkspaceRoots: clientCapabilities.resolveWorkspaceRoots,
  listPendingElicitations: clientCapabilities.listPendingElicitations,
  resolvePendingElicitation: clientCapabilities.resolvePendingElicitation,
  closeAll,
  _resetForTests,
};
