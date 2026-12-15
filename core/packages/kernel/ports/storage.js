'use strict';

const { portError } = require('./errors');

const STORAGE_PORT_NAME = 'Storage';
const STORAGE_PORT_VERSION = 1;

function assertStorage(storage) {
  if (!storage || typeof storage !== 'object') {
    throw portError('invalid_port', 'Storage must be an object', { port: STORAGE_PORT_NAME });
  }
  if (
    typeof storage.get !== 'function'
    || typeof storage.set !== 'function'
    || typeof storage.delete !== 'function'
    || typeof storage.list !== 'function'
  ) {
    throw portError('invalid_port', 'Storage requires get/set/delete/list functions', { port: STORAGE_PORT_NAME });
  }
  return true;
}

module.exports = { STORAGE_PORT_NAME, STORAGE_PORT_VERSION, assertStorage };
