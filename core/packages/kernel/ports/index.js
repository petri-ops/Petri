'use strict';

const modelProvider = require('./model-provider');
const toolRegistry = require('./tool-registry');
const policy = require('./policy');
const storage = require('./storage');
const events = require('./events');
const memory = require('./memory');
const orchestrator = require('./orchestrator');

module.exports = {
  PORT_NAMES: Object.freeze([
    modelProvider.MODEL_PROVIDER_PORT_NAME,
    toolRegistry.TOOL_REGISTRY_PORT_NAME,
    policy.POLICY_PORT_NAME,
    storage.STORAGE_PORT_NAME,
    events.EVENT_SINK_PORT_NAME,
    memory.MEMORY_PORT_NAME,
    orchestrator.ORCHESTRATOR_PORT_NAME,
  ]),
  ...modelProvider,
  ...toolRegistry,
  ...policy,
  ...storage,
  ...events,
  ...memory,
  ...orchestrator,
};
