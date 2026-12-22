'use strict';

const { buildResultEditCheckpoint } = require('./result-changeset-service');
const { executeDurableRefTransaction } = require('./result-ref-transaction');
const {
  ZERO_OID,
  ResultCompareError,
  sha256,
  randomId,
  projectGitPath,
  resolveRevisionFile
} = require('./result-compare-utils');

function verifyRevisionForAdoption({ revision, parent, familyFirst = false, workspaceRoot, adapter, gitPathPrefix, getToolJob, candidateCommit }) {
  // BLOCK-143：family 首版（无父链、family 尚无 current）合法——parent 匹配校验仅在
  // 有 parent 时适用；文件存在/candidate commit/Job truth 校验与 parent 无关，照常。
  if (!parent && !familyFirst) throw new ResultCompareError('parent_revision_missing', 'Candidate Revision has no recoverable parent.');
  if (parent && (revision.projectId !== parent.projectId || revision.artifactFamilyId !== parent.artifactFamilyId)) {
    throw new ResultCompareError('parent_revision_mismatch', 'Candidate Revision parent belongs to another project or Artifact family.');
  }
  if (!candidateCommit || revision.sourceCommit !== candidateCommit) {
    throw new ResultCompareError('candidate_source_commit_mismatch', 'Candidate Revision is not bound to the ChangeSet candidate commit.');
  }
  resolveRevisionFile(workspaceRoot, revision);
  const sourcePath = projectGitPath(revision.sourceScriptRef?.relativePath, gitPathPrefix);
  const sourceText = revision.sourceCommit && sourcePath
    ? adapter.showFile({ ref: revision.sourceCommit, filePath: sourcePath })
    : null;
  if (sourceText == null || sha256(sourceText) !== revision.sourceScriptRef?.sha256) {
    throw new ResultCompareError('candidate_script_hash_mismatch', 'Candidate script does not match its Git commit.');
  }
  const parametersPath = revision.parametersRef ? projectGitPath(revision.parametersRef, gitPathPrefix) : null;
  const parametersText = revision.sourceCommit && parametersPath
    ? adapter.showFile({ ref: revision.sourceCommit, filePath: parametersPath })
    : null;
  if (parametersText == null || !revision.parametersHash || sha256(parametersText) !== revision.parametersHash) {
    throw new ResultCompareError('candidate_parameters_hash_mismatch', 'Candidate parameters do not match their Git commit.');
  }
  const job = typeof getToolJob === 'function' ? getToolJob(revision.toolJobId) : null;
  if (!job || job.status !== 'completed' || String(job.project_id || job.projectId || '') !== revision.projectId
    || job.result?.artifactTruth?.status !== 'valid' || job.result?.artifactTruth?.blocking === true) {
    throw new ResultCompareError('candidate_job_truth_invalid', 'Candidate Job or Artifact Truth is not adoptable.');
  }
}

function planCurrentRefUpdates({ adapter, revisions, expectedCommit, nextCommit }) {
  return revisions.map((revision) => {
    const ref = `refs/heads/petri/current/${revision.artifactFamilyId}`;
    const existing = adapter.revParse(ref);
    const expected = expectedCommit(revision);
    if (existing && expected && existing !== expected) {
      throw new ResultCompareError(
        'current_git_ref_stale',
        'Current Git ref does not match the persisted Revision.',
        { ref },
      );
    }
    const newOid = nextCommit(revision);
    if (!newOid) {
      throw new ResultCompareError('current_git_ref_target_missing', 'Target Revision has no source commit.');
    }
    return { ref, expectedOld: existing || ZERO_OID, newOid };
  });
}

function currentRevisionIdsAfter({ repository, projectId, targetRevisions }) {
  const affectedFamilies = new Set(targetRevisions.map((revision) => revision.artifactFamilyId));
  return [
    ...repository.listCurrentRevisions(projectId)
      .filter((revision) => !affectedFamilies.has(revision.artifactFamilyId))
      .map((revision) => revision.revisionId),
    ...targetRevisions.map((revision) => revision.revisionId),
  ].sort();
}

function durableTransitionCheckpoint({
  repository,
  changeSet,
  targetStatus,
  targetCurrentRevisionIds,
}) {
  return buildResultEditCheckpoint({
    repository,
    projectId: changeSet.projectId,
    conversationId: changeSet.conversationId,
    changeSet,
    candidateCommit: changeSet.candidateCommit,
    changeSetStatus: targetStatus,
    currentRevisionIds: targetCurrentRevisionIds,
    stage: targetStatus,
    recovery: null,
  });
}

function sameStringSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  return leftSet.size === left.length
    && rightSet.size === right.length
    && [...leftSet].every((value) => rightSet.has(value));
}

function assertAdoptedCohortIsCurrent({ repository, changeSet, projectId }) {
  const revisions = repository.listRevisionsByChangeSet(changeSet.changeSetId);
  const revisionIds = revisions.map((revision) => revision.revisionId);
  const candidateArtifactRefs = changeSet.candidateArtifactRefs;
  if (revisions.length === 0
      || !Array.isArray(candidateArtifactRefs)
      || (candidateArtifactRefs.length > 0
        && !sameStringSet(candidateArtifactRefs, revisionIds))) {
    throw new ResultCompareError(
      'adoption_cohort_incoherent',
      'The adopted ChangeSet no longer resolves to one complete candidate Revision cohort.',
      {
        changeSetId: changeSet.changeSetId,
        candidateArtifactRefs,
        persistedRevisionIds: revisionIds,
      }
    );
  }
  const stale = revisions.filter((revision) => {
    const current = repository.getCurrentRevision(revision.artifactFamilyId, projectId);
    return !revision.isCurrent || !current || current.revisionId !== revision.revisionId;
  });
  if (stale.length > 0) {
    throw new ResultCompareError(
      'adoption_not_current',
      'The adopted ChangeSet has been superseded and cannot be adopted idempotently.',
      {
        changeSetId: changeSet.changeSetId,
        staleRevisionIds: stale.map((revision) => revision.revisionId),
        currentRevisionIds: revisions.map((revision) => (
          repository.getCurrentRevision(revision.artifactFamilyId, projectId)?.revisionId || null
        )),
      }
    );
  }
  return revisions;
}

