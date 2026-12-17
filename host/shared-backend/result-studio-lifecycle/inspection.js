'use strict';

const fs = require('fs');
const path = require('path');
const { assessCheckpointConsistency, isSafeRelativePath } = require('../result-studio-contracts');
const { isPathContained } = require('../project-run-layout');
const {
  getResultStudioRuntimeLease,
  isResultStudioRuntimeLease,
  isResultStudioRuntimeLeaseOwnerAlive,
} = require('../result-studio-runtime-lease');
const {
  RESULT_STUDIO_LIFECYCLE_VERSION,
  ResultStudioLifecycleError,
  sha256,
  hashFile,
} = require('./internal');

// HOST-REFACTOR-F3 — 自 ../result-studio-lifecycle.js 原样搬运巡检/恢复/资格判定簇（零行为变化）。
const INTERNAL_RECOVERY_ITEMS = Symbol('resultStudioRecoveryItems');

function resolveWorkspaceFile(workspaceRoot, relativePath, { mustExist = true } = {}) {
  const root = fs.realpathSync(workspaceRoot);
  const target = path.resolve(root, String(relativePath || ''));
  if (!isPathContained(root, target)) throw new ResultStudioLifecycleError('path_escape', 'Result Studio path escaped the project workspace.');
  if (mustExist && !fs.existsSync(target)) throw new ResultStudioLifecycleError('file_missing', 'Result Studio file is missing.');
  if (!mustExist) return target;
  const real = fs.realpathSync(target);
  if (!isPathContained(root, real)) throw new ResultStudioLifecycleError('symlink_escape', 'Result Studio file resolves outside the project workspace.');
  return real;
}

function inspectRevisionIntegrity({ repository, adapter, workspaceRoot, projectId }) {
  const revisions = typeof repository.listAllProjectRevisions === 'function'
    ? repository.listAllProjectRevisions(projectId)
    : repository.listProjectRevisions(projectId);
  const issues = [];
  const expectedRevisionCount = typeof repository.countProjectRevisions === 'function'
    ? repository.countProjectRevisions(projectId)
    : revisions.length;
  if (!Number.isInteger(expectedRevisionCount)
      || expectedRevisionCount < 0
      || expectedRevisionCount !== revisions.length) {
    issues.push({
      revisionId: null,
      kind: 'revision_inventory_incomplete',
      blocking: true,
      expectedRevisionCount: Number.isInteger(expectedRevisionCount) ? expectedRevisionCount : null,
      inspectedRevisionCount: revisions.length,
    });
  }

  // 两次常量开销的子进程，替代每 revision 一到两次 revParse。
  // 逐个解析时实测约 20ms/revision，使该函数随项目历史线性增长并在约
  // 10 个 revision 处撞破 250ms 事件循环预算；上限是 5000 个 revision
  // （result-studio-repository.js:413-414），最坏情况约一万次 fork。
  const sourceCommits = adapter.resolveManyRefs(
    revisions.map((revision) => revision.sourceCommit).filter(Boolean),
  );
  const currentRefs = adapter.listRefs('refs/heads/petri/current/');

  for (const revision of revisions) {
    let actualHash = null;
    try { actualHash = hashFile(resolveWorkspaceFile(workspaceRoot, revision.outputPath)); } catch {
      issues.push({ revisionId: revision.revisionId, kind: 'artifact_missing', blocking: true });
      continue;
    }
    if (!revision.outputHash || actualHash !== revision.outputHash) {
      issues.push({ revisionId: revision.revisionId, kind: 'artifact_hash_drift', blocking: true });
    }
    if (revision.sourceCommit && !sourceCommits.get(revision.sourceCommit)) {
      issues.push({ revisionId: revision.revisionId, kind: 'source_commit_missing', blocking: true });
    }
    if (revision.isCurrent) {
      const ref = `refs/heads/petri/current/${revision.artifactFamilyId}`;
      // listRefs 只返回存在的 ref；缺失即为 null，与 revParse 语义一致。
      const actual = currentRefs.get(ref) || null;
      if (actual !== revision.sourceCommit) {
        issues.push({ revisionId: revision.revisionId, kind: actual ? 'current_ref_drift' : 'current_ref_missing', blocking: !!actual, recoverable: !actual, ref });
      }
    }
  }
  return {
    revisionCount: Number.isInteger(expectedRevisionCount) && expectedRevisionCount >= 0
      ? expectedRevisionCount
      : revisions.length,
    inspectedRevisionCount: revisions.length,
    issues,
    intact: issues.length === 0,
  };
}

