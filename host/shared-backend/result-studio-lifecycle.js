'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  getResultStudioRuntimeLease,
  isResultStudioRuntimeLease,
} = require('./result-studio-runtime-lease');
const { recoverActiveRefTransactions } = require('./result-ref-transaction');
const {
  resolveWorkspaceAnchor,
  ensurePrivateDirectory,
  inspectPrivateDirectory,
  inspectPrivateEntry,
  renamePrivateEntrySync,
  removePrivatePathSync,
} = require('./result-studio-private-path');

// BLOCK-92 Wave C-7 — 共享常量/原语与 GC、候选表分页簇外迁
// （./result-studio-lifecycle/{internal,gc,table-page}.js，纯搬运零行为变化）。
// HOST-REFACTOR-F3 — 巡检/恢复/资格判定簇外迁至 ./result-studio-lifecycle/inspection.js。
const {
  RESULT_STUDIO_LIFECYCLE_VERSION,
  ZERO_OID,
  MAX_STORAGE_FILES,
  DEFAULT_MAX_PREVIEW_MEMORY_BYTES,
  DARWIN_APFS_FS_TYPE,
  ResultStudioLifecycleError,
  guardPrivatePath,
  sha256,
  hashFile,
} = require('./result-studio-lifecycle/internal');
const {
  executeResultStudioGc,
  planResultStudioGc,
} = require('./result-studio-lifecycle/gc');
const { readTablePage } = require('./result-studio-lifecycle/table-page');
const {
  INTERNAL_RECOVERY_ITEMS,
  resolveWorkspaceFile,
  inspectResultStudioWorkspace,
} = require('./result-studio-lifecycle/inspection');

function applyRecoveredTransition({ repository, input, interrupted, changeSet, transition, stage, recovery, revisionIds = [] }) {
  const checkpoint = interrupted.checkpoint
    || repository.listProjectCheckpoints(input.projectId).find((item) => item.changeSetId === changeSet.changeSetId);
  if (!checkpoint || !interrupted.checkpointIntegrity?.matches) {
    throw new ResultStudioLifecycleError('recovery_checkpoint_unavailable', 'Recovery checkpoint is unavailable or corrupt.');
  }
  const candidateCommit = transition.candidateCommit === undefined
    ? changeSet.candidateCommit
    : transition.candidateCommit;
  const jobRefs = transition.jobRefs === undefined ? changeSet.jobRefs : transition.jobRefs;
  return repository.applyRecoveryTransition({
    transition,
    expectedChangeSetStatus: changeSet.status,
    expectedCheckpointHash: checkpoint.checkpointHash,
    checkpoint: {
      checkpointId: checkpoint.checkpointId,
      projectId: input.projectId,
      conversationId: checkpoint.conversationId || input.conversationId || null,
      baseCommit: changeSet.baseCommit,
      candidateCommit: candidateCommit || null,
      changeSetId: changeSet.changeSetId,
      changeSetStatus: transition.to,
      currentRevisionIds: repository.listCurrentRevisions(input.projectId).map((revision) => revision.revisionId),
      selectionId: checkpoint.selectionId || null,
      pendingPreview: {
        stage,
        recovery,
        revisionIds,
        runtimeLease: input.runtimeLease,
      },
      jobRefs,
      loopRefs: checkpoint.loopRefs,
    },
  });
}

