'use strict';

const core = require('../../kernel-sdk-ts/protocol.js');
const { createNodeHttpTransport } = require('./node-transport.js');
const { executeTaskStream } = require('./stream.js');

function normalizeEndpoint(options = {}) {
  if (options.endpoint && typeof options.endpoint === 'object') return options.endpoint;
  return {
    host: options.host,
    port: options.port,
    tls: options.tls === true || options.transport === 'https' || options.protocol === 'https:',
    servername: options.servername,
    ca: options.ca,
    rejectUnauthorized: options.rejectUnauthorized,
  };
}

function combineSignals(first, second) {
  if (!first) return second;
  if (!second) return first;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([first, second]);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (first.aborted || second.aborted) controller.abort();
  else {
    first.addEventListener('abort', abort, { once: true });
    second.addEventListener('abort', abort, { once: true });
  }
  return controller.signal;
}

function createHostProtocolClient(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw core.createProtocolError('invalid_protocol_endpoint', 'Host protocol client requires an options object');
  }
  const protocolVersion = options.protocolVersion === undefined ? core.PROTOCOL_VERSION : Number(options.protocolVersion);
  if (protocolVersion !== core.PROTOCOL_VERSION) {
    throw core.createProtocolError('unsupported_protocol_version', `Unsupported protocol version: ${String(options.protocolVersion)}`, { protocolVersion: options.protocolVersion });
  }
  const endpointInput = normalizeEndpoint(options);
  const endpoint = {
    host: String(endpointInput.host || '127.0.0.1'),
    port: Number(endpointInput.port),
    tls: endpointInput.tls === true || endpointInput.transport === 'https' || endpointInput.protocol === 'https:',
    servername: endpointInput.servername ? String(endpointInput.servername) : '',
    ca: endpointInput.ca,
    rejectUnauthorized: endpointInput.rejectUnauthorized,
  };
  if (!Number.isInteger(endpoint.port) || endpoint.port <= 0 || endpoint.port > 65535) {
    throw core.createProtocolError('invalid_protocol_endpoint', 'Kernel protocol client requires a valid TCP port');
  }
  const requestTimeoutMs = Number.isFinite(Number(options.requestTimeoutMs)) ? Number(options.requestTimeoutMs) : 60000;
  const defaultReconnect = core.normalizeReconnectOptions(options.reconnect);
  const defaultFeatures = Array.isArray(options.requiredFeatures) ? options.requiredFeatures.map(String).filter(Boolean) : [];
  const requiredKernelContractVersion = options.requiredKernelContractVersion === undefined ? 1 : Number(options.requiredKernelContractVersion);
  const tokenProvider = typeof options.tokenProvider === 'function' ? options.tokenProvider : null;
  const staticToken = options.token === undefined || options.token === null ? '' : String(options.token);
  const seenTokens = new Set(staticToken ? [staticToken] : []);
  const idempotencyStore = options.idempotencyStore && typeof options.idempotencyStore.get === 'function' && typeof options.idempotencyStore.set === 'function'
    ? options.idempotencyStore
    : null;
  const toolTimeoutCap = Number.isInteger(options.toolTimeoutMs) && options.toolTimeoutMs > 0 ? options.toolTimeoutMs : null;
  const transport = options.transport || createNodeHttpTransport(endpoint, { logger: options.logger });
  if (!transport || typeof transport.requestJson !== 'function' || typeof transport.openSse !== 'function') {
    throw core.createProtocolError('invalid_transport', 'Host protocol transport requires requestJson and openSse');
  }
  const internalAbort = new AbortController();
  let closed = false;
  let sequence = 0;
  let handshakeState = null;
  let connectPromise = null;

  function sanitize(value) {
    let text = String(value == null ? '' : value);
    for (const secret of seenTokens) {
      if (secret) text = text.split(secret).join('[REDACTED]');
    }
    return text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  }

  function assertOpen() {
    if (closed) throw core.createProtocolError('protocol_client_closed', 'Host protocol client is closed');
  }

  async function resolveToken() {
    if (!tokenProvider) return staticToken;
    try {
      const value = await tokenProvider();
      const resolved = value === undefined || value === null ? '' : String(value);
      if (resolved) seenTokens.add(resolved);
      return resolved;
    } catch (error) {
      throw core.createProtocolError('token_provider_failed', sanitize(error && error.message ? error.message : 'token provider failed'));
    }
  }

  function authHeaders(extra, token) {
    return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
  }

  function sanitizedError(error, fallbackCode = 'network_error') {
    const code = error && typeof error.code === 'string' && error.code ? error.code : fallbackCode;
    const message = sanitize(error && error.message ? error.message : error || fallbackCode);
    const details = error && error.details && typeof error.details === 'object' ? { ...error.details } : {};
    const wrapped = core.createProtocolError(code, message, details);
    if (error && error.retryable !== undefined) wrapped.retryable = Boolean(error.retryable);
    return wrapped;
  }

  async function requestJsonWithAuth({ method, path, headers = {}, body, timeoutMs = requestTimeoutMs, signal }) {
    assertOpen();
    const token = await resolveToken();
    const requestSignal = combineSignals(internalAbort.signal, signal);
    try {
      return await transport.requestJson({
        method,
        path,
        headers: authHeaders(headers, token),
        body,
        timeoutMs,
        signal: requestSignal,
      });
    } catch (error) {
      throw sanitizedError(error, 'network_error');
    }
  }

  async function rpc(kind, payload = {}) {
    assertOpen();
    if (!core.isProtocolKind(kind)) {
      throw core.createProtocolError('invalid_protocol_kind', `Unsupported protocol kind: ${String(kind)}`, { kind: String(kind) });
    }
    sequence += 1;
    const id = `hcli_${sequence}_${Date.now().toString(36)}`;
    const request = core.createRequestEnvelope({ kind, payload, id, protocolVersion });
    const { status, text } = await requestJsonWithAuth({
      method: 'POST',
      path: '/protocol/v1/rpc',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (status === 401 || (json && json.ok === false && json.error && json.error.code === 'unauthorized')) {
      throw core.createProtocolError('unauthorized', sanitize((json && json.error && json.error.message) || 'Missing or invalid bearer token'), { status });
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw core.createProtocolError('invalid_protocol_json', `Protocol response is not valid JSON (HTTP ${status})`, { status, body: sanitize(text).slice(0, 200) });
    }
    try {
      return core.validateResponseEnvelope(json, { requestId: id, protocolVersion });
    } catch (error) {
      throw sanitizedError(error, 'protocol_error');
    }
  }

  async function postToolResult(taskId, callId, result, idempotencyKey) {
    assertOpen();
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const { status, text } = await requestJsonWithAuth({
          method: 'POST',
          path: '/protocol/v1/tool-result',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            protocolVersion,
            taskId,
            callId,
            ...(idempotencyKey ? { idempotencyKey } : {}),
            result,
          }),
        });
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        if (status === 401) throw core.createProtocolError('unauthorized', sanitize((json && json.error && json.error.message) || 'unauthorized'));
        if (status >= 200 && status < 300 && json && json.ok === true) return json.result;
        const code = json && json.error && json.error.code ? json.error.code : `tool_result_http_${status}`;
        const message = json && json.error && json.error.message ? json.error.message : (text || 'tool result failed');
        throw core.createProtocolError(code, sanitize(message), { status });
      } catch (error) {
        lastError = sanitizedError(error, 'tool_result_failed');
        if (['unauthorized', 'tool_call_not_found', 'tool_call_task_mismatch', 'tool_call_idempotency_mismatch'].includes(lastError.code)) throw lastError;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
      }
    }
    throw lastError || core.createProtocolError('tool_result_failed', 'Failed to post tool result');
  }

  async function openEventStream(taskId, afterSeq, signal) {
    assertOpen();
    const token = await resolveToken();
    const pathname = `/protocol/v1/events?taskId=${encodeURIComponent(taskId)}&after=${encodeURIComponent(String(afterSeq))}`;
    try {
      return await transport.openSse({
        method: 'GET',
        path: pathname,
        headers: authHeaders({ Accept: 'text/event-stream' }, token),
        timeoutMs: requestTimeoutMs,
        signal: combineSignals(internalAbort.signal, signal),
      });
    } catch (error) {
      throw sanitizedError(error, 'event_stream_error');
    }
  }

  function requireFeatures(required) {
    const features = handshakeState && Array.isArray(handshakeState.features) ? handshakeState.features : [];
    const missing = required.filter((feature) => !features.includes(feature));
    if (missing.length) {
      throw core.createProtocolError('capability_missing', `Kernel protocol server missing required features: ${missing.join(', ')}`, { missingFeatures: missing });
    }
  }

  const describe = () => rpc('describe', {});
  const capabilities = () => rpc('capabilities', {});

  async function connect() {
    assertOpen();
    if (handshakeState) return handshakeState;
    if (connectPromise) return connectPromise;
    connectPromise = (async () => {
      const desc = await describe();
      if (!desc || typeof desc !== 'object' || desc.protocolVersion !== protocolVersion) {
        throw core.createProtocolError('protocol_version_mismatch', `Response protocolVersion ${String(desc && desc.protocolVersion)} != ${protocolVersion}`);
      }
      const kernelInfo = desc.kernel && typeof desc.kernel === 'object' ? desc.kernel : {};
      if (kernelInfo.contractVersion !== requiredKernelContractVersion) {
        throw core.createProtocolError('compat_mismatch', `Kernel contractVersion ${String(kernelInfo.contractVersion)} != ${requiredKernelContractVersion}`, {
          requiredKernelContractVersion,
          actualKernelContractVersion: kernelInfo.contractVersion,
        });
      }
      if (desc.sdk && desc.sdk.protocolVersion !== undefined && desc.sdk.protocolVersion !== protocolVersion) {
        throw core.createProtocolError('compat_mismatch', `SDK protocolVersion ${String(desc.sdk.protocolVersion)} != ${protocolVersion}`);
      }
      const caps = await capabilities();
      if (!caps || typeof caps !== 'object' || caps.protocolVersion !== protocolVersion) {
        throw core.createProtocolError('protocol_version_mismatch', `Capabilities protocolVersion ${String(caps && caps.protocolVersion)} != ${protocolVersion}`);
      }
      const features = Array.isArray(caps.features) ? caps.features.map(String) : [];
      const missing = defaultFeatures.filter((feature) => !features.includes(feature));
      if (missing.length) {
        throw core.createProtocolError('capability_missing', `Kernel protocol server missing required features: ${missing.join(', ')}`, { missingFeatures: missing });
      }
      let stateSchemaVersion = null;
      const matrix = desc.sdk && Array.isArray(desc.sdk.compatibilityMatrix) ? desc.sdk.compatibilityMatrix : [];
      const row = matrix.find((entry) => entry && entry.protocolVersion === protocolVersion && entry.kernelContractVersion === requiredKernelContractVersion)
        || matrix.find((entry) => entry && entry.protocolVersion === protocolVersion);
      if (row && Number.isInteger(row.stateSchemaVersion)) stateSchemaVersion = row.stateSchemaVersion;
      const handshake = {
        protocolVersion: core.PROTOCOL_VERSION,
        kernelContractVersion: kernelInfo.contractVersion,
        stateSchemaVersion,
        kernel: kernelInfo,
        sdk: desc.sdk && typeof desc.sdk === 'object' ? desc.sdk : {},
        features,
        ports: Array.isArray(caps.ports) ? caps.ports.slice() : (Array.isArray(desc.ports) ? desc.ports.slice() : []),
        requiredFeatures: defaultFeatures.slice(),
      };
      handshakeState = handshake;
      return handshake;
    })();
    try {
      return await connectPromise;
    } finally {
      connectPromise = null;
    }
  }

  async function ensureStreamReady(options) {
    await connect();
    const required = ['task_events'];
    if (options && (options.dispatcher || (options.tools && Object.keys(options.tools).length > 0))) required.push('tool_call_callbacks');
    requireFeatures(required);
  }

  const streamContext = {
    protocolVersion,
    defaultReconnect,
    autoReconnect: true,
    idempotencyStore,
    toolTimeoutCap,
    sanitize,
    openEventStream,
    postToolResult,
  };

  async function runTaskStream(task, options = {}) {
    assertOpen();
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      throw core.createProtocolError('invalid_task_payload', 'runTaskStream requires a task object');
    }
    const hasOrchestration = Object.prototype.hasOwnProperty.call(options, 'orchestration') && options.orchestration !== undefined;
    if (hasOrchestration && (!options.orchestration || typeof options.orchestration !== 'object' || Array.isArray(options.orchestration))) {
      throw core.createProtocolError('invalid_orchestration_spec', 'orchestration must be an object');
    }
    await ensureStreamReady(options);
    if (hasOrchestration) requireFeatures(['task_orchestration']);
    const context = { ...(options.context && typeof options.context === 'object' ? options.context : {}), async: true };
    const accepted = await rpc('run_task', { task, context, ...(hasOrchestration ? { orchestration: options.orchestration } : {}) });
    const taskId = String(accepted && accepted.taskId ? accepted.taskId : task.id || '');
    if (!taskId) throw core.createProtocolError('invalid_task_response', 'run_task accepted response missing taskId');
    if (accepted && accepted.taskId && accepted.taskId !== task.id && task.id) {
      throw core.createProtocolError('task_id_mismatch', `Server taskId ${accepted.taskId} != requested ${task.id}`);
    }
    if (accepted && accepted.status !== 'accepted' && accepted.status !== 'running') {
      return { ...accepted, taskId, events: [], lastSeq: 0, reconnectAttempts: 0 };
    }
    return executeTaskStream(streamContext, { taskId, afterSeq: 0, options });
  }

  async function streamTaskEvents(taskIdInput, options = {}) {
    assertOpen();
    const taskId = String(taskIdInput || '');
    if (!taskId) throw core.createProtocolError('invalid_task_payload', 'streamTaskEvents requires taskId');
    const afterSeq = options.afterSeq === undefined ? 0 : options.afterSeq;
    if (!Number.isInteger(afterSeq) || afterSeq < 0) {
      throw core.createProtocolError('invalid_event_cursor', 'afterSeq must be a non-negative integer');
    }
    await ensureStreamReady(options);
    return executeTaskStream(streamContext, { taskId, afterSeq, options });
  }

  async function runTask(task, context = {}, options = {}) {
    assertOpen();
    const hasOrchestration = Object.prototype.hasOwnProperty.call(options || {}, 'orchestration') && options.orchestration !== undefined;
    if (hasOrchestration) {
      if (!options.orchestration || typeof options.orchestration !== 'object' || Array.isArray(options.orchestration)) {
        throw core.createProtocolError('invalid_orchestration_spec', 'orchestration must be an object');
      }
      await connect();
      requireFeatures(['task_orchestration']);
    }
    return rpc('run_task', {
      task,
      context: context && typeof context === 'object' ? context : {},
      ...(hasOrchestration ? { orchestration: options.orchestration } : {}),
    });
  }

  async function close() {
    if (closed) return;
    closed = true;
    internalAbort.abort();
  }

  return {
    apiVersion: 1,
    protocolVersion,
    connect,
    handshake: () => handshakeState,
    describe,
    capabilities,
    request: (kind, payload) => rpc(kind, payload),
    runTask,
    runTaskStream,
    streamTaskEvents,
    exportState: () => rpc('export_state', {}),
    importState: (envelope) => rpc('import_state', { envelope }),
    close,
  };
}

module.exports = { createHostProtocolClient };
