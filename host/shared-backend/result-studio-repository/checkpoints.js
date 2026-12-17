'use strict';

const {
  validateWorkspaceCheckpoint,
  computeCheckpointHash,
} = require('../result-studio-contracts');
const {
  ResultStudioRepositoryError,
  toJson,
  nowIso,
  rowToCheckpoint,
} = require('./rows');

function createCheckpointMethods({ db, api, transaction }) {
  return {
    // -------------------------------------------------------------- checkpoint

    saveCheckpoint(input) {
      const validated = validateWorkspaceCheckpoint(input);
      if (!validated.ok) {
        throw new ResultStudioRepositoryError('checkpoint_invalid', 'Checkpoint failed validation.', validated.errors);
      }
      const cp = validated.checkpoint;
      const existing = db.prepare('SELECT checkpoint_id FROM workspace_revision_checkpoints WHERE checkpoint_id = ?')
        .get(cp.checkpointId);
      if (existing) {
        db.prepare(`UPDATE workspace_revision_checkpoints SET
            base_commit = ?, candidate_commit = ?, change_set_id = ?, change_set_status = ?,
            current_revision_ids_json = ?, selection_id = ?, pending_preview_json = ?,
            job_refs_json = ?, loop_refs_json = ?, checkpoint_hash = ?, updated_at = ?
          WHERE checkpoint_id = ?`)
          .run(
            cp.baseCommit, cp.candidateCommit, cp.changeSetId, cp.changeSetStatus,
            toJson(cp.currentRevisionIds), cp.selectionId, toJson(cp.pendingPreview),
            toJson(cp.jobRefs), toJson(cp.loopRefs), cp.checkpointHash, nowIso(), cp.checkpointId
          );
      } else {
        db.prepare(`INSERT INTO workspace_revision_checkpoints (
            checkpoint_id, contract_version, project_id, conversation_id, base_commit, candidate_commit,
            change_set_id, change_set_status, current_revision_ids_json, selection_id,
            pending_preview_json, job_refs_json, loop_refs_json, checkpoint_hash, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(
            cp.checkpointId, cp.contractVersion, cp.projectId, cp.conversationId, cp.baseCommit,
            cp.candidateCommit, cp.changeSetId, cp.changeSetStatus, toJson(cp.currentRevisionIds),
            cp.selectionId, toJson(cp.pendingPreview), toJson(cp.jobRefs), toJson(cp.loopRefs),
            cp.checkpointHash, cp.createdAt, cp.updatedAt
          );
      }
      return api.getCheckpoint(cp.checkpointId);
    },

    /**
     * Close or reconcile one restart-owned ChangeSet without exposing a
     * terminal ChangeSet alongside its stale checkpoint.  The expected hash
     * and status are compare-and-swap guards against a live process advancing
     * the same operation after the recovery scan.
     */
    applyRecoveryTransition({
      transition,
      checkpoint,
      expectedCheckpointHash,
      expectedChangeSetStatus,
      beforeCommit = null,
    } = {}) {
      if (!transition || !transition.changeSetId || !transition.to
          || !checkpoint || !checkpoint.checkpointId
          || checkpoint.changeSetId !== transition.changeSetId
          || !expectedCheckpointHash || !expectedChangeSetStatus) {
        throw new ResultStudioRepositoryError(
          'recovery_transition_invalid',
          'Atomic recovery requires one ChangeSet transition and its exact checkpoint.'
        );
      }
      const apply = transaction(() => {
        const storedChangeSet = api.getChangeSet(transition.changeSetId);
        const storedCheckpoint = api.getCheckpoint(checkpoint.checkpointId);
        const integrity = storedCheckpoint
          ? api.verifyCheckpointIntegrity(storedCheckpoint.checkpointId)
          : { matches: false };
        if (!storedChangeSet || storedChangeSet.status !== expectedChangeSetStatus) {
          throw new ResultStudioRepositoryError(
            'recovery_change_set_conflict',
            'ChangeSet advanced after the recovery scan.',
            {
              changeSetId: transition.changeSetId,
              expectedStatus: expectedChangeSetStatus,
              actualStatus: storedChangeSet?.status || null,
            }
          );
        }
        if (!storedCheckpoint
            || storedCheckpoint.projectId !== storedChangeSet.projectId
            || storedCheckpoint.changeSetId !== storedChangeSet.changeSetId
            || storedCheckpoint.checkpointHash !== expectedCheckpointHash
            || !integrity.matches) {
          throw new ResultStudioRepositoryError(
            'recovery_checkpoint_conflict',
            'Checkpoint advanced or failed integrity validation after the recovery scan.',
            { checkpointId: checkpoint.checkpointId, changeSetId: transition.changeSetId }
          );
        }
        const transitioned = api.transitionChangeSet(transition);
        if (checkpoint.projectId !== transitioned.changeSet.projectId
            || checkpoint.changeSetStatus !== transitioned.changeSet.status
            || (checkpoint.candidateCommit || null) !== (transitioned.changeSet.candidateCommit || null)) {
          throw new ResultStudioRepositoryError(
            'recovery_checkpoint_transition_mismatch',
            'Recovered checkpoint must describe the exact resulting ChangeSet state.'
          );
        }
        const savedCheckpoint = api.saveCheckpoint(checkpoint);
        if (typeof beforeCommit === 'function') {
          beforeCommit({ changeSet: transitioned.changeSet, checkpoint: savedCheckpoint });
        }
        return {
          changeSetId: transitioned.changeSet.changeSetId,
          checkpointId: savedCheckpoint.checkpointId,
          changed: transitioned.changed,
        };
      });
      const result = apply();
      return {
        changeSet: api.getChangeSet(result.changeSetId),
        checkpoint: api.getCheckpoint(result.checkpointId),
        changed: result.changed,
      };
    },

    getCheckpoint(checkpointId) {
      return rowToCheckpoint(
        db.prepare('SELECT * FROM workspace_revision_checkpoints WHERE checkpoint_id = ?').get(checkpointId)
      );
    },

    getLatestCheckpoint({ projectId, conversationId = null } = {}) {
      const row = conversationId
        ? db.prepare(`SELECT * FROM workspace_revision_checkpoints
             WHERE project_id = ? AND conversation_id = ? ORDER BY updated_at DESC LIMIT 1`)
          .get(projectId, conversationId)
        : db.prepare(`SELECT * FROM workspace_revision_checkpoints
             WHERE project_id = ? ORDER BY updated_at DESC LIMIT 1`).get(projectId);
      return rowToCheckpoint(row);
    },

    listProjectCheckpoints(projectId, { limit = 5000 } = {}) {
      const bounded = Number.isInteger(limit) && limit > 0 && limit <= 10000 ? limit : 5000;
      return db.prepare(`SELECT * FROM workspace_revision_checkpoints WHERE project_id = ?
          ORDER BY updated_at DESC LIMIT ?`)
        .all(projectId, bounded)
        .map(rowToCheckpoint);
    },

    /** 校验落库的 checkpoint hash 是否与内容一致（检测外部改写/损坏）。 */
    verifyCheckpointIntegrity(checkpointId) {
      const stored = api.getCheckpoint(checkpointId);
      if (!stored) return { status: 'unavailable', checkpointId, matches: false };
      const { checkpointHash, contractVersion, ...rest } = stored;
      const recomputed = computeCheckpointHash({ contractVersion, ...rest });
      return {
        status: recomputed === checkpointHash ? 'intact' : 'hash_mismatch',
        checkpointId,
        matches: recomputed === checkpointHash,
        storedHash: checkpointHash,
        recomputedHash: recomputed,
      };
    },
  };
}

module.exports = { createCheckpointMethods };
