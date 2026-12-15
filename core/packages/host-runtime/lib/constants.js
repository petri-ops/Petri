'use strict';

const HOST_RUNTIME_API_VERSION = 1;
const HOST_RUNTIME_SCHEMA_VERSION = 1;
const HOST_RUN_STATUSES = Object.freeze([
  'created', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'stalled',
]);
const TERMINAL_RUN_STATUSES = Object.freeze(['completed', 'failed', 'cancelled']);
const HOST_TOOL_JOB_STATUSES = Object.freeze([
  'created', 'running', 'completed', 'failed', 'cancelled', 'timed_out',
]);
const IDEMPOTENCY_STATES = Object.freeze(['started', 'completed', 'failed']);
const DEFAULT_DATABASE_FILE_NAME = 'host.db';
const DEFAULT_BUSY_TIMEOUT_MS = 10000;
const DEFAULT_EVENT_RETENTION_DAYS = 30;

module.exports = {
  HOST_RUNTIME_API_VERSION,
  HOST_RUNTIME_SCHEMA_VERSION,
  HOST_RUN_STATUSES,
  TERMINAL_RUN_STATUSES,
  HOST_TOOL_JOB_STATUSES,
  IDEMPOTENCY_STATES,
  DEFAULT_DATABASE_FILE_NAME,
  DEFAULT_BUSY_TIMEOUT_MS,
  DEFAULT_EVENT_RETENTION_DAYS,
};
