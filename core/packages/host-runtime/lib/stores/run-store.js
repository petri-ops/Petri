'use strict';

const { HOST_RUN_STATUSES } = require('../constants.js');
const {
  runtimeError, isPlainObject, requireNonEmptyString, timestampOrNow, timestampOrNull,
  nowIso, parseJson, serializeJson,
} = require('../common.js');

function validateError(error) {
  if (error === null) return null;
  if (!isPlainObject(error) || typeof error.code !== 'string' || typeof error.message !== 'string') {
    throw runtimeError('invalid_store_input', 'error must be { code, message } or null', { field: 'error' });
  }
  return { code: error.code, message: error.message };
}

function validateMetadata(metadata) {
  if (metadata === undefined) return undefined;
  if (metadata === null) return null;
  if (!isPlainObject(metadata)) throw runtimeError('invalid_store_input', 'metadata must be a plain object', { field: 'metadata' });
  return metadata;
}

function rowToRun(row) {
  if (!row) return null;
  const metadata = parseJson(row.metadata_json, null);
  const error = parseJson(row.error_json, null);
  return {
    taskId: String(row.task_id),
    status: String(row.status),
    ...(typeof row.phase === 'string' ? { phase: row.phase } : {}),
    ...(typeof row.workspace_id === 'string' ? { workspaceId: row.workspace_id } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    finishedAt: row.finished_at === null || row.finished_at === undefined ? null : String(row.finished_at),
    error: error === null || error === undefined ? null : error,
    ...(metadata !== null && metadata !== undefined ? { metadata } : {}),
  };
}

function createRunStore({ requireDb, clock }) {
  return {
    async upsert(recordInput) {
      if (!isPlainObject(recordInput)) throw runtimeError('invalid_store_input', 'record must be an object');
      const taskId = requireNonEmptyString(recordInput.taskId, 'taskId');
      const db = requireDb();
      const existing = rowToRun(db.prepare('SELECT * FROM host_runs WHERE task_id = ?').get(taskId));
      const status = recordInput.status !== undefined ? recordInput.status : (existing ? existing.status : undefined);
      if (!HOST_RUN_STATUSES.includes(status)) {
        throw runtimeError('invalid_store_input', `status is invalid: ${String(status)}`, { field: 'status' });
      }
      const createdAt = recordInput.createdAt !== undefined
        ? timestampOrNow(recordInput.createdAt, 'createdAt', clock)
        : (existing ? existing.createdAt : nowIso(clock));
      const updatedAt = recordInput.updatedAt !== undefined
        ? timestampOrNow(recordInput.updatedAt, 'updatedAt', clock)
        : nowIso(clock);
      const phase = recordInput.phase !== undefined
        ? recordInput.phase
        : (existing && typeof existing.phase === 'string' ? existing.phase : undefined);
      if (phase !== undefined && typeof phase !== 'string') throw runtimeError('invalid_store_input', 'phase must be a string', { field: 'phase' });
      const workspaceId = recordInput.workspaceId !== undefined
        ? recordInput.workspaceId
        : (existing && typeof existing.workspaceId === 'string' ? existing.workspaceId : undefined);
      if (workspaceId !== undefined && typeof workspaceId !== 'string') {
        throw runtimeError('invalid_store_input', 'workspaceId must be a string', { field: 'workspaceId' });
      }
      const finishedAt = recordInput.finishedAt !== undefined
        ? timestampOrNull(recordInput.finishedAt, 'finishedAt')
        : (existing ? existing.finishedAt : null);
      const error = recordInput.error !== undefined ? validateError(recordInput.error) : (existing ? existing.error : null);
      const metadata = recordInput.metadata !== undefined
        ? validateMetadata(recordInput.metadata)
        : (existing ? existing.metadata : undefined);
      db.prepare(`INSERT INTO host_runs
        (task_id, status, phase, workspace_id, created_at, updated_at, finished_at, error_json, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(task_id) DO UPDATE SET
          status=excluded.status, phase=excluded.phase, workspace_id=excluded.workspace_id,
          created_at=excluded.created_at, updated_at=excluded.updated_at, finished_at=excluded.finished_at,
          error_json=excluded.error_json, metadata_json=excluded.metadata_json`).run(
        taskId,
        status,
        phase === undefined ? null : phase,
        workspaceId === undefined ? null : workspaceId,
        createdAt,
        updatedAt,
        finishedAt,
        error === null ? null : serializeJson(error),
        metadata === undefined || metadata === null ? null : serializeJson(metadata),
      );
      return rowToRun(db.prepare('SELECT * FROM host_runs WHERE task_id = ?').get(taskId));
    },

    async get(taskIdInput) {
      const taskId = requireNonEmptyString(taskIdInput, 'taskId');
      const db = requireDb();
      return rowToRun(db.prepare('SELECT * FROM host_runs WHERE task_id = ?').get(taskId));
    },

    async list(filter = {}) {
      if (!isPlainObject(filter)) throw runtimeError('invalid_store_input', 'filter must be an object');
      const db = requireDb();
      const clauses = [];
      const params = [];
      if (filter.status !== undefined) {
        if (!HOST_RUN_STATUSES.includes(filter.status)) {
          throw runtimeError('invalid_store_input', `status is invalid: ${String(filter.status)}`, { field: 'status' });
        }
        clauses.push('status = ?');
        params.push(filter.status);
      }
      let limitSql = '';
      if (filter.limit !== undefined) {
        if (!Number.isInteger(filter.limit) || filter.limit < 1) {
          throw runtimeError('invalid_store_input', 'limit must be a positive integer', { field: 'limit' });
        }
        limitSql = ' LIMIT ?';
        params.push(filter.limit);
      }
      const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
      const rows = db.prepare(`SELECT * FROM host_runs${where} ORDER BY updated_at DESC, task_id ASC${limitSql}`).all(...params);
      return rows.map(rowToRun);
    },
  };
}

module.exports = { createRunStore, rowToRun };
