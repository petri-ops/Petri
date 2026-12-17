'use strict';


const {verifyWorkflowGraphIntegrity} = require('../result-workflow-graph');

const { executeDurableRefTransaction } = require('../result-ref-transaction');
const {ResultChangeSetError, ZERO_OID, id, resultOf} = require('./internal');
const {
  resolveCandidateDescriptor,
} = require('./projections');
const {buildResultEditCheckpoint} = require('./checkpoints');

function isBaselineIntentRef(value) {
  const intentRef = String(value || '');
  return intentRef.startsWith('baseline:') || intentRef.startsWith('baseline-cohort:');
}

function sameIdentifierSet(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && new Set(left).size === left.length
    && left.every((value) => right.includes(value));
}

function descriptorFormalArtifactTruth(descriptor, sourceJob) {
  const descriptors = Array.isArray(descriptor?.artifacts) ? descriptor.artifacts : [];
  const artifactIds = descriptors.map((artifact) => String(artifact?.id || artifact?.artifactId || '').trim());
  if (artifactIds.length === 0 || artifactIds.some((artifactId) => !artifactId)
      || new Set(artifactIds).size !== artifactIds.length) {
    return null;
  }
  const result = resultOf(sourceJob);
  const artifacts = Array.isArray(result.artifacts) ? result.artifacts : [];
  const provenanceArtifacts = Array.isArray(result.executionProvenance?.artifacts)
    ? result.executionProvenance.artifacts
    : [];
  const formalArtifacts = [];
  for (const artifactId of artifactIds) {
    const matches = artifacts.filter((artifact) => artifact?.id === artifactId);
    const provenanceMatches = provenanceArtifacts.filter((artifact) => artifact?.id === artifactId);
    const outputHash = String(provenanceMatches[0]?.sha256 || '').trim();
    if (matches.length !== 1 || provenanceMatches.length !== 1 || !/^[a-f0-9]{64}$/.test(outputHash)) {
      return null;
    }
    formalArtifacts.push({ artifactId, sha256: outputHash });
  }
  return formalArtifacts;
}

function resolveExactFormalSourceRevision({
  repository,
  projectId,
  selectedRevision,
  sourceToolJobId,
  artifactId,
} = {}) {
  const sourceChangeSet = selectedRevision?.changeSetId
    ? repository?.getChangeSet(selectedRevision.changeSetId)
    : null;
  const cohort = sourceChangeSet
    ? repository.listRevisionsByChangeSet(sourceChangeSet.changeSetId)
    : [];
  const cohortRevisionIds = cohort.map((revision) => revision.revisionId);
  const cohortJobIds = [...new Set(cohort.map((revision) => revision.toolJobId))];
  if (!sourceChangeSet || sourceChangeSet.projectId !== projectId
      || !['preview_ready', 'adopted', 'reverted'].includes(sourceChangeSet.status)
      || !sameIdentifierSet(cohortRevisionIds, sourceChangeSet.candidateArtifactRefs)
      || !sameIdentifierSet(cohortJobIds, sourceChangeSet.jobRefs)
      || !cohort.some((revision) => revision.revisionId === selectedRevision.revisionId)
      || selectedRevision.projectId !== projectId
      || selectedRevision.toolJobId !== sourceToolJobId) {
    throw new ResultChangeSetError(
      'candidate_formal_source_cohort_incomplete',
      'Formal source outputs must resolve from the selected Revision\'s exact ChangeSet cohort.'
    );
  }
  const matches = cohort.filter((revision) => revision.projectId === projectId
    && revision.toolJobId === sourceToolJobId
    && revision.artifactId === artifactId);
  if (matches.length !== 1
      || (artifactId === selectedRevision.artifactId
        && matches[0].revisionId !== selectedRevision.revisionId)) {
    throw new ResultChangeSetError(
      'candidate_formal_source_revision_missing',
      'Every produced formal output requires one exact source Revision from the selected ChangeSet cohort.',
      { toolJobId: sourceToolJobId, artifactId }
    );
  }
  return matches[0];
}

