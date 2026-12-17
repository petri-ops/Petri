'use strict';

const { validateSelectionContext } = require('../result-studio-contracts');
const {
  ResultStudioRepositoryError,
  toJson,
  nowIso,
  rowToSelection,
} = require('./rows');

function createSelectionMethods({ db, api }) {
  return {
    // --------------------------------------------------------------- selection

    saveSelection(input) {
      const validated = validateSelectionContext(input);
      if (!validated.ok) {
        throw new ResultStudioRepositoryError('selection_invalid', 'SelectionContext failed validation.', validated.errors);
      }
      const sel = validated.selection;
      const displayState = {
        ...(sel.displayState || {}),
        filterHash: sel.filterHash || null,
      };
      const existing = db.prepare('SELECT selection_id FROM result_selection_contexts WHERE selection_id = ?')
        .get(sel.selectionId);
      if (existing) {
        db.prepare(`UPDATE result_selection_contexts SET
            artifact_id = ?, revision_id = ?, entity_type = ?, entity_ids_json = ?,
            entity_id_count = ?, entity_ids_truncated = ?, entity_ids_hash = ?,
            filter_expression_json = ?, sort_json = ?, viewport_json = ?, display_state_json = ?,
            updated_at = ?
          WHERE selection_id = ?`)
          .run(
            sel.artifactId, sel.revisionId, sel.entityType, toJson(sel.entityIds),
            sel.entityIdCount, sel.entityIdsTruncated ? 1 : 0, sel.entityIdsHash,
            toJson(sel.filterExpression), toJson(sel.sort), toJson(sel.viewport), toJson(displayState),
            nowIso(), sel.selectionId
          );
      } else {
        db.prepare(`INSERT INTO result_selection_contexts (
            selection_id, contract_version, project_id, conversation_id, artifact_id, revision_id,
            entity_type, entity_ids_json, entity_id_count, entity_ids_truncated, entity_ids_hash,
            filter_expression_json, sort_json, viewport_json, display_state_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(
            sel.selectionId, sel.contractVersion, sel.projectId, sel.conversationId, sel.artifactId,
            sel.revisionId, sel.entityType, toJson(sel.entityIds), sel.entityIdCount,
            sel.entityIdsTruncated ? 1 : 0, sel.entityIdsHash, toJson(sel.filterExpression),
            toJson(sel.sort), toJson(sel.viewport), toJson(displayState), sel.createdAt, sel.updatedAt
          );
      }
      return api.getSelection(sel.selectionId);
    },

    getSelection(selectionId) {
      return rowToSelection(
        db.prepare('SELECT * FROM result_selection_contexts WHERE selection_id = ?').get(selectionId)
      );
    },

    findLatestSelection({ projectId, conversationId = null, artifactId }) {
      if (!projectId || !artifactId) return null;
      let row = conversationId
        ? db.prepare(`SELECT * FROM result_selection_contexts
            WHERE project_id = ? AND conversation_id = ? AND artifact_id = ?
            ORDER BY updated_at DESC, rowid DESC LIMIT 1`).get(projectId, conversationId, artifactId)
        : db.prepare(`SELECT * FROM result_selection_contexts
            WHERE project_id = ? AND conversation_id IS NULL AND artifact_id = ?
            ORDER BY updated_at DESC, rowid DESC LIMIT 1`).get(projectId, artifactId);
      // A result can be selected before the first chat message creates a
      // conversation. Once that conversation exists, preserve the explicitly
      // project-scoped selection instead of making it appear to vanish. Never
      // fall back to a selection owned by another conversation.
      if (!row && conversationId) {
        row = db.prepare(`SELECT * FROM result_selection_contexts
            WHERE project_id = ? AND conversation_id IS NULL AND artifact_id = ?
            ORDER BY updated_at DESC, rowid DESC LIMIT 1`).get(projectId, artifactId);
      }
      return rowToSelection(row);
    },

    deleteSelection(selectionId) {
      const result = db.prepare('DELETE FROM result_selection_contexts WHERE selection_id = ?').run(selectionId);
      return { deleted: result.changes > 0 };
    },

    listProjectSelections(projectId, { limit = 5000 } = {}) {
      const bounded = Number.isInteger(limit) && limit > 0 && limit <= 10000 ? limit : 5000;
      return db.prepare(`SELECT * FROM result_selection_contexts WHERE project_id = ?
          ORDER BY updated_at DESC LIMIT ?`)
        .all(projectId, bounded)
        .map(rowToSelection);
    },
  };
}

module.exports = { createSelectionMethods };
