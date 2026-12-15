'use strict';

const { DEFAULT_EVENT_RETENTION_DAYS, TERMINAL_RUN_STATUSES } = require('../constants.js');
const {
  runtimeError, isPlainObject, requireNonEmptyString, toDate, nowIso,
  parseJson, serializeJson, runTransaction,
} = require('../common.js');

function rowToEvent(row) {
  if (!row) return null;
  return {
    taskId: String(row.task_id),
    localSeq: Number(row.local_seq),
    type: String(row.type),
    data: parseJson(row.data_json, {}),
    ts: String(row.ts),
  };
}

function createLocalEventStore({ requireDb, clock, eventRetentionDays }) {
  async function append(input) {
    if (!isPlainObject(input)) throw runtimeError('invalid_store_input', 'append input must be an object');
    if (typeof input.taskId !== 'string' || !input.taskId.trim()) {
      throw runtimeError('task_required', 'taskId is required for local events', { field: 'taskId' });
    }
    const taskId = input.taskId;
    if (typeof input.type !== 'string' || !input.type.trim()) {
      throw runtimeError('invalid_store_input', 'type must be a non-empty string', { field: 'type' });
    }
    const dataInput = input.data === undefined || input.data === null ? {} : input.data;
    if (!isPlainObject(dataInput)) throw runtimeError('invalid_store_input', 'data must be a plain object', { field: 'data' });
    const dataJson = serializeJson(dataInput);
    const ts = input.ts === undefined || input.ts === null ? nowIso(clock) : String(input.ts);
    if (!ts) throw runtimeError('invalid_store_input', 'ts must be a non-empty timestamp', { field: 'ts' });
    if (input.localSeq !== undefined && (!Number.isInteger(input.localSeq) || input.localSeq < 1)) {
      throw runtimeError('invalid_store_input', 'localSeq must be a positive integer', { field: 'localSeq' });
    }
    const db = requireDb();
    const event = runTransaction(db, () => {
      const maxRow = db.prepare('SELECT MAX(local_seq) AS max_seq FROM host_local_events WHERE task_id = ?').get(taskId);
      const cursorRow = db.prepare('SELECT pruned_through_seq FROM host_local_event_cursors WHERE task_id = ?').get(taskId);
      const maxEventSeq = maxRow && maxRow.max_seq !== null && maxRow.max_seq !== undefined ? Number(maxRow.max_seq) : 0;
      const prunedThrough = cursorRow ? Number(cursorRow.pruned_through_seq) : 0;
      const currentMax = Math.max(maxEventSeq, prunedThrough);
      const expectedSeq = currentMax + 1;
      if (input.localSeq !== undefined && input.localSeq !== expectedSeq) {
        throw runtimeError('event_sequence_conflict', `localSeq must be ${expectedSeq}`, { expected: expectedSeq, got: input.localSeq });
      }
      const localSeq = expectedSeq;
      db.prepare('INSERT INTO host_local_events (task_id, local_seq, type, data_json, ts) VALUES (?, ?, ?, ?, ?)')
        .run(taskId, localSeq, input.type, dataJson, ts);
      return { taskId, localSeq, type: input.type, data: dataInput, ts };
    });
    return event;
  }

  async function listAfter(taskIdInput, afterLocalSeq, options = {}) {
    const taskId = requireNonEmptyString(taskIdInput, 'taskId', 'task_required');
    if (!Number.isInteger(afterLocalSeq) || afterLocalSeq < 0) {
      throw runtimeError('invalid_store_input', 'afterLocalSeq must be a non-negative integer', { field: 'afterLocalSeq' });
    }
    if (!isPlainObject(options)) throw runtimeError('invalid_store_input', 'options must be an object');
    const db = requireDb();
    const cursorRow = db.prepare('SELECT pruned_through_seq FROM host_local_event_cursors WHERE task_id = ?').get(taskId);
    const prunedThroughSeq = cursorRow ? Number(cursorRow.pruned_through_seq) : 0;
    if (prunedThroughSeq >= afterLocalSeq + 1) {
      throw runtimeError('event_cursor_unavailable', 'Local event cursor falls within pruned history', {
        taskId, prunedThroughSeq, afterLocalSeq,
      });
    }
    const clauses = ['task_id = ?', 'local_seq > ?'];
    const params = [taskId, afterLocalSeq];
    let limitSql = '';
    if (options.limit !== undefined) {
      if (!Number.isInteger(options.limit) || options.limit < 1) {
        throw runtimeError('invalid_store_input', 'limit must be a positive integer', { field: 'limit' });
      }
      limitSql = ' LIMIT ?';
      params.push(options.limit);
    }
    const rows = db.prepare(`SELECT * FROM host_local_events WHERE ${clauses.join(' AND ')} ORDER BY local_seq ASC${limitSql}`).all(...params);
    return rows.map(rowToEvent);
  }

  async function latest(taskIdInput) {
    const taskId = requireNonEmptyString(taskIdInput, 'taskId', 'task_required');
    const db = requireDb();
    const row = db.prepare('SELECT * FROM host_local_events WHERE task_id = ? ORDER BY local_seq DESC LIMIT 1').get(taskId);
    return rowToEvent(row);
  }

  async function prune(options = {}) {
    if (!isPlainObject(options)) throw runtimeError('invalid_store_input', 'options must be an object');
    const db = requireDb();
    const nowRaw = options.now === undefined ? (typeof clock === 'function' ? clock() : new Date()) : options.now;
    const now = toDate(nowRaw);
    if (!now) throw runtimeError('invalid_store_input', 'now must be a valid Date', { field: 'now' });
    let cutoff;
    if (options.before !== undefined && options.before !== null) {
      if (typeof options.before !== 'string' || !options.before.trim()) {
        throw runtimeError('invalid_store_input', 'before must be an ISO timestamp string', { field: 'before' });
      }
      cutoff = options.before;
    } else {
      const daysInput = options.retentionDays !== undefined ? options.retentionDays : eventRetentionDays;
      const days = daysInput === undefined || daysInput === null ? DEFAULT_EVENT_RETENTION_DAYS : daysInput;
      if (typeof days !== 'number' || !Number.isFinite(days) || days < 0) {
        throw runtimeError('invalid_store_input', 'retentionDays must be a non-negative number', { field: 'retentionDays' });
      }
      cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
    }
    const terminalOnly = options.terminalOnly !== false;
    const removed = runTransaction(db, () => {
      let rows;
      if (terminalOnly) {
        const placeholders = TERMINAL_RUN_STATUSES.map(() => '?').join(', ');
        rows = db.prepare(`SELECT e.task_id, e.local_seq FROM host_local_events e
          JOIN host_runs r ON r.task_id = e.task_id
          WHERE r.status IN (${placeholders}) AND e.ts < ?`).all(...TERMINAL_RUN_STATUSES, cutoff);
      } else {
        rows = db.prepare('SELECT task_id, local_seq FROM host_local_events WHERE ts < ? ORDER BY task_id ASC, local_seq ASC').all(cutoff);
      }
      if (rows.length === 0) return 0;
      const deleteStmt = db.prepare('DELETE FROM host_local_events WHERE task_id = ? AND local_seq = ?');
      const maxByTask = new Map();
      for (const row of rows) {
        deleteStmt.run(String(row.task_id), Number(row.local_seq));
        const currentMax = maxByTask.get(String(row.task_id)) || 0;
        if (Number(row.local_seq) > currentMax) maxByTask.set(String(row.task_id), Number(row.local_seq));
      }
      const cursorStmt = db.prepare('SELECT pruned_through_seq FROM host_local_event_cursors WHERE task_id = ?');
      const setCursor = db.prepare(`INSERT INTO host_local_event_cursors (task_id, pruned_through_seq)
        VALUES (?, ?)
        ON CONFLICT(task_id) DO UPDATE SET pruned_through_seq = excluded.pruned_through_seq`);
      for (const [taskId, maxSeq] of maxByTask) {
        const existing = cursorStmt.get(taskId);
        const existingSeq = existing ? Number(existing.pruned_through_seq) : 0;
        setCursor.run(taskId, Math.max(existingSeq, maxSeq));
      }
      return rows.length;
    });
    return { removed };
  }

  return { append, listAfter, latest, prune };
}

module.exports = { createLocalEventStore, rowToEvent };
