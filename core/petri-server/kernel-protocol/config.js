'use strict';

/**
 * env 配置解析（protocol 云端端点 / 本地回退）。
 * 只返回可公开的元数据时使用 publicKernelProtocolConfig；token 仅在调用方闭包内使用。
 */

function configIssue(code, message, field) {
  return { code, message, ...(field ? { field } : {}) };
}

function parseIntegerEnv(raw, fallback, min, max) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function isIpLiteral(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

function resolveKernelProtocolConfig(env = process.env) {
  const errors = [];
  const backendRaw = String(env.PETRI_KERNEL_EXECUTION_BACKEND || 'auto').trim().toLowerCase();
  const backend = backendRaw || 'auto';
  if (!['auto', 'protocol', 'local'].includes(backend)) {
    errors.push(configIssue('invalid_backend_mode', 'PETRI_KERNEL_EXECUTION_BACKEND must be auto|protocol|local', 'PETRI_KERNEL_EXECUTION_BACKEND'));
  }
  const host = String(env.KERNEL_PROTOCOL_HOST || '127.0.0.1').trim() || '127.0.0.1';
  const portRaw = String(env.KERNEL_PROTOCOL_PORT || '').trim();
  const port = Number.parseInt(portRaw, 10);
  const token = String(env.KERNEL_PROTOCOL_TOKEN || '');
  const tls = env.KERNEL_PROTOCOL_TLS === '1' || env.KERNEL_PROTOCOL_TLS === 'true';
  const servernameRaw = String(env.KERNEL_PROTOCOL_TLS_SERVERNAME || '').trim();
  const servername = servernameRaw || (tls && !isIpLiteral(host) ? host : '');
  const caFile = String(env.KERNEL_PROTOCOL_CA_FILE || '').trim();
  const requestTimeoutMs = parseIntegerEnv(env.KERNEL_PROTOCOL_REQUEST_TIMEOUT_MS, 60000, 1000, 600000);
  const reconnectMaxAttempts = parseIntegerEnv(env.KERNEL_PROTOCOL_RECONNECT_MAX_ATTEMPTS, 3, 0, 20);
  const reconnectDelayMs = parseIntegerEnv(env.KERNEL_PROTOCOL_RECONNECT_DELAY_MS, 50, 10, 10000);
  const configured = Boolean(
    portRaw
    || env.KERNEL_PROTOCOL_HOST
    || env.KERNEL_PROTOCOL_TOKEN
    || env.KERNEL_PROTOCOL_TLS
    || servernameRaw
    || caFile
  );
  const mode = backend === 'local'
    ? 'local'
    : backend === 'protocol'
      ? 'protocol'
      : (configured ? 'protocol' : 'local');

  if (mode === 'protocol') {
    if (!portRaw) errors.push(configIssue('missing_port', 'KERNEL_PROTOCOL_PORT is required', 'KERNEL_PROTOCOL_PORT'));
    else if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push(configIssue('invalid_port', 'KERNEL_PROTOCOL_PORT must be 1-65535', 'KERNEL_PROTOCOL_PORT'));
    if (!token) errors.push(configIssue('missing_token', 'KERNEL_PROTOCOL_TOKEN is required', 'KERNEL_PROTOCOL_TOKEN'));
    if (tls && !servername) errors.push(configIssue('missing_tls_servername', 'KERNEL_PROTOCOL_TLS_SERVERNAME is required when TLS host is an IP literal', 'KERNEL_PROTOCOL_TLS_SERVERNAME'));
  }

  return {
    backend,
    mode,
    configured,
    errors,
    endpoint: {
      host,
      port: Number.isInteger(port) ? port : null,
      tls,
      servername,
      caFile,
      caConfigured: Boolean(caFile),
    },
    token,
    requestTimeoutMs,
    reconnect: { maxAttempts: reconnectMaxAttempts, delayMs: reconnectDelayMs },
  };
}

function publicKernelProtocolConfig(config) {
  return {
    requestedBackend: config.backend,
    backend: config.mode,
    configured: config.configured,
    endpoint: {
      host: config.endpoint.host,
      port: config.endpoint.port,
      tls: config.endpoint.tls,
      servername: config.endpoint.servername || null,
      caConfigured: config.endpoint.caConfigured,
    },
    authConfigured: Boolean(config.token),
    errors: config.errors.map((issue) => ({ code: issue.code, field: issue.field || null })),
  };
}

module.exports = {
  resolveKernelProtocolConfig,
  publicKernelProtocolConfig,
};
