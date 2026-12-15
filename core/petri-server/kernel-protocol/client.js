'use strict';

/**
 * core/petri-server/kernel-protocol/client.js — Petri 旧路径薄 shim（HOST-SDK-H1）。
 *
 * 实现在 core/packages/host-protocol（0.1.0-preview.0）；本文件只保留 Petri 旧 API 形状：
 * `createKernelProtocolClient`（flat 选项 + `runTaskWithEvents` 别名）与
 * `createKernelProtocolClientFromEnv`（env 解析留在 Petri 适配层）。
 * 不回落进程内内核实现，不读取内核运行时。
 */

const fs = require('fs');
const hostProtocol = require('../../packages/host-protocol/index.js');

const PROTOCOL_VERSION = hostProtocol.HOST_PROTOCOL_VERSION;

function createKernelProtocolClient(options = {}) {
  const tls = options.tls === true || options.transport === 'https' || options.protocol === 'https:';
  const client = hostProtocol.createHostProtocolClient({
    endpoint: {
      host: options.host || '127.0.0.1',
      port: options.port,
      tls,
      servername: options.servername || undefined,
      ca: options.ca,
      rejectUnauthorized: options.rejectUnauthorized,
    },
    token: options.token,
    tokenProvider: options.tokenProvider,
    transport: options.transport && typeof options.transport === 'object' && typeof options.transport.requestJson === 'function'
      ? options.transport
      : undefined,
    requestTimeoutMs: options.requestTimeoutMs,
    reconnect: options.reconnect,
    idempotencyStore: options.idempotencyStore,
    toolTimeoutMs: options.toolTimeoutMs,
    requiredFeatures: options.requiredFeatures,
    requiredKernelContractVersion: options.requiredKernelContractVersion,
    protocolVersion: options.protocolVersion === undefined ? undefined : options.protocolVersion,
    logger: options.logger,
  });

  return {
    protocolVersion: client.protocolVersion,
    describe: () => client.describe(),
    capabilities: () => client.capabilities(),
    request: (kind, payload) => client.request(kind, payload),
    runTask: (task, context = {}) => client.runTask(task, context),
    runTaskWithEvents: (task, streamOptions = {}) => client.runTaskStream(task, streamOptions),
    exportState: (data) => (data === undefined ? client.exportState() : client.request('export_state', { data })),
    importState: (envelope) => client.importState(envelope),
    close: () => client.close(),
  };
}

function createKernelProtocolClientFromEnv(env = process.env) {
  const host = String(env.KERNEL_PROTOCOL_HOST || '127.0.0.1');
  const port = Number.parseInt(String(env.KERNEL_PROTOCOL_PORT || ''), 10);
  const token = String(env.KERNEL_PROTOCOL_TOKEN || '');
  if (!Number.isInteger(port) || port <= 0) {
    const error = new Error('KERNEL_PROTOCOL_PORT is required (no in-process kernel fallback)');
    error.name = 'HostSdkError';
    error.code = 'kernel_protocol_not_configured';
    error.details = {};
    throw error;
  }
  const tls = env.KERNEL_PROTOCOL_TLS === '1' || env.KERNEL_PROTOCOL_TLS === 'true';
  const servername = String(env.KERNEL_PROTOCOL_TLS_SERVERNAME || '');
  const caFile = String(env.KERNEL_PROTOCOL_CA_FILE || '');
  const ca = caFile ? fs.readFileSync(caFile, 'utf8') : undefined;
  return createKernelProtocolClient({
    host,
    port,
    token,
    tls,
    servername: servername || undefined,
    ca,
    rejectUnauthorized: true,
  });
}

module.exports = {
  PROTOCOL_VERSION,
  createKernelProtocolClient,
  createKernelProtocolClientFromEnv,
};