function adoptResultChangeSet(input = {}, dependencies = {}) {
  const { repository, adapter, getToolJob } = dependencies;
  if (!repository || !adapter) throw new ResultCompareError('adopt_dependencies_missing', 'Repository and Git adapter are required.');
  const changeSet = repository.getChangeSet(input.changeSetId);
  if (!changeSet || changeSet.projectId !== input.projectId) throw new ResultCompareError('change_set_not_found', 'ChangeSet was not found in the active project.');
  if (changeSet.status === 'adopted') {
    const revisions = assertAdoptedCohortIsCurrent({ repository, changeSet, projectId: input.projectId });
    return { ...repository.adoptChangeSet({ changeSetId: changeSet.changeSetId }), currentRevisions: revisions };
  }
  if (changeSet.status !== 'preview_ready' || !changeSet.candidateCommit) {
    throw new ResultCompareError('change_set_not_adoptable', 'Only a validated preview can be adopted.');
  }
  if (adapter.revParse(changeSet.workingBranchRef) !== changeSet.candidateCommit) {
    throw new ResultCompareError('candidate_git_ref_mismatch', 'Candidate Git ref no longer matches the ChangeSet.');
  }
  const revisions = repository.listRevisionsByChangeSet(changeSet.changeSetId);
  if (revisions.length === 0) throw new ResultCompareError('change_set_has_no_revision', 'ChangeSet has no candidate Revision.');
  const parents = new Map();
  for (const revision of revisions) {
    if (revision.projectId !== input.projectId) {
      throw new ResultCompareError('revision_project_mismatch', 'ChangeSet contains a Revision from another project.');
    }
    const parent = revision.parentRevisionIds.map((id) => repository.getRevision(id)).find(Boolean) || null;
    const current = repository.getCurrentRevision(revision.artifactFamilyId, input.projectId);
    const familyFirst = !parent && !current;
    // BLOCK-143：family 首版（parent 空）且 family 尚无 current —— preview 即首个
    // current，adopt 合法（F1 链形成点注册的 pending revisions 即此形态）。
    // BLOCK-150：仅 familyFirst 豁免——chain-preview 的 parent 恒取自 family 现行
    // revision（chain-preview.js），parent 非空 ⇒ preview 时刻必存在 current ⇒
    // adopt 时刻 current=null 即基线指针丢失，恢复 fail-closed 判 stale
    // （RS6 契约：与已采纳幂等路径 assertAdoptedCohortIsCurrent 对 null current
    // 判 stale 的姿态对齐；修 BLOCK-143 放宽时误开的「parent 非空+current 被清」孔）。
    if (!familyFirst && (!parent || !current || current.revisionId !== parent.revisionId)) {
      throw new ResultCompareError('adoption_base_stale', 'Current result changed after this preview was created.');
    }
    verifyRevisionForAdoption({
      revision,
      parent,
      familyFirst,
      workspaceRoot: input.workspaceRoot,
      adapter,
      gitPathPrefix: dependencies.gitPathPrefix,
      getToolJob,
      candidateCommit: changeSet.candidateCommit,
    });
    parents.set(revision.revisionId, parent);
  }
  const refUpdates = planCurrentRefUpdates({
    adapter,
    revisions,
    expectedCommit: (revision) => parents.get(revision.revisionId)?.sourceCommit || null,
    nextCommit: () => changeSet.candidateCommit,
  });
  const targetCurrentRevisionIds = currentRevisionIdsAfter({
    repository,
    projectId: input.projectId,
    targetRevisions: revisions,
  });
  executeDurableRefTransaction({
    operationId: randomId('rft'),
    projectId: changeSet.projectId,
    changeSetId: changeSet.changeSetId,
    operationKind: 'adopt',
    sourceStatus: 'preview_ready',
    targetStatus: 'adopted',
    refUpdates,
    targetRevisionIds: revisions.map((revision) => revision.revisionId),
    checkpoint: durableTransitionCheckpoint({
      repository,
      changeSet,
      targetStatus: 'adopted',
      targetCurrentRevisionIds,
    }),
  }, {
    repository,
    adapter,
    afterRefsApplied: dependencies.afterRefsApplied,
  });
  const currentRevisions = revisions.map((revision) => repository.getRevision(revision.revisionId));
  return {
    changeSet: repository.getChangeSet(changeSet.changeSetId),
    adoptedRevisionIds: revisions.map((revision) => revision.revisionId),
    idempotent: false,
    currentRevisions,
  };
}


module.exports = {
  verifyRevisionForAdoption,
  planCurrentRefUpdates,
  currentRevisionIdsAfter,
  durableTransitionCheckpoint,
  sameStringSet,
  assertAdoptedCohortIsCurrent,
  adoptResultChangeSet,
};
