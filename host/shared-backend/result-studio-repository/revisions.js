'use strict';

const {
  computeRevisionChainHash,
  validateArtifactRevision,
} = require('../result-studio-contracts');
const {
  ResultStudioRepositoryError,
  toJson,
  rowToChangeSet,
  rowToRevision,
  sameStringSet,
  isCanonicalIdentifier,
  isCanonicalUniqueIdentifierArray,
} = require('./rows');

function createRevisionWriteMethods({
  db,
  api,
  immediateTransaction,
  validateWorkflowGraphPayload,
  persistWorkflowGraph,
}) {
  function insertRevision(input) {
    const familyId = input && input.artifactFamilyId;
    if (!familyId) {
      throw new ResultStudioRepositoryError('revision_invalid', 'artifactFamilyId is required.');
    }
    const maxRow = db.prepare(
      'SELECT MAX(revision_ordinal) AS ordinal FROM artifact_revisions WHERE artifact_family_id = ?'
    ).get(familyId);
    const nextOrdinal = (maxRow && maxRow.ordinal ? maxRow.ordinal : 0) + 1;
    const validated = validateArtifactRevision({ ...input, revisionOrdinal: nextOrdinal, isCurrent: false });
    if (!validated.ok) {
      throw new ResultStudioRepositoryError('revision_invalid', 'ArtifactRevision failed validation.', validated.errors);
    }
    const rev = validated.revision;
    if (db.prepare('SELECT revision_id FROM artifact_revisions WHERE revision_id = ?').get(rev.revisionId)) {
      throw new ResultStudioRepositoryError('revision_exists', `Revision already exists: ${rev.revisionId}`);
    }
    const changeSet = rowToChangeSet(
      db.prepare('SELECT * FROM scientific_change_sets WHERE change_set_id = ?').get(rev.changeSetId)
    );
    if (!changeSet || changeSet.projectId !== rev.projectId) {
      throw new ResultStudioRepositoryError(
        'revision_change_set_mismatch',
        'ArtifactRevision must belong to an existing ChangeSet in the same project.',
        { revisionId: rev.revisionId, changeSetId: rev.changeSetId, projectId: rev.projectId }
      );
    }
    // BLOCK-372（NSO Batch-1 / F-20）链哈希：取同族最大 ordinal 的 chain_hash 作 prev，
    // 本版 chain = sha256(canonical(prev) + canonical(本版业务列))。
    const prevRow = db.prepare(
      'SELECT chain_hash FROM artifact_revisions WHERE artifact_family_id = ? AND revision_ordinal = ?'
    ).get(rev.artifactFamilyId, rev.revisionOrdinal - 1);
    const prevChainHash = prevRow ? prevRow.chain_hash : null;
    const chainHash = computeRevisionChainHash(prevChainHash, {
      revisionId: rev.revisionId, revisionOrdinal: rev.revisionOrdinal, artifactId: rev.artifactId,
      outputHash: rev.outputHash, validationStatus: rev.validationStatus,
      reproducibilityStatus: rev.reproducibilityStatus, createdAt: rev.createdAt,
    });
    db.prepare(`INSERT INTO artifact_revisions (
        revision_id, contract_version, project_id, artifact_family_id, artifact_id,
        parent_revision_ids_json, source_commit, source_script_ref_json, input_artifact_refs_json,
        parameters_ref, parameters_hash, tool_job_id, output_path, output_hash,
        validation_status, reproducibility_status, change_set_id, revision_ordinal,
        is_current, created_at, prev_chain_hash, chain_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`)
      .run(
        rev.revisionId, rev.contractVersion, rev.projectId, rev.artifactFamilyId, rev.artifactId,
        toJson(rev.parentRevisionIds), rev.sourceCommit, toJson(rev.sourceScriptRef),
        toJson(rev.inputArtifactRefs), rev.parametersRef, rev.parametersHash, rev.toolJobId,
        rev.outputPath, rev.outputHash, rev.validationStatus, rev.reproducibilityStatus,
        rev.changeSetId, rev.revisionOrdinal, rev.createdAt, prevChainHash, chainHash
      );
    return rowToRevision(
      db.prepare('SELECT * FROM artifact_revisions WHERE revision_id = ?').get(rev.revisionId)
    );
  }

  return {
    // ---------------------------------------------------------------- revision

    /**
     * 追加一个 Revision。
     *
     * ordinal 由 family 内最大值 +1 推导，不由调用方指定，避免并发下重号。
     * `isCurrent` 在此处**不**生效：正式切换当前版本必须走 adoptChangeSet()。
     */
    appendRevision(input) {
      return api.appendRevisionBatch({ revisions: [input] }).revisions[0];
    },

    /**
     * Atomically register a complete candidate cohort.  When supplied,
     * `workflowGraph` and `transition` are persisted in the exact
     * same SQLite transaction as every Revision.  A validation, constraint,
     * transition or injected `beforeCommit` failure therefore leaves none of
     * the candidate Revisions, graph or preview projection behind.
     */
    appendRevisionBatch({ revisions, workflowGraph = null, transition = null, beforeCommit = null } = {}) {
      if (!Array.isArray(revisions) || revisions.length === 0) {
        throw new ResultStudioRepositoryError('revision_batch_invalid', 'Revision batch must contain at least one Revision.');
      }
      if (revisions.some((revision) => !revision || typeof revision !== 'object' || Array.isArray(revision))) {
        throw new ResultStudioRepositoryError('revision_batch_invalid', 'Every batch member must be a Revision object.');
      }
      if (revisions.some((revision) => revision.reproducibilityStatus === 'verified')) {
        throw new ResultStudioRepositoryError(
          'revision_verified_requires_replay_proof',
          'A Revision can become verified only through an exact replay proof.'
        );
      }
      const projectIds = revisions.map((revision) => revision.projectId);
      const changeSetIds = revisions.map((revision) => revision.changeSetId);
      if (!isCanonicalUniqueIdentifierArray([...new Set(projectIds)])
          || !isCanonicalUniqueIdentifierArray([...new Set(changeSetIds)])
          || new Set(projectIds).size !== 1
          || new Set(changeSetIds).size !== 1) {
        throw new ResultStudioRepositoryError(
          'revision_batch_mixed_scope',
          'Every Revision in an atomic batch must belong to one project and one ChangeSet.'
        );
      }
      const [projectId] = projectIds;
      const [changeSetId] = changeSetIds;
      const revisionIds = revisions.map((revision) => revision.revisionId);
      if (!isCanonicalUniqueIdentifierArray(revisionIds)) {
        throw new ResultStudioRepositoryError('revision_batch_duplicate', 'Revision batch IDs must be present and unique.');
      }
      const artifactFamilyIds = revisions.map((revision) => revision.artifactFamilyId);
      if (!isCanonicalUniqueIdentifierArray(artifactFamilyIds)) {
        throw new ResultStudioRepositoryError(
          'revision_batch_duplicate_family',
          'A candidate cohort may contain exactly one Revision per Artifact family.'
        );
      }
      if (workflowGraph && workflowGraph.projectId !== projectId) {
        throw new ResultStudioRepositoryError(
          'revision_batch_graph_scope_mismatch',
          'Workflow graph and candidate Revision batch must belong to the same project.'
        );
      }
      if (workflowGraph) {
        validateWorkflowGraphPayload(workflowGraph);
        const nodesByJobId = new Map(workflowGraph.nodes.map((node) => [node.toolJobId, node]));
        const revisionsById = new Map(revisions.map((revision) => [revision.revisionId, revision]));
        for (const revision of revisions) {
          const node = nodesByJobId.get(revision.toolJobId);
          if (!node || !node.artifactIds.includes(revision.artifactId)) {
            throw new ResultStudioRepositoryError(
              'revision_batch_graph_cohort_mismatch',
              'Every candidate Revision must be represented by its exact producing Job and Artifact in the supplied workflow graph.',
              {
                revisionId: revision.revisionId,
                toolJobId: revision.toolJobId,
                artifactId: revision.artifactId,
                graphId: workflowGraph.graphId,
              }
            );
          }
        }
        for (const edge of workflowGraph.edges) {
          const revision = revisionsById.get(edge.sourceRevisionId) || api.getRevision(edge.sourceRevisionId);
          if (!revision) {
            throw new ResultStudioRepositoryError(
              'revision_batch_graph_source_revision_missing',
              'Every workflow lineage edge must resolve to a candidate or already-persisted source Revision.',
              {
                sourceRevisionId: edge.sourceRevisionId,
                graphId: workflowGraph.graphId,
              }
            );
          }
          if (revision.projectId !== projectId
              || edge.fromNodeId !== `job:${revision.toolJobId}`
              || edge.sourceToolJobId !== revision.toolJobId
              || edge.sourceArtifactId !== revision.artifactId
              || edge.sourceOutputHash !== revision.outputHash) {
            throw new ResultStudioRepositoryError(
              'revision_batch_graph_edge_mismatch',
              'A workflow lineage edge must preserve its source Revision project, Job, Artifact and output hash.',
              {
                revisionId: revision.revisionId,
                graphId: workflowGraph.graphId,
                edge,
              }
            );
          }
        }
      }
      if (transition) {
        if (typeof transition !== 'object' || Array.isArray(transition)
            || !isCanonicalIdentifier(transition.changeSetId)
            || transition.changeSetId !== changeSetId
            || transition.to !== 'preview_ready') {
          throw new ResultStudioRepositoryError(
            'revision_batch_transition_invalid',
            'Atomic candidate registration can only transition its own ChangeSet to preview_ready.'
          );
        }
        const expectedJobRefs = [...new Set(revisions.map((revision) => revision.toolJobId))];
        if (!isCanonicalUniqueIdentifierArray(expectedJobRefs)) {
          throw new ResultStudioRepositoryError(
            'revision_batch_job_scope_invalid',
            'Every candidate Revision must bind one canonical producing Job before preview registration.'
          );
        }
        if (!isCanonicalUniqueIdentifierArray(transition.candidateArtifactRefs)
            || !isCanonicalUniqueIdentifierArray(transition.jobRefs)) {
          throw new ResultStudioRepositoryError(
            'revision_batch_transition_scope_invalid',
            'Candidate Revision and Job references must be non-empty, canonical and unique.'
          );
        }
        if (!sameStringSet(transition.candidateArtifactRefs, revisionIds)
            || !sameStringSet(transition.jobRefs, expectedJobRefs)) {
          throw new ResultStudioRepositoryError(
            'revision_batch_transition_cohort_mismatch',
            'Preview transition references must match the exact supplied Revision cohort and producing Jobs.',
            {
              expectedCandidateArtifactRefs: revisionIds,
              candidateArtifactRefs: transition.candidateArtifactRefs,
              expectedJobRefs,
              jobRefs: transition.jobRefs,
            }
          );
        }
        const transitionGraphRef = transition.validationSummary?.workflowGraph || null;
        if (!!workflowGraph !== !!transitionGraphRef
            || (workflowGraph && (transitionGraphRef.graphId !== workflowGraph.graphId
              || transitionGraphRef.sourceDigest !== workflowGraph.sourceDigest))) {
          throw new ResultStudioRepositoryError(
            'revision_batch_graph_transition_mismatch',
            'Preview transition must reference the exact workflow graph persisted with the candidate cohort.',
            {
              graphId: workflowGraph?.graphId || null,
              sourceDigest: workflowGraph?.sourceDigest || null,
              transitionGraphRef,
            }
          );
        }
        if (workflowGraph) {
          const graphJobIds = new Set(workflowGraph.nodes.map((node) => node.toolJobId));
          const missingJobRefs = transition.jobRefs.filter((jobId) => !graphJobIds.has(jobId));
          if (missingJobRefs.length > 0) {
            throw new ResultStudioRepositoryError(
              'revision_batch_graph_job_mismatch',
              'Every producing Job referenced by the preview transition must exist in the supplied workflow graph.',
              { graphId: workflowGraph.graphId, missingJobRefs }
            );
          }
        }
      }
      // Reserve the WAL writer before reading the existing cohort and family
      // ordinals. With a deferred transaction, two candidate workers can both
      // take a read snapshot and the loser then fails with SQLITE_BUSY_SNAPSHOT
      // when it attempts its first Revision write.
      const apply = immediateTransaction(() => {
        if (transition) {
          const existingCohort = api.listRevisionsByChangeSet(changeSetId);
          if (existingCohort.length > 0) {
            throw new ResultStudioRepositoryError(
              'revision_batch_existing_cohort',
              'Preview registration cannot add a partial cohort to a ChangeSet that already has Revisions.',
              {
                changeSetId,
                existingRevisionIds: existingCohort.map((revision) => revision.revisionId),
                suppliedRevisionIds: revisionIds,
              }
            );
          }
        }
        const inserted = revisions.map((revision) => insertRevision(revision));
        const storedGraph = workflowGraph ? persistWorkflowGraph(workflowGraph) : null;
        const transitionResult = transition
          ? api.transitionChangeSet(transition)
          : null;
        if (typeof beforeCommit === 'function') {
          beforeCommit({ revisions: inserted, workflowGraph: storedGraph, transition: transitionResult });
        }
        return {
          revisionIds: inserted.map((revision) => revision.revisionId),
          graphId: storedGraph && storedGraph.graphId,
          changeSetId: transitionResult && transitionResult.changeSet.changeSetId,
        };
      });
      const result = apply();
      return {
        revisions: result.revisionIds.map((revisionId) => api.getRevision(revisionId)),
        workflowGraph: result.graphId ? api.getWorkflowGraph(result.graphId) : null,
        changeSet: result.changeSetId ? api.getChangeSet(result.changeSetId) : null,
      };
    },

    getRevision(revisionId) {
      return rowToRevision(
        db.prepare('SELECT * FROM artifact_revisions WHERE revision_id = ?').get(revisionId)
      );
    },
  };
}