function recoverResultStudioWorkspace(input = {}, dependencies = {}) {
  const { repository, adapter, getToolJob } = dependencies;
  const runtimeLease = isResultStudioRuntimeLease(input.runtimeLease)
    ? input.runtimeLease
    : getResultStudioRuntimeLease();
  const recoveryInput = { ...input, runtimeLease };
  const before = inspectResultStudioWorkspace({ ...recoveryInput, repository, adapter, getToolJob });
  const refRecovery = typeof repository.listActiveRefTransactions === 'function'
    ? recoverActiveRefTransactions({ projectId: input.projectId, runtimeLease }, { repository, adapter })
    : { repaired: [], blocked: [] };
  const repaired = [...refRecovery.repaired];
  const working = refRecovery.repaired.length > 0 || refRecovery.blocked.length > 0
    ? inspectResultStudioWorkspace({ ...recoveryInput, repository, adapter, getToolJob })
    : before;
  if (refRecovery.blocked.length > 0 || working.status === 'blocked') {
    return {
      recovered: repaired.length > 0,
      repaired,
      refTransitionIssues: refRecovery.blocked.map((issue) => ({ kind: issue.kind })),
      before,
      after: working,
    };
  }
  const interruptedItems = (working[INTERNAL_RECOVERY_ITEMS] || []).filter((item) => (
    item.status !== 'preview_ready' && item.staleRuntime
  ) || item.previewNeedsCheckpointReconciliation);

  for (const interrupted of interruptedItems) {
    const changeSet = repository.getChangeSet(interrupted.changeSetId);
    if (!changeSet) continue;
    if (interrupted.status === 'preview_ready') {
      const revisions = repository.listRevisionsByChangeSet(interrupted.changeSetId);
      applyRecoveredTransition({
        repository, input: recoveryInput,
        interrupted,
        changeSet,
        transition: { changeSetId: changeSet.changeSetId, to: 'preview_ready' },
        stage: 'preview_ready',
        recovery: 'awaiting_user_decision',
        revisionIds: revisions.map((revision) => revision.revisionId),
      });
      repaired.push({ repair: 'preview_checkpoint_reconciled' });
      continue;
    }
    if (interrupted.status === 'draft') {
      const transition = {
        changeSetId: changeSet.changeSetId,
        to: 'abandoned',
        reason: 'restart_before_execution',
        candidateCommit: interrupted.candidateCommit || undefined,
        validationSummary: {
          recovery: 'draft_closed_after_restart',
          checkpointStage: interrupted.checkpointStage,
          preservedRevisionCount: interrupted.preservedRevisionCount,
        },
      };
      applyRecoveredTransition({
        repository, input: recoveryInput,
        interrupted,
        changeSet,
        transition,
        stage: 'abandoned',
        recovery: 'draft_closed_after_restart',
      });
      repaired.push({ repair: 'draft_to_abandoned' });
      continue;
    }
    if (interrupted.status !== 'running') continue;
    const revisions = repository.listRevisionsByChangeSet(interrupted.changeSetId);
    const previewComplete = interrupted.runningQualification?.complete === true;
    if (previewComplete) {
      const transition = {
        changeSetId: changeSet.changeSetId,
        to: 'preview_ready',
        candidateCommit: interrupted.candidateCommit,
        jobRefs: [...new Set(revisions.map((revision) => revision.toolJobId))],
        candidateArtifactRefs: revisions.map((revision) => revision.revisionId),
        validationSummary: {
          recoveredAfterRestart: true,
          artifactTruthStatus: 'valid',
          formalArtifactCount: revisions.length,
          formalArtifactCohort: revisions.map((revision) => ({
            toolJobId: revision.toolJobId,
            artifactId: revision.artifactId,
            outputHash: revision.outputHash,
          })),
        },
      };
      applyRecoveredTransition({
        repository, input: recoveryInput,
        interrupted,
        changeSet,
        transition,
        stage: 'preview_ready',
        recovery: 'awaiting_user_decision',
        revisionIds: revisions.map((revision) => revision.revisionId),
      });
      repaired.push({ repair: 'running_to_preview_ready' });
      continue;
    }
    const transition = {
      changeSetId: changeSet.changeSetId,
      to: 'validation_failed',
      reason: 'restart_without_complete_preview',
      candidateCommit: interrupted.candidateCommit || undefined,
      validationSummary: {
        recovery: 'incomplete_attempt_closed_after_restart',
        checkpointStage: interrupted.checkpointStage,
        preservedRevisionCount: revisions.length,
        candidateCommitPresent: !!interrupted.candidateCommit,
        checkpointCohortComplete: false,
        completedArtifactTruth: false,
      },
    };
    applyRecoveredTransition({
      repository, input: recoveryInput,
      interrupted,
      changeSet,
      transition,
      stage: 'failed',
      recovery: 'incomplete_attempt_closed_after_restart',
      revisionIds: revisions.map((revision) => revision.revisionId),
    });
    repaired.push({ repair: 'running_to_validation_failed' });
  }

  for (const revision of repository.listCurrentRevisions(input.projectId)) {
    const ref = `refs/heads/petri/current/${revision.artifactFamilyId}`;
    if (!adapter.revParse(ref) && revision.sourceCommit && adapter.revParse(revision.sourceCommit)) {
      adapter.updateRefCas({ ref, newCommit: revision.sourceCommit, expectedOld: ZERO_OID });
      repaired.push({ repair: 'restored_missing_current_ref' });
    }
  }
  const after = inspectResultStudioWorkspace({ ...recoveryInput, repository, adapter, getToolJob });
  return {
    recovered: repaired.length > 0,
    repaired,
    refTransitionIssues: [],
    before,
    after,
  };
}

