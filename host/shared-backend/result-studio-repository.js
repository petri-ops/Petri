'use strict';

/**
 * shared-backend/result-studio-repository.js
 *
 * G0-RS2 — ChangeSet / ArtifactRevision / SelectionContext / Checkpoint 的持久化层。
 *
 * 决策来源：docs/g0-rs0-result-studio-audit.md ADR-RS-1 / ADR-RS-2
 *
 * 职责：
 * - SQLite 是索引与 UI 投影，不是 Git 或 Artifact 文件本体的替代。
 * - 状态迁移由 result-studio-contracts.js 的状态机裁决，本层只负责原子落库。
 * - adopt / revert / restore 幂等：重复调用返回同一终态，不产生第二次副作用。
 * - 任一 family 同时只能有一个 current revision（DB 层 partial unique index 保证）。
 *
 * 不变量：
 * - 不判定科学有效性：`validationStatus` 必须由 reconcileArtifactTruth() 产出后传入。
 * - 不创建 tool_job，不写 Artifact 文件，不执行 git 命令。
 * - 不使用 INSERT OR REPLACE / PRAGMA / AUTOINCREMENT（与 migration-runner 约束一致）。
 */

const {
  CHANGE_SET_CLOSED_STATUSES,
  CHANGE_SET_SETTLED_STATUSES,
  canTransitionChangeSet,
  computeRevisionChainHash,
  validateChangeSet,
} = require('./result-studio-contracts');
const { ensureResultStudioSchema } = require('./result-studio-schema');
const { ensureResultWorkflowGraphSchema } = require('./result-workflow-graph');
const { ensureResultRefTransactionSchema } = require('./result-ref-transaction-schema');

const {
  SHA256_PATTERN,
  ResultStudioRepositoryError,
  toJson,
  nowIso,
  rowToChangeSet,
  rowToRevision,
  rowToBinding,
  sameStringSet,
} = require('./result-studio-repository/rows');
const { createWorkflowGraph } = require('./result-studio-repository/workflow-graph');
const {
  createRevisionWriteMethods,
  createRevisionReadMethods,
} = require('./result-studio-repository/revisions');
const { createRefTransactionMethods } = require('./result-studio-repository/ref-transactions');
const { createLifecycleMethods } = require('./result-studio-repository/lifecycle');
const { createSelectionMethods } = require('./result-studio-repository/selections');
const { createCheckpointMethods } = require('./result-studio-repository/checkpoints');
const { createRecoveryMethods } = require('./result-studio-repository/recovery-gc');

// BLOCK-92 Wave C-4：行映射/校验簇外迁 rows.js（纯搬运）；
// HOST-REFACTOR-F3：revision/ref-transaction/checkpoint/lifecycle/selection/recovery
// 实现外迁 result-studio-repository/*.js，本文件保留工厂装配与门面。

/**
 * BLOCK-377（S2 / G-09）——业务列 UPDATE 后重算单环链哈希。
 * prev 取行内 prev_chain_hash（链拓扑不变），载荷按当前行值重建。
 * 行完全无链字段（legacy_unhashed 存量）时跳过并返回 false（校验器按
 * legacy 分流，不在此处伪造链环）。
 */
function recomputeRevisionChainHash(db, revisionId) {
  const row = db.prepare(
    'SELECT * FROM artifact_revisions WHERE revision_id = ?'
  ).get(revisionId);
  if (!row || (row.prev_chain_hash == null && row.chain_hash == null)) return false;
  const chainHash = computeRevisionChainHash(row.prev_chain_hash, {
    revisionId: row.revision_id, revisionOrdinal: row.revision_ordinal, artifactId: row.artifact_id,
    outputHash: row.output_hash, validationStatus: row.validation_status,
    reproducibilityStatus: row.reproducibility_status, createdAt: row.created_at,
  });
  db.prepare('UPDATE artifact_revisions SET chain_hash = ? WHERE revision_id = ?')
    .run(chainHash, revisionId);
  return true;
}