function resolveCompleteBaselineCohort({
  repository,
  changeSetId,
  projectId,
  sourceJobId,
  formalArtifacts,
  validatorId,
  allowedStatuses = ['adopted'],
}) {
  if (!changeSetId) return null;
  const changeSet = repository.getChangeSet(changeSetId);
  if (!changeSet || changeSet.projectId !== projectId
      || !allowedStatuses.includes(changeSet.status)
      || !isBaselineIntentRef(changeSet.intentRef)
      || (changeSet.status === 'adopted' && !changeSet.adoptedAt)) {
    return null;
  }
  const revisions = repository.listRevisionsByChangeSet(changeSetId);
  const revisionIds = revisions.map((revision) => revision.revisionId);
  if (!sameIdentifierSet(revisionIds, changeSet.candidateArtifactRefs)
      || revisions.length !== formalArtifacts.length) {
    return null;
  }
  const byArtifactId = new Map();
  for (const revision of revisions) {
    if (byArtifactId.has(revision.artifactId)) return null;
    byArtifactId.set(revision.artifactId, revision);
  }
  const ordered = [];
  for (const artifact of formalArtifacts) {
    const revision = byArtifactId.get(artifact.artifactId);
    if (!revision || revision.projectId !== projectId
        || revision.changeSetId !== changeSetId
        || revision.toolJobId !== sourceJobId
        || revision.outputHash !== artifact.sha256
        || revision.validationStatus === 'blocked'
        || !revision.sourceCommit
        || revision.sourceCommit !== changeSet.candidateCommit) {
      return null;
    }
    ordered.push(revision);
  }
  const validationSummary = changeSet.validationSummary || {};
  if (validationSummary.formalArtifactCount !== formalArtifacts.length
      || !sameIdentifierSet(validationSummary.validatorIds, [validatorId])) {
    return null;
  }
  const graphRef = validationSummary.workflowGraph || null;
  if (!graphRef?.graphId || !/^[a-f0-9]{64}$/.test(String(graphRef.sourceDigest || ''))) return null;
  let workflowGraph = null;
  try { workflowGraph = repository.getWorkflowGraph(graphRef.graphId); } catch { return null; }
  const graphIntegrity = workflowGraph
    ? verifyWorkflowGraphIntegrity(workflowGraph)
    : { ok: false };
  const sourceNode = workflowGraph?.nodes?.find((node) => node.toolJobId === sourceJobId) || null;
  if (!workflowGraph || !graphIntegrity.ok || workflowGraph.projectId !== projectId
      || workflowGraph.sourceDigest !== graphRef.sourceDigest
      || workflowGraph.validationStatus !== 'valid'
      || !sourceNode
      || !formalArtifacts.every((artifact) => sourceNode.artifactIds.includes(artifact.artifactId))) {
    return null;
  }
  return { changeSet, revisions: ordered };
}

/**
 * Read-only qualification used by the real interaction route before it reuses
 * an existing Job Revision.  Presence alone is insufficient: every formal
 * output must belong to the same adopted baseline ChangeSet and that exact
 * cohort must carry the descriptor's current validator/count proof.
 */
