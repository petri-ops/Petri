'use strict';

const path = require('path');
const { compareScientificTables } = require('./result-scientific-compare');
const { loadScientificProfiles } = require('./pack-scientific-profiles');
const { buildResultStudioTaskResourceSummary } = require('./result-resource-summary');
const { executeDurableRefTransaction } = require('./result-ref-transaction');
const { removePrivatePathSync } = require('./result-private-path');
const {
  RESULT_COMPARE_SERVICE_VERSION,
  ZERO_OID,
  MAX_PATCH_CHARS,
  ResultCompareError,
  randomId,
  projectGitPath,
  publicPatch,
  countPatch,
  compareJsonValues,
  compareTables,
  resolveRevisionFile,
  revisionParametersForComparison
} = require('./result-compare-utils');
const {
  planCurrentRefUpdates,
  currentRevisionIdsAfter,
  durableTransitionCheckpoint,
  adoptResultChangeSet
} = require('./result-compare-adopt');
const {
  restoreArtifactRevision
} = require('./result-compare-restore');

function compareResultChangeSet(input = {}, dependencies = {}) {
  const { repository, adapter } = dependencies;
  if (!repository || !adapter) throw new ResultCompareError('compare_dependencies_missing', 'Repository and Git adapter are required.');
  const scientificProfiles = dependencies.scientificProfiles || loadScientificProfiles().comparisons;
  const changeSet = repository.getChangeSet(input.changeSetId);
  if (!changeSet || changeSet.projectId !== input.projectId) throw new ResultCompareError('change_set_not_found', 'ChangeSet was not found in the active project.');
  const revisions = repository.listRevisionsByChangeSet(changeSet.changeSetId);
  const changedPaths = changeSet.changedPaths.map((entry) => entry.relativePath).filter(Boolean);
  // Structured JSON changes are projected below with path/identifier
  // redaction. Keeping their raw Git patch would duplicate that view and leak
  // staged absolute input coordinates into the ordinary Compare surface.
  const gitPaths = changedPaths
    .filter((relativePath) => !/\.json$/i.test(relativePath))
    .map((relativePath) => projectGitPath(relativePath, dependencies.gitPathPrefix));
  let rawPatch = '';
  if (changeSet.candidateCommit && changeSet.baseCommit && gitPaths.length > 0) {
    rawPatch = adapter.diff({ paths: gitPaths, fromRef: changeSet.baseCommit, toRef: changeSet.candidateCommit }).patch;
  }
  const patchCounts = countPatch(rawPatch);
  const safePatch = publicPatch(rawPatch);
  const patchTruncated = safePatch.length > MAX_PATCH_CHARS;
  const patch = patchTruncated ? `${safePatch.slice(0, MAX_PATCH_CHARS)}\n…[truncated]` : safePatch;
  const jsonDiffs = [];
  for (const relativePath of changedPaths.filter((item) => /\.json$/i.test(item))) {
    const gitPath = projectGitPath(relativePath, dependencies.gitPathPrefix);
    const before = changeSet.baseCommit ? adapter.showFile({ ref: changeSet.baseCommit, filePath: gitPath }) : null;
    const after = changeSet.candidateCommit ? adapter.showFile({ ref: changeSet.candidateCommit, filePath: gitPath }) : null;
    jsonDiffs.push(compareJsonValues(before, after, relativePath));
  }

  const artifacts = [];
  for (const revision of revisions) {
    if (revision.projectId !== input.projectId) {
      throw new ResultCompareError('revision_project_mismatch', 'ChangeSet contains a Revision from another project.');
    }
    const parent = revision.parentRevisionIds.map((id) => repository.getRevision(id)).find(Boolean) || null;
    const ext = path.extname(revision.outputPath).toLowerCase();
    const kind = ['.csv', '.tsv'].includes(ext)
      ? 'table'
      : ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext) ? 'visual' : 'binary';
    const entry = {
      artifactId: revision.artifactId,
      artifactFamilyId: revision.artifactFamilyId,
      kind,
      beforeRevisionId: parent?.revisionId || null,
      afterRevisionId: revision.revisionId,
      beforeHash: parent?.outputHash || null,
      afterHash: revision.outputHash,
      validationStatus: revision.validationStatus,
      table: null,
      scientific: null,
    };
    if (kind === 'table' && parent) {
      const scientificProfile = scientificProfiles[revision.artifactId] || null;
      try {
        const beforePath = resolveRevisionFile(input.workspaceRoot, parent);
        const afterPath = resolveRevisionFile(input.workspaceRoot, revision);
        entry.table = compareTables(
          beforePath,
          afterPath
        );
        if (scientificProfile) {
          entry.scientific = compareScientificTables({
            artifactId: revision.artifactId,
            beforePath,
            afterPath,
            beforeParameters: revisionParametersForComparison(parent, adapter, dependencies.gitPathPrefix),
            afterParameters: revisionParametersForComparison(revision, adapter, dependencies.gitPathPrefix),
            profiles: scientificProfiles,
          });
        }
      } catch (error) {
        entry.table = { status: 'unavailable', reason: error.code || 'table_compare_failed' };
        if (scientificProfile) {
          entry.scientific = { status: 'unavailable', kind: 'unavailable', reason: error.code || 'scientific_compare_failed' };
        }
      }
    }
    artifacts.push(entry);
  }
  const histories = revisions.map((revision) => ({
    artifactFamilyId: revision.artifactFamilyId,
    revisions: repository.listRevisions({ artifactFamilyId: revision.artifactFamilyId, projectId: input.projectId, limit: 100 }),
    currentRevisionId: repository.getCurrentRevision(revision.artifactFamilyId, input.projectId)?.revisionId || null,
  }));
  const jobs = [...new Set(changeSet.jobRefs || [])]
    .map((jobId) => typeof dependencies.getToolJob === 'function' ? dependencies.getToolJob(jobId) : null)
    .filter((job) => job && String(job.project_id || job.projectId || '') === input.projectId);
  return {
    resultCompareServiceVersion: RESULT_COMPARE_SERVICE_VERSION,
    changeSet,
    summary: {
      status: changeSet.status,
      createdBy: changeSet.createdBy,
      changedFileCount: changedPaths.length,
      additions: patchCounts.additions,
      deletions: patchCounts.deletions,
      candidateRevisionCount: revisions.length,
      validationStatus: revisions.some((revision) => revision.validationStatus === 'blocked')
        ? 'blocked'
        : revisions.some((revision) => revision.validationStatus === 'degraded') ? 'degraded' : 'valid',
    },
    textDiff: { patch, truncated: patchTruncated, ...patchCounts },
    jsonDiffs,
    artifacts,
    histories,
    resourceSummary: buildResultStudioTaskResourceSummary({ jobs }),
    git: {
      baseCommit: changeSet.baseCommit,
      candidateCommit: changeSet.candidateCommit,
      workingBranchRef: changeSet.workingBranchRef,
    },
  };
}

