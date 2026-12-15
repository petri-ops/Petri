'use strict';

/**
 * @petri/host-sdk — Host SDK 组合装配与生命周期（1.0.0）。
 * 仅装配五个能力包；不读 env、不实现业务编排/UI/服务端。
 */

const { createHostProtocolClient } = require('../host-protocol/index.js');
const {
  createToolRegistry, createProtocolToolDispatcher, createWorkspaceToolPack,
} = require('../host-tools/index.js');
const {
  createPolicyEngine, createApprovalService,
} = require('../host-policy/index.js');
const { createHostRuntime } = require('../host-runtime/index.js');
const { createRunStateStore, createEventBridge } = require('../host-run-state/index.js');

const HOST_SDK_API_VERSION = 1;
const HOST_SDK_PROTOCOL_VERSIONS = Object.freeze([1]);
const HOST_SDK_KERNEL_CONTRACTS = Object.freeze([1]);
const HOST_SDK_COMPATIBILITY_MATRIX = Object.freeze([
  Object.freeze({
    hostSdkRange: '^1.0.0',
    hostApiVersion: 1,
    protocolVersion: 1,
    kernelContractVersion: 1,
    stateSchemaVersion: 1,
    status: 'current',
  }),
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sdkError(code, message, details = {}) {
  const error = new Error(message || code);
  error.name = 'HostSdkError';
  error.code = code;
  error.details = details && typeof details === 'object' ? details : {};
  error.retryable = false;
  return error;
}

function invalidOptions(message, cause, field) {
  if (cause && cause.name === 'HostSdkError' && cause.code === 'host_sdk_invalid_options') return cause;
  return sdkError('host_sdk_invalid_options', message || 'Host SDK options are invalid', {
    ...(field ? { field } : {}),
    ...(cause ? { causeCode: cause && cause.code ? cause.code : undefined, cause: cause && cause.message ? cause.message : String(cause) } : {}),
  });
}

function validateOptions(options) {
  if (!isPlainObject(options)) throw invalidOptions('createHostSdk requires an options object');
  if (!isPlainObject(options.host) || typeof options.host.name !== 'string' || !options.host.name.trim()) {
    throw invalidOptions('host.name must be a non-empty string', null, 'host.name');
  }
  if (options.host.version !== undefined && typeof options.host.version !== 'string') {
    throw invalidOptions('host.version must be a string', null, 'host.version');
  }
  if (options.host.platform !== undefined && typeof options.host.platform !== 'string') {
    throw invalidOptions('host.platform must be a string', null, 'host.platform');
  }
  if (!isPlainObject(options.protocol)) throw invalidOptions('protocol options are required', null, 'protocol');
  const endpointPort = isPlainObject(options.protocol.endpoint)
    ? Number(options.protocol.endpoint.port)
    : Number(options.protocol.port);
  if (!Number.isInteger(endpointPort) || endpointPort < 1 || endpointPort > 65535) {
    throw invalidOptions('protocol endpoint port must be a valid TCP port', null, 'protocol.endpoint.port');
  }
  if (!isPlainObject(options.runtime)) throw invalidOptions('runtime options are required', null, 'runtime');
  if (typeof options.runtime.dataDir !== 'string' || !options.runtime.dataDir.trim()) {
    throw invalidOptions('runtime.dataDir must be a non-empty string', null, 'runtime.dataDir');
  }
  if (!isPlainObject(options.runtime.driver) || typeof options.runtime.driver.open !== 'function') {
    throw invalidOptions('runtime.driver with open() is required', null, 'runtime.driver');
  }
  if (options.tools !== undefined) {
    if (!isPlainObject(options.tools)) throw invalidOptions('tools must be an object', null, 'tools');
    if (typeof options.tools.resolveWorkspace !== 'function') {
      throw invalidOptions('tools.resolveWorkspace is required when tools is configured', null, 'tools.resolveWorkspace');
    }
    if (options.tools.extraTools !== undefined && !Array.isArray(options.tools.extraTools)) {
      throw invalidOptions('tools.extraTools must be an array', null, 'tools.extraTools');
    }
    if (options.tools.workspace !== undefined && !isPlainObject(options.tools.workspace)) {
      throw invalidOptions('tools.workspace must be an object', null, 'tools.workspace');
    }
  }
  if (options.requiredFeatures !== undefined) {
    if (!Array.isArray(options.requiredFeatures) || !options.requiredFeatures.every((item) => typeof item === 'string' && item.trim())) {
      throw invalidOptions('requiredFeatures must be an array of non-empty strings', null, 'requiredFeatures');
    }
  }
  if (options.autoMigrate !== undefined && typeof options.autoMigrate !== 'boolean') {
    throw invalidOptions('autoMigrate must be a boolean', null, 'autoMigrate');
  }
  if (options.autoConnect !== undefined && typeof options.autoConnect !== 'boolean') {
    throw invalidOptions('autoConnect must be a boolean', null, 'autoConnect');
  }
  if (options.clock !== undefined && typeof options.clock !== 'function') {
    throw invalidOptions('clock must be a function', null, 'clock');
  }
  if (options.idGenerator !== undefined && typeof options.idGenerator !== 'function') {
    throw invalidOptions('idGenerator must be a function', null, 'idGenerator');
  }
  if (options.redact !== undefined && typeof options.redact !== 'function') {
    throw invalidOptions('redact must be a function', null, 'redact');
  }
  if (options.policy !== undefined && !isPlainObject(options.policy)) throw invalidOptions('policy must be an object', null, 'policy');
  if (options.approval !== undefined && !isPlainObject(options.approval)) throw invalidOptions('approval must be an object', null, 'approval');
  if (options.logger !== undefined && !isPlainObject(options.logger)) throw invalidOptions('logger must be an object', null, 'logger');

  let requiredFeatures;
  if (options.requiredFeatures !== undefined) {
    requiredFeatures = [...new Set(options.requiredFeatures)];
  } else {
    requiredFeatures = ['task_events'];
    if (options.tools) requiredFeatures.push('tool_call_callbacks');
  }
  return { requiredFeatures };
}

function buildSession(options, requiredFeatures) {
  const runtimeInput = { ...options.runtime };
  if (runtimeInput.clock === undefined && typeof options.clock === 'function') runtimeInput.clock = options.clock;
  if (runtimeInput.idGenerator === undefined && typeof options.idGenerator === 'function') runtimeInput.idGenerator = options.idGenerator;
  if (runtimeInput.redact === undefined && typeof options.redact === 'function') runtimeInput.redact = options.redact;
  const runtime = createHostRuntime(runtimeInput);

  const approvalSource = isPlainObject(options.approval) ? options.approval : {};
  const policyExtras = isPlainObject(options.policy) ? options.policy : {};
  const policyInput = { ...policyExtras };
  delete policyInput.presenter;
  delete policyInput.onEvent;
  if (policyInput.clock === undefined && typeof options.clock === 'function') policyInput.clock = options.clock;
  const policy = createPolicyEngine(policyInput);

  const approvalInput = { store: runtime.approvals };
  const presenter = approvalSource.presenter || policyExtras.presenter;
  const approvalOnEvent = approvalSource.onEvent || policyExtras.onEvent;
  if (typeof presenter === 'object' && presenter && typeof presenter.requestApproval === 'function') approvalInput.presenter = presenter;
  if (typeof approvalOnEvent === 'function') approvalInput.onEvent = approvalOnEvent;
  const approvalClock = approvalSource.clock || options.clock;
  if (typeof approvalClock === 'function') approvalInput.clock = approvalClock;
  const approvalIdGenerator = approvalSource.idGenerator || options.idGenerator;
  if (typeof approvalIdGenerator === 'function') approvalInput.idGenerator = approvalIdGenerator;
  const approvalRedact = approvalSource.redact || options.redact;
  if (typeof approvalRedact === 'function') approvalInput.redact = approvalRedact;
  if (approvalSource.defaultTtlMs !== undefined) approvalInput.defaultTtlMs = approvalSource.defaultTtlMs;
  else if (policyExtras.defaultApprovalTtlMs !== undefined) approvalInput.defaultTtlMs = policyExtras.defaultApprovalTtlMs;
  if (approvalSource.defaultScope !== undefined) approvalInput.defaultScope = approvalSource.defaultScope;
  if (approvalSource.allowPersistentApproval !== undefined) approvalInput.allowPersistentApproval = approvalSource.allowPersistentApproval;
  if (approvalSource.logger !== undefined || options.logger !== undefined) approvalInput.logger = approvalSource.logger || options.logger;
  const approvals = createApprovalService(approvalInput);

  let toolList = [];
  let jobWriteChain = Promise.resolve();
  if (options.tools) {
    const workspaceOptions = options.tools.workspace || {};
    const userOnEvent = typeof workspaceOptions.onEvent === 'function' ? workspaceOptions.onEvent : null;
    const recordJobEvent = (event) => {
      if (!event || event.type !== 'tool_job_updated' || !event.taskId) return;
      const callId = event.callId || event.jobId;
      if (!callId || !runtime.toolJobs || typeof runtime.toolJobs.upsert !== 'function') return;
      const status = ['created', 'running', 'completed', 'failed', 'cancelled', 'timed_out'].includes(event.status) ? event.status : 'failed';
      const record = {
        taskId: String(event.taskId),
        callId: String(callId),
        tool: String(event.tool || 'workspace_exec_background'),
        status,
        pid: Number.isInteger(event.pid) ? event.pid : null,
        ...(event.startedAt ? { startedAt: event.startedAt } : {}),
        finishedAt: status === 'running' ? null : (event.finishedAt || new Date().toISOString()),
        error: status === 'failed'
          ? { code: String(event.errorCode || 'process_failed'), message: String(event.errorMessage || 'background process failed') }
          : null,
        metadata: {
          jobId: event.jobId,
          ...(event.command ? { command: String(event.command) } : {}),
        },
      };
      jobWriteChain = jobWriteChain.then(() => runtime.toolJobs.upsert(record)).catch(() => {});
    };
    const workspaceInput = {
      ...workspaceOptions,
      resolveWorkspace: options.tools.resolveWorkspace,
      onEvent: (event) => {
        if (userOnEvent) {
          try { userOnEvent(event); } catch { /* user observer errors are isolated */ }
        }
        recordJobEvent(event);
      },
    };
    toolList = [...createWorkspaceToolPack(workspaceInput), ...(Array.isArray(options.tools.extraTools) ? options.tools.extraTools : [])];
  }
  const tools = createToolRegistry(toolList);
  const dispatcherInput = {
    registry: tools,
    policy,
    approval: approvals,
    idempotencyStore: runtime.idempotency,
    audit: runtime.audit,
  };
  if (typeof options.redact === 'function') dispatcherInput.redact = options.redact;
  const toolDispatcher = createProtocolToolDispatcher(dispatcherInput);

  const protocolInput = { ...options.protocol, requiredFeatures: requiredFeatures.slice() };
  if (protocolInput.idempotencyStore === undefined) protocolInput.idempotencyStore = runtime.idempotency;
  if (protocolInput.logger === undefined && options.logger !== undefined) protocolInput.logger = options.logger;
  const protocol = createHostProtocolClient(protocolInput);
  return {
    protocol, runtime, policy, tools, approvals, toolDispatcher,
    bridges: new Set(),
    dead: false,
  };
}

function createHostSdk(options = {}) {
  const validated = validateOptions(options);
  let currentSession;
  try {
    currentSession = buildSession(options, validated.requiredFeatures);
  } catch (error) {
    throw invalidOptions(`Host SDK construction failed: ${error && error.message ? error.message : String(error)}`, error);
  }
  const hostInfo = { ...options.host };
  let sdkClosed = false;
  let startedResult = null;
  let startPromise = null;

  function createStore(runStateOptions = {}) {
    if (!isPlainObject(runStateOptions)) throw sdkError('host_sdk_invalid_options', 'state.createStore options must be an object');
    const input = { ...runStateOptions };
    if (input.clock === undefined && typeof options.clock === 'function') input.clock = options.clock;
    return createRunStateStore(input);
  }

  function createSdkEventBridge(input = {}) {
    if (!isPlainObject(input)) throw sdkError('host_sdk_invalid_options', 'state.createEventBridge input must be an object');
    const session = currentSession;
    const bridge = createEventBridge({
      ...input,
      client: session.protocol,
      dispatcher: session.toolDispatcher,
    });
    const wrapper = {
      start() {
        return bridge.start().finally(() => { session.bridges.delete(wrapper); });
      },
      stop() {
        try { bridge.stop(); } finally { session.bridges.delete(wrapper); }
      },
    };
    session.bridges.add(wrapper);
    return wrapper;
  }

  async function start() {
    if (sdkClosed) throw sdkError('host_sdk_start_failed', 'Host SDK is closed', { phase: 'closed' });
    if (startedResult) return startedResult;
    if (startPromise) return startPromise;
    const attempt = (async () => {
      let session = currentSession;
      if (!session || session.dead) {
        try {
          session = buildSession(options, validated.requiredFeatures);
        } catch (error) {
          throw invalidOptions(`Host SDK reinitialization failed: ${error && error.message ? error.message : String(error)}`, error);
        }
        currentSession = session;
      }
      let migration = null;
      if (options.autoMigrate !== false) {
        try {
          migration = await session.runtime.migrate();
        } catch (error) {
          throw sdkError('host_sdk_start_failed', 'Host SDK migration failed', {
            phase: 'migrate',
            cause: error,
            causeCode: error && error.code ? error.code : undefined,
          });
        }
      }
      let handshake = null;
      if (options.autoConnect !== false) {
        try {
          handshake = await session.protocol.connect();
        } catch (error) {
          const rollbackErrors = [];
          try { await session.protocol.close(); } catch (closeError) { rollbackErrors.push(closeError && closeError.message ? closeError.message : String(closeError)); }
          try { await session.runtime.close(); } catch (closeError) { rollbackErrors.push(closeError && closeError.message ? closeError.message : String(closeError)); }
          session.dead = true;
          throw sdkError('host_sdk_start_failed', 'Host SDK protocol connect failed', {
            phase: 'connect',
            cause: error,
            causeCode: error && error.code ? error.code : undefined,
            ...(rollbackErrors.length ? { rollbackErrors } : {}),
          });
        }
      }
      const result = { handshake, migration };
      startedResult = result;
      return result;
    })();
    startPromise = attempt;
    try {
      return await attempt;
    } finally {
      if (startPromise === attempt) startPromise = null;
    }
  }

  async function close() {
    if (sdkClosed) return;
    if (startPromise) {
      try { await startPromise; } catch { /* start failure already rolled back */ }
    }
    sdkClosed = true;
    const errors = [];
    const session = currentSession;
    if (session) {
      for (const wrapper of [...session.bridges]) {
        try { wrapper.stop(); } catch (error) {
          errors.push({ step: 'bridge', code: error && error.code ? error.code : undefined, message: error && error.message ? error.message : String(error) });
        }
      }
      session.bridges.clear();
      try {
        await session.protocol.close();
      } catch (error) {
        errors.push({ step: 'protocol', code: error && error.code ? error.code : undefined, message: error && error.message ? error.message : String(error) });
      }
      try {
        await session.runtime.close();
      } catch (error) {
        errors.push({ step: 'runtime', code: error && error.code ? error.code : undefined, message: error && error.message ? error.message : String(error) });
      }
    }
    startedResult = null;
    if (errors.length > 0) throw sdkError('host_sdk_close_failed', 'Host SDK close failed', { errors });
  }

  const host = {
    apiVersion: HOST_SDK_API_VERSION,
    host: hostInfo,
    get protocol() { return currentSession.protocol; },
    get runtime() { return currentSession.runtime; },
    get policy() { return currentSession.policy; },
    get tools() { return currentSession.tools; },
    get approvals() { return currentSession.approvals; },
    get toolDispatcher() { return currentSession.toolDispatcher; },
    state: {
      createStore,
      createEventBridge: createSdkEventBridge,
    },
    handshake() {
      return currentSession && currentSession.protocol ? currentSession.protocol.handshake() : null;
    },
    start,
    close,
  };
  return host;
}

module.exports = {
  HOST_SDK_API_VERSION,
  HOST_SDK_PROTOCOL_VERSIONS,
  HOST_SDK_KERNEL_CONTRACTS,
  HOST_SDK_COMPATIBILITY_MATRIX,
  createHostSdk,
};
