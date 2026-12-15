'use strict';

const { HOST_TOOL_JOB_STATUSES } = require('../constants.js');
const {
  runtimeError, isPlainObject, requireNonEmptyString, timestampOrNull,
  parseJson, serializeJson,
} = require('../common.js');

function validateJobError(error) {
  if (error === null) return null;
  if (!isPlainObject(error) || typeof error.code !== 'string' || typeof error.message !== 'string') {
    throw runtimeError('invalid_store_input', 'error must be { code, message } or null', { field: 'error' });
  }
  return { code: error.code, message: error.message };
}

function validateJobMetadata(metadata) {
  if (metadata === undefined) return undefined;
  if (metadata === null) return null;
  if (!isPlainObject(metadata)) throw runtimeError('invalid_store_input', 'metadata must be a plain object', { field: 'metadata' });
  return metadata;
}

function rowToJob(row) {
  if (!row) return null;
  const error = parseJson(row.error_json, null);
  const metadata = parseJson(row.metadata_json, null);
  return {
    taskId: String(row.task_id),
    callId: String(row.call_id),
    tool: String(row.tool),
    status: String(row.status),
    pid: row.pid === null || row.pid === undefined ? null : Number(row.pid),
    ...(typeof row.started_at === 'string' ? { startedAt: row.started_at } : {}),
    finishedAt: row.finished_at === null || row.finished_at === undefined ? null : String(row.finished_at),
    error: error === null || error === undefined ? null : error,
    ...(metadata !== null && metadata !== undefined ? { metadata } : {}),
  };
}

function createToolJobStore({ requireDb }) {
  return {
    async upsert(recordInput) {
      if (!isPlainObject(recordInput)) throw runtimeError('invalid_store_input', 'record must be an object');
      const taskId = requireNonEmptyString(recordInput.taskId, 'taskId');
      const callId = requireNonEmptyString(recordInput.callId, 'callId');
      const db = requireDb();
      const existing = rowToJob(db.prepare('SELECT * FROM host_tool_jobs WHERE task_id = ? AND call_id = ?').get(taskId, callId));
      const tool = recordInput.tool !== undefined ? recordInput.tool : (existing ? existing.tool : undefined);
      if (typeof tool !== 'string' || !tool.trim()) throw runtimeError('invalid_store_input', 'tool must be a non-empty string', { field: 'tool' });
      const status = recordInput.status !== undefined ? recordInput.status : (existing ? existing.status : undefined);
      if (!HOST_TOOL_JOB_STATUSES.includes(status)) {
        throw runtimeError('invalid_store_input', `status is invalid: ${String(status)}`, { field: 'status' });
      }
      const pid = recordInput.pid !== undefined ? recordInput.pid : (existing ? existing.pid : null);
      if (pid !== null && !Number.isInteger(pid)) throw runtimeError('invalid_store_input', 'pid must be an integer or null', { field: 'pid' });
      const startedAt = recordInput.startedAt !== undefined
        ? timestampOrNull(recordInput.startedAt, 'startedAt')
        : (existing && typeof existing.startedAt === 'string' ? existing.startedAt : null);
      const finishedAt = recordInput.finishedAt !== undefined
        ? timestampOrNull(recordInput.finishedAt, 'finishedAt')
        : (existing ? existing.finishedAt : null);
      const error = recordInput.error !== undefined ? validateJobError(recordInput.error) : (existing ? existing.error : null);
      const metadata = recordInput.metadata !== undefined
        ? validateJobMetadata(recordInput.metadata)
        : (existing ? existing.metadata : undefined);
      db.prepare(`INSERT INTO host_tool_jobs
        (task_id, call_id, tool, status, pid, started_at, finished_at, error_json, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(task_id, call_id) DO UPDATE SET
          tool=excluded.tool, status=excluded.status, pid=excluded.pid, started_at=excluded.started_at,
          finished_at=excluded.finished_at, error_json=excluded.error_json, metadata_json=excluded.metadata_json`).run(
        taskId,
        callId,
        tool,
        status,
        pid === null ? null : pid,
        startedAt,
        finishedAt,
        error === null ? null : serializeJson(error),
        metadata === undefined || metadata === null ? null : serializeJson(metadata),
      );
      return rowToJob(db.prepare('SELECT * FROM host_tool_jobs WHERE task_id = ? AND call_id = ?').get(taskId, callId));
    },

    async get(taskIdInput, callIdInput) {
      const taskId = requireNonEmptyString(taskIdInput, 'taskId');
      const callId = requireNonEmptyString(callIdInput, 'callId');
      const db = requireDb();
      return rowToJob(db.prepare('SELECT * FROM host_tool_jobs WHERE task_id = ? AND call_id = ?').get(taskId, callId));
    },

    async listByTask(taskIdInput) {
      const taskId = requireNonEmptyString(taskIdInput, 'taskId');
      const db = requireDb();
      const rows = db.prepare('SELECT * FROM host_tool_jobs WHERE task_id = ? ORDER BY started_at ASC, call_id ASC').all(taskId);
      return rows.map(rowToJob);
    },
  };
}

module.exports = { createToolJobStore, rowToJob };
