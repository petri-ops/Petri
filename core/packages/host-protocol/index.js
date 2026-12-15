'use strict';

/**
 * @petri/host-protocol — Host SDK protocol v1 网络客户端（0.1.0-preview.0）。
 * 不依赖 @petri/kernel 运行时；线协议核心复用 ../kernel-sdk-ts/protocol.js。
 */

const core = require('../kernel-sdk-ts/protocol.js');
const { createHostProtocolClient } = require('./lib/client.js');
const { createNodeHttpTransport } = require('./lib/node-transport.js');

const HOST_PROTOCOL_API_VERSION = 1;

module.exports = {
  HOST_PROTOCOL_API_VERSION,
  HOST_PROTOCOL_VERSION: core.PROTOCOL_VERSION,
  HOST_PROTOCOL_KINDS: core.PROTOCOL_KINDS,
  TERMINAL_EVENT_TYPES: core.TERMINAL_EVENT_TYPES,
  HOST_PROTOCOL_ERROR_CODES: core.HOST_PROTOCOL_ERROR_CODES,
  createHostProtocolClient,
  createNodeHttpTransport,
};
