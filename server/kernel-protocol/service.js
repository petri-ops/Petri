'use strict';

/**
 * petri-server 侧 kernel protocol 执行服务。
 * 复用 ./client.js（TLS/SNI/CA、SSE、tool_call 回调、重连、幂等）；
 * 配置仅由 env 注入，token 与 CA 内容只在进程内存使用，不出现在状态/错误/日志中。
 */

const fs = require('fs');
const { createHostProtocolClient } = require('../../host/packages/host-protocol/index.js');
const { resolveKernelProtocolConfig, publicKernelProtocolConfig } = require('./config');
const { createHostToolRegistry } = require('./host-tools');
const { createProtocolApprovalService } = require('./approval');
const { LOCAL_USER } = require('../auth');
const { createObservability, traceIdForTask } = require('../../host/packages/std/observability.js');

function serviceError(code, message, details) {
  const error = new Error(message || code);
  error.code = code;
  if (details !== undefined) error.details = details;
  return error;
}

function createKernelProtocolService(options = {}) {
  const env = options.env || process.env;
  const readFileSync = options.readFileSync || ((file) => fs.readFileSync(file, 'utf8'));
  const clientFactory = typeof options.clientFactory === 'function' ? options.clientFactory : null;
  const observability = options.observability && typeof options.observability.taskStarted === 'function'
    ? options.observability
    : createObservability({
      service: 'petri-kernel-protocol-host',
      secrets: [env.KERNEL_PROTOCOL_TOKEN].filter(Boolean),
      logFile: env.PETRI_KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE || null,
      metricsFile: env.PETRI_KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE || null,
    });
  const approvalService = options.approvalService && typeof options.approvalService.requestAndWait === 'function'
    ? options.approvalService
    : createProtocolApprovalService({ env, observability });
  const hostToolRegistry = options.hostToolRegistry || createHostToolRegistry({ approvalService, env, observability, ...(options.toolJobs ? { toolJobs: options.toolJobs } : {}) });
  const toolRegistry = hostToolRegistry instanceof Map ? hostToolRegistry : new Map(Object.entries(hostToolRegistry));
  let cachedClient = null;
  let cachedSignature = '';

  function getConfig() {
    return resolveKernelProtocolConfig(env);
  }

  function sanitizeMessage(value, config) {
    let text = String(value == null ? '' : value);
    if (config && config.token) text = text.split(config.token).join('[REDACTED]');
    return text;
  }

  function wrapError(error, config) {
    const code = error && error.code ? String(error.code) : 'kernel_protocol_error';
    const message = sanitizeMessage(error && error.message ? error.message : error, config);
    return serviceError(code, message, error && error.details ? error.details : undefined);
  }

  function createClient(config) {
    if (clientFactory) return clientFactory(config);
    let ca;
    if (config.endpoint.caFile) {
      try {
        ca = readFileSync(config.endpoint.caFile);
      } catch (error) {
        throw serviceError('ca_file_unreadable', 'KERNEL_PROTOCOL_CA_FILE could not be read (contents not logged)', {
          causeCode: error && error.code ? String(error.code) : 'read_failed',
        });
      }
    }
    return createHostProtocolClient({
      endpoint: {
        host: config.endpoint.host,
        port: config.endpoint.port,
        tls: config.endpoint.tls,
        servername: config.endpoint.servername || undefined,
        ca,
        rejectUnauthorized: true,
      },
      token: config.token,
      requestTimeoutMs: config.requestTimeoutMs,
      reconnect: config.reconnect,
    });
  }

  function ensureClient(config) {
    if (config.mode !== 'protocol') {
      throw serviceError('kernel_protocol_backend_local', 'Cloud kernel protocol backend is disabled (local fallback mode)');
    }
    if (config.errors.length > 0) {
      throw serviceError('kernel_protocol_config_invalid', 'Kernel protocol configuration is invalid', {
        issues: config.errors.map((issue) => ({ code: issue.code, field: issue.field || null })),
      });
    }
    const signature = JSON.stringify([
      config.endpoint,
      config.token,
      config.requestTimeoutMs,
      config.reconnect,
    ]);
    if (!cachedClient || cachedSignature !== signature) {
      cachedClient = createClient(config);
      cachedSignature = signature;
    }
    return cachedClient;
  }

  async function describe() {
    const config = getConfig();
    try {
      return await ensureClient(config).describe();
    } catch (error) {
      throw wrapError(error, config);
    }
  }

  async function capabilities() {
    const config = getConfig();
    try {
      return await ensureClient(config).capabilities();
    } catch (error) {
      throw wrapError(error, config);
    }
  }

  async function exportState() {
    const config = getConfig();
    try {
      return await ensureClient(config).exportState();
    } catch (error) {
      throw wrapError(error, config);
    }
  }

  async function runTask({ task, context = {}, onEvent = null, signal = null } = {}) {
    const config = getConfig();
    let client;
    try {
      client = ensureClient(config);
    } catch (error) {
      throw wrapError(error, config);
    }
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      throw serviceError('invalid_task_payload', 'task must be an object');
    }
    const toolNames = Array.isArray(task.tools)
      ? task.tools
        .map((entry) => (typeof entry === 'string' ? entry : entry && typeof entry.name === 'string' ? entry.name : ''))
        .filter(Boolean)
      : [];
    const hostContext = {
      projectId: String((context && context.projectId) || (task && task.projectId) || '').trim() || null,
      conversationId: (context && context.conversationId) || (task && task.conversationId) || null,
      userId: LOCAL_USER.id,
      taskId: typeof task.id === 'string' && task.id ? task.id : null,
    };
    const callbacks = new Map();
    for (const name of new Set(toolNames)) {
      const handler = toolRegistry.get(name);
      if (typeof handler === 'function') callbacks.set(name, (args, meta) => handler(args, meta, hostContext));
    }
    const declaredTaskId = typeof task.id === 'string' && task.id ? task.id : '';
    const obsTaskId = declaredTaskId || 'pending';
    const obsTraceId = traceIdForTask(obsTaskId);
    observability.taskStarted({ taskId: obsTaskId, traceId: obsTraceId });
    try {
      const streamOptions = {
        tools: Object.fromEntries(callbacks),
        context: context && typeof context === 'object' ? context : {},
        onEvent: typeof onEvent === 'function' ? onEvent : null,
        signal: signal || null,
        reconnect: config.reconnect,
      };
      const run = typeof client.runTaskWithEvents === 'function'
        ? await client.runTaskWithEvents(task, streamOptions)
        : await client.runTaskStream(task, streamOptions);
      const finalTaskId = run && run.taskId ? String(run.taskId) : obsTaskId;
      const finalTraceId = traceIdForTask(finalTaskId);
      const terminalEvent = run && Array.isArray(run.events) && run.events.length ? run.events.at(-1) : null;
      const terminalData = terminalEvent && terminalEvent.data && typeof terminalEvent.data === 'object' ? terminalEvent.data : {};
      observability.taskFinished({
        taskId: finalTaskId,
        traceId: finalTraceId,
        status: run && run.status ? String(run.status) : 'completed',
        steps: Number.isFinite(Number(terminalData.steps)) ? Number(terminalData.steps) : undefined,
        usage: terminalData.usage || null,
      });
      if (run && Number.isInteger(run.reconnectAttempts) && run.reconnectAttempts > 0) {
        observability.sseReconnected({
          taskId: finalTaskId,
          traceId: finalTraceId,
          attempts: run.reconnectAttempts,
        });
      }
      return { ...run, hostToolCallbacks: [...callbacks.keys()] };
    } catch (error) {
      const safeCode = error && error.code ? String(error.code) : 'kernel_protocol_error';
      observability.taskFinished({
        taskId: obsTaskId,
        traceId: obsTraceId,
        status: 'failed',
        steps: 0,
        errorCode: safeCode,
      });
      throw wrapError(error, config);
    }
  }

  async function status({ probe = true } = {}) {
    const config = getConfig();
    const base = { ok: true, ...publicKernelProtocolConfig(config) };
    if (config.mode !== 'protocol') {
      return {
        ...base,
        upstream: { probed: false, enabled: false, note: 'local fallback mode; existing petri-server local path unchanged' },
      };
    }
    if (config.errors.length > 0) {
      return {
        ...base,
        ok: false,
        upstream: { probed: false, enabled: false, error: { code: 'kernel_protocol_config_invalid' } },
      };
    }
    if (!probe) return { ...base, upstream: { probed: false, enabled: true } };
    try {
      const client = ensureClient(config);
      const describeResult = await client.describe();
      const capabilitiesResult = await client.capabilities();
      return {
        ...base,
        ok: true,
        upstream: { probed: true, enabled: true, ok: true, describe: describeResult, capabilities: capabilitiesResult },
      };
    } catch (error) {
      const safe = wrapError(error, config);
      return {
        ...base,
        ok: false,
        upstream: { probed: true, enabled: true, ok: false, error: { code: safe.code, message: safe.message } },
      };
    }
  }

  function reset() {
    cachedClient = null;
    cachedSignature = '';
  }

  return {
    observability,
    getConfig,
    describe,
    capabilities,
    exportState,
    runTask,
    status,
    reset,
    approval: approvalService,
  };
}

module.exports = { createKernelProtocolService };
