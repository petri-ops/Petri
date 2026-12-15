'use strict';

const crypto = require('crypto');
const { PROTOCOL_VERSION, describeSdk } = require('./compat');
const { redactSensitiveValue } = require('../lib/redaction');

const PROTOCOL_KINDS = Object.freeze(['describe', 'capabilities', 'run_task', 'export_state', 'import_state']);

function protocolError(code, message, details = {}) {
  const error = new Error(message || code);
  error.code = code;
  error.details = details;
  return error;
}

function createRequest(kind, payload = {}, options = {}) {
  const protocolVersion = options.protocolVersion === undefined ? PROTOCOL_VERSION : options.protocolVersion;
  if (protocolVersion !== PROTOCOL_VERSION) {
    throw protocolError('unsupported_protocol_version', `Unsupported protocol version: ${String(protocolVersion)}`, { protocolVersion });
  }
  if (!PROTOCOL_KINDS.includes(kind)) {
    throw protocolError('invalid_protocol_kind', `Unsupported protocol kind: ${String(kind)}`, { kind });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw protocolError('invalid_protocol_payload', 'Protocol payload must be an object');
  }
  const id = typeof options.id === 'string' && options.id
    ? options.id
    : `req_${crypto.randomBytes(8).toString('hex')}`;
  return { protocolVersion: PROTOCOL_VERSION, id, kind, payload };
}

function parseMessage(raw) {
  let message = raw;
  if (typeof raw === 'string') {
    try {
      message = JSON.parse(raw);
    } catch {
      throw protocolError('invalid_protocol_json', 'Protocol message is not valid JSON');
    }
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    throw protocolError('invalid_protocol_message', 'Protocol message must be an object');
  }
  if (message.protocolVersion !== PROTOCOL_VERSION) {
    throw protocolError('unsupported_protocol_version', `Unsupported protocol version: ${String(message.protocolVersion)}`, { protocolVersion: message.protocolVersion });
  }
  if (typeof message.id !== 'string' || !message.id) {
    throw protocolError('invalid_protocol_id', 'Protocol message id must be a non-empty string');
  }
  if (!PROTOCOL_KINDS.includes(message.kind)) {
    throw protocolError('invalid_protocol_kind', `Unsupported protocol kind: ${String(message.kind)}`, { kind: message.kind });
  }
  if (message.payload !== undefined && (!message.payload || typeof message.payload !== 'object' || Array.isArray(message.payload))) {
    throw protocolError('invalid_protocol_payload', 'Protocol payload must be an object');
  }
  return {
    protocolVersion: message.protocolVersion,
    id: message.id,
    kind: message.kind,
    payload: message.payload || {},
  };
}

function redactError(error) {
  const source = error && typeof error === 'object' ? error : { code: 'protocol_error', message: String(error) };
  return {
    code: typeof source.code === 'string' && source.code ? source.code : 'protocol_error',
    message: String(redactSensitiveValue(String(source.message || source.code || 'protocol error'))),
  };
}

function createResponse(request, outcome = {}) {
  const requestId = request && typeof request === 'object' ? String(request.id || '') : String(request || '');
  const ok = outcome.ok === true;
  const envelope = {
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    ok,
  };
  if (ok) return { ...envelope, result: outcome.result === undefined ? null : outcome.result };
  return { ...envelope, error: redactError(outcome.error || { code: 'protocol_error', message: 'request failed' }) };
}