function inspectBaselineArtifactCohort(input = {}, dependencies = {}) {
  const repository = dependencies.repository;
  const projectId = String(input.projectId || '').trim();
  const sourceJob = input.sourceJob;
  const requested = String(input.artifactId || '').trim();
  const descriptor = input.pluginDescriptor?.resultStudio
    || input.pluginDescriptor
    || resolveCandidateDescriptor({
      dependencies,
      toolId: input.pluginId || sourceJob?.tool_id || sourceJob?.toolId,
    });
  const fail = (reason) => ({
    qualified: false,
    reason,
    revision: null,
    cohortRevisions: [],
  });
  if (!repository || typeof repository.findRevisionByJobArtifact !== 'function'
      || typeof repository.getChangeSet !== 'function'
      || typeof repository.listRevisionsByChangeSet !== 'function') {
    return fail('repository_unavailable');
  }
  if (!projectId || !sourceJob || String(sourceJob.project_id || sourceJob.projectId || '') !== projectId
      || sourceJob.status !== 'completed') {
    return fail('source_job_invalid');
  }
  if (!descriptor) return fail('descriptor_unavailable');
  const validatorId = String(descriptor.validator?.id || '').trim();
  if (!validatorId) return fail('validator_unavailable');
  const sourceResult = resultOf(sourceJob);
  if (sourceResult.artifactTruth?.status !== 'valid' || sourceResult.artifactTruth?.blocking === true) {
    return fail('source_artifact_truth_invalid');
  }
  const formalArtifacts = descriptorFormalArtifactTruth(descriptor, sourceJob);
  if (!formalArtifacts || !formalArtifacts.some((artifact) => artifact.artifactId === requested)) {
    return fail('formal_artifact_truth_invalid');
  }
  const revisions = formalArtifacts.map((artifact) => repository.findRevisionByJobArtifact({
    projectId,
    toolJobId: sourceJob.id,
    artifactId: artifact.artifactId,
  }));
  if (revisions.some((revision) => !revision)) return fail('formal_revision_missing');
  const changeSetIds = [...new Set(revisions.map((revision) => revision.changeSetId).filter(Boolean))];
  if (changeSetIds.length !== 1) return fail('baseline_cohort_split');
  const complete = resolveCompleteBaselineCohort({
    repository,
    changeSetId: changeSetIds[0],
    projectId,
    sourceJobId: sourceJob.id,
    formalArtifacts,
    validatorId,
  });
  if (!complete
      || !sameIdentifierSet(
        revisions.map((revision) => revision.revisionId),
        complete.revisions.map((revision) => revision.revisionId)
      )) {
    return fail('baseline_cohort_unqualified');
  }
  const revision = complete.revisions.find((candidate) => candidate.artifactId === requested) || null;
  if (!revision) return fail('requested_revision_missing');
  return {
    qualified: true,
    reason: null,
    revision,
    cohortRevisions: complete.revisions,
    changeSet: complete.changeSet,
  };
}

/**
 * Qualify a formal Job Artifact that already belongs to a normal persisted
 * candidate/restore cohort. Re-registering it as a baseline would fork the
 * artifact family when an adopted Job is reopened through its own coordinate.
 */
