'use strict';

const {
  runtimeError, isPlainObject, requireNonEmptyString, nowIso, parseJson, serializeJson, generateId,
} = require('../common.js');

function createArtifactStore({ requireDb, clock, idGenerator }) {
  return {
    async record(input) {
      if (!isPlainObject(input)) throw runtimeError('invalid_store_input', 'artifact input must be an object');
      const taskId = requireNonEmptyString(input.taskId, 'taskId');
      const filePath = requireNonEmptyString(input.path, 'path');
      let sha256 = null;
      if (input.sha256 !== undefined && input.sha256 !== null) {
        if (typeof input.sha256 !== 'string') throw runtimeError('invalid_store_input', 'sha256 must be a string', { field: 'sha256' });
        sha256 = input.sha256;
      }
      let sizeBytes = null;
      if (input.sizeBytes !== undefined && input.sizeBytes !== null) {
        if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 0) {
          throw runtimeError('invalid_store_input', 'sizeBytes must be a non-negative integer', { field: 'sizeBytes' });
        }
        sizeBytes = input.sizeBytes;
      }
      let metadata = null;
      if (input.metadata !== undefined && input.metadata !== null) {
        if (!isPlainObject(input.metadata)) throw runtimeError('invalid_store_input', 'metadata must be a plain object', { field: 'metadata' });
        metadata = input.metadata;
      }
      const id = generateId(idGenerator, 'art');
      const createdAt = nowIso(clock);
      const db = requireDb();
      db.prepare(`INSERT INTO host_artifacts
        (id, task_id, path, sha256, size_bytes, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
        id, taskId, filePath, sha256, sizeBytes, metadata === null ? null : serializeJson(metadata), createdAt,
      );
      return { id, taskId, path: filePath, sha256 };
    },

    async listByTask(taskIdInput) {
      const taskId = requireNonEmptyString(taskIdInput, 'taskId');
      const db = requireDb();
      const rows = db.prepare('SELECT * FROM host_artifacts WHERE task_id = ? ORDER BY created_at ASC, id ASC').all(taskId);
      return rows.map((row) => {
        const parsedMetadata = parseJson(row.metadata_json, {});
        return {
          id: String(row.id),
          taskId: String(row.task_id),
          path: String(row.path),
          sha256: row.sha256 === null || row.sha256 === undefined ? null : String(row.sha256),
          sizeBytes: row.size_bytes === null || row.size_bytes === undefined ? null : Number(row.size_bytes),
          metadata: isPlainObject(parsedMetadata) ? parsedMetadata : {},
        };
      });
    },
  };
}

module.exports = { createArtifactStore };
