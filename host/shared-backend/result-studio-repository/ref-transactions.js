'use strict';

const {
  canTransitionChangeSet,
  validateWorkspaceCheckpoint,
  RESULT_STUDIO_CONTRACT_VERSION,
} = require('../result-studio-contracts');
const { computeResultRefTransactionHash } = require('../result-ref-transaction-schema');
const {
  getResultStudioRuntimeLease,
  isResultStudioRuntimeLease,
} = require('../result-studio-runtime-lease');
const {
  PETRI_REF_PATTERN,
  GIT_OID_PATTERN,
  ResultStudioRepositoryError,
  toJson,
  nowIso,
  rowToRefTransaction,
  sameStringSet,
  isCanonicalIdentifier,
  assertRefTransactionIntegrity,
  assertRefTransactionRevisionBindings,
} = require('./rows');

function createRefTransactionMethods({ db, api, immediateTransaction }) {
  return {
    // ----------------------------------------------- durable Git/SQLite refs

    prepareRefTransaction(input = {}) {
      const operationId = String(input.operationId || '').trim();
      const projectId = String(input.projectId || '').trim();
      const changeSetId = String(input.changeSetId || '').trim();
      const operationKind = String(input.operationKind || '').trim();
      const sourceStatus = String(input.sourceStatus || '').trim();
      const targetStatus = String(input.targetStatus || '').trim();
      const refUpdates = Array.isArray(input.refUpdates) ? input.refUpdates.map((entry) => ({
        ref: String(entry?.ref || '').trim(),
        expectedOld: String(entry?.expectedOld || '').trim(),
        newOid: String(entry?.newOid || '').trim(),
      })) : [];
      const targetRevisionIds = Array.isArray(input.targetRevisionIds)
        ? input.targetRevisionIds.map((value) => String(value || '').trim())
        : [];
      const suppliedOwnerLease = input.ownerLease || getResultStudioRuntimeLease();
      const ownerLease = isResultStudioRuntimeLease(suppliedOwnerLease)
        && Number.isInteger(suppliedOwnerLease.ownerPid)
        ? {
          instanceId: String(suppliedOwnerLease.instanceId),
          startedAt: String(suppliedOwnerLease.startedAt),
          ownerPid: suppliedOwnerLease.ownerPid,
        }
        : null;
      const checkpointValidation = validateWorkspaceCheckpoint(input.checkpoint);
      if (!isCanonicalIdentifier(operationId) || !isCanonicalIdentifier(projectId)
          || !isCanonicalIdentifier(changeSetId) || !isCanonicalIdentifier(operationKind)
          || !sourceStatus || !targetStatus || !canTransitionChangeSet(sourceStatus, targetStatus).allowed
          || refUpdates.length === 0
          || new Set(refUpdates.map((entry) => entry.ref)).size !== refUpdates.length
          || refUpdates.some((entry) => !PETRI_REF_PATTERN.test(entry.ref)
            || !GIT_OID_PATTERN.test(entry.expectedOld)
            || !GIT_OID_PATTERN.test(entry.newOid)
            || entry.expectedOld === entry.newOid)
          || targetRevisionIds.some((value) => !isCanonicalIdentifier(value))
          || new Set(targetRevisionIds).size !== targetRevisionIds.length
          || !ownerLease
          || !checkpointValidation.ok) {
        throw new ResultStudioRepositoryError(
          'ref_transaction_invalid',
          'A durable ref transition requires one exact CAS cohort and a valid target checkpoint.'
        );
      }
      const checkpoint = checkpointValidation.checkpoint;
      if (checkpoint.projectId !== projectId || checkpoint.changeSetId !== changeSetId
          || checkpoint.changeSetStatus !== targetStatus) {
        throw new ResultStudioRepositoryError(
          'ref_transaction_checkpoint_mismatch',
          'The durable ref transition checkpoint does not describe its exact target state.'
        );
      }
      assertRefTransactionRevisionBindings({
        projectId,
        refUpdates,
        targetRevisionIds,
      }, (revisionId) => api.getRevision(revisionId));
      const timestamp = nowIso();
      const statusReason = input.statusReason == null ? null : String(input.statusReason);
      const immutableIntent = {
        // BLOCK-379（S4 / G-17）——contractVersion 单源（原硬编码 1）
        contractVersion: RESULT_STUDIO_CONTRACT_VERSION,
        operationId,
        projectId,
        changeSetId,
        operationKind,
        sourceStatus,
        targetStatus,
        refUpdates,
        targetRevisionIds,
        checkpoint,
        ownerLease,
        statusReason,
        createdAt: timestamp,
      };
      const intentHash = computeResultRefTransactionHash(immutableIntent);
      const apply = immediateTransaction(() => {
        const current = api.getChangeSet(changeSetId);
        if (!current || current.projectId !== projectId || current.status !== sourceStatus) {
          throw new ResultStudioRepositoryError(
            'ref_transaction_source_conflict',
            'The ChangeSet no longer matches the prepared ref transition source state.',
            { expected: sourceStatus, actual: current?.status || null },
          );
        }
        const active = db.prepare(`SELECT * FROM result_ref_transactions
            WHERE project_id = ? AND state IN ('prepared', 'refs_applied')`)
          .all(projectId)
          .map(rowToRefTransaction)
          .map(assertRefTransactionIntegrity)[0] || null;
        if (active) {
          throw new ResultStudioRepositoryError(
            'ref_transaction_project_active',
            'The project already has an unfinished durable ref transition.',
            { operationId: active.operationId },
          );
        }
        db.prepare(`INSERT INTO result_ref_transactions (
            operation_id, contract_version, project_id, change_set_id, operation_kind, state,
            source_status, target_status, ref_updates_json, target_revision_ids_json,
            checkpoint_json, owner_lease_json, intent_hash, status_reason, failure_reason,
            created_at, updated_at, completed_at
          ) VALUES (?, 1, ?, ?, ?, 'prepared', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`)
          .run(
            operationId, projectId, changeSetId, operationKind, sourceStatus, targetStatus,
            toJson(refUpdates), toJson(targetRevisionIds), toJson(checkpoint),
            toJson(ownerLease), intentHash, statusReason, timestamp, timestamp,
          );
      });
      apply();
      return api.getRefTransaction(operationId);
    },

    getRefTransaction(operationId) {
      return rowToRefTransaction(
        db.prepare('SELECT * FROM result_ref_transactions WHERE operation_id = ?').get(operationId)
      );
    },

    listActiveRefTransactions(projectId) {
      return db.prepare(`SELECT * FROM result_ref_transactions
          WHERE project_id = ? AND state IN ('prepared', 'refs_applied')
          ORDER BY created_at ASC, operation_id ASC`)
        .all(projectId)
        .map(rowToRefTransaction);
    },

    markRefTransactionRefsApplied(operationId) {
      const timestamp = nowIso();
      const result = db.prepare(`UPDATE result_ref_transactions
          SET state = 'refs_applied', updated_at = ?
          WHERE operation_id = ? AND state = 'prepared'`)
        .run(timestamp, operationId);
      const current = api.getRefTransaction(operationId);
      if (result.changes !== 1 && current?.state !== 'refs_applied') {
        throw new ResultStudioRepositoryError(
          'ref_transaction_state_conflict',
          'The durable ref transition is not waiting for Git ref acknowledgement.'
        );
      }
      return current;
    },

    abortRefTransaction(operationId, reason = null) {
      const timestamp = nowIso();
      const result = db.prepare(`UPDATE result_ref_transactions
          SET state = 'aborted', failure_reason = ?,
              updated_at = ?, completed_at = ?
          WHERE operation_id = ? AND state IN ('prepared', 'refs_applied')`)
        .run(reason == null ? null : String(reason), timestamp, timestamp, operationId);
      const current = api.getRefTransaction(operationId);
      if (result.changes !== 1 && current?.state !== 'aborted') {
        throw new ResultStudioRepositoryError(
          'ref_transaction_state_conflict',
          'The durable ref transition cannot be aborted from its current state.'
        );
      }
      return current;
    },

    finalizeRefTransaction(operationId) {
      const apply = immediateTransaction(() => {
        const intent = api.getRefTransaction(operationId);
        if (!intent) {
          throw new ResultStudioRepositoryError('ref_transaction_not_found', 'Unknown durable ref transition.');
        }
        if (intent.state === 'completed') return intent;
        assertRefTransactionIntegrity(intent);
        if (intent.state !== 'refs_applied') {
          throw new ResultStudioRepositoryError(
            'ref_transaction_state_conflict',
            'The durable ref transition has not acknowledged its Git ref cohort.'
          );
        }
        const checkpointValidation = validateWorkspaceCheckpoint(intent.checkpoint);
        if (!checkpointValidation.ok) {
          throw new ResultStudioRepositoryError(
            'ref_transaction_checkpoint_invalid',
            'The durable ref transition target checkpoint failed validation.'
          );
        }
        const targetRevisions = assertRefTransactionRevisionBindings(
          intent,
          (revisionId) => api.getRevision(revisionId),
        );
        const timestamp = nowIso();
        const statusUpdate = db.prepare(`UPDATE scientific_change_sets SET
            status = ?, status_reason = ?, updated_at = ?,
            adopted_at = CASE WHEN ? = 'adopted' THEN ? ELSE adopted_at END,
            reverted_at = CASE WHEN ? = 'reverted' THEN ? ELSE reverted_at END
          WHERE change_set_id = ? AND project_id = ? AND status = ?`)
          .run(
            intent.targetStatus, intent.statusReason, timestamp,
            intent.targetStatus, timestamp, intent.targetStatus, timestamp,
            intent.changeSetId, intent.projectId, intent.sourceStatus,
          );
        if (statusUpdate.changes !== 1) {
          throw new ResultStudioRepositoryError(
            'ref_transaction_source_conflict',
            'The ChangeSet advanced before the durable ref transition finalized.',
            { expected: intent.sourceStatus },
          );
        }
        for (const revision of targetRevisions) {
          db.prepare(`UPDATE artifact_revisions SET is_current = 0
              WHERE project_id = ? AND artifact_family_id = ? AND is_current = 1`)
            .run(intent.projectId, revision.artifactFamilyId);
          const target = db.prepare('UPDATE artifact_revisions SET is_current = 1 WHERE revision_id = ? AND project_id = ?')
            .run(revision.revisionId, intent.projectId);
          if (target.changes !== 1) {
            throw new ResultStudioRepositoryError(
              'ref_transaction_target_revision_conflict',
              'The target Revision could not become current atomically.'
            );
          }
        }
        const actualCurrentRevisionIds = api.listCurrentRevisions(intent.projectId)
          .map((revision) => revision.revisionId);
        if (!sameStringSet(actualCurrentRevisionIds, checkpointValidation.checkpoint.currentRevisionIds)) {
          throw new ResultStudioRepositoryError(
            'ref_transaction_checkpoint_current_mismatch',
            'The target checkpoint does not match the finalized current Revision set.'
          );
        }
        api.saveCheckpoint(checkpointValidation.checkpoint);
        const completed = db.prepare(`UPDATE result_ref_transactions
            SET state = 'completed', updated_at = ?, completed_at = ?
            WHERE operation_id = ? AND state IN ('prepared', 'refs_applied')`)
          .run(timestamp, timestamp, operationId);
        if (completed.changes !== 1) {
          throw new ResultStudioRepositoryError(
            'ref_transaction_state_conflict',
            'The durable ref transition changed while finalizing.'
          );
        }
        return api.getRefTransaction(operationId);
      });
      return apply();
    },
  };
}

module.exports = { createRefTransactionMethods };