function revertResultChangeSet(input = {}, dependencies = {}) {
  const { repository, adapter } = dependencies;
  if (!repository || !adapter) throw new ResultCompareError('revert_dependencies_missing', 'Repository and Git adapter are required.');
  const changeSet = repository.getChangeSet(input.changeSetId);
  if (!changeSet || changeSet.projectId !== input.projectId) throw new ResultCompareError('change_set_not_found', 'ChangeSet was not found in the active project.');
  const intentRef = String(changeSet.intentRef || '');
  if (intentRef.startsWith('baseline:') || intentRef.startsWith('baseline-cohort:')) {
    throw new ResultCompareError('baseline_revert_forbidden', 'The root baseline cannot be reverted; restore or adopt another Revision instead.');
  }
  if (changeSet.status === 'reverted') return repository.revertChangeSet({ changeSetId: changeSet.changeSetId, reason: input.reason || null });
  const revisions = repository.listRevisionsByChangeSet(changeSet.changeSetId);
  let restoredRevisions = [];
  if (changeSet.status === 'adopted') {
    for (const revision of revisions) {
      const current = repository.getCurrentRevision(revision.artifactFamilyId, input.projectId);
      if (!current || current.revisionId !== revision.revisionId) {
        throw new ResultCompareError('revert_not_current', 'A newer Revision is current; restore history instead of reverting this ChangeSet.');
      }
      const sameFamilyParents = revision.parentRevisionIds
        .map((revisionId) => repository.getRevision(revisionId))
        .filter((parent) => parent
          && parent.projectId === revision.projectId
          && parent.artifactFamilyId === revision.artifactFamilyId
          && parent.validationStatus !== 'blocked');
      if (sameFamilyParents.length !== 1 || !sameFamilyParents[0].sourceCommit) {
        throw new ResultCompareError(
          'revert_parent_unavailable',
          'Revert requires exactly one valid same-family parent with a source commit.',
          { revisionId: revision.revisionId },
        );
      }
      restoredRevisions.push(sameFamilyParents[0]);
    }
  }
  const targetCurrentRevisionIds = changeSet.status === 'adopted'
    ? currentRevisionIdsAfter({
      repository,
      projectId: input.projectId,
      targetRevisions: restoredRevisions,
    })
    : repository.listCurrentRevisions(input.projectId).map((revision) => revision.revisionId).sort();
  const checkpoint = durableTransitionCheckpoint({
    repository,
    changeSet,
    targetStatus: 'reverted',
    targetCurrentRevisionIds,
  });
  if (changeSet.status === 'adopted') {
    const restoredByFamily = new Map(
      restoredRevisions.map((revision) => [revision.artifactFamilyId, revision]),
    );
    executeDurableRefTransaction({
      operationId: randomId('rft'),
      projectId: changeSet.projectId,
      changeSetId: changeSet.changeSetId,
      operationKind: 'revert_adopted',
      sourceStatus: 'adopted',
      targetStatus: 'reverted',
      refUpdates: planCurrentRefUpdates({
        adapter,
        revisions,
        expectedCommit: () => changeSet.candidateCommit,
        nextCommit: (revision) => restoredByFamily.get(revision.artifactFamilyId)?.sourceCommit || null,
      }),
      targetRevisionIds: restoredRevisions.map((revision) => revision.revisionId),
      checkpoint,
      statusReason: input.reason || 'user_reverted',
    }, {
      repository,
      adapter,
      afterRefsApplied: dependencies.afterRefsApplied,
    });
  } else {
    const existing = adapter.revParse(changeSet.workingBranchRef);
    if (existing && changeSet.candidateCommit && existing !== changeSet.candidateCommit) {
      throw new ResultCompareError('candidate_git_ref_mismatch', 'Candidate Git ref changed before discard.');
    }
    if (existing) {
      executeDurableRefTransaction({
        operationId: randomId('rft'),
        projectId: changeSet.projectId,
        changeSetId: changeSet.changeSetId,
        operationKind: 'discard_preview',
        sourceStatus: changeSet.status,
        targetStatus: 'reverted',
        refUpdates: [{ ref: changeSet.workingBranchRef, expectedOld: existing, newOid: ZERO_OID }],
        targetRevisionIds: [],
        checkpoint,
        statusReason: input.reason || 'user_reverted',
      }, {
        repository,
        adapter,
        afterRefsApplied: dependencies.afterRefsApplied,
      });
    } else {
      repository.transitionChangeSetWithCheckpoint({
        transition: {
          changeSetId: changeSet.changeSetId,
          to: 'reverted',
          reason: input.reason || 'user_reverted',
        },
        checkpoint,
      });
    }
  }
  if (changeSet.status !== 'adopted' && input.workspaceRoot) {
    try {
      removePrivatePathSync(
        input.workspaceRoot,
        ['.petri', 'revision', changeSet.changeSetId],
        { recursive: true, force: true, kind: 'directory' },
      );
    } catch { /* unsafe or changed staging is preserved for RS8 lifecycle inspection */ }
  }
  return {
    changeSet: repository.getChangeSet(changeSet.changeSetId),
    restoredRevisionIds: restoredRevisions.map((revision) => revision.revisionId),
    idempotent: false,
  };
}

module.exports = {
  RESULT_COMPARE_SERVICE_VERSION,
  ResultCompareError,
  countPatch,
  compareJsonValues,
  compareTables,
  compareResultChangeSet,
  adoptResultChangeSet,
  revertResultChangeSet,
  restoreArtifactRevision,
};