function inspectPersistedArtifactCohort(input = {}, dependencies = {}) {
  const repository = dependencies.repository;
  const projectId = String(input.projectId || '').trim();
  const sourceJob = input.sourceJob;
  const sourceJobId = String(sourceJob?.id || '').trim();
  const requested = String(input.artifactId || '').trim();
  const descriptor = input.pluginDescriptor?.resultStudio
    || input.pluginDescriptor
    || resolveCandidateDescriptor({
      dependencies,
      toolId: input.pluginId || sourceJob?.tool_id || sourceJob?.toolId,
    });
  const fail = (reason) => ({
    qualified: false,
    reason,
    revision: null,
    cohortRevisions: [],
  });
  if (!repository || typeof repository.findRevisionByJobArtifact !== 'function'
      || typeof repository.getChangeSet !== 'function'
      || typeof repository.listRevisionsByChangeSet !== 'function'
      || typeof repository.getWorkflowGraph !== 'function') {
    return fail('repository_unavailable');
  }
  if (!projectId || !sourceJobId
      || String(sourceJob?.project_id || sourceJob?.projectId || '') !== projectId
      || sourceJob.status !== 'completed') {
    return fail('source_job_invalid');
  }
  if (!descriptor) return fail('descriptor_unavailable');
  const validatorId = String(descriptor.validator?.id || '').trim();
  if (!validatorId) return fail('validator_unavailable');
  const sourceResult = resultOf(sourceJob);
  if (sourceResult.artifactTruth?.status !== 'valid' || sourceResult.artifactTruth?.blocking === true) {
    return fail('source_artifact_truth_invalid');
  }
  const formalArtifacts = descriptorFormalArtifactTruth(descriptor, sourceJob);
  if (!formalArtifacts || !formalArtifacts.some((artifact) => artifact.artifactId === requested)) {
    return fail('formal_artifact_truth_invalid');
  }
  const formalRevisions = formalArtifacts.map((artifact) => repository.findRevisionByJobArtifact({
    projectId,
    toolJobId: sourceJobId,
    artifactId: artifact.artifactId,
  }));
  if (formalRevisions.some((revision) => !revision)) return fail('formal_revision_missing');
  const changeSetIds = [...new Set(formalRevisions.map((revision) => revision.changeSetId).filter(Boolean))];
  if (changeSetIds.length !== 1) return fail('persisted_cohort_split');
  const changeSet = repository.getChangeSet(changeSetIds[0]);
  if (!changeSet || changeSet.projectId !== projectId || isBaselineIntentRef(changeSet.intentRef)
      || !['preview_ready', 'adopted', 'reverted'].includes(changeSet.status)
      || (changeSet.status === 'adopted' && !changeSet.adoptedAt)
      || !changeSet.candidateCommit) {
    return fail('persisted_change_set_unqualified');
  }
  const cohortRevisions = repository.listRevisionsByChangeSet(changeSet.changeSetId);
  const cohortIds = cohortRevisions.map((revision) => revision.revisionId);
  if (!sameIdentifierSet(cohortIds, changeSet.candidateArtifactRefs) || cohortRevisions.length === 0) {
    return fail('persisted_cohort_incomplete');
  }
  const cohortJobIds = [...new Set(cohortRevisions.map((revision) => revision.toolJobId).filter(Boolean))];
  if (!sameIdentifierSet(cohortJobIds, changeSet.jobRefs)
      || cohortRevisions.some((revision) => revision.projectId !== projectId
        || revision.changeSetId !== changeSet.changeSetId
        || revision.sourceCommit !== changeSet.candidateCommit
        || revision.validationStatus === 'blocked')) {
    return fail('persisted_revision_unqualified');
  }
  const validationSummary = changeSet.validationSummary || {};
  const validatorIds = validationSummary.validatorIds;
  if (validationSummary.artifactTruthStatus !== 'valid'
      || validationSummary.formalArtifactCount !== cohortRevisions.length
      || !Array.isArray(validatorIds) || validatorIds.length === 0
      || new Set(validatorIds).size !== validatorIds.length
      || validatorIds.some((value) => !String(value || '').trim())
      || !validatorIds.includes(validatorId)) {
    return fail('persisted_validation_unqualified');
  }
  const graphRef = validationSummary.workflowGraph || null;
  if (!graphRef?.graphId || !/^[a-f0-9]{64}$/.test(String(graphRef.sourceDigest || ''))) {
    return fail('persisted_graph_unavailable');
  }
  let workflowGraph = null;
  try { workflowGraph = repository.getWorkflowGraph(graphRef.graphId); } catch { return fail('persisted_graph_unavailable'); }
  const verifyGraph = dependencies.verifyWorkflowGraphIntegrity || verifyWorkflowGraphIntegrity;
  const graphIntegrity = workflowGraph ? verifyGraph(workflowGraph) : { ok: false };
  if (!workflowGraph || !graphIntegrity.ok || workflowGraph.projectId !== projectId
      || workflowGraph.sourceDigest !== graphRef.sourceDigest
      || workflowGraph.validationStatus !== 'valid'
      || cohortRevisions.some((revision) => {
        const node = workflowGraph.nodes?.find((candidate) => candidate.toolJobId === revision.toolJobId);
        return !node || !node.artifactIds?.includes(revision.artifactId);
      })) {
    return fail('persisted_graph_unqualified');
  }
  for (let index = 0; index < formalArtifacts.length; index += 1) {
    const artifact = formalArtifacts[index];
    const revision = formalRevisions[index];
    if (revision.toolJobId !== sourceJobId || revision.artifactId !== artifact.artifactId
        || revision.outputHash !== artifact.sha256 || revision.changeSetId !== changeSet.changeSetId) {
      return fail('persisted_formal_artifact_mismatch');
    }
  }
  const revision = formalRevisions.find((candidate) => candidate.artifactId === requested) || null;
  if (!revision) return fail('requested_revision_missing');
  return {
    qualified: true,
    reason: null,
    revision,
    cohortRevisions,
    changeSet,
  };
}

