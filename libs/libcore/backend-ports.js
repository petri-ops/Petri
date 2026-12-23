'use strict';

/**
 * libs/libcore/backend-ports.js — 后端端口单源解析（P2-2 从 src/main/env-coordinator 下沉）。
 *
 * 消除 server/* → src/main/env-coordinator 的反向依赖：纯 Node 读 process.env，
 * 零 Electron / src 依赖；env-coordinator 与 server/* 共同消费本文件。
 */

function getBackendPort(role, fallback) {
  if (role === 'r') {
    if (process.env.R_SERVER_PORT) return parseInt(process.env.R_SERVER_PORT, 10);
    return fallback != null ? fallback : 3001;
  }
  throw new Error(`getBackendPort: unknown role ${JSON.stringify(role)}`);
}

function getBackendPorts() {
  return {
    r: getBackendPort('r'),
  };
}

module.exports = { getBackendPort, getBackendPorts };
