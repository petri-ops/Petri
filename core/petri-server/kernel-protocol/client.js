'use strict';

/**
 * core/petri-server/kernel-protocol/client.js — petri-server 侧 protocol v1 网络 client。
 *
 * 只通过 HTTP/SSE 访问独立 kernel protocol server；不 require kernel 包、不回落到进程内实现。
 * 支持：protocol v1 request/response、SSE 任务事件流、tool_call 宿主回调、断线重连（after 游标）、
 * Authorization: Bearer 鉴权（token 仅驻内存，不落盘/不打印/不写入错误消息）。
 */

const http = require('http');

const PROTOCOL_VERSION = 1;
const PROTOCOL_KINDS = new Set(['describe', 'capabilities', 'run_task', 'export_state', 'import_state']);
const TERMINAL_EVENT_TYPES = new Set(['task_completed', 'task_failed', 'task_cancelled']);

function protocolError(code, message, details = {}) {
  const error = new Error(message || code);
  error.code = code;
  error.details = details;
  return error;
}

function createKernelProtocolClient(options = {}) {
  const host = String(options.host || '127.0.0.1');
  const port = Number(options.port);
  const token = String(options.token || '');
  const protocolVersion = options.protocolVersion === undefined ? PROTOCOL_VERSION : options.protocolVersion;
  const requestTimeoutMs = Number.isFinite(Number(options.requestTimeoutMs)) ? Number(options.requestTimeoutMs) : 60000;
  const defaultReconnect = options.reconnect && typeof options.reconnect === 'object' ? options.reconnect : {};
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw protocolError('invalid_protocol_endpoint', 'Kernel protocol client requires a valid TCP port');
  }

  const sanitize = (value) => {
    let text = String(value == null ? '' : value);
    if (token) text = text.split(token).join('[REDACTED]');
    return text;
  };

  function authHeaders(extra = {}) {
    return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
  }

  function httpJson(method, pathname, body) {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
      const headers = authHeaders({
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
      });
      const req = http.request({ host, port, path: pathname, method, headers }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch { json = null; }
          resolve({ status: res.statusCode || 0, json, text });
        });
        res.on('error', (error) => reject(protocolError('network_error', sanitize(error && error.message ? error.message : error))));
      });
      req.setTimeout(requestTimeoutMs, () => {
        req.destroy();
        reject(protocolError('request_timeout', `Kernel protocol request timed out after ${requestTimeoutMs}ms`));
      });
      req.on('error', (error) => reject(protocolError('network_error', sanitize(error && error.message ? error.message : error))));
      if (payload) req.write(payload);
      req.end();
    });
  }

  let sequence = 0;
  async function rpc(kind, payload = {}) {
    if (!PROTOCOL_KINDS.has(kind)) throw protocolError('invalid_protocol_kind', `Unsupported protocol kind: ${String(kind)}`);
    sequence += 1;
    const id = `pcli_${sequence}_${Date.now().toString(36)}`;
    const request = { protocolVersion, id, kind, payload };
    const { status, json, text } = await httpJson('POST', '/protocol/v1/rpc', request);
    if (status === 401 || (json && json.ok === false && json.error && json.error.code === 'unauthorized')) {
      throw protocolError('unauthorized', sanitize((json && json.error && json.error.message) || 'Missing or invalid bearer token'), { status });
    }
    if (!json || typeof json !== 'object') {
      throw protocolError('invalid_protocol_json', `Protocol response is not valid JSON (HTTP ${status})`, { status, body: sanitize(text).slice(0, 200) });
    }
    if (json.protocolVersion !== protocolVersion) {
      throw protocolError('protocol_version_mismatch', `Response protocolVersion ${String(json.protocolVersion)} != ${protocolVersion}`);
    }
    if (json.requestId !== id) {
      throw protocolError('protocol_request_mismatch', `Response requestId ${String(json.requestId)} != ${id}`);
    }
    if (json.ok !== true) {
      const errorInfo = json.error && typeof json.error === 'object' ? json.error : {};
      throw protocolError(errorInfo.code || 'protocol_error', sanitize(errorInfo.message || 'request failed'), { status });
    }
    return json.result;
  }

  async function postToolResult(taskId, callId, result) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const { status, json, text } = await httpJson('POST', '/protocol/v1/tool-result', {
          protocolVersion,
          taskId,
          callId,
          result,
        });
        if (status === 401) throw protocolError('unauthorized', sanitize((json && json.error && json.error.message) || 'unauthorized'));
        if (status >= 200 && status < 300 && json && json.ok === true) return json.result;
        const code = json && json.error && json.error.code ? json.error.code : `tool_result_http_${status}`;
        const message = json && json.error && json.error.message ? json.error.message : (text || 'tool result failed');
        throw protocolError(code, sanitize(message), { status });
      } catch (error) {
        lastError = error;
        if (error && (error.code === 'unauthorized' || error.code === 'tool_call_not_found' || error.code === 'tool_call_task_mismatch')) throw error;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
      }
    }
    throw lastError || protocolError('tool_result_failed', 'Failed to post tool result');
  }

  function openSseResponse(taskId, afterSeq) {
    return new Promise((resolve, reject) => {
      const pathname = `/protocol/v1/events?taskId=${encodeURIComponent(taskId)}&after=${encodeURIComponent(String(afterSeq))}`;
      const req = http.request({
        host,
        port,
        path: pathname,
        method: 'GET',
        headers: authHeaders({ Accept: 'text/event-stream' }),
      }, (res) => {
        req.setTimeout(0);
        resolve({ req, res });
      });
      req.setTimeout(requestTimeoutMs, () => {
        req.destroy(protocolError('event_stream_timeout', 'Kernel protocol event stream timed out'));
      });
      req.on('error', (error) => reject(protocolError('event_stream_error', sanitize(error && error.message ? error.message : error))));
      req.end();
    });
  }

  async function collectResponseText(res) {
    const chunks = [];
    for await (const chunk of res) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }

  async function runTaskWithEvents(task, options = {}) {
    if (!task || typeof task !== 'object' || Array.isArray(task)) throw protocolError('invalid_task_payload', 'runTaskWithEvents requires a task object');
    const toolCallbacks = new Map(Object.entries(options.tools || {}));
    const context = { ...(options.context && typeof options.context === 'object' ? options.context : {}), async: true };
    const accepted = await rpc('run_task', { task, context });
    const taskId = String(accepted && accepted.taskId ? accepted.taskId : task.id || '');
    if (!taskId) throw protocolError('invalid_task_response', 'run_task accepted response missing taskId');
    if (accepted && accepted.taskId && accepted.taskId !== task.id && task.id) {
      throw protocolError('task_id_mismatch', `Server taskId ${accepted.taskId} != requested ${task.id}`);
    }
    if (accepted && accepted.status !== 'accepted' && accepted.status !== 'running') {
      return { ...accepted, taskId, events: [] };
    }

    const reconnect = { ...defaultReconnect, ...(options.reconnect && typeof options.reconnect === 'object' ? options.reconnect : {}) };
    const maxAttempts = Number.isInteger(reconnect.maxAttempts) ? reconnect.maxAttempts : 3;
    const delayMs = Number.isFinite(Number(reconnect.delayMs)) ? Number(reconnect.delayMs) : 50;
    const events = [];
    const toolResults = new Map();
    const postedCalls = new Set();
    let lastSeq = 0;
    let terminal = null;
    let reconnectAttempts = 0;
    let onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
    const signal = options.signal || null;

    async function handleToolCall(event) {
      const data = event && event.data && typeof event.data === 'object' ? event.data : {};
      const callId = String(data.callId || '');
      if (!callId || postedCalls.has(callId)) return;
      let result = toolResults.get(callId);
      if (!result) {
        const toolName = String(data.tool || '');
        const fn = toolCallbacks.get(toolName);
        if (typeof fn !== 'function') {
          result = { ok: false, error: 'tool_not_available', message: `No local tool callback registered for ${toolName}` };
        } else {
          try {
            const raw = await fn(data.arguments && typeof data.arguments === 'object' ? data.arguments : {}, { taskId, callId });
            result = raw && typeof raw === 'object' ? raw : { ok: false, error: 'invalid_tool_result' };
          } catch (error) {
            result = { ok: false, error: 'tool_execution_failed', message: sanitize(error && error.message ? error.message : error) };
          }
        }
        toolResults.set(callId, result);
      }
      await postToolResult(taskId, callId, result);
      postedCalls.add(callId);
    }

    const handleFrame = async (frame) => {
      const dataLines = frame.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart());
      if (dataLines.length === 0) return null;
      let event;
      try {
        event = JSON.parse(dataLines.join('\n'));
      } catch {
        throw protocolError('invalid_event_frame', 'Kernel protocol event frame is not valid JSON');
      }
      if (!event || event.protocolVersion !== protocolVersion || typeof event.taskId !== 'string' || !Number.isInteger(event.seq) || typeof event.type !== 'string') {
        throw protocolError('invalid_event_envelope', 'Kernel protocol event envelope is invalid');
      }
      if (event.taskId !== taskId) throw protocolError('event_task_mismatch', `Event taskId ${event.taskId} != ${taskId}`);
      if (event.seq <= lastSeq) return null;
      if (event.seq !== lastSeq + 1) {
        throw protocolError('event_sequence_gap', `Expected event seq ${lastSeq + 1}, got ${event.seq}`);
      }
      if (event.type === 'tool_call') {
        await handleToolCall(event);
        lastSeq = event.seq;
        events.push(event);
        if (onEvent) await onEvent(event);
        return null;
      }
      lastSeq = event.seq;
      events.push(event);
      if (onEvent) await onEvent(event);
      if (TERMINAL_EVENT_TYPES.has(event.type)) return event;
      return null;
    };

    while (!terminal) {
      let req = null;
      let res = null;
      let abortHandler = null;
      try {
        if (signal && signal.aborted) throw protocolError('aborted', 'Kernel protocol stream aborted');
        const opened = await openSseResponse(taskId, lastSeq);
        req = opened.req;
        res = opened.res;
        if (signal) {
          abortHandler = () => {
            const abortError = protocolError('aborted', 'Kernel protocol stream aborted');
            try { res.destroy(abortError); } catch { /* closed */ }
            try { req.destroy(abortError); } catch { /* closed */ }
          };
          if (signal.aborted) abortHandler();
          else signal.addEventListener('abort', abortHandler, { once: true });
        }
        if (res.statusCode !== 200) {
          const text = await collectResponseText(res);
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch { json = null; }
          const code = json && json.error && json.error.code ? json.error.code : `events_http_${res.statusCode}`;
          const message = json && json.error && json.error.message ? json.error.message : (text || 'event stream failed');
          throw protocolError(code, sanitize(message), { status: res.statusCode });
        }
        let buffer = '';
        let terminalEvent = null;
        for await (const chunk of res) {
          buffer += Buffer.from(chunk).toString('utf8');
          let idx = buffer.indexOf('\n\n');
          while (idx !== -1) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const maybeTerminal = await handleFrame(frame);
            if (maybeTerminal) {
              terminalEvent = maybeTerminal;
              break;
            }
            idx = buffer.indexOf('\n\n');
          }
          if (terminalEvent) break;
        }
        if (terminalEvent) {
          terminal = terminalEvent;
          break;
        }
        throw protocolError('event_stream_closed', `Event stream closed before terminal event (lastSeq=${lastSeq})`);
      } catch (error) {
        if (error && error.code === 'aborted') throw error;
        const nonRetryable = new Set(['unauthorized', 'task_not_found', 'events_unavailable', 'invalid_event_cursor', 'invalid_event_envelope', 'invalid_event_frame', 'event_sequence_gap', 'event_task_mismatch']);
        if (error && nonRetryable.has(error.code)) throw error;
        if (reconnectAttempts >= maxAttempts) {
          throw protocolError('event_stream_disconnected', `Kernel protocol event stream disconnected after ${reconnectAttempts} reconnect attempt(s): ${sanitize(error && error.message ? error.message : error)}`, { lastSeq });
        }
        reconnectAttempts += 1;
        await new Promise((resolve) => setTimeout(resolve, delayMs * reconnectAttempts));
      } finally {
        if (abortHandler && signal) signal.removeEventListener('abort', abortHandler);
        if (res && typeof res.destroy === 'function') { try { res.destroy(); } catch { /* closed */ } }
        if (req && typeof req.destroy === 'function') { try { req.destroy(); } catch { /* closed */ } }
      }
    }

    const statusByType = { task_completed: 'completed', task_failed: 'failed', task_cancelled: 'cancelled' };
    const terminalData = terminal && terminal.data && typeof terminal.data === 'object' ? terminal.data : {};
    return {
      taskId,
      status: statusByType[terminal.type] || terminal.type,
      output: terminalData.output === undefined ? null : terminalData.output,
      error: terminalData.error === undefined ? null : terminalData.error,
      events,
      lastSeq,
      reconnectAttempts,
    };
  }

  return {
    protocolVersion,
    describe: () => rpc('describe', {}),
    capabilities: () => rpc('capabilities', {}),
    request: (kind, payload) => rpc(kind, payload),
    runTask: (task, context = {}) => rpc('run_task', { task, context }),
    runTaskWithEvents,
    exportState: (data) => rpc('export_state', data === undefined ? {} : { data }),
    importState: (envelope) => rpc('import_state', { envelope }),
  };
}

function createKernelProtocolClientFromEnv(env = process.env) {
  const host = String(env.KERNEL_PROTOCOL_HOST || '127.0.0.1');
  const port = Number.parseInt(String(env.KERNEL_PROTOCOL_PORT || ''), 10);
  const token = String(env.KERNEL_PROTOCOL_TOKEN || '');
  if (!Number.isInteger(port) || port <= 0) {
    throw protocolError('kernel_protocol_not_configured', 'KERNEL_PROTOCOL_PORT is required (no in-process kernel fallback)');
  }
  return createKernelProtocolClient({ host, port, token });
}

module.exports = {
  PROTOCOL_VERSION,
  createKernelProtocolClient,
  createKernelProtocolClientFromEnv,
};