function createRevisionReadMethods({ db }) {
  return {
    findRevisionByJobArtifact({ projectId, toolJobId, artifactId } = {}) {
      if (!projectId || !toolJobId || !artifactId) return null;
      return rowToRevision(
        db.prepare(`SELECT * FROM artifact_revisions
          WHERE project_id = ? AND tool_job_id = ? AND artifact_id = ?
          ORDER BY revision_ordinal DESC LIMIT 1`)
          .get(projectId, toolJobId, artifactId)
      );
    },

    listRevisions({ artifactFamilyId, projectId = null, limit = 100, offset = 0, order = 'asc' } = {}) {
      const bounded = Number.isInteger(limit) && limit > 0 && limit <= 1000 ? limit : 100;
      const skipped = Number.isInteger(offset) && offset >= 0 ? offset : 0;
      const direction = order === 'desc' ? 'DESC' : 'ASC';
      const sql = projectId
        ? `SELECT * FROM artifact_revisions WHERE artifact_family_id = ? AND project_id = ?
            ORDER BY revision_ordinal ${direction} LIMIT ? OFFSET ?`
        : `SELECT * FROM artifact_revisions WHERE artifact_family_id = ?
            ORDER BY revision_ordinal ${direction} LIMIT ? OFFSET ?`;
      const args = projectId
        ? [artifactFamilyId, projectId, bounded, skipped]
        : [artifactFamilyId, bounded, skipped];
      return db.prepare(sql)
        .all(...args)
        .map(rowToRevision);
    },

    listProjectRevisions(projectId, { limit = 5000 } = {}) {
      const bounded = Number.isInteger(limit) && limit > 0 && limit <= 10000 ? limit : 5000;
      return db.prepare(`SELECT * FROM artifact_revisions WHERE project_id = ?
          ORDER BY created_at ASC LIMIT ?`)
        .all(projectId, bounded)
        .map(rowToRevision);
    },

    countProjectRevisions(projectId) {
      return Number(db.prepare('SELECT COUNT(*) AS count FROM artifact_revisions WHERE project_id = ?')
        .get(projectId)?.count || 0);
    },

    listAllProjectRevisions(projectId) {
      return db.prepare(`SELECT * FROM artifact_revisions WHERE project_id = ?
          ORDER BY created_at ASC`)
        .all(projectId)
        .map(rowToRevision);
    },

    getCurrentRevision(artifactFamilyId, projectId = null) {
      return rowToRevision(
        projectId
          ? db.prepare('SELECT * FROM artifact_revisions WHERE artifact_family_id = ? AND project_id = ? AND is_current = 1')
            .get(artifactFamilyId, projectId)
          : db.prepare('SELECT * FROM artifact_revisions WHERE artifact_family_id = ? AND is_current = 1')
            .get(artifactFamilyId)
      );
    },

    listCurrentRevisions(projectId) {
      return db.prepare('SELECT * FROM artifact_revisions WHERE project_id = ? AND is_current = 1')
        .all(projectId)
        .map(rowToRevision);
    },
  };
}

module.exports = {
  createRevisionWriteMethods,
  createRevisionReadMethods,
};