function sameStringSet(left, right) {
  const a = [...new Set((left || []).filter(Boolean))].sort();
  const b = [...new Set((right || []).filter(Boolean))].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function isStaleRuntimeCheckpoint(checkpoint, runtimeLease) {
  if (!checkpoint || !isResultStudioRuntimeLease(runtimeLease)) return false;
  const checkpointLease = checkpoint.pendingPreview?.runtimeLease;
  if (isResultStudioRuntimeLease(checkpointLease)
      && checkpointLease.instanceId === runtimeLease.instanceId) return false;
  if (isResultStudioRuntimeLease(checkpointLease)) {
    const ownerAlive = isResultStudioRuntimeLeaseOwnerAlive(checkpointLease);
    if (ownerAlive === true) return false;
    if (ownerAlive === false) return true;
  }
  const checkpointTime = Date.parse(checkpoint.updatedAt || '');
  const runtimeStart = Date.parse(runtimeLease.startedAt || '');
  return Number.isFinite(checkpointTime) && Number.isFinite(runtimeStart) && checkpointTime < runtimeStart;
}

function runtimeCheckpointOwnership(checkpoint, runtimeLease) {
  if (!checkpoint) return 'missing';
  if (!isResultStudioRuntimeLease(runtimeLease)) return 'unproven';
  const checkpointLease = checkpoint.pendingPreview?.runtimeLease;
  if (isResultStudioRuntimeLease(checkpointLease)) {
    if (checkpointLease.instanceId === runtimeLease.instanceId) return 'current';
    return isStaleRuntimeCheckpoint(checkpoint, runtimeLease) ? 'stale' : 'external';
  }
  return isStaleRuntimeCheckpoint(checkpoint, runtimeLease) ? 'stale' : 'unproven';
}

function revisionGitPath(relativePath, gitPathPrefix = '') {
  if (!isSafeRelativePath(relativePath)) return null;
  const prefix = String(gitPathPrefix || '').replace(/^\/+|\/+$/g, '');
  return prefix ? path.posix.join(prefix, relativePath) : relativePath;
}

function sourceMaterialProvesRevision(adapter, revision, gitPathPrefix = '') {
  const sourceRef = revision.sourceScriptRef;
  const sourcePath = revisionGitPath(sourceRef?.relativePath, gitPathPrefix);
  const parametersPath = revisionGitPath(revision.parametersRef, gitPathPrefix);
  if (!sourcePath || !sourceRef?.sha256 || sourceRef.artifactId !== revision.artifactId
      || !parametersPath || !revision.parametersHash) return false;
  try {
    const source = adapter.showFile({ ref: revision.sourceCommit, filePath: sourcePath });
    const parameters = adapter.showFile({ ref: revision.sourceCommit, filePath: parametersPath });
    return typeof source === 'string'
      && typeof parameters === 'string'
      && sha256(source) === sourceRef.sha256
      && sha256(parameters) === revision.parametersHash;
  } catch {
    return false;
  }
}

function formalCohortMatches(revisions, validationSummary) {
  const actual = revisions.map((revision) => ({
    toolJobId: revision.toolJobId,
    artifactId: revision.artifactId,
    outputHash: revision.outputHash,
  })).sort((left, right) => `${left.toolJobId}\0${left.artifactId}`.localeCompare(`${right.toolJobId}\0${right.artifactId}`));
  const declared = Array.isArray(validationSummary?.formalArtifactCohort)
    ? validationSummary.formalArtifactCohort.map((entry) => ({
      toolJobId: entry?.toolJobId,
      artifactId: entry?.artifactId,
      outputHash: entry?.outputHash,
    })).sort((left, right) => `${left.toolJobId}\0${left.artifactId}`.localeCompare(`${right.toolJobId}\0${right.artifactId}`))
    : [];
  return actual.length > 0 && actual.length === declared.length
    && actual.every((entry, index) => entry.toolJobId === declared[index].toolJobId
      && entry.artifactId === declared[index].artifactId
      && entry.outputHash === declared[index].outputHash);
}

function jobProvesRevision(job, revision, projectId) {
  if (!job || !['completed', 'done'].includes(String(job.status || '').toLowerCase())
      || String(job.id || '') !== revision.toolJobId
      || String(job.project_id || job.projectId || '') !== projectId
      || job.result?.artifactTruth?.status !== 'valid'
      || job.result?.artifactTruth?.blocking === true) return false;
  const executionProvenance = job.result?.executionProvenance;
  if (executionProvenance?.toolJobId !== revision.toolJobId
      || String(executionProvenance?.projectId || '') !== projectId
      || executionProvenance?.script?.sha256 !== revision.sourceScriptRef?.sha256) return false;
  const artifacts = (job.result?.artifacts || []).filter((item) => item?.id === revision.artifactId);
  const provenance = (executionProvenance?.artifacts || [])
    .filter((item) => item?.id === revision.artifactId);
  return artifacts.length === 1
    && provenance.length === 1
    && artifacts[0].sha256 === revision.outputHash
    && provenance[0].sha256 === revision.outputHash;
}

function qualifyPendingPreview({ item, revisions, candidateCommit, projectId, getToolJob, adapter, gitPathPrefix }) {
  const revisionIds = revisions.map((revision) => revision.revisionId);
  const jobIds = revisions.map((revision) => revision.toolJobId);
  const reasons = [];
  if (!candidateCommit || candidateCommit !== item.candidateCommit) reasons.push('candidate_ref_incomplete');
  if (revisions.length === 0 || !sameStringSet(revisionIds, item.candidateArtifactRefs)) reasons.push('revision_cohort_incomplete');
  if (revisions.some((revision) => revision.sourceCommit !== candidateCommit)) reasons.push('revision_source_commit_incomplete');
  if (!sameStringSet(jobIds, item.jobRefs)) reasons.push('job_cohort_incomplete');
  if (Number(item.validationSummary?.formalArtifactCount) !== revisions.length) reasons.push('formal_artifact_count_incomplete');
  if (!formalCohortMatches(revisions, item.validationSummary)) reasons.push('formal_artifact_cohort_incomplete');
  if (revisions.some((revision) => revision.validationStatus !== 'valid')) reasons.push('revision_validation_incomplete');
  if (revisions.some((revision) => !sourceMaterialProvesRevision(adapter, revision, gitPathPrefix))) {
    reasons.push('revision_source_material_incomplete');
  }
  if (typeof getToolJob !== 'function'
      || revisions.some((revision) => !jobProvesRevision(getToolJob(revision.toolJobId), revision, projectId))) {
    reasons.push('job_artifact_truth_incomplete');
  }
  return { qualified: reasons.length === 0, reasons };
}

function qualifyRunningRecovery({ item, revisions, candidateCommit, checkpoint, projectId, getToolJob, adapter, gitPathPrefix }) {
  if (revisions.length === 0) {
    return { complete: false, contradictory: false, reasons: ['candidate_revision_absent'] };
  }
  const revisionIds = revisions.map((revision) => revision.revisionId);
  const jobIds = [...new Set(revisions.map((revision) => revision.toolJobId))];
  const reasons = [];
  if (!candidateCommit) reasons.push('recovery_candidate_ref_missing');
  if (!checkpoint?.candidateCommit || checkpoint.candidateCommit !== candidateCommit) reasons.push('recovery_candidate_checkpoint_drift');
  if (item.candidateCommit && item.candidateCommit !== candidateCommit) reasons.push('recovery_candidate_change_set_drift');
  if (!sameStringSet(checkpoint?.pendingPreview?.revisionIds, revisionIds)) reasons.push('recovery_revision_cohort_drift');
  if (!sameStringSet(checkpoint?.jobRefs, jobIds)) reasons.push('recovery_job_cohort_drift');
  if (revisions.some((revision) => revision.sourceCommit !== candidateCommit)) reasons.push('recovery_revision_source_drift');
  if (revisions.some((revision) => revision.validationStatus !== 'valid')) reasons.push('recovery_revision_validation_drift');
  if (revisions.some((revision) => !sourceMaterialProvesRevision(adapter, revision, gitPathPrefix))) {
    reasons.push('recovery_revision_source_material_drift');
  }
  if (typeof getToolJob !== 'function'
      || revisions.some((revision) => !jobProvesRevision(getToolJob(revision.toolJobId), revision, projectId))) {
    reasons.push('recovery_job_artifact_truth_drift');
  }
  return { complete: reasons.length === 0, contradictory: reasons.length > 0, reasons };
}

function checkpointMatchesPreview({ checkpoint, item, revisionIds }) {
  return checkpoint?.changeSetStatus === 'preview_ready'
    && checkpoint.candidateCommit === item.candidateCommit
    && checkpoint.pendingPreview?.stage === 'preview_ready'
    && sameStringSet(checkpoint.pendingPreview?.revisionIds, revisionIds)
    && sameStringSet(checkpoint.jobRefs, item.jobRefs);
}

function publicCheckpointProjection(checkpoint) {
  if (!checkpoint) return null;
  return {
    changeSetStatus: checkpoint.changeSetStatus,
    pendingPreview: checkpoint.pendingPreview ? {
      stage: checkpoint.pendingPreview.stage || null,
      recovery: checkpoint.pendingPreview.recovery || null,
      revisionCount: Array.isArray(checkpoint.pendingPreview.revisionIds)
        ? checkpoint.pendingPreview.revisionIds.length
        : 0,
    } : null,
    updatedAt: checkpoint.updatedAt,
  };
}

function inspectResultStudioWorkspace({
  repository,
  adapter,
  workspaceRoot,
  projectId,
  conversationId = null,
  runtimeLease = getResultStudioRuntimeLease(),
  getToolJob = null,
  gitPathPrefix = '',
} = {}) {
  if (!repository || !adapter || !workspaceRoot || !projectId) {
    throw new ResultStudioLifecycleError('lifecycle_dependencies_missing', 'Repository, adapter, workspace and project are required.');
  }
  const checkpoint = repository.getLatestCheckpoint({ projectId, conversationId });
  const checkpointIntegrity = checkpoint
    ? repository.verifyCheckpointIntegrity(checkpoint.checkpointId)
    : { status: 'unavailable', matches: false };
  const changeSet = checkpoint?.changeSetId ? repository.getChangeSet(checkpoint.changeSetId) : null;
  const candidateRef = changeSet ? adapter.revParse(changeSet.workingBranchRef) : null;
  const currentRevisionIds = repository.listCurrentRevisions(projectId).map((revision) => revision.revisionId);
  const consistency = checkpointIntegrity.matches
    ? assessCheckpointConsistency({
      checkpoint,
      gitHeadCommit: candidateRef,
      changeSetStatus: changeSet?.status || null,
      currentRevisionIds,
    })
    : { status: checkpoint ? 'checkpoint_corrupt' : 'unavailable', drift: [], recoverable: false };
  const revisionIntegrity = inspectRevisionIntegrity({ repository, adapter, workspaceRoot, projectId });
  const activeRefTransactions = typeof repository.listActiveRefTransactions === 'function'
    ? repository.listActiveRefTransactions(projectId)
    : [];
  const checkpointByChangeSet = new Map();
  for (const item of repository.listProjectCheckpoints(projectId)) {
    if (item.changeSetId && !checkpointByChangeSet.has(item.changeSetId)) {
      checkpointByChangeSet.set(item.changeSetId, item);
    }
  }
  const pending = repository.findInterruptedChangeSets(projectId).map(({ changeSet: item, recovery }) => {
    const itemCheckpoint = checkpointByChangeSet.get(item.changeSetId) || null;
    const revisions = repository.listRevisionsByChangeSet(item.changeSetId);
    const revisionIds = revisions.map((revision) => revision.revisionId);
    const candidateCommit = adapter.revParse(item.workingBranchRef);
    const runtimeOwnership = runtimeCheckpointOwnership(itemCheckpoint, runtimeLease);
    const staleRuntime = runtimeOwnership === 'stale';
    const itemCheckpointIntegrity = itemCheckpoint
      ? repository.verifyCheckpointIntegrity(itemCheckpoint.checkpointId)
      : { status: 'unavailable', matches: false };
    const previewQualification = item.status === 'preview_ready'
      ? qualifyPendingPreview({ item, revisions, candidateCommit, projectId, getToolJob, adapter, gitPathPrefix })
      : null;
    const runningQualification = item.status === 'running'
      ? qualifyRunningRecovery({ item, revisions, candidateCommit, checkpoint: itemCheckpoint, projectId, getToolJob, adapter, gitPathPrefix })
      : null;
    const itemConsistency = itemCheckpointIntegrity.matches
      ? assessCheckpointConsistency({
        checkpoint: itemCheckpoint,
        gitHeadCommit: candidateCommit,
        changeSetStatus: item.status,
        currentRevisionIds,
      })
      : { status: itemCheckpoint ? 'checkpoint_corrupt' : 'unavailable', drift: [], recoverable: false };
    const previewCheckpointComplete = item.status === 'preview_ready'
      && checkpointMatchesPreview({ checkpoint: itemCheckpoint, item, revisionIds });
    const previewNeedsCheckpointReconciliation = item.status === 'preview_ready'
      && previewQualification.qualified
      && itemCheckpointIntegrity.matches
      && staleRuntime
      && !previewCheckpointComplete;
    return {
      changeSetId: item.changeSetId,
      status: item.status,
      recovery,
      candidateCommit,
      revisionIds,
      checkpointStage: itemCheckpoint?.pendingPreview?.stage || null,
      preservedRevisionCount: revisionIds.length,
      staleRuntime,
      runtimeOwnership,
      checkpoint: itemCheckpoint,
      checkpointIntegrity: itemCheckpointIntegrity,
      checkpointConsistency: itemConsistency,
      previewQualification,
      runningQualification,
      previewCheckpointComplete,
      previewNeedsCheckpointReconciliation,
    };
  });
  // A valid preview is durable product state awaiting an explicit user choice,
  // not a crash interruption. Mixing these states left the recovery button
  // permanently visible even after a successful repair.
  const interrupted = pending.filter((item) => (
    item.status !== 'preview_ready' && item.staleRuntime
  ) || item.previewNeedsCheckpointReconciliation);
  const activeOperations = pending.filter((item) => (
    item.status !== 'preview_ready' && ['current', 'external'].includes(item.runtimeOwnership)
  ) || (
    item.status === 'preview_ready'
      && item.previewQualification.qualified
      && item.checkpointIntegrity.matches
      && !item.previewCheckpointComplete
      && !item.staleRuntime
  ));
  const pendingDecisions = pending.filter((item) => item.status === 'preview_ready'
    && item.previewQualification.qualified
    && item.previewCheckpointComplete);
  const pendingIssues = pending
    .filter((item) => item.status === 'preview_ready' && !item.previewQualification.qualified)
    .flatMap((item) => item.previewQualification.reasons.map((kind) => ({ kind })));
  for (const item of pending) {
    if (!item.checkpointIntegrity.matches) {
      pendingIssues.push({
        kind: item.checkpoint
          ? item.status === 'preview_ready' ? 'preview_checkpoint_corrupt' : 'recovery_checkpoint_corrupt'
          : item.status === 'preview_ready' ? 'preview_checkpoint_missing' : 'recovery_checkpoint_missing',
      });
    }
    if (item.checkpointIntegrity.matches && item.runtimeOwnership === 'unproven') {
      pendingIssues.push({ kind: 'recovery_runtime_ownership_unproven' });
    }
    const dangerousCheckpointDrift = item.checkpointConsistency?.drift?.some(
      (drift) => drift.kind === 'git_commit_drift' || drift.kind === 'revision_set_drift'
    );
    if (dangerousCheckpointDrift) pendingIssues.push({ kind: 'recovery_checkpoint_state_drift' });
    if (item.status === 'running' && item.staleRuntime && item.runningQualification?.contradictory) {
      pendingIssues.push(...item.runningQualification.reasons.map((kind) => ({ kind })));
    }
  }
  const uniquePendingIssues = [...new Map(pendingIssues.map((issue) => [issue.kind, issue])).values()];
  const blocked = consistency.status === 'partial_adopt_detected' || consistency.status === 'checkpoint_corrupt'
    || revisionIntegrity.issues.some((issue) => issue.blocking)
    || uniquePendingIssues.length > 0;
  const projectPending = (items) => items.map((item) => ({
    status: item.status,
    recovery: item.recovery,
    checkpointStage: item.checkpointStage,
    preservedRevisionCount: item.preservedRevisionCount,
  }));
  const report = {
    lifecycleVersion: RESULT_STUDIO_LIFECYCLE_VERSION,
    projectId,
    checkpoint: publicCheckpointProjection(checkpoint),
    checkpointIntegrity: { status: checkpointIntegrity.status, matches: checkpointIntegrity.matches },
    consistency: {
      status: consistency.status,
      recoverable: consistency.recoverable,
      drift: (consistency.drift || []).map((item) => ({ kind: item.kind })),
    },
    revisionIntegrity: {
      revisionCount: revisionIntegrity.revisionCount,
      intact: revisionIntegrity.intact,
      issues: revisionIntegrity.issues.map((item) => ({
        kind: item.kind,
        blocking: item.blocking === true,
        recoverable: item.recoverable === true,
      })),
    },
    interrupted: projectPending(interrupted),
    activeOperations: projectPending(activeOperations),
    pendingDecisions: projectPending(pendingDecisions),
    pendingIssues: uniquePendingIssues,
    refTransitions: { activeCount: activeRefTransactions.length },
    status: blocked
      ? 'blocked'
      : interrupted.length > 0
        || revisionIntegrity.issues.some((issue) => issue.recoverable)
        || activeRefTransactions.length > 0
        ? 'recovery_available'
        : 'ready',
  };
  Object.defineProperty(report, INTERNAL_RECOVERY_ITEMS, { value: pending });
  return report;
}

module.exports = {
  INTERNAL_RECOVERY_ITEMS,
  resolveWorkspaceFile,
  inspectResultStudioWorkspace,
};