function createResultStudioRepository(db, options = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new ResultStudioRepositoryError('db_required', 'A better-sqlite3 database instance is required.');
  }
  if (options.ensureSchema !== false) {
    ensureResultStudioSchema(db);
    ensureResultWorkflowGraphSchema(db);
    ensureResultRefTransactionSchema(db);
  }

  const transaction = typeof db.transaction === 'function'
    ? (fn) => db.transaction(fn)
    : (fn) => fn;
  const immediateTransaction = typeof db.transaction === 'function'
    ? (fn) => (...args) => db.transaction(fn).immediate(...args)
    : (fn) => fn;

  const {
    validateWorkflowGraphPayload,
    persistWorkflowGraph,
    methods: workflowGraphMethods,
  } = createWorkflowGraph(db);

  const api = {};

  // ---------------------------------------------------------------- bindings
  Object.assign(api, {
    // 2026-10-03 用户裁决（UI-462）：「接入用户自有仓库」能力退役，consent 存取
    // 已删除；历史 git_repository_consents 表保留但不再被任何路径读写，
    // 旧 consent 行对绑定行为零影响（绑定恒为 managed）。

    /** 记录 RS1 的绑定结果。同一 project 只保留最新一条。 */
    saveRepositoryBinding(binding) {
      if (!binding || !binding.projectId) {
        throw new ResultStudioRepositoryError('binding_invalid', 'projectId is required.');
      }
      const timestamp = nowIso();
      const existing = db.prepare('SELECT project_id, created_at FROM git_repository_bindings WHERE project_id = ?')
        .get(binding.projectId);
      if (existing) {
        db.prepare(`UPDATE git_repository_bindings SET
            mode = ?, workspace_root = ?, git_dir = ?, work_tree = ?, managed_paths_json = ?,
            status = ?, reason = ?, git_version = ?, updated_at = ?
          WHERE project_id = ?`)
          .run(
            binding.mode, binding.workspaceRoot, binding.gitDir, binding.workTree,
            toJson(binding.managedPaths || []), binding.status, binding.reason || null,
            binding.gitVersion || null, timestamp, binding.projectId
          );
      } else {
        db.prepare(`INSERT INTO git_repository_bindings (
            project_id, contract_version, mode, workspace_root, git_dir, work_tree,
            managed_paths_json, status, reason, git_version, created_at, updated_at
          ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(
            binding.projectId, binding.mode, binding.workspaceRoot, binding.gitDir, binding.workTree,
            toJson(binding.managedPaths || []), binding.status, binding.reason || null,
            binding.gitVersion || null, timestamp, timestamp
          );
      }
      return api.getRepositoryBinding(binding.projectId);
    },

    getRepositoryBinding(projectId) {
      return rowToBinding(
        db.prepare('SELECT * FROM git_repository_bindings WHERE project_id = ?').get(projectId)
      );
    },
  });

  // -------------------------------------------------------- workflow graph
  Object.assign(api, workflowGraphMethods);

  // -------------------------------------------------------------- change set
  Object.assign(api, {
    /**
     * 创建 ChangeSet。
     *
     * 状态被强制为 `draft`：不允许凭空创建一个已经 `adopted` 或 `preview_ready`
     * 的 ChangeSet。采用必须走真实的 draft → running → preview_ready → adopted
     * 轨迹，否则"已采用"就成了可以直接伪造的声明。
     */
    createChangeSet(input) {
      const validated = validateChangeSet({ ...input, status: 'draft' });
      if (!validated.ok) {
        throw new ResultStudioRepositoryError('change_set_invalid', 'ChangeSet failed validation.', validated.errors);
      }
      const cs = validated.changeSet;
      if (db.prepare('SELECT change_set_id FROM scientific_change_sets WHERE change_set_id = ?').get(cs.changeSetId)) {
        throw new ResultStudioRepositoryError('change_set_exists', `ChangeSet already exists: ${cs.changeSetId}`);
      }
      db.prepare(`INSERT INTO scientific_change_sets (
          change_set_id, contract_version, project_id, conversation_id, intent_ref,
          base_commit, candidate_commit, working_branch_ref, status, status_reason,
          changed_paths_json, parent_artifact_refs_json, candidate_artifact_refs_json,
          job_refs_json, validation_summary_json, created_by, created_at, updated_at,
          adopted_at, reverted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          cs.changeSetId, cs.contractVersion, cs.projectId, cs.conversationId, cs.intentRef,
          cs.baseCommit, cs.candidateCommit, cs.workingBranchRef, cs.status, cs.statusReason,
          toJson(cs.changedPaths), toJson(cs.parentArtifactRefs), toJson(cs.candidateArtifactRefs),
          toJson(cs.jobRefs), toJson(cs.validationSummary), cs.createdBy, cs.createdAt, cs.updatedAt,
          cs.adoptedAt, cs.revertedAt
        );
      return api.getChangeSet(cs.changeSetId);
    },

    getChangeSet(changeSetId) {
      return rowToChangeSet(
        db.prepare('SELECT * FROM scientific_change_sets WHERE change_set_id = ?').get(changeSetId)
      );
    },

    listChangeSets({ projectId, status = null, limit = 50 } = {}) {
      const bounded = Number.isInteger(limit) && limit > 0 && limit <= 500 ? limit : 50;
      const rows = status
        ? db.prepare(`SELECT * FROM scientific_change_sets WHERE project_id = ? AND status = ?
             ORDER BY created_at DESC LIMIT ?`).all(projectId, status, bounded)
        : db.prepare(`SELECT * FROM scientific_change_sets WHERE project_id = ?
             ORDER BY created_at DESC LIMIT ?`).all(projectId, bounded);
      return rows.map(rowToChangeSet);
    },

    listChangeSetsByArtifactFamily({ projectId, artifactFamilyId, limit = 100, offset = 0 } = {}) {
      const bounded = Number.isInteger(limit) && limit > 0 && limit <= 500 ? limit : 100;
      const skipped = Number.isInteger(offset) && offset >= 0 ? offset : 0;
      if (!projectId || !artifactFamilyId) return [];
      return db.prepare(`SELECT DISTINCT cs.* FROM scientific_change_sets cs
          INNER JOIN artifact_revisions revision ON revision.change_set_id = cs.change_set_id
          WHERE cs.project_id = ? AND revision.project_id = ? AND revision.artifact_family_id = ?
          ORDER BY cs.created_at DESC LIMIT ? OFFSET ?`)
        .all(projectId, projectId, artifactFamilyId, bounded, skipped)
        .map(rowToChangeSet);
    },

    /**
     * 状态迁移。非法迁移抛错；终态到自身视为幂等 no-op。
     */
    transitionChangeSet({ changeSetId, to, reason = null, candidateCommit = undefined, validationSummary = undefined, jobRefs = undefined, changedPaths = undefined, candidateArtifactRefs = undefined } = {}) {
      const current = api.getChangeSet(changeSetId);
      if (!current) {
        throw new ResultStudioRepositoryError('change_set_not_found', `Unknown ChangeSet: ${changeSetId}`);
      }
      if (current.status === to) {
        return { changeSet: current, changed: false, idempotent: true };
      }
      // canTransitionChangeSet 返回 { allowed, idempotent, reason } 对象。
      // 必须读 .allowed：对对象直接取反永远为 false，会让守卫失效、放行所有非法迁移。
      const decision = canTransitionChangeSet(current.status, to);
      if (!decision.allowed) {
        throw new ResultStudioRepositoryError(
          'change_set_transition_invalid',
          `Illegal ChangeSet transition: ${current.status} → ${to}`,
          { from: current.status, to, reason: decision.reason }
        );
      }
      const timestamp = nowIso();
      const run = transaction(() => {
        const updated = db.prepare(`UPDATE scientific_change_sets SET
            status = ?, status_reason = ?, updated_at = ?,
            candidate_commit = COALESCE(?, candidate_commit),
            validation_summary_json = COALESCE(?, validation_summary_json),
            job_refs_json = COALESCE(?, job_refs_json),
            changed_paths_json = COALESCE(?, changed_paths_json),
            candidate_artifact_refs_json = COALESCE(?, candidate_artifact_refs_json),
            adopted_at = CASE WHEN ? = 'adopted' THEN ? ELSE adopted_at END,
            reverted_at = CASE WHEN ? = 'reverted' THEN ? ELSE reverted_at END
          WHERE change_set_id = ? AND status = ?`)
          .run(
            to, reason, timestamp,
            candidateCommit === undefined ? null : candidateCommit,
            validationSummary === undefined ? null : toJson(validationSummary),
            jobRefs === undefined ? null : toJson(jobRefs),
            changedPaths === undefined ? null : toJson(changedPaths),
            candidateArtifactRefs === undefined ? null : toJson(candidateArtifactRefs),
            to, timestamp,
            to, timestamp,
            changeSetId, current.status
          );
        if (updated.changes !== 1) {
          throw new ResultStudioRepositoryError('change_set_conflict', 'ChangeSet changed concurrently.', {
            expected: current.status,
          });
        }
      });
      run();
      const updated = api.getChangeSet(changeSetId);
      return { changeSet: updated, changed: true, idempotent: false };
    },

    /** Persist a normal state transition and its durable checkpoint together. */
    transitionChangeSetWithCheckpoint({ transition, checkpoint, beforeCommit = null } = {}) {
      if (!transition?.changeSetId || !transition?.to || !checkpoint?.checkpointId
          || checkpoint.changeSetId !== transition.changeSetId) {
        throw new ResultStudioRepositoryError(
          'checkpoint_transition_invalid',
          'A ChangeSet transition and its exact checkpoint are required.'
        );
      }
      const apply = transaction(() => {
        const transitioned = api.transitionChangeSet(transition);
        if (checkpoint.projectId !== transitioned.changeSet.projectId
            || checkpoint.changeSetStatus !== transitioned.changeSet.status
            || (checkpoint.candidateCommit || null) !== (transitioned.changeSet.candidateCommit || null)) {
          throw new ResultStudioRepositoryError(
            'checkpoint_transition_mismatch',
            'Checkpoint must describe the exact resulting ChangeSet state.'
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

    /**
     * Remove the only pre-checkpoint crash window for a new edit: draft row,
     * running transition and ownership lease become visible in one commit.
     */
    startChangeSetWithCheckpoint({ changeSet, checkpoint, previewSlot = null, beforeCommit = null } = {}) {
      if (!changeSet?.changeSetId || !checkpoint?.checkpointId
          || checkpoint.changeSetId !== changeSet.changeSetId
          || checkpoint.projectId !== changeSet.projectId
          || checkpoint.changeSetStatus !== 'running') {
        throw new ResultStudioRepositoryError(
          'change_set_start_invalid',
          'Starting a ChangeSet requires its exact running checkpoint.'
        );
      }
      if (previewSlot && (previewSlot.projectId !== changeSet.projectId
          || !Number.isInteger(previewSlot.maxConcurrentPreviews)
          || previewSlot.maxConcurrentPreviews < 1)) {
        throw new ResultStudioRepositoryError(
          'preview_slot_invalid',
          'A preview slot must be bound to the exact project and a positive concurrency limit.'
        );
      }
      const apply = transaction(() => {
        let slot = null;
        if (previewSlot) {
          const activePreviewJobs = db.prepare(`SELECT COUNT(*) AS count
              FROM scientific_change_sets WHERE project_id = ? AND status = 'running'`)
            .get(changeSet.projectId).count;
          if (activePreviewJobs >= previewSlot.maxConcurrentPreviews) {
            throw new ResultStudioRepositoryError(
              'preview_concurrency_saturated',
              'The project has no free background preview slot.',
              { activePreviewJobs, maxBackgroundPreviews: previewSlot.maxConcurrentPreviews }
            );
          }
          slot = {
            activePreviewJobsBefore: activePreviewJobs,
            activePreviewJobsAfter: activePreviewJobs + 1,
            maxBackgroundPreviews: previewSlot.maxConcurrentPreviews,
          };
        }
        api.createChangeSet(changeSet);
        const started = api.transitionChangeSetWithCheckpoint({
          transition: { changeSetId: changeSet.changeSetId, to: 'running' },
          checkpoint,
        });
        if (typeof beforeCommit === 'function') {
          beforeCommit({ changeSet: started.changeSet, checkpoint: started.checkpoint });
        }
        return { changeSetId: started.changeSet.changeSetId, checkpointId: started.checkpoint.checkpointId, slot };
      });
      // BEGIN IMMEDIATE serializes the count-and-claim decision across the
      // independent Result Studio worker processes sharing this SQLite file.
      const result = previewSlot && typeof apply.immediate === 'function' ? apply.immediate() : apply();
      return {
        changeSet: api.getChangeSet(result.changeSetId),
        checkpoint: api.getCheckpoint(result.checkpointId),
        previewSlot: result.slot,
      };
    },
  });

  // ---------------------------------------------------------------- revision
  Object.assign(api, createRevisionWriteMethods({
    db,
    api,
    immediateTransaction,
    validateWorkflowGraphPayload,
    persistWorkflowGraph,
  }));

  // ------------------------------------------------------------- restore/proof
  Object.assign(api, {
    /**
     * Resolve only a Revision that was once a complete, formally adopted
     * ChangeSet cohort.  Preview, interrupted, validation-failed, abandoned,
     * never-adopted reverts and incomplete cohorts are intentionally excluded
     * from historical restore.
     */
    resolveRestorableRevision({ revisionId, projectId = null } = {}) {
      const revision = api.getRevision(revisionId);
      if (!revision || (projectId && revision.projectId !== projectId)) {
        throw new ResultStudioRepositoryError('revision_not_found', `Unknown Revision: ${revisionId}`);
      }
      const changeSet = api.getChangeSet(revision.changeSetId);
      if (!changeSet || changeSet.projectId !== revision.projectId) {
        throw new ResultStudioRepositoryError(
          'revision_restore_change_set_missing',
          'Revision does not belong to a durable ChangeSet in the same project.',
          { revisionId: revision.revisionId, changeSetId: revision.changeSetId }
        );
      }
      if (!['adopted', 'reverted'].includes(changeSet.status)) {
        throw new ResultStudioRepositoryError(
          'revision_restore_status_forbidden',
          `Revision cannot be restored from ChangeSet status ${changeSet.status}.`,
          { revisionId: revision.revisionId, changeSetId: changeSet.changeSetId, status: changeSet.status }
        );
      }
      if (!changeSet.adoptedAt) {
        throw new ResultStudioRepositoryError(
          'revision_restore_never_adopted',
          'A discarded preview was never a formal result and cannot be restored.',
          { revisionId: revision.revisionId, changeSetId: changeSet.changeSetId }
        );
      }
      const cohort = api.listRevisionsByChangeSet(changeSet.changeSetId);
      const cohortIds = cohort.map((entry) => entry.revisionId);
      const candidateIds = changeSet.candidateArtifactRefs;
      const complete = cohort.length > 0
        && sameStringSet(cohortIds, candidateIds)
        && cohort.every((entry) => entry.projectId === changeSet.projectId
          && entry.changeSetId === changeSet.changeSetId
          && entry.validationStatus !== 'blocked'
          && !!entry.sourceCommit
          && entry.sourceCommit === changeSet.candidateCommit);
      if (!complete) {
        throw new ResultStudioRepositoryError(
          'revision_restore_change_set_partial',
          'Revision belongs to an incomplete or incoherent ChangeSet cohort.',
          {
            revisionId: revision.revisionId,
            changeSetId: changeSet.changeSetId,
            candidateArtifactRefs: candidateIds,
            persistedRevisionIds: cohortIds,
          }
        );
      }
      return { revision, changeSet, cohort };
    },

    /**
     * Persist an exact independent replay proof and upgrade the complete
     * adopted source cohort to `verified` in one transaction.  The proof is
     * durable in ChangeSet validationSummary until a dedicated normalized
     * replay-proof migration is introduced; callers cannot upgrade a subset
     * or provide hashes that differ from either persisted Revision.
     */
    recordReplayProofAndVerifyCohort({
      projectId,
      changeSetId,
      replayPackageDigest,
      proofs,
      beforeCommit = null,
    } = {}) {
      if (!projectId || !changeSetId || !SHA256_PATTERN.test(String(replayPackageDigest || ''))
          || !Array.isArray(proofs) || proofs.length === 0) {
        throw new ResultStudioRepositoryError(
          'replay_proof_invalid',
          'Replay proof requires project, source ChangeSet, package digest and at least one output proof.'
        );
      }
      const apply = transaction(() => {
        const sourceChangeSet = api.getChangeSet(changeSetId);
        if (!sourceChangeSet || sourceChangeSet.projectId !== projectId || sourceChangeSet.status !== 'adopted'
            || !sourceChangeSet.adoptedAt) {
          throw new ResultStudioRepositoryError(
            'replay_proof_source_not_adopted',
            'Only a formally adopted ChangeSet cohort can receive a verified replay proof.',
            { projectId, changeSetId, status: sourceChangeSet && sourceChangeSet.status }
          );
        }
        const sourceCohort = api.listRevisionsByChangeSet(changeSetId);
        const sourceIds = sourceCohort.map((revision) => revision.revisionId);
        const proofSourceIds = proofs.map((proof) => proof && proof.sourceRevisionId);
        if (!sameStringSet(sourceIds, sourceChangeSet.candidateArtifactRefs)
            || !sameStringSet(sourceIds, proofSourceIds)) {
          throw new ResultStudioRepositoryError(
            'replay_proof_cohort_incomplete',
            'Replay proof must cover the exact complete adopted Revision cohort.',
            { sourceRevisionIds: sourceIds, candidateArtifactRefs: sourceChangeSet.candidateArtifactRefs, proofSourceRevisionIds: proofSourceIds }
          );
        }
        const normalizedProofs = [];
        const replayChangeSetIds = new Set();
        const replayRevisionIds = new Set();
        for (const proof of proofs) {
          const source = sourceCohort.find((revision) => revision.revisionId === proof.sourceRevisionId);
          const replay = api.getRevision(proof.replayRevisionId);
          if (!source || !replay || replay.projectId !== projectId || replay.revisionId === source.revisionId
              || replay.artifactFamilyId !== source.artifactFamilyId || replay.artifactId !== source.artifactId
              || !replay.parentRevisionIds.includes(source.revisionId)
              || replay.validationStatus === 'blocked'
              || replay.toolJobId !== proof.replayToolJobId || replay.toolJobId === source.toolJobId
              || proof.sourceOutputHash !== source.outputHash
              || proof.replayOutputHash !== replay.outputHash
              || proof.sourceOutputHash !== proof.replayOutputHash
              || !SHA256_PATTERN.test(String(proof.sourceOutputHash || ''))) {
            throw new ResultStudioRepositoryError(
              'replay_proof_output_mismatch',
              'Replay proof does not resolve to an independent byte-identical Revision output.',
              { sourceRevisionId: proof && proof.sourceRevisionId, replayRevisionId: proof && proof.replayRevisionId }
            );
          }
          replayChangeSetIds.add(replay.changeSetId);
          if (replayRevisionIds.has(replay.revisionId)) {
            throw new ResultStudioRepositoryError('replay_proof_duplicate_revision', 'A replay Revision cannot prove more than one source output.');
          }
          replayRevisionIds.add(replay.revisionId);
          normalizedProofs.push({
            sourceRevisionId: source.revisionId,
            replayRevisionId: replay.revisionId,
            sourceToolJobId: source.toolJobId,
            replayToolJobId: replay.toolJobId,
            artifactFamilyId: source.artifactFamilyId,
            artifactId: source.artifactId,
            sourceOutputHash: source.outputHash,
            replayOutputHash: replay.outputHash,
            exactMatch: true,
          });
        }
        if (replayChangeSetIds.size !== 1) {
          throw new ResultStudioRepositoryError(
            'replay_proof_mixed_change_set',
            'One independent replay ChangeSet must reproduce the complete source cohort.'
          );
        }
        const [replayChangeSetId] = replayChangeSetIds;
        const replayChangeSet = api.getChangeSet(replayChangeSetId);
        const replayCohortIds = api.listRevisionsByChangeSet(replayChangeSetId).map((revision) => revision.revisionId);
        if (!replayChangeSet || replayChangeSet.projectId !== projectId
            || !['preview_ready', 'adopted'].includes(replayChangeSet.status)
            || !sameStringSet(replayCohortIds, replayChangeSet.candidateArtifactRefs)
            || !sameStringSet(replayCohortIds, [...replayRevisionIds])) {
          throw new ResultStudioRepositoryError(
            'replay_proof_candidate_incomplete',
            'Replay proof must come from one complete preview/adopted replay cohort.',
            { replayChangeSetId, replayRevisionIds: [...replayRevisionIds], candidateArtifactRefs: replayChangeSet && replayChangeSet.candidateArtifactRefs }
          );
        }
        normalizedProofs.sort((left, right) => left.sourceRevisionId.localeCompare(right.sourceRevisionId));
        const replayProof = {
          replayProofVersion: 1,
          replayPackageDigest,
          sourceChangeSetId: changeSetId,
          replayChangeSetId,
          exactMatch: true,
          outputs: normalizedProofs,
        };
        const existingProof = sourceChangeSet.validationSummary?.replayProof || null;
        if (existingProof && toJson(existingProof) !== toJson(replayProof)) {
          throw new ResultStudioRepositoryError(
            'replay_proof_conflict',
            'The adopted ChangeSet is already bound to a different replay proof.'
          );
        }
        for (const revision of sourceCohort) {
          if (!['available', 'verified'].includes(revision.reproducibilityStatus)) {
            throw new ResultStudioRepositoryError(
              'replay_proof_source_unavailable',
              'Every source Revision must have replay material available before verification.',
              { revisionId: revision.revisionId, reproducibilityStatus: revision.reproducibilityStatus }
            );
          }
          db.prepare(`UPDATE artifact_revisions SET reproducibility_status = 'verified'
              WHERE revision_id = ? AND project_id = ? AND change_set_id = ?`)
            .run(revision.revisionId, projectId, changeSetId);
          // BLOCK-377（S2 / G-09）——业务列 UPDATE 重算链哈希：reproducibility_status 在
          // 链载荷内，改列不重算=无痕篡改窗口。prev 用行内 prev_chain_hash（链结构不变，
          // 只重算本环）；is_current 指针位不在载荷内，无需重算。
          recomputeRevisionChainHash(db, revision.revisionId);
        }
        const validationSummary = { ...(sourceChangeSet.validationSummary || {}), replayProof };
        db.prepare('UPDATE scientific_change_sets SET validation_summary_json = ?, updated_at = ? WHERE change_set_id = ? AND status = ?')
          .run(toJson(validationSummary), nowIso(), changeSetId, 'adopted');
        if (typeof beforeCommit === 'function') {
          beforeCommit({ sourceChangeSet, sourceCohort, replayChangeSet, replayProof });
        }
        return { replayProof, idempotent: !!existingProof };
      });
      const result = apply();
      return {
        changeSet: api.getChangeSet(changeSetId),
        revisions: api.listRevisionsByChangeSet(changeSetId),
        replayProof: result.replayProof,
        idempotent: result.idempotent,
      };
    },
  });

  Object.assign(api, createRevisionReadMethods({ db }));
  Object.assign(api, createRefTransactionMethods({ db, api, immediateTransaction }));
  Object.assign(api, createLifecycleMethods({ db, api, transaction }));

  Object.assign(api, {
    listRevisionsByChangeSet(changeSetId) {
      return db.prepare('SELECT * FROM artifact_revisions WHERE change_set_id = ? ORDER BY revision_ordinal ASC')
        .all(changeSetId)
        .map(rowToRevision);
    },
  });

  Object.assign(api, createSelectionMethods({ db, api }));
  Object.assign(api, createCheckpointMethods({ db, api, transaction }));
  Object.assign(api, createRecoveryMethods({ db, api }));

  return api;
}


module.exports = {
  ResultStudioRepositoryError,
  createResultStudioRepository,
  CHANGE_SET_CLOSED_STATUSES,
  CHANGE_SET_SETTLED_STATUSES,
  // BLOCK-377（S2 / G-09）测试缝：链哈希重算钩子的单元面（与 _test 家族同模式）
  _test: { recomputeRevisionChainHash },
};