function walkSize(root, maxFiles = MAX_STORAGE_FILES) {
  if (!fs.existsSync(root)) return { bytes: 0, files: 0, truncated: false };
  const stack = [root];
  let bytes = 0;
  let files = 0;
  while (stack.length > 0 && files < maxFiles) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) { bytes += fs.statSync(full).size; files += 1; }
      if (files >= maxFiles) break;
    }
  }
  return { bytes, files, truncated: stack.length > 0 || files >= maxFiles };
}

function inspectResultStudioStorage({ repository, workspaceRoot, projectId } = {}) {
  if (!repository || !workspaceRoot || !projectId) throw new ResultStudioLifecycleError('storage_dependencies_missing', 'Repository, workspace and project are required.');
  const revisions = repository.listProjectRevisions(projectId);
  const groups = new Map();
  let logicalArtifactBytes = 0;
  for (const revision of revisions) {
    try {
      const file = resolveWorkspaceFile(workspaceRoot, revision.outputPath);
      const stat = fs.statSync(file);
      const digest = revision.outputHash || hashFile(file);
      logicalArtifactBytes += stat.size;
      const group = groups.get(digest) || { sha256: digest, bytes: stat.size, revisionIds: [], paths: [] };
      group.revisionIds.push(revision.revisionId);
      group.paths.push(revision.outputPath);
      groups.set(digest, group);
    } catch { /* integrity report owns missing files */ }
  }
  const duplicateGroups = [...groups.values()].filter((group) => group.paths.length > 1);
  const uniqueArtifactBytes = [...groups.values()].reduce((sum, group) => sum + group.bytes, 0);
  const privateRoot = guardPrivatePath(() => inspectPrivateDirectory(
    workspaceRoot,
    ['.petri', 'revision'],
    { allowMissing: true },
  ));
  const privateStorage = privateRoot
    ? walkSize(privateRoot)
    : { bytes: 0, files: 0, truncated: false };
  return {
    storageSummaryVersion: 1,
    revisionCount: revisions.length,
    contentObjectCount: groups.size,
    logicalArtifactBytes,
    uniqueArtifactBytes,
    deduplicableBytes: Math.max(0, logicalArtifactBytes - uniqueArtifactBytes),
    duplicateGroupCount: duplicateGroups.length,
    duplicateGroups: duplicateGroups.slice(0, 100).map((group) => ({ sha256: group.sha256, bytes: group.bytes, revisionCount: group.revisionIds.length })),
    privateStorage,
    gitTextStorage: 'git_object_database_content_addressed',
  };
}

