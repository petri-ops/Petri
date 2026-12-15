'use strict';

const { HOST_RUNTIME_SCHEMA_VERSION } = require('./constants.js');
const { runtimeError, isPlainObject, sha256Hex } = require('./common.js');

const CREATE_MIGRATIONS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS host_schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TEXT NOT NULL
)`;

const CORE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS host_runs (
  task_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  phase TEXT,
  workspace_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT,
  error_json TEXT,
  metadata_json TEXT
);
CREATE TABLE IF NOT EXISTS host_tool_jobs (
  task_id TEXT NOT NULL,
  call_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  status TEXT NOT NULL,
  pid INTEGER,
  started_at TEXT,
  finished_at TEXT,
  error_json TEXT,
  metadata_json TEXT,
  PRIMARY KEY (task_id, call_id)
);
CREATE TABLE IF NOT EXISTS host_local_events (
  task_id TEXT NOT NULL,
  local_seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  data_json TEXT NOT NULL,
  ts TEXT NOT NULL,
  PRIMARY KEY (task_id, local_seq)
);
CREATE TABLE IF NOT EXISTS host_local_event_cursors (
  task_id TEXT PRIMARY KEY,
  pruned_through_seq INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS host_approvals (
  request_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  status TEXT NOT NULL,
  fingerprint TEXT,
  guard_key TEXT,
  scope TEXT,
  request_json TEXT NOT NULL,
  decision_json TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE TABLE IF NOT EXISTS host_idempotency (
  key TEXT PRIMARY KEY,
  task_id TEXT,
  call_id TEXT,
  tool TEXT,
  state TEXT NOT NULL,
  result_json TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS host_artifacts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT,
  size_bytes INTEGER,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS host_audit_log (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  task_id TEXT,
  actor TEXT,
  payload_json TEXT NOT NULL,
  prev_hash TEXT,
  hash TEXT NOT NULL
)`;

const DEFAULT_MIGRATIONS = Object.freeze([
  Object.freeze({
    version: HOST_RUNTIME_SCHEMA_VERSION,
    name: 'host_runtime_core',
    sql: CORE_SCHEMA_SQL,
  }),
]);

function normalizeMigrations(migrationsInput) {
  if (!Array.isArray(migrationsInput)) {
    throw runtimeError('invalid_migration', 'migrations must be an array');
  }
  const seen = new Set();
  const normalized = [];
  let index = -1;
  for (const entry of migrationsInput) {
    index += 1;
    const prefix = `migrations[${index}]`;
    if (!isPlainObject(entry)) throw runtimeError('invalid_migration', `${prefix} must be an object`);
    if (!Number.isInteger(entry.version) || entry.version < 1) {
      throw runtimeError('invalid_migration', `${prefix}.version must be a positive integer`, { index });
    }
    if (seen.has(entry.version)) {
      throw runtimeError('invalid_migration', `Duplicate migration version: ${entry.version}`, { version: entry.version });
    }
    seen.add(entry.version);
    if (typeof entry.name !== 'string' || !entry.name.trim()) {
      throw runtimeError('invalid_migration', `${prefix}.name must be a non-empty string`, { version: entry.version });
    }
    const hasSql = entry.sql !== undefined && entry.sql !== null;
    const hasUp = entry.up !== undefined && entry.up !== null;
    if (!hasSql && !hasUp) throw runtimeError('invalid_migration', `${prefix} must define sql or up`, { version: entry.version });
    if (hasSql && typeof entry.sql !== 'string') throw runtimeError('invalid_migration', `${prefix}.sql must be a string`, { version: entry.version });
    if (hasUp && typeof entry.up !== 'function') throw runtimeError('invalid_migration', `${prefix}.up must be a function`, { version: entry.version });
    if (hasUp && !hasSql && (typeof entry.checksum !== 'string' || !entry.checksum.trim())) {
      throw runtimeError('invalid_migration', `${prefix}.checksum is required for up() migrations`, { version: entry.version });
    }
    if (entry.checksum !== undefined && (typeof entry.checksum !== 'string' || !entry.checksum.trim())) {
      throw runtimeError('invalid_migration', `${prefix}.checksum must be a non-empty string`, { version: entry.version });
    }
    const checksum = typeof entry.checksum === 'string' && entry.checksum.trim()
      ? entry.checksum
      : sha256Hex(entry.sql);
    normalized.push({
      version: entry.version,
      name: entry.name,
      ...(hasSql ? { sql: entry.sql } : {}),
      ...(hasUp ? { up: entry.up } : {}),
      checksum,
    });
  }
  normalized.sort((a, b) => a.version - b.version);
  for (let i = 0; i < normalized.length; i += 1) {
    const expected = i + 1;
    if (normalized.at(i).version !== expected) {
      throw runtimeError('invalid_migration', `Migration versions must be continuous from 1 (missing v${expected})`, { expected });
    }
  }
  return normalized;
}

module.exports = {
  CREATE_MIGRATIONS_TABLE_SQL,
  CORE_SCHEMA_SQL,
  DEFAULT_MIGRATIONS,
  normalizeMigrations,
};
