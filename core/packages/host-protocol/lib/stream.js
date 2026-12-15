'use strict';

const core = require('../../kernel-sdk-ts/protocol.js');

const TERMINAL_EVENT_TYPES = new Set(core.TERMINAL_EVENT_TYPES);
const NON_RETRYABLE_EVENT_ERRORS = new Set([
  'unauthorized', 'task_not_found', 'events_unavailable', 'invalid_event_cursor',
  'invalid_event_envelope', 'invalid_event_frame', 'event_sequence_gap', 'event_task_mismatch',
]);

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

async function invokeWithTimeout(run, timeoutMs, externalSignal, { timeoutCode, cancelCode, withArg = true }) {
  if (externalSignal && externalSignal.aborted) {
    throw core.createProtocolError(cancelCode, 'Tool callback cancelled', { retryable: false });
  }
  const controller = new AbortController();
  let timer = null;
  let abortListener = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(core.createProtocolError(timeoutCode, `Tool callback timed out after ${timeoutMs}ms`, { retryable: false }));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
  const abortPromise = externalSignal
    ? new Promise((_, reject) => {
      abortListener = () => {
        controller.abort();
        reject(core.createProtocolError(cancelCode, 'Tool callback cancelled', { retryable: false }));
      };
      if (externalSignal.aborted) abortListener();
      else externalSignal.addEventListener('abort', abortListener, { once: true });
    })
    : null;
  try {
    const invocation = Promise.resolve().then(() => (withArg ? run(controller.signal) : run()));
    return await Promise.race(abortPromise ? [invocation, timeoutPromise, abortPromise] : [invocation, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal && abortListener) externalSignal.removeEventListener('abort', abortListener);
  }
}

function errorResultFor(error, sanitize, { dispatchMode }) {
  const code = error && typeof error.code === 'string' ? error.code : 'tool_execution_failed';
  if (dispatchMode) {
    return { ok: false, error: { code, message: sanitize(error && error.message ? error.message : code) } };
  }
  return { ok: false, error: code, message: sanitize(error && error.message ? error.message : code) };
}

async function executeTaskStream(ctx, { taskId, afterSeq = 0, options = {} }) {
  const dispatcher = options.dispatcher && typeof options.dispatcher.dispatch === 'function' ? options.dispatcher : null;
  const toolCallbacks = new Map(Object.entries(options.tools && typeof options.tools === 'object' ? options.tools : {}));
  const idempotencyStore = ctx.idempotencyStore;
  const toolTimeoutCap = Number.isInteger(options.toolTimeoutMs) && options.toolTimeoutMs > 0 ? options.toolTimeoutMs : ctx.toolTimeoutCap;
  const reconnect = core.normalizeReconnectOptions({
    ...ctx.defaultReconnect,
    ...(options.reconnect && typeof options.reconnect === 'object' ? options.reconnect : {}),
  });
  const autoReconnect = options.autoReconnect !== false && ctx.autoReconnect !== false;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  const signal = options.signal || null;
  const protocolVersion = ctx.protocolVersion;
  const sanitize = ctx.sanitize;

  const events = [];
  const toolResults = new Map();
  const postedCalls = new Set();
  let lastSeq = afterSeq;
  let terminal = null;
  let reconnectAttempts = 0;

  async function loadStoredToolResult(storeKey) {
    if (toolResults.has(storeKey)) return toolResults.get(storeKey);
    if (!idempotencyStore) return null;
    try {
      const stored = await idempotencyStore.get(`${taskId}:${storeKey}`);
      if (stored && typeof stored === 'object') {
        toolResults.set(storeKey, stored);
        return stored;
      }
    } catch { /* idempotency store failures must not break tool execution */ }
    return null;
  }

  async function rememberToolResult(idempotencyKey, callId, result) {
    toolResults.set(callId, result);
    toolResults.set(idempotencyKey, result);
    if (!idempotencyStore) return;
    try { await idempotencyStore.set(`${taskId}:${idempotencyKey}`, result); } catch { /* best effort */ }
  }

  async function handleToolCall(event) {
    const data = event && event.data && typeof event.data === 'object' ? event.data : {};
    const callId = String(data.callId || '');
    if (!callId || postedCalls.has(callId)) return;
    const idempotencyKey = String(data.idempotencyKey || callId);
    const permissionInfo = data.permissions && typeof data.permissions === 'object' ? data.permissions : null;
    const toolName = String(data.tool || '');
    const args = data.arguments && typeof data.arguments === 'object' ? data.arguments : {};
    const eventTimeoutMs = Number.isInteger(data.timeoutMs) && data.timeoutMs > 0 ? data.timeoutMs : 60000;
    const timeoutMs = toolTimeoutCap ? Math.min(eventTimeoutMs, toolTimeoutCap) : eventTimeoutMs;
    let result = toolResults.get(callId) || await loadStoredToolResult(idempotencyKey);
    if (!result) {
      const required = permissionInfo && typeof permissionInfo.required === 'string' ? permissionInfo.required : null;
      const granted = permissionInfo && Array.isArray(permissionInfo.granted) ? permissionInfo.granted.map(String) : null;
      const permissionDenied = Boolean(required && Array.isArray(granted) && !granted.includes(required) && !granted.includes('*'));
      if (permissionDenied) {
        result = dispatcher
          ? { ok: false, error: { code: 'permission_denied', message: `Host callback lacks permission: ${required}` } }
          : { ok: false, error: 'tool_permission_denied', message: `Host callback lacks permission: ${required}` };
      } else if (dispatcher) {
        const call = {
          callId,
          tool: toolName,
          arguments: args,
          ...(data.idempotencyKey ? { idempotencyKey } : {}),
          ...(permissionInfo ? { permissions: permissionInfo } : {}),
          timeoutMs,
          ...(data.expiresAt ? { expiresAt: data.expiresAt } : {}),
        };
        try {
          const raw = await invokeWithTimeout(
            (toolSignal) => dispatcher.dispatch(call, { taskId, signal: toolSignal }),
            timeoutMs,
            signal,
            { timeoutCode: 'timeout', cancelCode: 'tool_cancelled' }
          );
          result = raw && typeof raw === 'object' ? raw : { ok: false, error: { code: 'invalid_tool_result', message: 'Tool dispatcher returned non-object result' } };
        } catch (error) {
          result = errorResultFor(error, sanitize, { dispatchMode: true });
        }
      } else {
        const fn = toolCallbacks.get(toolName);
        if (typeof fn !== 'function') {
          result = { ok: false, error: 'tool_not_available', message: `No local tool callback registered for ${toolName}` };
        } else {
          const meta = { taskId, callId, idempotencyKey, permissions: permissionInfo, timeoutMs };
          try {
            const raw = await invokeWithTimeout(
              (toolSignal) => fn(args, { ...meta, signal: toolSignal }),
              timeoutMs,
              signal,
              { timeoutCode: 'tool_timeout', cancelCode: 'tool_cancelled' }
            );
            result = raw && typeof raw === 'object' ? raw : { ok: false, error: 'invalid_tool_result' };
          } catch (error) {
            if (error && error.code === 'tool_timeout') {
              result = { ok: false, error: 'tool_timeout', message: `Tool callback timed out after ${timeoutMs}ms` };
            } else if (error && (error.code === 'tool_cancelled' || error.code === 'aborted')) {
              result = { ok: false, error: 'tool_cancelled', message: 'Tool callback cancelled' };
            } else {
              result = { ok: false, error: 'tool_execution_failed', message: sanitize(error && error.message ? error.message : error) };
            }
          }
        }
      }
      await rememberToolResult(idempotencyKey, callId, result);
    }
    await ctx.postToolResult(taskId, callId, result, idempotencyKey);
    postedCalls.add(callId);
  }

  const handleFrame = async (frame) => {
    const dataLines = frame.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) return null;
    let event;
    try {
      event = JSON.parse(dataLines.join('\n'));
    } catch {
      throw core.createProtocolError('invalid_event_frame', 'Kernel protocol event frame is not valid JSON');
    }
    core.validateEventEnvelope(event, { protocolVersion, taskId });
    if (event.seq <= lastSeq) return null;
    if (event.seq !== lastSeq + 1) {
      throw core.createProtocolError('event_sequence_gap', `Expected event seq ${lastSeq + 1}, got ${event.seq}`);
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
    let connection = null;
    try {
      if (signal && signal.aborted) {
        throw core.createProtocolError('aborted', 'Kernel protocol stream aborted', { retryable: false });
      }
      connection = await ctx.openEventStream(taskId, lastSeq, signal);
      if (connection.status !== 200) {
        let text = '';
        try { text = await connection.readText(); } catch { /* status body unavailable */ }
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        const code = json && json.error && json.error.code ? json.error.code : `events_http_${connection.status}`;
        const message = json && json.error && json.error.message ? json.error.message : (text || 'event stream failed');
        throw core.createProtocolError(code, sanitize(message), { status: connection.status });
      }
      let terminalEvent = null;
      for await (const frame of connection.frames) {
        const maybeTerminal = await handleFrame(frame);
        if (maybeTerminal) {
          terminalEvent = maybeTerminal;
          break;
        }
      }
      if (terminalEvent) {
        terminal = terminalEvent;
        break;
      }
      if (signal && signal.aborted) {
        throw core.createProtocolError('aborted', 'Kernel protocol stream aborted', { retryable: false });
      }
      throw core.createProtocolError('event_stream_closed', `Event stream closed before terminal event (lastSeq=${lastSeq})`);
    } catch (error) {
      const normalized = error && typeof error.code === 'string'
        ? error
        : core.createProtocolError('event_stream_error', sanitize(error && error.message ? error.message : error));
      if (normalized.code === 'aborted') throw normalized;
      if (NON_RETRYABLE_EVENT_ERRORS.has(normalized.code)) throw normalized;
      if (!autoReconnect || reconnectAttempts >= reconnect.maxAttempts) {
        throw core.createProtocolError(
          'event_stream_disconnected',
          `Kernel protocol event stream disconnected after ${reconnectAttempts} reconnect attempt(s): ${sanitize(normalized.message || String(normalized))}`,
          { lastSeq }
        );
      }
      reconnectAttempts += 1;
      await delay(reconnect.delayMs * reconnectAttempts);
    } finally {
      if (connection && typeof connection.close === 'function') {
        try { connection.close(); } catch { /* closed */ }
      }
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

module.exports = { executeTaskStream };
