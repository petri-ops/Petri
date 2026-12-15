'use strict';

const { portError } = require('./errors');

const ORCHESTRATOR_PORT_NAME = 'Orchestrator';
const ORCHESTRATOR_PORT_VERSION = 1;

function normalizeOrchestratorConfig(raw) {
  if (raw === undefined || raw === null || raw === true) return { enabled: true, driver: 'builtin' };
  if (raw === false) return { enabled: false, driver: 'builtin' };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw portError('invalid_orchestrator_config', 'Orchestrator config must be boolean or object');
  }
  const enabled = raw.enabled === undefined ? true : raw.enabled;
  const driver = raw.driver === undefined ? 'builtin' : raw.driver;
  if (typeof enabled !== 'boolean') {
    throw portError('invalid_orchestrator_config', 'Orchestrator.enabled must be boolean');
  }
  if (typeof driver !== 'string' || !driver.trim()) {
    throw portError('invalid_orchestrator_config', 'Orchestrator.driver must be a non-empty string');
  }
  return { enabled, driver };
}

function assertOrchestrator(impl) {
  if (!impl || typeof impl !== 'object' || typeof impl.runTask !== 'function') {
    throw portError('invalid_port', 'Orchestrator.runTask must be a function', { port: ORCHESTRATOR_PORT_NAME });
  }
  return true;
}

module.exports = {
  ORCHESTRATOR_PORT_NAME,
  ORCHESTRATOR_PORT_VERSION,
  normalizeOrchestratorConfig,
  assertOrchestrator,
};