function planArtifactDeduplication(input = {}, dependencies = {}) {
  const summary = inspectResultStudioStorage({ repository: dependencies.repository, workspaceRoot: input.workspaceRoot, projectId: input.projectId });
  const revisions = dependencies.repository.listProjectRevisions(input.projectId);
  const byHash = new Map();
  for (const revision of revisions) {
    if (!revision.outputHash) continue;
    const group = byHash.get(revision.outputHash) || [];
    group.push({ revisionId: revision.revisionId, outputPath: revision.outputPath });
    byHash.set(revision.outputHash, group);
  }
  const groups = [...byHash.entries()].filter(([, entries]) => entries.length > 1).map(([digest, entries]) => ({ digest, entries }));
  const token = sha256(`${input.projectId}\0${groups.map((group) => `${group.digest}:${group.entries.map((entry) => entry.outputPath).sort().join(',')}`).sort().join('\n')}`);
  return {
    dedupPlanVersion: 1,
    projectId: input.projectId,
    mode: 'dry_run',
    planToken: token,
    groups,
    deduplicableBytes: summary.deduplicableBytes,
    sourceDataTouched: false,
    artifactContentChanged: false,
  };
}

function isSameDarwinApfsVolume(sourcePath, targetPath) {
  if (process.platform !== 'darwin' || typeof fs.statfsSync !== 'function') return false;
  const sourceStat = fs.statSync(sourcePath);
  const targetDirectoryStat = fs.statSync(path.dirname(targetPath));
  const sourceFs = fs.statfsSync(sourcePath);
  const targetFs = fs.statfsSync(path.dirname(targetPath));
  return sourceStat.dev === targetDirectoryStat.dev
    && sourceFs.type === DARWIN_APFS_FS_TYPE
    && targetFs.type === DARWIN_APFS_FS_TYPE;
}

