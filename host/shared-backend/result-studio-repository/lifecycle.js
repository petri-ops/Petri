'use strict';

const { canTransitionChangeSet } = require('../result-studio-contracts');
const {
  ResultStudioRepositoryError,
  nowIso,
  sameStringSet,
} = require('./rows');

function createLifecycleMethods({ db, api, transaction }) {
  return {
    // ------------------------------------------------------- adopt / revert

    /**
     * 采用一个 ChangeSet：状态转 adopted，并原子切换其候选 Revision 为 current。
     *
     * 幂等：已 adopted 时直接返回同一结果，不重复切换。
     * 原子：状态与 current 指针在同一事务内完成，异常退出不留"部分采用"。
     */
    adoptChangeSet({ changeSetId, candidateCommit = undefined, beforeCommit = null } = {}) {
      const current = api.getChangeSet(changeSetId);
      if (!current) {
        throw new ResultStudioRepositoryError('change_set_not_found', `Unknown ChangeSet: ${changeSetId}`);
      }
      if (current.status === 'adopted') {
        const revisions = api.listRevisionsByChangeSet(changeSetId);
        const revisionIds = revisions.map((revision) => revision.revisionId);
        const candidateArtifactRefs = current.candidateArtifactRefs;
        if (revisions.length === 0
            || !Array.isArray(candidateArtifactRefs)
            || (candidateArtifactRefs.length > 0
              && !sameStringSet(candidateArtifactRefs, revisionIds))) {
          throw new ResultStudioRepositoryError(
            'change_set_adoption_cohort_incoherent',
            'An adopted ChangeSet no longer has one complete candidate Revision cohort.',
            {
              changeSetId,
              candidateArtifactRefs,
              persistedRevisionIds: revisionIds,
            }
          );
        }
        const staleRevisions = revisions.filter((revision) => {
          const currentRevision = api.getCurrentRevision(revision.artifactFamilyId, revision.projectId);
          return !revision.isCurrent || !currentRevision || currentRevision.revisionId !== revision.revisionId;
        });
        if (staleRevisions.length > 0) {
          throw new ResultStudioRepositoryError(
            'change_set_adoption_not_current',
            'An adopted ChangeSet can be idempotent only while its exact Revision cohort is current.',
            {
              changeSetId,
              staleRevisionIds: staleRevisions.map((revision) => revision.revisionId),
              currentRevisionIds: revisions.map((revision) => (
                api.getCurrentRevision(revision.artifactFamilyId, revision.projectId)?.revisionId || null
              )),
            }
          );
        }
        return {
          changeSet: current,
          adoptedRevisionIds: revisionIds,
          idempotent: true,
        };
      }
      // 必须读 .allowed —— canTransitionChangeSet 返回对象，`!对象` 永远为 false。
      if (!canTransitionChangeSet(current.status, 'adopted').allowed) {
        throw new ResultStudioRepositoryError(
          'change_set_transition_invalid',
          `Cannot adopt from status ${current.status}`,
          { from: current.status, to: 'adopted' }
        );
      }
      const revisions = api.listRevisionsByChangeSet(changeSetId);
      if (revisions.length === 0) {
        throw new ResultStudioRepositoryError('change_set_has_no_revision', 'Cannot adopt a ChangeSet without revisions.');
      }
      const blocked = revisions.filter((rev) => rev.validationStatus === 'blocked');
      if (blocked.length > 0) {
        // 计划 §3.1：blocked 结果不能因预览成功而升级为 valid。
        throw new ResultStudioRepositoryError(
          'change_set_blocked_revision',
          'Cannot adopt a ChangeSet containing blocked revisions.',
          { revisionIds: blocked.map((rev) => rev.revisionId) }
        );
      }
      const timestamp = nowIso();
      const apply = transaction(() => {
        const statusUpdate = db.prepare(`UPDATE scientific_change_sets SET
            status = 'adopted', adopted_at = ?, updated_at = ?,
            candidate_commit = COALESCE(?, candidate_commit)
          WHERE change_set_id = ? AND status = ?`)
          .run(timestamp, timestamp, candidateCommit === undefined ? null : candidateCommit, changeSetId, current.status);
        if (statusUpdate.changes !== 1) {
          throw new ResultStudioRepositoryError(
            'change_set_conflict',
            'ChangeSet changed concurrently during adopt.',
            { expected: current.status },
          );
        }
        for (const rev of revisions) {
          // 先清空同 family 的旧 current，再置新 current；
          // partial unique index 保证任何中间态都不会出现两个 current。
          db.prepare('UPDATE artifact_revisions SET is_current = 0 WHERE artifact_family_id = ? AND project_id = ? AND is_current = 1')
            .run(rev.artifactFamilyId, rev.projectId);
          db.prepare('UPDATE artifact_revisions SET is_current = 1 WHERE revision_id = ?').run(rev.revisionId);
        }
        if (typeof beforeCommit === 'function') {
          beforeCommit({ changeSet: current, revisions });
        }
      });
      apply();
      const updated = api.getChangeSet(changeSetId);
      if (updated.status !== 'adopted') {
        throw new ResultStudioRepositoryError('change_set_conflict', 'ChangeSet changed concurrently during adopt.');
      }
      return {
        changeSet: updated,
        adoptedRevisionIds: revisions.map((rev) => rev.revisionId),
        idempotent: false,
      };
    },

    /**
     * 撤销一个 ChangeSet。
     *
     * 未采用 → 只标记 reverted，不动 current 指针。
     * 已采用 → 把每个 family 的 current 回退到候选声明的 exact same-family parent；
     *          历史 Revision 一律保留（计划 §3.2：不自动消失）。
     */
    revertChangeSet({ changeSetId, reason = null, beforeCommit = null } = {}) {
      const current = api.getChangeSet(changeSetId);
      if (!current) {
        throw new ResultStudioRepositoryError('change_set_not_found', `Unknown ChangeSet: ${changeSetId}`);
      }
      if (current.status === 'reverted') {
        return { changeSet: current, restoredRevisionIds: [], idempotent: true };
      }
      // 必须读 .allowed —— canTransitionChangeSet 返回对象，`!对象` 永远为 false。
      if (!canTransitionChangeSet(current.status, 'reverted').allowed) {
        throw new ResultStudioRepositoryError(
          'change_set_transition_invalid',
          `Cannot revert from status ${current.status}`,
          { from: current.status, to: 'reverted' }
        );
      }
      const wasAdopted = current.status === 'adopted';
      const revisions = api.listRevisionsByChangeSet(changeSetId);
      const timestamp = nowIso();
      const restored = [];
      const apply = transaction(() => {
        const statusUpdate = db.prepare(`UPDATE scientific_change_sets SET
            status = 'reverted', status_reason = ?, reverted_at = ?, updated_at = ?
          WHERE change_set_id = ? AND status = ?`)
          .run(reason, timestamp, timestamp, changeSetId, current.status);
        if (statusUpdate.changes !== 1) {
          throw new ResultStudioRepositoryError(
            'change_set_conflict',
            'ChangeSet changed concurrently during revert.',
            { expected: current.status },
          );
        }
        if (wasAdopted) {
          for (const rev of revisions) {
            if (!rev.isCurrent) {
              throw new ResultStudioRepositoryError(
                'revert_revision_not_current',
                'An adopted ChangeSet can only be reverted while its exact Revision cohort is current.',
                { changeSetId, revisionId: rev.revisionId, artifactFamilyId: rev.artifactFamilyId }
              );
            }
            const sameFamilyParents = rev.parentRevisionIds
              .map((revisionId) => db.prepare('SELECT * FROM artifact_revisions WHERE revision_id = ?').get(revisionId))
              .filter((row) => row
                && row.project_id === rev.projectId
                && row.artifact_family_id === rev.artifactFamilyId
                && row.validation_status !== 'blocked');
            if (sameFamilyParents.length !== 1) {
              throw new ResultStudioRepositoryError(
                'revert_parent_unavailable',
                'Revert requires exactly one valid same-family parent recorded by the candidate Revision.',
                {
                  changeSetId,
                  revisionId: rev.revisionId,
                  parentRevisionIds: rev.parentRevisionIds,
                  sameFamilyParentIds: sameFamilyParents.map((row) => row.revision_id),
                }
              );
            }
            const previous = sameFamilyParents[0];
            db.prepare('UPDATE artifact_revisions SET is_current = 0 WHERE revision_id = ?').run(rev.revisionId);
            db.prepare('UPDATE artifact_revisions SET is_current = 1 WHERE revision_id = ?').run(previous.revision_id);
            restored.push(previous.revision_id);
          }
        }
        if (typeof beforeCommit === 'function') {
          beforeCommit({
            changeSet: current,
            revisions,
            restoredRevisions: restored.map((revisionId) => api.getRevision(revisionId)).filter(Boolean),
          });
        }
      });
      apply();
      const updated = api.getChangeSet(changeSetId);
      if (updated.status !== 'reverted') {
        throw new ResultStudioRepositoryError('change_set_conflict', 'ChangeSet changed concurrently during revert.');
      }
      return { changeSet: updated, restoredRevisionIds: restored, idempotent: false };
    },
  };
}

module.exports = { createLifecycleMethods };
