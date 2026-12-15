'use strict';

const {
  runtimeError, isPlainObject, requireNonEmptyString, timestampOrNow,
  parseJson, serializeJson, canonicalJson, sha256Hex, generateId, redactedPayload, runTransaction,
} = require('../common.js');

function rowToAudit(row) {
  return {
    id: String(row.id),
    seq: Number(row.seq),
    at: String(row.at),
    kind: String(row.kind),
    taskId: row.task_id === null || row.task_id === undefined ? null : String(row.task_id),
    actor: row.actor === null || row.actor === undefined ? null : String(row.actor),
    payload: parseJson(row.payload_json, {}),
    prevHash: row.prev_hash === null || row.prev_hash === undefined ? null : String(row.prev_hash),
    hash: String(row.hash),
  };
}

function computeAuditHash(prevHash, fields) {
  const canonical = canonicalJson({
    seq: fields.seq,
    at: fields.at,
    kind: fields.kind,
    taskId: fields.taskId,
    actor: fields.actor,
    payload: fields.payload,
  });
  return sha256Hex(`${prevHash || ''}${canonical}`);
}

function createAuditStore({ requireDb, clock, idGenerator, redact }) {
  async function append(entryInput) {
    if (!isPlainObject(entryInput)) throw runtimeError('invalid_store_input', 'audit entry must be an object');
    const kindValue = entryInput.kind !== undefined ? entryInput.kind : entryInput.type;
    const kind = requireNonEmptyString(kindValue, 'kind');
    const atValue = entryInput.at !== undefined ? entryInput.at : entryInput.ts;
    const at = timestampOrNow(atValue, 'at', clock);
    const taskId = entryInput.taskId === undefined || entryInput.taskId === null ? null : String(entryInput.taskId);
    const actor = entryInput.actor === undefined || entryInput.actor === null ? null : String(entryInput.actor);
    const reservedKeys = new Set(['kind', 'type', 'taskId', 'actor', 'at', 'ts', 'payload']);
    const payloadInput = entryInput.payload !== undefined
      ? entryInput.payload
      : Object.fromEntries(Object.entries(entryInput).filter(([key]) => !reservedKeys.has(key)));
    const payload = redactedPayload(payloadInput, redact);
    const db = requireDb();
    let record;
    try {
      record = runTransaction(db, () => {
        const lastRow = db.prepare('SELECT seq, hash FROM host_audit_log ORDER BY seq DESC LIMIT 1').get();
        const lastSeq = lastRow && lastRow.seq !== null && lastRow.seq !== undefined ? Number(lastRow.seq) : 0;
        const prevHash = lastRow && lastRow.hash ? String(lastRow.hash) : null;
        const seq = lastSeq + 1;
        const id = generateId(idGenerator, 'aud');
        const hash = computeAuditHash(prevHash, { seq, at, kind, taskId, actor, payload });
        db.prepare(`INSERT INTO host_audit_log
          (id, seq, at, kind, task_id, actor, payload_json, prev_hash, hash)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          id, seq, at, kind, taskId, actor, serializeJson(payload), prevHash, hash,
        );
        return { id, seq, at, kind, taskId, actor, payload, prevHash, hash };
      });
    } catch (error) {
      if (error && error.code === 'invalid_store_input') throw error;
      throw runtimeError('audit_write_failed', error && error.message ? error.message : 'Audit write failed');
    }
    return record;
  }

  async function query(filter = {}) {
    if (!isPlainObject(filter)) throw runtimeError('invalid_store_input', 'filter must be an object');
    const db = requireDb();
    const clauses = [];
    const params = [];
    if (filter.kind !== undefined) {
      if (typeof filter.kind !== 'string' || !filter.kind) throw runtimeError('invalid_store_input', 'kind must be a non-empty string', { field: 'kind' });
      clauses.push('kind = ?');
      params.push(filter.kind);
    }
    if (filter.taskId !== undefined) {
      if (typeof filter.taskId !== 'string' || !filter.taskId) throw runtimeError('invalid_store_input', 'taskId must be a non-empty string', { field: 'taskId' });
      clauses.push('task_id = ?');
      params.push(filter.taskId);
    }
    if (filter.since !== undefined) {
      if (typeof filter.since !== 'string' || !filter.since) throw runtimeError('invalid_store_input', 'since must be a timestamp string', { field: 'since' });
      clauses.push('at >= ?');
      params.push(filter.since);
    }
    let limitSql = '';
    if (filter.limit !== undefined) {
      if (!Number.isInteger(filter.limit) || filter.limit < 1) throw runtimeError('invalid_store_input', 'limit must be a positive integer', { field: 'limit' });
      limitSql = ' LIMIT ?';
      params.push(filter.limit);
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM host_audit_log${where} ORDER BY seq ASC${limitSql}`).all(...params);
    return rows.map(rowToAudit);
  }

  async function exportAudit(options = {}) {
    if (!isPlainObject(options)) throw runtimeError('invalid_store_input', 'options must be an object');
    const format = options.format === undefined ? 'jsonl' : options.format;
    if (format !== 'jsonl' && format !== 'json') {
      throw runtimeError('invalid_store_input', `format is invalid: ${String(format)}`, { field: 'format' });
    }
    const records = await query({});
    if (format === 'json') return `${JSON.stringify({ schemaVersion: 1, records }, null, 2)}\n`;
    const lines = [JSON.stringify({ schemaVersion: 1 })];
    for (const record of records) lines.push(JSON.stringify(record));
    return `${lines.join('\n')}\n`;
  }

  async function verifyChain() {
    const db = requireDb();
    const rows = db.prepare('SELECT * FROM host_audit_log ORDER BY seq ASC').all();
    let expectedPrev = null;
    let expectedSeq = 1;
    let checked = 0;
    for (const row of rows) {
      const record = rowToAudit(row);
      checked += 1;
      if (record.seq !== expectedSeq) return { ok: false, brokenAtSeq: record.seq, checked };
      const expectedHash = computeAuditHash(expectedPrev, record);
      if (record.prevHash !== expectedPrev || record.hash !== expectedHash) {
        return { ok: false, brokenAtSeq: record.seq, checked };
      }
      expectedPrev = record.hash;
      expectedSeq += 1;
    }
    return { ok: true, brokenAtSeq: null, checked };
  }

  return { append, query, export: exportAudit, verifyChain };
}

module.exports = { createAuditStore, computeAuditHash, rowToAudit };