function adoptBaselineChangeSet({
  repository,
  adapter,
  changeSetId,
  candidateCommit,
  afterRefsApplied = null,
}) {
  const changeSet = repository.getChangeSet(changeSetId);
  if (!changeSet) {
    throw new ResultChangeSetError('baseline_change_set_missing', 'Baseline ChangeSet is unavailable for adoption.');
  }
  if (changeSet.status === 'adopted') {
    return repository.adoptChangeSet({ changeSetId, candidateCommit });
  }
  const revisions = repository.listRevisionsByChangeSet(changeSetId);
  const expectedCommits = new Map(revisions.map((revision) => [
    revision.revisionId,
    repository.getCurrentRevision(revision.artifactFamilyId, revision.projectId)?.sourceCommit || null,
  ]));
  const refUpdates = revisions.map((revision) => {
    if (!revision.sourceCommit || revision.sourceCommit !== candidateCommit) {
      throw new ResultChangeSetError(
        'baseline_candidate_commit_mismatch',
        'Baseline Revision source commit does not match its candidate commit.',
      );
    }
    const ref = `refs/heads/petri/current/${revision.artifactFamilyId}`;
    const existing = adapter.revParse(ref);
    const expected = expectedCommits.get(revision.revisionId) || null;
    if ((existing && existing !== expected) || (!expected && existing)) {
      throw new ResultChangeSetError(
        'baseline_current_git_ref_stale',
        'Baseline current Git ref does not match the persisted Revision.',
        { artifactFamilyId: revision.artifactFamilyId },
      );
    }
    return { ref, expectedOld: existing || ZERO_OID, newOid: candidateCommit };
  });
  const affectedFamilies = new Set(revisions.map((revision) => revision.artifactFamilyId));
  const targetCurrentRevisionIds = [
    ...repository.listCurrentRevisions(changeSet.projectId)
      .filter((revision) => !affectedFamilies.has(revision.artifactFamilyId))
      .map((revision) => revision.revisionId),
    ...revisions.map((revision) => revision.revisionId),
  ].sort();
  executeDurableRefTransaction({
    operationId: id('rft'),
    projectId: changeSet.projectId,
    changeSetId,
    operationKind: 'baseline_adopt',
    sourceStatus: changeSet.status,
    targetStatus: 'adopted',
    refUpdates,
    targetRevisionIds: revisions.map((revision) => revision.revisionId),
    checkpoint: buildResultEditCheckpoint({
      repository,
      projectId: changeSet.projectId,
      conversationId: changeSet.conversationId,
      changeSet,
      candidateCommit,
      changeSetStatus: 'adopted',
      currentRevisionIds: targetCurrentRevisionIds,
      stage: 'adopted',
    }),
  }, { repository, adapter, afterRefsApplied });
  return {
    changeSet: repository.getChangeSet(changeSetId),
    adoptedRevisionIds: revisions.map((revision) => revision.revisionId),
    idempotent: false,
  }
}

/**
 * Register all descriptor-declared formal outputs from one completed Job in a
 * single baseline cohort.  The legacy single-artifact path remains available
 * for plugins without a trusted Result Studio descriptor, but admitted P5
 * plugins must never make a partial cohort look like a complete source.
 */
const { createEnsureRevision } = require('./baseline-revision');
const { createEnsureCohort } = require('./baseline-ensure');
const ensureRevisionModule = createEnsureRevision({ adoptBaselineChangeSet });
const ensureCohortModule = createEnsureCohort({ adoptBaselineChangeSet, resolveCompleteBaselineCohort, ensureBaselineArtifactRevision: ensureRevisionModule.ensureBaselineArtifactRevision });
const ensureBaselineArtifactRevision = ensureRevisionModule.ensureBaselineArtifactRevision;
const ensureBaselineArtifactCohort = ensureCohortModule.ensureBaselineArtifactCohort;

module.exports = {
  ensureBaselineArtifactRevision,
  inspectBaselineArtifactCohort,
  inspectPersistedArtifactCohort,
  ensureBaselineArtifactCohort,
  adoptBaselineChangeSet,
  resolveExactFormalSourceRevision,
};