function createKernelServer({ kernel, runTask = null, stateMigrations = [], stateStore = null, features = [] } = {}) {
  if (!kernel || typeof kernel.describeKernel !== 'function' || !kernel.state || typeof kernel.state.exportKernelState !== 'function') {
    throw protocolError('invalid_protocol_server', 'Kernel server requires kernel package');
  }
  const extraFeatures = Array.isArray(features) ? features.map((item) => String(item)).filter(Boolean) : [];
  const resolvedFeatures = [...new Set(['loop', 'harness', 'ports', 'state', 'runtime', 'orchestration', 'protocol', ...extraFeatures])];

  async function handle(raw) {
    let request;
    try {
      request = parseMessage(raw);
    } catch (error) {
      const rawId = raw && typeof raw === 'object' && typeof raw.id === 'string' ? raw.id : '';
      return {
        protocolVersion: PROTOCOL_VERSION,
        requestId: rawId,
        ok: false,
        error: redactError(error),
      };
    }
    try {
      if (request.kind === 'describe') {
        const kernelDescription = kernel.describeKernel();
        return createResponse(request, {
          ok: true,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            kernel: kernelDescription,
            ports: Array.isArray(kernelDescription.ports) ? kernelDescription.ports.slice() : [],
            sdk: describeSdk(),
          },
        });
      }
      if (request.kind === 'capabilities') {
        return createResponse(request, {
          ok: true,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            features: resolvedFeatures.slice(),
            ports: Array.isArray(kernel.ports && kernel.ports.PORT_NAMES) ? kernel.ports.PORT_NAMES.slice() : [],
          },
        });
      }
      if (request.kind === 'run_task') {
        if (typeof runTask !== 'function') {
          return createResponse(request, { ok: false, error: { code: 'capability_missing', message: 'run_task handler not configured on server' } });
        }
        const task = request.payload ? request.payload.task : null;
        if (!task || typeof task !== 'object' || Array.isArray(task)) {
          return createResponse(request, { ok: false, error: { code: 'invalid_task_payload', message: 'run_task requires payload.task object' } });
        }
        const hasOrchestration = Object.prototype.hasOwnProperty.call(request.payload, 'orchestration');
        const orchestration = hasOrchestration ? request.payload.orchestration : undefined;
        if (hasOrchestration) {
          if (!resolvedFeatures.includes('task_orchestration')) {
            return createResponse(request, { ok: false, error: { code: 'capability_missing', message: 'Kernel protocol server does not declare task_orchestration' } });
          }
          if (!orchestration || typeof orchestration !== 'object' || Array.isArray(orchestration)) {
            return createResponse(request, { ok: false, error: { code: 'invalid_orchestration_spec', message: 'payload.orchestration must be an object' } });
          }
        }
        const result = await runTask({
          task,
          context: request.payload.context && typeof request.payload.context === 'object' ? request.payload.context : {},
          ...(hasOrchestration ? { orchestration } : {}),
        });
        return createResponse(request, { ok: true, result });
      }
      if (request.kind === 'export_state') {
        const storeData = stateStore && typeof stateStore.getData === 'function' ? stateStore.getData() : null;
        const data = storeData && typeof storeData === 'object'
          ? storeData
          : (request.payload && request.payload.data && typeof request.payload.data === 'object' ? request.payload.data : {});
        const envelope = kernel.state.exportKernelState(data, { kernelVersion: kernel.KERNEL_VERSION });
        return createResponse(request, { ok: true, result: envelope });
      }
      if (request.kind === 'import_state') {
        const envelope = request.payload ? request.payload.envelope : null;
        if (!envelope || typeof envelope !== 'object') {
          return createResponse(request, { ok: false, error: { code: 'invalid_state_payload', message: 'import_state requires payload.envelope' } });
        }
        const imported = kernel.state.importKernelState(envelope, { migrations: stateMigrations });
        if (stateStore && typeof stateStore.replace === 'function') {
          await stateStore.replace(imported.data);
        }
        return createResponse(request, { ok: true, result: imported });
      }
      return createResponse(request, { ok: false, error: { code: 'unsupported_kind', message: `Unsupported kind: ${request.kind}` } });
    } catch (error) {
      return createResponse(request, { ok: false, error: { code: error && error.code ? error.code : 'protocol_error', message: error && error.message ? error.message : String(error) } });
    }
  }
  return { handle, protocolVersion: PROTOCOL_VERSION };
}

function createInProcessTransport(server) {
  if (!server || typeof server.handle !== 'function') {
    throw protocolError('invalid_transport', 'In-process transport requires server handle');
  }
  return {
    request(message) {
      return server.handle(message);
    },
  };
}

function createKernelClient({ transport, protocolVersion = PROTOCOL_VERSION } = {}) {
  if (!transport || typeof transport.request !== 'function') {
    throw protocolError('invalid_transport', 'Kernel client requires transport.request function');
  }
  let sequence = 0;
  async function send(kind, payload = {}) {
    sequence += 1;
    const id = `cli_req_${sequence}`;
    const request = createRequest(kind, payload, { id, protocolVersion });
    const rawResponse = await transport.request(request);
    let response = rawResponse;
    if (typeof rawResponse === 'string') {
      try {
        response = JSON.parse(rawResponse);
      } catch {
        throw protocolError('invalid_protocol_json', 'Protocol response is not valid JSON');
      }
    }
    if (!response || typeof response !== 'object' || Array.isArray(response)) {
      throw protocolError('invalid_protocol_response', 'Protocol response must be an object');
    }
    if (response.protocolVersion !== protocolVersion) {
      throw protocolError('protocol_version_mismatch', `Response protocolVersion ${String(response.protocolVersion)} != ${protocolVersion}`);
    }
    if (response.requestId !== id) {
      throw protocolError('protocol_request_mismatch', `Response requestId ${String(response.requestId)} != ${id}`);
    }
    if (response.ok !== true) {
      const errorInfo = response.error && typeof response.error === 'object' ? response.error : {};
      throw protocolError(errorInfo.code || 'protocol_error', errorInfo.message || 'request failed');
    }
    return response.result;
  }
  return {
    protocolVersion,
    describe: () => send('describe', {}),
    capabilities: () => send('capabilities', {}),
    request: (kind, payload) => send(kind, payload),
    runTask: (task, context, options = {}) => send('run_task', { task, context: context || {}, ...(options && options.orchestration !== undefined ? { orchestration: options.orchestration } : {}) }),
    exportState: (data) => send('export_state', { data: data || {} }),
    importState: (envelope) => send('import_state', { envelope }),
  };
}

module.exports = {
  PROTOCOL_KINDS,
  createRequest,
  parseMessage,
  createResponse,
  createKernelServer,
  createInProcessTransport,
  createKernelClient,
};