function removeFailedCloneTarget(targetPath) {
  let stat;
  try {
    stat = fs.lstatSync(targetPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new ResultStudioLifecycleError(
      'dedup_temporary_path_unsafe',
      'Deduplication temporary output is not a regular non-symlink file.',
    );
  }
  fs.rmSync(targetPath, { force: false });
}

function copyFileCopyOnWrite(sourcePath, targetPath) {
  const cloneFlag = fs.constants.COPYFILE_FICLONE_FORCE;
  const exclusiveFlag = fs.constants.COPYFILE_EXCL || 0;
  if (typeof cloneFlag === 'number') {
    try {
      fs.copyFileSync(sourcePath, targetPath, cloneFlag | exclusiveFlag);
      return 'copyfile_ficlone_force';
    } catch (error) {
      removeFailedCloneTarget(targetPath);
      if (error?.code !== 'ENOSYS') {
        throw new ResultStudioLifecycleError(
          'dedup_copy_on_write_unavailable',
          'Safe copy-on-write deduplication is unavailable on this filesystem.',
          { platform: process.platform, causeCode: error?.code || 'copyfile_ficlone_force_failed' },
        );
      }
    }
  }
  // Darwin's Node binding exposes FORCE but currently returns ENOSYS. On a
  // proven same-volume APFS target, the non-force flag maps to clonefile(2).
  const apfsCloneFlag = fs.constants.COPYFILE_FICLONE;
  if (typeof apfsCloneFlag === 'number' && isSameDarwinApfsVolume(sourcePath, targetPath)) {
    try {
      fs.copyFileSync(sourcePath, targetPath, apfsCloneFlag | exclusiveFlag);
      return 'copyfile_ficlone_apfs';
    } catch (error) {
      removeFailedCloneTarget(targetPath);
      throw new ResultStudioLifecycleError(
        'dedup_copy_on_write_unavailable',
        'Safe copy-on-write deduplication is unavailable on this APFS volume.',
        { platform: process.platform, causeCode: error?.code || 'copyfile_ficlone_apfs_failed' },
      );
    }
  }
  throw new ResultStudioLifecycleError(
    'dedup_copy_on_write_unavailable',
    'Safe copy-on-write deduplication is unavailable on this platform or filesystem.',
    { platform: process.platform, causeCode: 'copy_on_write_clone_not_supported' },
  );
}

function sameFileIdentity(leftPath, rightPath) {
  const left = fs.statSync(leftPath);
  const right = fs.statSync(rightPath);
  return left.dev === right.dev && left.ino === right.ino;
}

function executeArtifactDeduplication(input = {}, dependencies = {}) {
  const plan = planArtifactDeduplication(input, dependencies);
  if (!input.planToken || input.planToken !== plan.planToken) throw new ResultStudioLifecycleError('dedup_plan_stale', 'Deduplication plan token is missing or stale.');
  const workspaceRoot = guardPrivatePath(() => resolveWorkspaceAnchor(input.workspaceRoot));
  const objectRootComponents = ['.petri', 'result-objects', 'sha256'];
  guardPrivatePath(() => ensurePrivateDirectory(workspaceRoot, objectRootComponents));
  const cloned = [];
  const clonePrimitives = new Set();
  for (const group of plan.groups) {
    const files = group.entries.map((entry) => resolveWorkspaceFile(workspaceRoot, entry.outputPath));
    if (files.some((file) => hashFile(file) !== group.digest)) throw new ResultStudioLifecycleError('dedup_artifact_drift', 'Artifact changed after deduplication planning.');
    const objectDirComponents = [...objectRootComponents, group.digest.slice(0, 2)];
    const objectComponents = [...objectDirComponents, group.digest];
    const objectDir = guardPrivatePath(() => ensurePrivateDirectory(workspaceRoot, objectDirComponents));
    let objectEntry = guardPrivatePath(() => inspectPrivateEntry(
      workspaceRoot,
      objectComponents,
      { allowMissing: true, kind: 'file' },
    ));
    if (!objectEntry || files.some((file) => sameFileIdentity(file, objectEntry.path))) {
      const temporaryName = `.petri-object-${crypto.randomUUID()}`;
      const temporaryComponents = [...objectDirComponents, temporaryName];
      const temporaryObject = path.join(objectDir, temporaryName);
      try {
        clonePrimitives.add(copyFileCopyOnWrite(files[0], temporaryObject));
        const verifiedTemporary = guardPrivatePath(() => inspectPrivateEntry(
          workspaceRoot,
          temporaryComponents,
          { kind: 'file' },
        ));
        if (hashFile(verifiedTemporary.path) !== group.digest) throw new ResultStudioLifecycleError('dedup_object_hash_mismatch', 'Content object hash mismatch.');
        if (objectEntry) {
          guardPrivatePath(() => removePrivatePathSync(workspaceRoot, objectComponents, { kind: 'file' }));
        }
        guardPrivatePath(() => renamePrivateEntrySync(
          workspaceRoot,
          temporaryComponents,
          objectComponents,
          { kind: 'file' },
        ));
        objectEntry = guardPrivatePath(() => inspectPrivateEntry(workspaceRoot, objectComponents, { kind: 'file' }));
      } finally {
        try {
          guardPrivatePath(() => removePrivatePathSync(
            workspaceRoot,
            temporaryComponents,
            { force: true, kind: 'file' },
          ));
        } catch { /* keep an unsafe or changed temporary entry for explicit inspection */ }
      }
    }
    objectEntry = guardPrivatePath(() => inspectPrivateEntry(workspaceRoot, objectComponents, { kind: 'file' }));
    if (hashFile(objectEntry.path) !== group.digest) throw new ResultStudioLifecycleError('dedup_object_hash_mismatch', 'Content object hash mismatch.');
    const staged = [];
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const temporary = path.join(path.dirname(file), `.petri-dedupe-${crypto.randomUUID()}`);
        clonePrimitives.add(copyFileCopyOnWrite(objectEntry.path, temporary));
        if (hashFile(temporary) !== group.digest) throw new ResultStudioLifecycleError('dedup_postcondition_failed', 'Deduplicated Artifact failed its hash postcondition.');
        if (sameFileIdentity(objectEntry.path, temporary)) throw new ResultStudioLifecycleError('dedup_inode_alias', 'Copy-on-write clone unexpectedly reused the content object inode.');
        if (staged.some((entry) => sameFileIdentity(entry.temporary, temporary))) throw new ResultStudioLifecycleError('dedup_inode_alias', 'Copy-on-write clones unexpectedly share an inode.');
        staged.push({
          file,
          temporary,
          revisionId: group.entries[index].revisionId,
          outputPath: group.entries[index].outputPath,
        });
      }
      for (const entry of staged) {
        fs.renameSync(entry.temporary, entry.file);
        if (hashFile(entry.file) !== group.digest) throw new ResultStudioLifecycleError('dedup_postcondition_failed', 'Deduplicated Artifact failed its hash postcondition.');
        cloned.push({ revisionId: entry.revisionId, outputPath: entry.outputPath, digest: group.digest });
      }
    } finally {
      for (const entry of staged) {
        if (fs.existsSync(entry.temporary)) fs.rmSync(entry.temporary, { force: true });
      }
    }
  }
  return {
    ...plan,
    mode: 'executed',
    strategy: 'copy_on_write_clone',
    clonePrimitives: [...clonePrimitives].sort(),
    clonedCount: cloned.length,
    cloned,
    hardLinkCount: 0,
    linkedCount: cloned.length,
    linked: cloned,
  };
}

