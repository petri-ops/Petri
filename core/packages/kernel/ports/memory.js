'use strict';

const { portError } = require('./errors');

const MEMORY_PORT_NAME = 'Memory';
const MEMORY_PORT_VERSION = 1;

function assertMemory(memory) {
  if (!memory || typeof memory !== 'object') {
    throw portError('invalid_port', 'Memory must be an object', { port: MEMORY_PORT_NAME });
  }
  if (
    typeof memory.search !== 'function'
    || typeof memory.writeFact !== 'function'
    || typeof memory.forget !== 'function'
  ) {
    throw portError('invalid_port', 'Memory requires search/writeFact/forget functions', { port: MEMORY_PORT_NAME });
  }
  return true;
}

module.exports = { MEMORY_PORT_NAME, MEMORY_PORT_VERSION, assertMemory };
