'use strict';

const {
  runtimeError, isPlainObject, requireNonEmptyString, nowIso, parseJson, serializeJson,
} = require('../common.js');

function rowToApproval(row) {
  if (!row) return null;
  const request = parseJson(row.request_json, null);
  if (!isPlainObject(request)) return null;
  return request;
}

function createApprovalStore({ requireDb, clock }) {
  return {
    async save(requestInput) {
      if (!isPlainObject(requestInput)) throw runtimeError('invalid_store_input', 'approval request must be an object');
      const requestId = requireNonEmptyString(requestInput.requestId, 'requestId');
      const taskId = requireNonEmptyString(requestInput.taskId, 'taskId');
      const status = typeof requestInput.status === 'string' && requestInput.status ? requestInput.status : 'pending';
      const db = requireDb();
      const request = { ...requestInput, requestId, taskId, status };
      const createdAt = typeof request.createdAt === 'string' && request.createdAt ? request.createdAt : nowIso(clock);
      if (!request.createdAt) request.createdAt = createdAt;
      const decided = request.decision || request.decidedAt
        ? serializeJson({
          decision: request.decision ?? null,
          decisionReason: request.decisionReason ?? null,
          decidedBy: request.decidedBy ?? null,
          updatedInput: request.updatedInput ?? null,
          effectiveFingerprint: request.effectiveFingerprint ?? null,
        })
        : null;
      db.prepare(`INSERT INTO host_approvals
        (request_id, task_id, status, fingerprint, guard_key, scope, request_json, decision_json, expires_at, created_at, decided_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(request_id) DO UPDATE SET
          task_id=excluded.task_id, status=excluded.status, fingerprint=excluded.fingerprint,
          guard_key=excluded.guard_key, scope=excluded.scope, request_json=excluded.request_json,
          decision_json=excluded.decision_json, expires_at=excluded.expires_at,
          created_at=excluded.created_at, decided_at=excluded.decided_at`).run(
        requestId,
        taskId,
        status,
        request.effectiveFingerprint || request.fingerprint || null,
        request.guardKey === undefined || request.guardKey === null ? null : String(request.guardKey),
        request.scope === undefined || request.scope === null ? null : String(request.scope),
        serializeJson(request),
        decided,
        request.expiresAt === undefined || request.expiresAt === null ? null : String(request.expiresAt),
        createdAt,
        request.decidedAt === undefined || request.decidedAt === null ? null : String(request.decidedAt),
      );
    },

    async get(requestIdInput) {
      const requestId = requireNonEmptyString(requestIdInput, 'requestId');
      const db = requireDb();
      return rowToApproval(db.prepare('SELECT * FROM host_approvals WHERE request_id = ?').get(requestId));
    },

    async listPending(taskIdInput) {
      const db = requireDb();
      let rows;
      if (taskIdInput === undefined || taskIdInput === null || taskIdInput === '') {
        rows = db.prepare("SELECT * FROM host_approvals WHERE status = 'pending' ORDER BY created_at ASC, request_id ASC").all();
      } else {
        const taskId = requireNonEmptyString(taskIdInput, 'taskId');
        rows = db.prepare("SELECT * FROM host_approvals WHERE status = 'pending' AND task_id = ? ORDER BY created_at ASC, request_id ASC").all(taskId);
      }
      return rows.map(rowToApproval).filter(Boolean);
    },

    async delete(requestIdInput) {
      const requestId = requireNonEmptyString(requestIdInput, 'requestId');
      const db = requireDb();
      db.prepare('DELETE FROM host_approvals WHERE request_id = ?').run(requestId);
    },

    async clearTask(taskIdInput) {
      const taskId = requireNonEmptyString(taskIdInput, 'taskId');
      const db = requireDb();
      db.prepare('DELETE FROM host_approvals WHERE task_id = ?').run(taskId);
    },
  };
}

module.exports = { createApprovalStore, rowToApproval };