function evaluatePreviewResourceBudget({ resourceSnapshot = {}, estimatedMemoryBytes = null, estimatedDiskBytes = null, activePreviewJobs = 0, maxBackgroundPreviews = 2, maxPreviewMemoryBytes = DEFAULT_MAX_PREVIEW_MEMORY_BYTES } = {}) {
  const measured = (value) => {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  };
  const memory = measured(resourceSnapshot.memory?.availableBytes);
  const disk = measured(resourceSnapshot.disk?.availableBytes);
  const requestedMemory = measured(estimatedMemoryBytes);
  const requestedDisk = measured(estimatedDiskBytes);
  const active = Math.max(0, Math.floor(Number(activePreviewJobs) || 0));
  const maximum = Math.max(1, Math.floor(Number(maxBackgroundPreviews) || 0));
  const policyMemoryLimit = measured(maxPreviewMemoryBytes);
  const reasons = [];
  if ((resourceSnapshot.state || resourceSnapshot.status) === 'unavailable') reasons.push('resource_snapshot_unavailable');
  if (memory == null) reasons.push('memory_measurement_unavailable');
  if (disk == null) reasons.push('disk_measurement_unavailable');
  if (requestedMemory == null || requestedDisk == null) reasons.push('resource_estimate_unavailable');
  if (memory != null && requestedMemory != null
      && requestedMemory > Math.min(memory * 0.7, policyMemoryLimit || Number.POSITIVE_INFINITY)) {
    reasons.push('memory_budget_exceeded');
  }
  if (disk != null && requestedDisk != null && requestedDisk > disk * 0.8) reasons.push('disk_budget_exceeded');
  if (active >= maximum) reasons.push('preview_concurrency_saturated');
  const blocking = reasons.some((reason) => reason !== 'preview_concurrency_saturated');
  return {
    budgetVersion: 1,
    decision: blocking ? 'blocked' : reasons.length > 0 ? 'queued' : 'run_background',
    reasons,
    activePreviewJobs: active,
    maxBackgroundPreviews: maximum,
    estimatedMemoryBytes: requestedMemory,
    estimatedDiskBytes: requestedDisk,
    limits: {
      availableMemoryBudgetBytes: memory == null ? null : Math.min(memory * 0.7, policyMemoryLimit || Number.POSITIVE_INFINITY),
      availableDiskBudgetBytes: disk == null ? null : disk * 0.8,
      maxPreviewMemoryBytes: policyMemoryLimit,
    },
    scientificParametersChanged: false,
  };
}

module.exports = {
  RESULT_STUDIO_LIFECYCLE_VERSION,
  ResultStudioLifecycleError,
  inspectResultStudioWorkspace,
  recoverResultStudioWorkspace,
  inspectResultStudioStorage,
  planArtifactDeduplication,
  executeArtifactDeduplication,
  planResultStudioGc,
  executeResultStudioGc,
  evaluatePreviewResourceBudget,
  readTablePage,
};

