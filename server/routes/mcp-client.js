/**
 * routes/mcp-client.js — MCP 客户端管理 HTTP 路由（BLOCK-156 P2）
 *
 * 扩展中心「MCP 服务」货架的数据面；同进程直达 client-manager（连接与
 * agent 工具执行同进程——P3 投影的架构前提）。
 *
 * 端点：
 *   GET    /api/mcp/servers              全量状态（配置 ∪ 运行态）
 *   POST   /api/mcp/servers              新增/更新（body: { id, command, args?, env?, autoConnect? }）
 *   DELETE /api/mcp/servers/:id          删除（先断开）
 *   POST   /api/mcp/servers/:id/connect    连接
 *   POST   /api/mcp/servers/:id/disconnect 断开
 *   GET    /api/mcp/servers/:id/tools     已连接 server 的工具清单
 *   GET    /api/mcp/tool-policy           逐工具策略 + 生效投影上限（BLOCK-204 / W5）
 *   PUT    /api/mcp/tool-policy           写策略（400 + diagnostics；unknown-tool 只拒该条以外的整批）
 */

'use strict';

const express = require('express');
const settings = require('../helpers/mcp/mcp-settings');
// BLOCK-511 S3.1b — MCP 变更路由统一挂本机桌面 Origin 门
const { requireTrustedDesktopOrigin } = require('../../libs/libcore/local-request-boundary');
// BLOCK-511 S3.4 — async 路由抛错兜底
const { asyncHandler } = require('../helpers/runtime/async-handler');
const manager = require('../mcp/client-manager');
const toolPolicy = require('../helpers/mcp/mcp-tool-policy');
const serverPolicy = require('../helpers/mcp/mcp-server-policy');
const oauthStore = require('../helpers/mcp/mcp-oauth-store');
const projection = require('../agent-tools/mcp-projection');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function oauthPage(title, message) {
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<title>${escapeHtml(title)} · Petri</title>`,
    '<style>body{font-family:system-ui,sans-serif;background:#0b1220;color:#e6edf3;display:grid;place-items:center;min-height:100vh;margin:0}',
    'main{max-width:520px;padding:32px;border:1px solid #243149;border-radius:12px;background:#111a2e}',
    'h1{font-size:20px;margin:0 0 12px}p{line-height:1.6;color:#b7c3d6}</style>',
    '</head><body><main>',
    `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>`,
    '</main></body></html>',
  ].join('');
}

function registerMcpClientRoutes(app) {
  app.get('/api/mcp/servers', (_req, res) => {
    // BLOCK-221（Q8）— 每行附服务级策略摘要：治理状态要可见（env 已由 manager 脱敏）
    const store = serverPolicy.readStore();
    const projCounts = projection.projectedCountByServer();
    const catalogs = projection.catalogModeByServer();
    const servers = manager.getStatuses().map((row) => ({
      ...row,
      policy: {
        ...serverPolicy.summaryFor(row.id, store),
        projectedToolCount: projCounts[row.id] || 0,
        // BLOCK-241 — 大目录：解释“生效入口 2 / 已连接 N”
        catalogMode: catalogs[row.id] || null,
      },
    }));
    res.json({ status: 'ok', servers });
  });

  // BLOCK-221（Q8）— 服务级策略读写面（信任位/允许/阻断；本轮不改变审批默认）
  app.get('/api/mcp/servers/:id/policy', (req, res) => {
    const id = String(req.params.id || '');
    const known = new Set(settings.listMcpServers().map((s) => s.id));
    if (!known.has(id)) {
      res.status(404).json({ status: 'error', error: 'server_not_found' });
      return;
    }
    res.json({ status: 'ok', serverId: id, policy: serverPolicy.policyForServer(id) });
  });

  app.put('/api/mcp/servers/:id/policy', requireTrustedDesktopOrigin, express.json(), (req, res) => {
    const id = String(req.params.id || '');
    const knownIds = new Set(settings.listMcpServers().map((s) => s.id));
    const tools = manager.listServerTools(id);
    const checked = serverPolicy.validatePatch(id, req.body || {}, {
      knownServerIds: knownIds,
      connectedTools: tools.ok ? tools.tools.map((t) => t && t.name).filter(Boolean) : null,
    });
    if (!checked.ok) {
      const status = checked.error === 'server_not_found' ? 404 : 400;
      res.status(status).json({ status: 'error', error: checked.error, diagnostics: checked.diagnostics });
      return;
    }
    const saved = serverPolicy.writeStore(checked.nextStore);
    if (!saved.ok) {
      res.status(400).json({ status: 'error', error: 'policy_rejected', diagnostics: [saved] });
      return;
    }
    res.json({
      status: 'ok',
      serverId: id,
      policy: checked.policy,
      diagnostics: checked.diagnostics,
    });
  });

  // BLOCK-239 — OAuth 授权入口（UI 发起；不在 connect 时自动造 pending）
  app.post('/api/mcp/servers/:id/authenticate', requireTrustedDesktopOrigin, async (req, res) => {
    const id = String(req.params.id || '');
    const cfg = settings.getMcpServer(id);
    if (!cfg) {
      res.status(404).json({ status: 'error', error: 'server_not_found' });
      return;
    }
    if (cfg.transport !== 'http' && cfg.transport !== 'sse') {
      res.status(400).json({ status: 'error', error: 'oauth_requires_remote' });
      return;
    }
    const redirectBase = `${req.protocol}://${req.get('host')}`;
    const result = await manager.beginAuthorization(id, { redirectBase });
    if (!result.ok) {
      res.status(502).json({ status: 'error', error: result.error });
      return;
    }
    if (result.status === 'connected') {
      res.json({ status: 'connected', toolCount: result.toolCount });
      return;
    }
    res.json({ status: 'redirect', authorizationUrl: result.authorizationUrl });
  });

  // BLOCK-239 — OAuth loopback callback（浏览器直达；state 即 CSRF 校验）
  app.get('/api/mcp/oauth/callback/:serverId', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = String(req.params.serverId || '');
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const providerError = String(req.query.error || '');
    if (providerError) {
      res.status(400).type('html').send(oauthPage('授权未完成', `服务端返回 ${escapeHtml(providerError)}。请回到 Petri 重试。`));
      return;
    }
    if (!code || !state) {
      res.status(400).type('html').send(oauthPage('授权失败', '回调缺少 code 或 state，请回到 Petri 重试。'));
      return;
    }
    const result = await manager.completeAuthorization(id, code, state);
    if (!result.ok) {
      res.status(400).type('html').send(oauthPage('授权失败', `原因：${escapeHtml(result.error || 'authorization_failed')}。请回到 Petri 重试。`));
      return;
    }
    res.status(200).type('html').send(oauthPage('授权完成', '已完成授权并重新连接，可以关闭此页面回到 Petri。'));
  });

  // BLOCK-258 — 本地撤销授权（账号切换=撤销后重新授权）；不动 server 配置本身。
  app.post('/api/mcp/servers/:id/oauth/revoke', requireTrustedDesktopOrigin, express.json(), async (req, res) => {
    const id = String(req.params.id || '');
    const body = req.body || {};
    const result = await manager.revokeAuthorization(id, { forgetClient: body.forgetClient === true });
    if (!result.ok) {
      const status = result.error === 'server_not_found' ? 404
        : result.error === 'oauth_requires_remote' ? 400
          : 502;
      res.status(status).json({ status: 'error', error: result.error });
      return;
    }
    res.json({
      status: 'ok',
      revoked: true,
      clientForgotten: result.clientForgotten,
      // 诚实边界：本地撤销不清服务端令牌。
      note: '本地授权已撤销；服务端令牌在过期前可能仍有效',
    });
  });

  // BLOCK-445 — MCP App 页面资源（只读）：{ uri } → HTML 文本（供 gen-ui 沙箱渲染）
  app.post('/api/mcp/servers/:id/resource', requireTrustedDesktopOrigin, express.json({ limit: '8kb' }), async (req, res) => {
    const id = String(req.params.id || '');
    const uri = String((req.body && req.body.uri) || '');
    const result = await manager.readResource(id, uri);
    if (!result.ok) {
      const status = result.error === 'server_not_connected' ? 409
        : result.error === 'invalid_resource_uri' ? 400 : 502;
      return res.status(status).json({ status: 'error', error: result.error });
    }
    return res.json({ status: 'ok', uri: result.uri, mimeType: result.mimeType, text: result.text });
  });

  // BLOCK-447 — MCP App 页面内工具调用（双向 RPC 落点）：session 归属校验在主进程侧，
  // 这里只做同进程 MCP 客户端调用；同时强制执行服务级 policy + 逐工具 policy。
  app.post('/api/mcp/servers/:id/tools/call', requireTrustedDesktopOrigin, express.json({ limit: '64kb' }), async (req, res) => {
    const id = String(req.params.id || '');
    const toolName = String((req.body && req.body.toolName) || '');
    if (req.body && req.body.args !== undefined && (req.body.args === null || typeof req.body.args !== 'object' || Array.isArray(req.body.args))) {
      return res.status(400).json({ status: 'error', error: 'arguments_invalid' });
    }
    const args = req.body && req.body.args ? req.body.args : {};
    if (!toolName) return res.status(400).json({ status: 'error', error: 'tool_name_required' });
    const { policyFor } = require('../helpers/mcp/mcp-tool-policy');
    const projectedName = projection.projectedToolName(id, toolName);
    const projectedPolicy = policyFor(projectedName);
    const rawPolicy = policyFor(toolName);
    if (projectedPolicy.enabled === false || rawPolicy.enabled === false) {
      return res.status(403).json({ status: 'error', error: 'tool_policy_disabled', toolName });
    }
    if (!serverPolicy.evaluateTool(id, toolName).allowed) {
      return res.status(403).json({ status: 'error', error: 'tool_not_allowed', toolName });
    }
    const result = await manager.callServerTool(id, toolName, args);
    if (!result.ok) {
      const status = result.error === 'server_not_connected' ? 409 : 502;
      return res.status(status).json({ status: 'error', error: result.error });
    }
    return res.json({ status: 'ok', result: result.result });
  });

  app.post('/api/mcp/servers', requireTrustedDesktopOrigin, express.json(), (req, res) => {
    const body = req.body || {};
    // BLOCK-258 — 三传输：stdio / http(StreamableHTTP) / sse；远程可带自定义 headers
    const transport = body.transport === 'http' ? 'http' : body.transport === 'sse' ? 'sse' : 'stdio';
    const remote = transport !== 'stdio';
    const { server, error } = settings.upsertMcpServer({
      id: body.id,
      command: body.command,
      args: Array.isArray(body.args) ? body.args : [],
      env: body.env && typeof body.env === 'object' ? body.env : {},
      headers: body.headers && typeof body.headers === 'object' ? body.headers : undefined,
      autoConnect: body.autoConnect !== false,
      // BLOCK-239 — 路由必须保真 transport/url，否则远程 server 会被静默降级为 stdio
      transport,
      ...(remote ? { url: body.url } : {}),
    });
    if (error) {
      res.status(400).json({ status: 'error', error });
      return;
    }
    res.json({ status: 'ok', server });
  });

  app.delete('/api/mcp/servers/:id', requireTrustedDesktopOrigin, async (req, res) => {
    const id = String(req.params.id || '');
    await manager.disconnectServer(id).catch(() => { /* 未连接时静默 */ });
    const { removed, error } = settings.removeMcpServer(id);
    if (error) {
      res.status(error === 'server_not_found' ? 404 : 400).json({ status: 'error', error });
      return;
    }
    oauthStore.removeServer(id);
    res.json({ status: 'ok', removed });
  });

  app.post('/api/mcp/servers/:id/connect', requireTrustedDesktopOrigin, asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    const result = await manager.connectServer(id);
    if (!result.ok) {
      res.status(result.error === 'server_not_found' ? 404 : 502).json({ status: 'error', error: result.error });
      return;
    }
    res.json({ status: 'ok', id, toolCount: result.toolCount ?? 0 });
  }));

  app.post('/api/mcp/servers/:id/disconnect', requireTrustedDesktopOrigin, asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    const result = await manager.disconnectServer(id);
    if (!result.ok) {
      res.status(409).json({ status: 'error', error: result.error });
      return;
    }
    res.json({ status: 'ok', id });
  }));

  // BLOCK-204（W5）— 逐工具策略面（v1 无设置页，API 为唯一写面；漂移门按 NO_UI_FAMILIES 登记）
  app.get('/api/mcp/tool-policy', (_req, res) => {
    const store = toolPolicy.readStore();
    res.json({
      status: 'ok',
      projectionLimit: toolPolicy.projectionLimit(store),
      defaultProjectionLimit: toolPolicy.DEFAULT_PROJECTION_LIMIT,
      defaults: { ...toolPolicy.DEFAULTS },
      policies: store.tools,
      projectedTools: projection.projectedToolNames(),
    });
  });

  app.put('/api/mcp/tool-policy', requireTrustedDesktopOrigin, express.json(), (req, res) => {
    const patch = req.body || {};
    // unknown-tool 判定需要"当前投影"作为已知集合；已有策略条目也算已知（离线仍可改/删）
    const known = projection.projectedToolNames();
    const checked = toolPolicy.validatePatch(patch, known);
    if (!checked.ok) {
      res.status(400).json({ status: 'error', error: 'tool_policy_rejected', diagnostics: checked.diagnostics });
      return;
    }
    const saved = toolPolicy.writeStore(checked.nextStore);
    if (!saved.ok) {
      res.status(400).json({ status: 'error', error: 'tool_policy_rejected', diagnostics: saved.diagnostics });
      return;
    }
    res.json({ status: 'ok', ...saved.store });
  });

  app.get('/api/mcp/servers/:id/tools', (req, res) => {
    const id = String(req.params.id || '');
    const { ok, tools, error } = manager.listServerTools(id);
    if (!ok) {
      res.status(409).json({ status: 'error', error });
      return;
    }
    res.json({ status: 'ok', tools });
  });

  app.get('/api/mcp/servers/:id/resources', asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const result = await manager.listResources(id, { cursor });
    if (!result.ok) {
      res.status(result.error === 'server_not_connected' ? 409 : 502).json({ status: 'error', error: result.error });
      return;
    }
    res.json({ status: 'ok', resources: result.resources, nextCursor: result.nextCursor });
  }));

  app.get('/api/mcp/servers/:id/prompts', asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const result = await manager.listPrompts(id, { cursor });
    if (!result.ok) {
      res.status(result.error === 'server_not_connected' ? 409 : 502).json({ status: 'error', error: result.error });
      return;
    }
    res.json({ status: 'ok', prompts: result.prompts, nextCursor: result.nextCursor });
  }));

  app.post('/api/mcp/servers/:id/prompts/get', requireTrustedDesktopOrigin, express.json({ limit: '16kb' }), asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    const name = String((req.body && req.body.name) || '');
    const args = req.body && req.body.arguments;
    const result = await manager.getPrompt(id, name, args);
    if (!result.ok) {
      const status = result.error === 'server_not_connected' ? 409
        : (result.error === 'prompt_name_required' || result.error === 'prompt_arguments_invalid') ? 400
          : 502;
      res.status(status).json({ status: 'error', error: result.error });
      return;
    }
    res.json({ status: 'ok', description: result.description, messages: result.messages });
  }));

  app.get('/api/mcp/roots', (_req, res) => {
    res.json({ status: 'ok', roots: manager.resolveWorkspaceRoots() });
  });

  app.post('/api/mcp/roots/notify', requireTrustedDesktopOrigin, asyncHandler(async (_req, res) => {
    const result = await manager.notifyRootsChanged();
    res.json({ status: 'ok', ...result });
  }));

  app.get('/api/mcp/elicitations', (_req, res) => {
    res.json({ status: 'ok', pending: manager.listPendingElicitations() });
  });

  app.post('/api/mcp/elicitations/:requestId/respond', requireTrustedDesktopOrigin, express.json({ limit: '16kb' }), (req, res) => {
    const requestId = String(req.params.requestId || '');
    const result = manager.resolvePendingElicitation(requestId, req.body || {});
    if (!result.ok) {
      const status = result.error === 'not_found' ? 404 : 400;
      res.status(status).json({ status: 'error', error: result.error });
      return;
    }
    res.json({ status: 'ok' });
  });
}

module.exports = { registerMcpClientRoutes };
