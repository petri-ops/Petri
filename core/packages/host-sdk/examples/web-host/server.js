'use strict';

/**
 * 第二宿主示例：最小 Web/HTTP 宿主（仅依赖 @petri/host-* 公共入口 + Node 内置）。
 * 独立 UI（fetch + EventSource）+ node:sqlite driver 注入；不依赖 Petri 项目代码。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  createHostSdk, HOST_SDK_COMPATIBILITY_MATRIX, HOST_SDK_PROTOCOL_VERSIONS, HOST_SDK_KERNEL_CONTRACTS,
} = require('../../index.js');
const hostTools = require('../../../host-tools/index.js');
const { createNodeSqliteDriver } = require('./sqlite-driver.js');
const { renderUiHtml } = require('./ui.js');
const { createWebHostObservability } = require('./host-observability.js');

function nowIso() {
  return new Date().toISOString();
}

function errorPayload(error) {
  const code = error && error.code ? String(error.code) : 'web_host_error';
  const message = error && error.message ? String(error.message) : code;
  const details = error && error.details && typeof error.details === 'object' ? error.details : {};
  return {
    code,
    message,
    ...(details.phase ? { phase: details.phase } : {}),
    ...(details.causeCode ? { causeCode: details.causeCode } : {}),
    ...(details.reason ? { reason: details.reason } : {}),
    ...(Array.isArray(details.errors) ? { errors: details.errors } : {}),
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const next = argv.at(i + 1);
    if (eq > 0) args[arg.slice(2, eq)] = arg.slice(eq + 1);
    else if (next && !next.startsWith('--')) { args[arg.slice(2)] = next; i += 1; }
    else args[arg.slice(2)] = true;
  }
  return args;
}

function createEchoTool() {
  return hostTools.defineTool({
    manifestVersion: 1,
    name: 'echo',
    description: '第二宿主示例工具：回显 text（审批演示）。',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
    source: { kind: 'host', id: 'host-sdk-web-example' },
    permission: {
      capability: 'demo.echo', readOnly: false, destructive: false, needsApproval: true,
      concurrentSafe: true, riskTier: 'R1', sideEffect: 'state-write',
    },
    idempotency: { mode: 'keyed', keyStrategy: 'explicit-confirmation' },
    execution: { timeoutMs: 5000, cancellable: true, concurrentSafe: true },
    errorModel: 'tool-contract-v2',
    audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
  }, async (args) => ({
    ok: true,
    data: { echoed: String(args && args.text !== undefined ? args.text : '') },
  }));
}

function createWebHost(options = {}) {
  if (!options || typeof options !== 'object') throw new Error('createWebHost requires options');
  if (typeof options.dataDir !== 'string' || !options.dataDir.trim()) throw new Error('dataDir is required');
  if (typeof options.workspaceRoot !== 'string' || !options.workspaceRoot.trim()) throw new Error('workspaceRoot is required');
  const protocolPort = Number(options.protocolPort);
  if (!Number.isInteger(protocolPort) || protocolPort < 1 || protocolPort > 65535) throw new Error('protocolPort is required');
  if (typeof options.token !== 'string' || !options.token) throw new Error('protocol token is required');
  const listenHost = typeof options.host === 'string' && options.host ? options.host : '127.0.0.1';
  const listenPort = options.port === undefined ? 0 : Number(options.port);
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) throw new Error('port must be 0..65535');
  const workspaceRoot = path.resolve(options.workspaceRoot);
  fs.mkdirSync(workspaceRoot, { recursive: true });
  const dataDir = path.resolve(options.dataDir);
  const hostName = typeof options.hostName === 'string' && options.hostName ? options.hostName : 'host-sdk-web-example';
  const hostVersion = typeof options.hostVersion === 'string' && options.hostVersion ? options.hostVersion : '0.1.0';
  const token = options.token;
  const instrumentation = createWebHostObservability({ token, options: options.observability });
  const observability = instrumentation.observability;
  const runs = new Map();
  let hostSdk = null;
  let started = false;
  let closing = false;
  const approvalEvents = [];

  function sanitize(value) {
    return String(value == null ? '' : value).split(token).join('[REDACTED]');
  }

  async function handleApprovalEvent(event) {
    if (!event || typeof event !== 'object') return;
    approvalEvents.push({ type: event.type, taskId: event.taskId, requestId: event.request && event.request.requestId });
    const taskId = String(event.taskId || '');
    const request = event.request && typeof event.request === 'object' ? event.request : {};
    instrumentation.recordApprovalEvent(event);
    if (taskId && hostSdk) {
      try {
        await hostSdk.runtime.localEvents.append({
          taskId,
          type: event.type === 'approval_requested' ? 'approval_requested' : 'approval_resolved',
          data: event.type === 'approval_requested'
            ? { request: { requestId: request.requestId, toolName: request.toolName, scope: request.scope, expiresAt: request.expiresAt } }
            : { requestId: request.requestId, status: request.status, ...(request.decisionReason ? { reason: request.decisionReason } : {}) },
          ...(event.ts ? { ts: event.ts } : {}),
        });
      } catch { /* local event persistence is best-effort */ }
    }
    const run = runs.get(taskId);
    if (!run) return;
    if (event.type === 'approval_requested') {
      run.store.applyLocal('approval_requested', {
        request: {
          requestId: request.requestId,
          toolName: request.toolName,
          scope: request.scope,
          expiresAt: request.expiresAt,
          ...(request.decisionReason ? { reason: request.decisionReason } : {}),
        },
      });
    } else if (event.type === 'approval_resolved') {
      run.store.applyLocal('approval_resolved', {
        requestId: request.requestId,
        status: request.status || 'approved',
        ...(request.decisionReason ? { reason: request.decisionReason } : {}),
      });
    }
  }

  hostSdk = createHostSdk({
    host: { name: hostName, version: hostVersion, platform: process.platform },
    protocol: {
      endpoint: { host: options.protocolHost || '127.0.0.1', port: protocolPort, tls: options.protocolTls === true },
      token,
      reconnect: options.reconnect || { maxAttempts: 3, delayMs: 50 },
    },
    runtime: { dataDir, driver: createNodeSqliteDriver() },
    policy: {
      rules: [
        { id: 'web-allow-read-only', priority: 100, match: { readOnly: true }, action: 'allow', reason: 'read_only_allowed' },
        { id: 'web-ask-echo', priority: 200, match: { toolName: 'echo' }, action: 'ask', requireApprovalScope: 'once', inputEditable: false, reason: 'echo_requires_approval' },
      ],
      defaultDecision: 'approval',
      defaultApprovalTtlMs: 120000,
    },
    approval: { onEvent: handleApprovalEvent },
    tools: {
      resolveWorkspace: (context) => ({
        workspaceId: String((context && context.workspaceId) || 'default'),
        root: workspaceRoot,
      }),
      extraTools: [createEchoTool()],
    },
    requiredFeatures: ['task_events', 'tool_call_callbacks'],
  });

  const instrumentedDispatcher = instrumentation.createDispatcher(hostSdk);

  function textResponse(res, statusCode, contentType, body) {
    if (res.headersSent) return;
    res.writeHead(statusCode, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    res.end(body);
  }

  function jsonResponse(res, statusCode, payload) {
    if (res.headersSent) return;
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  function readJson(req, limit = 1024 * 1024) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          const error = new Error('request body too large');
          error.code = 'body_too_large';
          reject(error);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!chunks.length) { resolve({}); return; }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch {
          const error = new Error('invalid JSON body');
          error.code = 'invalid_json';
          reject(error);
        }
      });
      req.on('error', reject);
    });
  }

  function broadcast(record) {
    const snapshot = record.store.snapshot();
    const payload = `data: ${JSON.stringify({ type: 'snapshot', taskId: record.taskId, status: record.status, snapshot })}\n\n`;
    for (const res of record.subscribers) {
      try { res.write(payload); } catch { record.subscribers.delete(res); }
    }
  }

  function publicApproval(request) {
    return {
      requestId: request.requestId,
      taskId: request.taskId,
      toolName: request.toolName,
      status: request.status,
      scope: request.scope,
      expiresAt: request.expiresAt,
      createdAt: request.createdAt,
      argsPreview: request.originalArgs && typeof request.originalArgs === 'object' ? request.originalArgs : {},
    };
  }

  function taskSummary(record) {
    return {
      taskId: record.taskId,
      status: record.status,
      goal: record.task.goal,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      finishedAt: record.finishedAt,
      result: record.result,
      error: record.error,
      lastSeq: record.lastSeq,
      events: record.events,
      snapshot: record.store.snapshot(),
    };
  }

  async function executeTask(record) {
    let observedUsage = null;
    try {
      const result = await hostSdk.protocol.runTaskStream(record.task, {
        dispatcher: instrumentedDispatcher,
        context: record.context,
        signal: record.controller.signal,
        onEvent: (event) => {
          record.events += 1;
          if (Number.isInteger(event.seq)) record.lastSeq = Math.max(record.lastSeq, event.seq);
          if (event && event.data && event.data.usage && typeof event.data.usage === 'object') observedUsage = event.data.usage;
          record.store.apply({ source: 'kernel', ...event });
        },
      });
      if (result) instrumentation.recordTaskReconnect(record.taskId, result.reconnectAttempts);
      record.status = result && result.status ? String(result.status) : 'completed';
      record.result = result;
      record.updatedAt = nowIso();
      record.finishedAt = record.updatedAt;
      try {
        await hostSdk.runtime.runs.upsert({
          taskId: record.taskId,
          status: record.status === 'completed' || record.status === 'failed' || record.status === 'cancelled' ? record.status : 'running',
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
          finishedAt: record.finishedAt,
          error: record.status === 'failed' && result && result.error
            ? { code: String(result.error.code || 'task_failed'), message: String(result.error.message || 'task failed') }
            : null,
          metadata: {
            goal: record.task.goal,
            output: result ? result.output : null,
            lastSeq: result ? result.lastSeq : record.lastSeq,
            reconnectAttempts: result ? result.reconnectAttempts : 0,
          },
        });
      } catch { /* run metadata persistence is best-effort */ }
    } catch (error) {
      const aborted = Boolean(error && (error.code === 'aborted' || error.name === 'AbortError'));
      record.status = aborted ? 'cancelled' : 'failed';
      record.updatedAt = nowIso();
      record.finishedAt = record.updatedAt;
      record.error = {
        code: error && error.code ? String(error.code) : (aborted ? 'aborted' : 'task_stream_failed'),
        message: sanitize(error && error.message ? error.message : String(error)),
      };
      if (aborted) {
        try { await hostSdk.approvals.cancelTask(record.taskId, 'task_cancelled'); } catch { /* ignore */ }
      }
      try {
        await hostSdk.runtime.runs.upsert({
          taskId: record.taskId,
          status: record.status,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
          finishedAt: record.finishedAt,
          error: record.error,
          metadata: { goal: record.task.goal },
        });
      } catch { /* best-effort */ }
    } finally {
      instrumentation.recordTaskFinished(record, observedUsage);
      record.finished = true;
      broadcast(record);
    }
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url || '/', `http://${listenHost}`);
    const pathname = url.pathname;
    if (req.method === 'GET' && pathname === '/') {
      textResponse(res, 200, 'text/html; charset=utf-8', renderUiHtml());
      return;
    }
    if (req.method === 'GET' && pathname === '/api/health') {
      jsonResponse(res, 200, {
        ok: true,
        host: { name: hostName, version: hostVersion },
        apiVersion: 1,
        started,
        handshake: hostSdk.handshake(),
        compatibilityMatrix: HOST_SDK_COMPATIBILITY_MATRIX,
        protocolVersions: HOST_SDK_PROTOCOL_VERSIONS,
        kernelContracts: HOST_SDK_KERNEL_CONTRACTS,
        observability: observability.healthSummary(),
      });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/start') {
      try {
        const result = await hostSdk.start();
        started = true;
        jsonResponse(res, 200, { ok: true, ...result });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/tasks') {
      jsonResponse(res, 200, { ok: true, tasks: [...runs.values()].map((record) => ({
        taskId: record.taskId, status: record.status, goal: record.task.goal, createdAt: record.createdAt, updatedAt: record.updatedAt,
      })) });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/tasks') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const body = await readJson(req);
        const taskId = typeof body.taskId === 'string' && body.taskId.trim() ? body.taskId.trim() : `web_${crypto.randomBytes(4).toString('hex')}`;
        if (runs.has(taskId)) {
          jsonResponse(res, 409, { ok: false, error: { code: 'task_already_exists', message: `Task already exists: ${taskId}` } });
          return;
        }
        const goal = typeof body.goal === 'string' && body.goal.trim() ? body.goal.trim() : 'hello from host-sdk web host';
        const tools = Array.isArray(body.tools) ? body.tools.map(String) : ['echo'];
        const permissions = Array.isArray(body.permissions) ? body.permissions.map(String) : ['*'];
        const task = { id: taskId, goal, tools, permissions };
        const context = {
          ...(body.context && typeof body.context === 'object' && !Array.isArray(body.context) ? body.context : {}),
          workspaceId: typeof body.workspaceId === 'string' && body.workspaceId ? body.workspaceId : taskId,
        };
        if (typeof body.resumeTaskId === 'string' && body.resumeTaskId) context.resumeTaskId = body.resumeTaskId;
        const store = hostSdk.state.createStore({ taskId });
        const record = {
          taskId,
          task,
          context,
          store,
          status: 'running',
          createdAt: nowIso(),
          updatedAt: nowIso(),
          finishedAt: null,
          finished: false,
          result: null,
          error: null,
          lastSeq: 0,
          events: 0,
          controller: new AbortController(),
          subscribers: new Set(),
          done: null,
        };
        runs.set(taskId, record);
        record.unsubscribe = store.subscribe(() => {
          record.updatedAt = nowIso();
          broadcast(record);
        });
        try {
          await hostSdk.runtime.runs.upsert({
            taskId, status: 'running', createdAt: record.createdAt, updatedAt: record.updatedAt,
            metadata: { goal, host: hostName },
          });
        } catch { /* best-effort */ }
        instrumentation.recordTaskStarted(taskId);
        record.done = executeTask(record);
        jsonResponse(res, 200, { ok: true, taskId, status: 'running', task, workspaceId: context.workspaceId });
      } catch (error) {
        jsonResponse(res, 400, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    const taskEventsMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/events$/);
    if (req.method === 'GET' && taskEventsMatch) {
      const taskId = decodeURIComponent(taskEventsMatch[1]);
      const record = runs.get(taskId);
      if (!record) {
        jsonResponse(res, 404, { ok: false, error: { code: 'task_not_found', message: `Unknown task: ${taskId}` } });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify({ type: 'snapshot', taskId, status: record.status, snapshot: record.store.snapshot() })}\n\n`);
      record.subscribers.add(res);
      const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* ignore */ } }, 10000);
      if (typeof heartbeat.unref === 'function') heartbeat.unref();
      req.on('close', () => {
        clearInterval(heartbeat);
        record.subscribers.delete(res);
      });
      return;
    }
    const taskCancelMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/cancel$/);
    if (req.method === 'POST' && taskCancelMatch) {
      const taskId = decodeURIComponent(taskCancelMatch[1]);
      const record = runs.get(taskId);
      if (!record) {
        jsonResponse(res, 404, { ok: false, error: { code: 'task_not_found', message: `Unknown task: ${taskId}` } });
        return;
      }
      if (!record.finished) record.controller.abort();
      if (record.done) { try { await record.done; } catch { /* ignore */ } }
      jsonResponse(res, 200, { ok: true, taskId, status: record.status, error: record.error });
      return;
    }
    const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (req.method === 'GET' && taskMatch) {
      const taskId = decodeURIComponent(taskMatch[1]);
      const record = runs.get(taskId);
      if (!record) {
        jsonResponse(res, 404, { ok: false, error: { code: 'task_not_found', message: `Unknown task: ${taskId}` } });
        return;
      }
      const pending = await hostSdk.approvals.listPending(taskId).catch(() => []);
      jsonResponse(res, 200, { ok: true, task: taskSummary(record), pendingApprovals: pending.map(publicApproval) });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/approvals') {
      if (!started) {
        jsonResponse(res, 200, { ok: true, pending: [] });
        return;
      }
      const taskId = url.searchParams.get('taskId') || undefined;
      try {
        const pending = await hostSdk.approvals.listPending(taskId);
        jsonResponse(res, 200, { ok: true, pending: pending.map(publicApproval) });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    const decideMatch = pathname.match(/^\/api\/approvals\/([^/]+)\/decide$/);
    if (req.method === 'POST' && decideMatch) {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      const requestId = decodeURIComponent(decideMatch[1]);
      try {
        const body = await readJson(req);
        const decision = String(body.decision || '').trim();
        const reason = body.reason === undefined || body.reason === null ? undefined : String(body.reason);
        const actor = typeof body.actor === 'string' && body.actor ? body.actor : 'web-user';
        const decided = await hostSdk.approvals.decide({ requestId, decision, reason, actor });
        jsonResponse(res, 200, { ok: true, approval: publicApproval(decided) });
      } catch (error) {
        const code = error && error.code ? String(error.code) : 'approval_decide_failed';
        const status = code === 'approval_not_found' ? 404 : (code === 'approval_expired' || code === 'approval_already_decided') ? 409 : 400;
        jsonResponse(res, status, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/audit') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const limitRaw = Number.parseInt(String(url.searchParams.get('limit') || ''), 10);
        const filter = Number.isInteger(limitRaw) && limitRaw > 0 ? { limit: limitRaw } : {};
        const chain = await hostSdk.runtime.audit.verifyChain();
        const records = await hostSdk.runtime.audit.query(filter);
        jsonResponse(res, 200, { ok: true, chain, records });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/audit/export') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const format = url.searchParams.get('format') === 'json' ? 'json' : 'jsonl';
        const content = await hostSdk.runtime.audit.export({ format });
        jsonResponse(res, 200, { ok: true, format, content });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/backup') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const body = await readJson(req);
        const backup = await hostSdk.runtime.backup({ ...(body && typeof body.label === 'string' ? { label: body.label } : {}) });
        jsonResponse(res, 200, { ok: true, backup });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/backups') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const backups = await hostSdk.runtime.listBackups();
        jsonResponse(res, 200, { ok: true, backups });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'POST' && pathname === '/api/restore') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const body = await readJson(req);
        if (body.confirmReplace !== true) {
          jsonResponse(res, 400, { ok: false, error: { code: 'backup_restore_confirmation_required', message: 'confirmReplace: true is required' } });
          return;
        }
        await hostSdk.runtime.restoreBackup({ backupPath: String(body.backupPath || ''), confirmReplace: true });
        jsonResponse(res, 200, { ok: true });
      } catch (error) {
        jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/protocol/events') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      const taskId = String(url.searchParams.get('taskId') || '');
      const afterSeq = Number.parseInt(String(url.searchParams.get('afterSeq') || '0'), 10);
      try {
        const result = await hostSdk.protocol.streamTaskEvents(taskId, { afterSeq: Number.isInteger(afterSeq) ? afterSeq : 0 });
        jsonResponse(res, 200, { ok: true, taskId: result.taskId, status: result.status, output: result.output, lastSeq: result.lastSeq, events: result.events });
      } catch (error) {
        const status = error && error.details && Number.isInteger(error.details.status) ? error.details.status : 502;
        jsonResponse(res, status, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    if (req.method === 'GET' && pathname === '/api/protocol/state') {
      if (!started) {
        jsonResponse(res, 409, { ok: false, error: { code: 'host_sdk_not_started', message: 'Call POST /api/start first' } });
        return;
      }
      try {
        const state = await hostSdk.protocol.exportState();
        jsonResponse(res, 200, { ok: true, state });
      } catch (error) {
        jsonResponse(res, 502, { ok: false, error: errorPayload(error) });
      }
      return;
    }
    jsonResponse(res, 404, { ok: false, error: { code: 'not_found', message: `No route: ${req.method} ${pathname}` } });
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      jsonResponse(res, 500, { ok: false, error: errorPayload(error) });
    });
  });

  return {
    sdk: hostSdk,
    server,
    runs,
    approvalEvents,
    observability,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(listenPort, listenHost, () => resolve());
      });
      return server.address().port;
    },
    async close() {
      if (closing) return;
      closing = true;
      for (const record of runs.values()) {
        try { record.controller.abort(); } catch { /* ignore */ }
      }
      for (const record of runs.values()) {
        if (record.done) { try { await record.done; } catch { /* ignore */ } }
        for (const res of record.subscribers) { try { res.end(); } catch { /* ignore */ } }
        record.subscribers.clear();
      }
      await new Promise((resolve) => {
        if (!server.listening) { resolve(); return; }
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
      try { await hostSdk.close(); } catch { /* best effort */ }
    },
  };
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const token = String(args.token || '');
  const protocolPort = Number.parseInt(String(args['protocol-port'] || ''), 10);
  const dataDir = String(args['data-dir'] || '');
  const workspaceRoot = String(args.workspace || (dataDir ? path.join(dataDir, 'workspace') : ''));
  const port = args.port === undefined ? 0 : Number.parseInt(String(args.port), 10);
  try {
    if (!token || !Number.isInteger(protocolPort) || protocolPort < 1 || protocolPort > 65535 || !dataDir) {
      throw new Error('args required: --token, --protocol-port, --data-dir');
    }
    const web = createWebHost({
      host: args.host === undefined ? '127.0.0.1' : String(args.host),
      port,
      dataDir,
      workspaceRoot,
      protocolHost: args['protocol-host'] === undefined ? '127.0.0.1' : String(args['protocol-host']),
      protocolPort,
      token,
      hostName: args['host-name'] === undefined ? 'host-sdk-web-example' : String(args['host-name']),
      hostVersion: args['host-version'] === undefined ? '0.1.0' : String(args['host-version']),
      observability: {
        ...(args['observability-log-file'] ? { logFile: String(args['observability-log-file']) } : {}),
        ...(args['observability-metrics-file'] ? { metricsFile: String(args['observability-metrics-file']) } : {}),
      },
    });
    web.listen().then((actualPort) => {
      process.stdout.write(`${JSON.stringify({
        event: 'listening',
        host: args.host === undefined ? '127.0.0.1' : String(args.host),
        port: actualPort,
        hostName: args['host-name'] === undefined ? 'host-sdk-web-example' : String(args['host-name']),
        protocolVersion: 1,
      })}\n`);
    }).catch((error) => {
      process.stderr.write(`[web-host] listen failed: ${String(error && error.message ? error.message : error).split(token).join('[REDACTED]')}\n`);
      process.exitCode = 1;
    });
    const shutdown = () => { web.close().finally(() => process.exit(0)); };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    process.stderr.write(`[web-host] startup failed: ${String(error && error.message ? error.message : error).split(token || '\0').join('[REDACTED]')}\n`);
    process.exitCode = 1;
  }
}

module.exports = { createWebHost, createNodeSqliteDriver, renderUiHtml };
