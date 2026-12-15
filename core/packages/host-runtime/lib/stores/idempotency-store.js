'use strict';

const { IDEMPOTENCY_STATES } = require('../constants.js');
const {
  runtimeError, isPlainObject, requireNonEmptyString, nowIso, parseJson, serializeJson, runTransaction,
} = require('../common.js');

function parseStoredResult(raw) {
  if (raw === null || raw === undefined) return undefined;
  return parseJson(raw, undefined);
}

function createIdempotencyStore({ requireDb, clock }) {
  return {
    async claim(keyInput, metaInput) {
      const key = requireNonEmptyString(keyInput, 'key');
      if (!isPlainObject(metaInput)) throw runtimeError('invalid_store_input', 'claim meta must be an object');
      const taskId = requireNonEmptyString(metaInput.taskId, 'meta.taskId');
      const callId = requireNonEmptyString(metaInput.callId, 'meta.callId');
      const tool = requireNonEmptyString(metaInput.tool, 'meta.tool');
      const db = requireDb();
      return runTransaction(db, () => {
        const row = db.prepare('SELECT * FROM host_idempotency WHERE key = ?').get(key);
        if (!row) {
          db.prepare(`INSERT INTO host_idempotency (key, task_id, call_id, tool, state, result_json, updated_at)
            VALUES (?, ?, ?, ?, 'started', NULL, ?)`).run(key, taskId, callId, tool, nowIso(clock));
          return { claimed: true };
        }
        if (row.state === 'started' || row.result_json === null || row.result_json === undefined) return { claimed: false };
        const value = parseJson(row.result_json, undefined);
        if (value === undefined) return { claimed: false };
        return { claimed: false, value };
      });
    },

    async complete(keyInput, value) {
      const key = requireNonEmptyString(keyInput, 'key');
      const db = requireDb();
      const resultJson = serializeJson(value === undefined ? null : value);
      db.prepare(`INSERT INTO host_idempotency (key, state, result_json, updated_at)
        VALUES (?, 'completed', ?, ?)
        ON CONFLICT(key) DO UPDATE SET state='completed', result_json=excluded.result_json, updated_at=excluded.updated_at`)
        .run(key, resultJson, nowIso(clock));
    },

    async fail(keyInput, error) {
      const key = requireNonEmptyString(keyInput, 'key');
      const db = requireDb();
      let resultJson;
      try {
        resultJson = serializeJson(error === undefined ? null : error);
      } catch {
        resultJson = serializeJson({ error: String(error) });
      }
      db.prepare(`INSERT INTO host_idempotency (key, state, result_json, updated_at)
        VALUES (?, 'failed', ?, ?)
        ON CONFLICT(key) DO UPDATE SET state='failed', result_json=excluded.result_json, updated_at=excluded.updated_at`)
        .run(key, resultJson, nowIso(clock));
    },

    async get(keyInput) {
      const key = requireNonEmptyString(keyInput, 'key');
      const db = requireDb();
      const row = db.prepare('SELECT result_json FROM host_idempotency WHERE key = ?').get(key);
      if (!row) return null;
      const value = parseJson(row.result_json === null || row.result_json === undefined ? null : row.result_json, undefined);
      return value === undefined ? null : value;
    },

    async set(keyInput, value, metaInput = {}) {
      const key = requireNonEmptyString(keyInput, 'key');
      if (!isPlainObject(metaInput)) throw runtimeError('invalid_store_input', 'set meta must be an object');
      const state = metaInput.state === undefined ? 'completed' : metaInput.state;
      if (!IDEMPOTENCY_STATES.includes(state)) {
        throw runtimeError('invalid_store_input', `state is invalid: ${String(state)}`, { field: 'state' });
      }
      const taskId = metaInput.taskId === undefined || metaInput.taskId === null ? null : String(metaInput.taskId);
      const callId = metaInput.callId === undefined || metaInput.callId === null ? null : String(metaInput.callId);
      const tool = metaInput.tool === undefined || metaInput.tool === null ? null : String(metaInput.tool);
      const db = requireDb();
      const resultJson = serializeJson(value === undefined ? null : value);
      db.prepare(`INSERT INTO host_idempotency (key, task_id, call_id, tool, state, result_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          task_id=COALESCE(excluded.task_id, host_idempotency.task_id),
          call_id=COALESCE(excluded.call_id, host_idempotency.call_id),
          tool=COALESCE(excluded.tool, host_idempotency.tool),
          state=excluded.state, result_json=excluded.result_json, updated_at=excluded.updated_at`)
        .run(key, taskId, callId, tool, state, resultJson, nowIso(clock));
    },

    async delete(keyInput) {
      const key = requireNonEmptyString(keyInput, 'key');
      const db = requireDb();
      db.prepare('DELETE FROM host_idempotency WHERE key = ?').run(key);
    },
  };
}

module.exports = { createIdempotencyStore, parseStoredResult };
