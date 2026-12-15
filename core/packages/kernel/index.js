'use strict';

const { KERNEL_VERSION, KERNEL_CONTRACT_VERSION } = require('./kernel-version');
const ports = require('./ports');
const loop = require('./loop');
const harness = require('./harness');
const state = require('./state');
const runtime = require('./runtime');
const orchestration = require('./orchestration');
const sdk = require('./sdk');
const lib = require('./lib');
const model = require('./model');
const policy = require('./policy');
const agent = require('./agent');
const memory = require('./memory');
const task = require('./task');
const redaction = require('./lib/redaction');

function describeKernel() {
  return {
    name: '@petri/kernel',
    version: KERNEL_VERSION,
    contractVersion: KERNEL_CONTRACT_VERSION,
    layers: ['kernel', 'orchestration'],
    ports: ports.PORT_NAMES.slice(),
    hostDependencyFree: true,
  };
}

module.exports = {
  KERNEL_VERSION,
  KERNEL_CONTRACT_VERSION,
  describeKernel,
  ports,
  loop,
  harness,
  state,
  runtime,
  orchestration,
  sdk,
  lib,
  model,
  policy,
  agent,
  memory,
  task,
  redaction,
};
