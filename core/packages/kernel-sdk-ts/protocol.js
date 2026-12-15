'use strict';

/**
 * core/packages/kernel-sdk-ts/protocol.js — canonical protocol v1 wire core（零依赖、可被宿主侧复用）。
 *
 * 单一职责：protocol v1 常量、请求/响应/事件信封校验与统一错误形状。
 * 不依赖 @petri/kernel；kernel 包内 sdk/protocol.js 保留服务端实现，本文件与
 * protocol.v1.schema.json 的 kind/版本保持一致（由 host-sdk H1 契约测试对账）。
 */

const PROTOCOL_VERSION = 1;
const PROTOCOL_KINDS = Object.freeze(['describe', 'capabilities', 'run_task', 'export_state', 'import_state']);
const TERMINAL_EVENT_TYPES = Object.freeze(['task_completed', 'task_failed', 'task_cancelled']);

const HOST_PROTOCOL_ERROR_CODES = Object.freeze({
  invalid_protocol_endpoint: 'invalid_protocol_endpoint',
  invalid_protocol_kind: 'invalid_protocol_kind',
  invalid_protocol_payload: 'invalid_protocol_payload',
  invalid_protocol_json: 'invalid_protocol_json',
  invalid_protocol_response: 'invalid_protocol_response',
  invalid_protocol_message: 'invalid_protocol_message',
  invalid_protocol_id: 'invalid_protocol_id',
  unsupported_protocol_version: 'unsupported_protocol_version',
  protocol_version_mismatch: 'protocol_version_mismatch',
  protocol_request_mismatch: 'protocol_request_mismatch',
  protocol_error: 'protocol_error',
  unauthorized: 'unauthorized',
  network_error: 'network_error',
  request_timeout: 'request_timeout',
  compat_mismatch: 'compat_mismatch',
  capability_missing: 'capability_missing',
  invalid_task_payload: 'invalid_task_payload',
  invalid_task_response: 'invalid_task_response',
  task_id_mismatch: 'task_id_mismatch',
  task_not_found: 'task_not_found',
  event_stream_timeout: 'event_stream_timeout',
  event_stream_error: 'event_stream_error',
  event_stream_closed: 'event_stream_closed',
  event_stream_disconnected: 'event_stream_disconnected',
  events_unavailable: 'events_unavailable',
  invalid_event_cursor: 'invalid_event_cursor',
  invalid_event_frame: 'invalid_event_frame',
  invalid_event_envelope: 'invalid_event_envelope',
  event_task_mismatch: 'event_task_mismatch',
  event_sequence_gap: 'event_sequence_gap',
  tool_result_failed: 'tool_result_failed',
  tool_call_not_found: 'tool_call_not_found',
  tool_call_task_mismatch: 'tool_call_task_mismatch',
  tool_call_idempotency_mismatch: 'tool_call_idempotency_mismatch',
  tool_timeout: 'tool_timeout',
  timeout: 'timeout',
  tool_execution_failed: 'tool_execution_failed',
  tool_failed: 'tool_failed',
  tool_permission_denied: 'tool_permission_denied',
  tool_not_available: 'tool_not_available',
  invalid_tool_result: 'invalid_tool_result',
  tool_cancelled: 'tool_cancelled',
  aborted: 'aborted',
  token_provider_failed: 'token_provider_failed',
  protocol_client_closed: 'protocol_client_closed',
  invalid_transport: 'invalid_transport',
});

function createProtocolError(code, message, details = {}) {
  const error = new Error(message || code);
  error.name = 'HostSdkError';
  error.code = code;
  error.details = details && typeof details === 'object' ? details : {};
  if (Object.prototype.hasOwnProperty.call(error.details, 'retryable')) {
    error.retryable = Boolean(error.details.retryable);
  }
  return error;
}

function isProtocolKind(kind) {
  return typeof kind === 'string' && PROTOCOL_KINDS.includes(kind);
}

function assertProtocolKind(kind) {
  if (!isProtocolKind(kind)) {
    throw createProtocolError('invalid_protocol_kind', `Unsupported protocol kind: ${String(kind)}`, { kind: String(kind) });
  }
  return kind;
}

function createRequestEnvelope({ kind, payload = {}, id, protocolVersion = PROTOCOL_VERSION } = {}) {
  if (protocolVersion !== PROTOCOL_VERSION) {
    throw createProtocolError('unsupported_protocol_version', `Unsupported protocol version: ${String(protocolVersion)}`, { protocolVersion });
  }
  assertProtocolKind(kind);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createProtocolError('invalid_protocol_payload', 'Protocol payload must be an object');
  }
  if (typeof id !== 'string' || !id) {
    throw createProtocolError('invalid_protocol_id', 'Protocol message id must be a non-empty string');
  }
  return { protocolVersion: PROTOCOL_VERSION, id, kind, payload };
}

function validateResponseEnvelope(rawResponse, { requestId, protocolVersion = PROTOCOL_VERSION } = {}) {
  let response = rawResponse;
  if (typeof rawResponse === 'string') {
    try {
      response = JSON.parse(rawResponse);
    } catch {
      throw createProtocolError('invalid_protocol_json', 'Protocol response is not valid JSON');
    }
  }
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    throw createProtocolError('invalid_protocol_response', 'Protocol response must be an object');
  }
  if (response.protocolVersion !== protocolVersion) {
    throw createProtocolError('protocol_version_mismatch', `Response protocolVersion ${String(response.protocolVersion)} != ${protocolVersion}`);
  }
  if (response.requestId !== requestId) {
    throw createProtocolError('protocol_request_mismatch', `Response requestId ${String(response.requestId)} != ${requestId}`);
  }
  if (response.ok !== true) {
    const errorInfo = response.error && typeof response.error === 'object' ? response.error : {};
    throw createProtocolError(errorInfo.code || 'protocol_error', errorInfo.message || 'request failed');
  }
  return response.result;
}

function validateEventEnvelope(event, { protocolVersion = PROTOCOL_VERSION, taskId = null } = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    throw createProtocolError('invalid_event_envelope', 'Kernel protocol event envelope is invalid');
  }
  if (event.protocolVersion !== protocolVersion || typeof event.taskId !== 'string' || !Number.isInteger(event.seq) || typeof event.type !== 'string') {
    throw createProtocolError('invalid_event_envelope', 'Kernel protocol event envelope is invalid');
  }
  if (taskId && event.taskId !== taskId) {
    throw createProtocolError('event_task_mismatch', `Event taskId ${event.taskId} != ${taskId}`);
  }
  return event;
}

function normalizeReconnectOptions(input, defaults = { maxAttempts: 3, delayMs: 50 }) {
  const source = input && typeof input === 'object' ? input : {};
  const maxAttempts = Number.isInteger(source.maxAttempts) ? source.maxAttempts : defaults.maxAttempts;
  const delayMs = Number.isFinite(Number(source.delayMs)) ? Number(source.delayMs) : defaults.delayMs;
  return { maxAttempts: Math.max(0, maxAttempts), delayMs: Math.max(0, delayMs) };
}

module.exports = {
  PROTOCOL_VERSION,
  PROTOCOL_KINDS,
  TERMINAL_EVENT_TYPES,
  HOST_PROTOCOL_ERROR_CODES,
  createProtocolError,
  isProtocolKind,
  assertProtocolKind,
  createRequestEnvelope,
  validateResponseEnvelope,
  validateEventEnvelope,
  normalizeReconnectOptions,
};
