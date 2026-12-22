'use strict';

const path = require('path');
const { validateRestoreWorkflowScope, rebindWorkflowGraphForEquivalentRestore } = require('./result-workflow-graph');
const {
  ZERO_OID,
  ResultCompareError,
  sha256,
  randomId,
  stableJson,
  projectGitPath,
  resolveRevisionFile
} = require('./result-compare-utils');
const {
  sameStringSet,
  adoptResultChangeSet
} = require('./result-compare-adopt');

function restoreArtifactRevision(input = {}, dependencies = {}) {
  const { repository, adapter, getToolJob } = dependencies;
  if (!repository || !adapter) throw new ResultCompareError('restore_dependencies_missing', 'Repository and Git adapter are required.');
  if (typeof repository.resolveRestorableRevision !== 'function') {
    throw new ResultCompareError('restore_qualification_unavailable', 'Historical restore qualification is unavailable.');
  }
  let resolved;
  try {
    resolved = repository.resolveRestorableRevision({
      revisionId: input.revisionId,
      projectId: input.projectId,
    });
  } catch (error) {
    throw new ResultCompareError(
      error.code || 'revision_not_restorable',
      error.message || 'Revision is not eligible for historical restore.',
      error.detail || null,
    );
  }
  const target = resolved.revision;
  const sourceCohort = [...resolved.cohort]
    .sort((left, right) => `${left.artifactFamilyId}:${left.artifactId}`.localeCompare(`${right.artifactFamilyId}:${right.artifactId}`));
  const validationSummary = resolved.changeSet.validationSummary || {};
  if (!Number.isInteger(validationSummary.formalArtifactCount)
      || validationSummary.formalArtifactCount !== sourceCohort.length) {
    throw new ResultCompareError(
      'restore_formal_artifact_count_mismatch',
      'Historical restore requires an exact formal Artifact count for the source cohort.',
      { expected: sourceCohort.length, actual: validationSummary.formalArtifactCount ?? null },
    );
  }
  const sourceToolJobIds = [...new Set(sourceCohort.map((revision) => revision.toolJobId))];
  const rawValidatorIds = validationSummary.validatorIds;
  const sourceValidatorIds = Array.isArray(rawValidatorIds)
    ? rawValidatorIds.map((value) => typeof value === 'string' ? value.trim() : '')
    : [];
  if (!Array.isArray(rawValidatorIds) || sourceValidatorIds.length === 0
      || sourceValidatorIds.length !== sourceToolJobIds.length
      || sourceValidatorIds.some((value, index) => !value || value !== rawValidatorIds[index])
      || new Set(sourceValidatorIds).size !== sourceValidatorIds.length
      || (Object.prototype.hasOwnProperty.call(validationSummary, 'validatorId')
        && (sourceValidatorIds.length !== 1 || validationSummary.validatorId !== sourceValidatorIds[0]))) {
    throw new ResultCompareError(
      'restore_validator_proof_missing',
      'Historical restore requires unique, nonblank validator proof for every source Job.'
    );
  }
  const sourceFamilyIds = sourceCohort.map((revision) => revision.artifactFamilyId);
  if (new Set(sourceFamilyIds).size !== sourceFamilyIds.length) {
    throw new ResultCompareError('restore_cohort_family_duplicate', 'Historical ChangeSet contains more than one Revision for an Artifact family.');
  }
  const sourceGraphRef = resolved.changeSet.validationSummary?.workflowGraph || null;
  let sourceWorkflowGraph = null;
  const hasSourceGraphRef = Boolean(sourceGraphRef?.graphId || sourceGraphRef?.sourceDigest);
  if (hasSourceGraphRef) {
    if (!sourceGraphRef?.graphId || !sourceGraphRef?.sourceDigest || typeof repository.getWorkflowGraph !== 'function') {
      throw new ResultCompareError(
        'restore_workflow_graph_invalid',
        'Historical replay metadata does not identify one complete authoritative workflow graph.'
      );
    }
    sourceWorkflowGraph = repository.getWorkflowGraph(sourceGraphRef.graphId);
    if (!sourceWorkflowGraph || sourceWorkflowGraph.projectId !== input.projectId
        || sourceWorkflowGraph.sourceDigest !== sourceGraphRef.sourceDigest
        || sourceWorkflowGraph.validationStatus !== 'valid') {
      throw new ResultCompareError(
        'restore_workflow_graph_invalid',
        'Historical workflow graph is missing, stale, or not valid for this project.'
      );
    }
    const graphScope = validateRestoreWorkflowScope({
      graph: sourceWorkflowGraph,
      sourceRevisions: sourceCohort,
    });
    if (!graphScope.ok) {
      throw new ResultCompareError(
        graphScope.diagnostic?.code || 'restore_workflow_graph_scope_mismatch',
        graphScope.diagnostic?.message || 'Historical workflow graph does not cover the source cohort and only its immutable ancestors.',
        graphScope.diagnostic?.detail || null,
      );
    }
  } else if (sourceToolJobIds.length > 1) {
    throw new ResultCompareError(
      'restore_workflow_graph_missing',
      'A multi-Job historical cohort cannot be restored without its persisted authoritative workflow graph.'
    );
  }
  if (typeof dependencies.getResultStudioDescriptor === 'function') {
    const expectedValidatorIds = sourceToolJobIds.map((toolJobId) => {
      const graphNode = sourceWorkflowGraph?.nodes.find((node) => node.toolJobId === toolJobId) || null;
      const job = typeof getToolJob === 'function' ? getToolJob(toolJobId) : null;
      const toolId = graphNode?.toolId || job?.tool_id || job?.toolId || null;
      const rawDescriptor = toolId ? dependencies.getResultStudioDescriptor(toolId) : null;
      const descriptor = rawDescriptor?.resultStudio || rawDescriptor;
      return typeof descriptor?.validator?.id === 'string' ? descriptor.validator.id.trim() : '';
    });
    if (expectedValidatorIds.some((value) => !value)
        || !sameStringSet(sourceValidatorIds, expectedValidatorIds)) {
      throw new ResultCompareError(
        'restore_validator_proof_mismatch',
        'Historical validator proof does not match the currently trusted plugin descriptors.',
        { sourceToolJobIds },
      );
    }
  }
  const currentByFamily = new Map();
  for (const sourceRevision of sourceCohort) {
    if (sourceRevision.validationStatus === 'blocked') {
      throw new ResultCompareError('revision_not_restorable', 'A blocked Revision cannot become the formal result.');
    }
    const current = repository.getCurrentRevision(sourceRevision.artifactFamilyId, input.projectId);
    if (!current || current.projectId !== input.projectId) {
      throw new ResultCompareError('current_revision_missing', 'Every historical Artifact family must have an exact current Revision.');
    }
    currentByFamily.set(sourceRevision.artifactFamilyId, current);
  }
  const selectedCurrent = currentByFamily.get(target.artifactFamilyId);
  if (sourceCohort.every((revision) => currentByFamily.get(revision.artifactFamilyId)?.revisionId === revision.revisionId)) {
    return { restored: false, idempotent: true, revision: target, cohortRevisions: sourceCohort };
  }
  const restoreIntentRef = `restore:cohort:${resolved.changeSet.changeSetId}`;
  const currentChangeSetIds = new Set([...currentByFamily.values()].map((revision) => revision.changeSetId));
  if (currentChangeSetIds.size === 1) {
    const [currentChangeSetId] = currentChangeSetIds;
    const currentChangeSet = repository.getChangeSet(currentChangeSetId);
    const restoredCohort = currentChangeSet?.status === 'adopted' && currentChangeSet.intentRef === restoreIntentRef
      ? repository.listRevisionsByChangeSet(currentChangeSetId)
      : [];
    const restoredFamilies = new Set(restoredCohort.map((revision) => revision.artifactFamilyId));
    if (restoredCohort.length === sourceCohort.length
        && restoredFamilies.size === sourceCohort.length
        && sourceFamilyIds.every((familyId) => restoredFamilies.has(familyId))
        && restoredCohort.every((revision) => currentByFamily.get(revision.artifactFamilyId)?.revisionId === revision.revisionId)) {
      return {
        restored: false,
        idempotent: true,
        revision: restoredCohort.find((revision) => revision.artifactFamilyId === target.artifactFamilyId),
        cohortRevisions: restoredCohort,
        changeSet: currentChangeSet,
      };
    }
  }

  const changeSetId = randomId('cs');
  const cohortRevisionIds = sourceCohort.map((revision) => revision.revisionId);
  const rows = sourceCohort.map((sourceRevision) => {
    const current = currentByFamily.get(sourceRevision.artifactFamilyId);
    resolveRevisionFile(input.workspaceRoot, sourceRevision);
    const sourceGitPath = sourceRevision.sourceScriptRef?.relativePath
      ? projectGitPath(sourceRevision.sourceScriptRef.relativePath, dependencies.gitPathPrefix)
      : null;
    const parametersGitPath = sourceRevision.parametersRef
      ? projectGitPath(sourceRevision.parametersRef, dependencies.gitPathPrefix)
      : null;
    const sourceContent = sourceRevision.sourceCommit && sourceGitPath
      ? adapter.showFile({ ref: sourceRevision.sourceCommit, filePath: sourceGitPath })
      : null;
    const parametersContent = sourceRevision.sourceCommit && parametersGitPath
      ? adapter.showFile({ ref: sourceRevision.sourceCommit, filePath: parametersGitPath })
      : null;
    if (sourceContent == null || sha256(sourceContent) !== sourceRevision.sourceScriptRef?.sha256
        || parametersContent == null || !sourceRevision.parametersHash
        || sha256(parametersContent) !== sourceRevision.parametersHash) {
      throw new ResultCompareError('restore_material_unavailable', 'Every historical script and parameter snapshot must verify in Git.');
    }
    const revisionId = randomId('rev');
    const extension = path.extname(sourceRevision.sourceScriptRef.relativePath) || '.R';
    const base = path.posix.join('analysis/scripts', sourceRevision.artifactFamilyId, revisionId);
    const scriptRelativePath = path.posix.join(base, `run-script${extension}`);
    const parametersRelativePath = path.posix.join(base, 'parameters.json');
    const manifestRelativePath = path.posix.join(base, 'materialization.json');
    const scriptHash = sha256(sourceContent);
    const parametersHash = sha256(parametersContent);
    const manifestContent = stableJson({
      resultStudioMaterializationVersion: 1,
      restore: true,
      cohort: true,
      changeSetId,
      revisionId,
      restoredFromChangeSetId: resolved.changeSet.changeSetId,
      restoredFromRevisionId: sourceRevision.revisionId,
      restoredCohortRevisionIds: cohortRevisionIds,
      selectedSourceRevisionId: target.revisionId,
      parentRevisionId: current.revisionId,
      artifactFamilyId: sourceRevision.artifactFamilyId,
      artifactId: sourceRevision.artifactId,
      scriptRelativePath,
      scriptSha256: scriptHash,
      parametersRelativePath,
      parametersSha256: parametersHash,
    });
    return {
      sourceRevision,
      current,
      revisionId,
      sourceContent,
      parametersContent,
      scriptRelativePath,
      parametersRelativePath,
      manifestRelativePath,
      manifestContent,
      scriptHash,
      parametersHash,
    };
  });
  const workingBranchRef = `refs/heads/petri/changeset/${changeSetId}`;
  repository.createChangeSet({
    changeSetId,
    projectId: input.projectId,
    conversationId: input.conversationId || null,
    intentRef: restoreIntentRef,
    baseCommit: selectedCurrent.sourceCommit,
    workingBranchRef,
    createdBy: input.createdBy === 'agent' ? 'agent' : 'user',
    parentArtifactRefs: rows.map((row) => row.current.revisionId),
  });
  repository.transitionChangeSet({ changeSetId, to: 'running' });
  try {
    const files = rows.flatMap((row) => [
      { path: row.scriptRelativePath, content: row.sourceContent },
      { path: row.parametersRelativePath, content: row.parametersContent },
      { path: row.manifestRelativePath, content: row.manifestContent },
    ]).map((file) => ({ ...file, path: projectGitPath(file.path, dependencies.gitPathPrefix) }));
    const candidate = adapter.commitVirtualFiles({
      parentCommit: selectedCurrent.sourceCommit,
      ref: workingBranchRef,
      expectedOld: ZERO_OID,
      message: `Petri restore cohort ${resolved.changeSet.changeSetId} (${rows.length} outputs)`,
      files,
    });
    const revisionInputs = rows.map((row) => ({
      revisionId: row.revisionId,
      projectId: input.projectId,
      artifactFamilyId: row.sourceRevision.artifactFamilyId,
      artifactId: row.sourceRevision.artifactId,
      parentRevisionIds: [row.current.revisionId],
      sourceCommit: candidate.commit,
      sourceScriptRef: {
        ...row.sourceRevision.sourceScriptRef,
        relativePath: row.scriptRelativePath,
        sha256: row.scriptHash,
        entryPoint: path.posix.basename(row.scriptRelativePath),
        origin: 'project_materialized',
      },
      inputArtifactRefs: row.sourceRevision.inputArtifactRefs,
      parametersRef: row.parametersRelativePath,
      parametersHash: row.parametersHash,
      toolJobId: row.sourceRevision.toolJobId,
      outputPath: row.sourceRevision.outputPath,
      outputHash: row.sourceRevision.outputHash,
      validationStatus: row.sourceRevision.validationStatus,
      reproducibilityStatus: 'available',
      changeSetId,
    }));
    let restoredWorkflowGraph = null;
    if (sourceWorkflowGraph) {
      const rebound = rebindWorkflowGraphForEquivalentRestore({
        graph: sourceWorkflowGraph,
        sourceRevisions: sourceCohort,
        restoredRevisions: revisionInputs,
        resolveRevision: (revisionId) => repository.getRevision(revisionId),
        resolveSelection: (selectionId) => repository.getSelection(selectionId),
      });
      if (!rebound.ok || !rebound.graph) {
        throw new ResultCompareError(
          rebound.diagnostic?.code || 'restore_workflow_graph_invalid',
          rebound.diagnostic?.message || 'Historical workflow graph cannot be rebound to the restored cohort.',
          rebound.diagnostic?.detail || null,
        );
      }
      restoredWorkflowGraph = rebound.graph;
    }
    const batch = repository.appendRevisionBatch({
      revisions: revisionInputs,
      workflowGraph: restoredWorkflowGraph,
      transition: {
        changeSetId,
        to: 'preview_ready',
        candidateCommit: candidate.commit,
        changedPaths: rows.flatMap((row) => [
          { relativePath: row.scriptRelativePath, changeType: 'added', beforeHash: row.current.sourceScriptRef?.sha256 || null, afterHash: row.scriptHash },
          { relativePath: row.parametersRelativePath, changeType: 'added', beforeHash: row.current.parametersHash, afterHash: row.parametersHash },
          { relativePath: row.manifestRelativePath, changeType: 'added', beforeHash: null, afterHash: sha256(row.manifestContent) },
        ]),
        jobRefs: [...new Set(rows.map((row) => row.sourceRevision.toolJobId))],
        candidateArtifactRefs: revisionInputs.map((revision) => revision.revisionId),
        validationSummary: {
          restore: true,
          cohort: true,
          restoredFromChangeSetId: resolved.changeSet.changeSetId,
          restoredFromRevisionId: target.revisionId,
          restoredCohortRevisionIds: cohortRevisionIds,
          artifactTruthStatus: rows.some((row) => row.sourceRevision.validationStatus === 'degraded') ? 'degraded' : 'valid',
          intentSummary: `恢复历史结果组（${rows.length} 个正式产物）为新的正式版本`,
          impactLevel: 'version_restore',
          affectedScope: rows.length === 1 ? 'current_result_only' : 'historical_changeset_cohort',
          requiresJob: false,
          affectedNodeCount: 0,
          formalArtifactCount: rows.length,
          validatorIds: sourceValidatorIds,
          workflowGraph: restoredWorkflowGraph
            ? { graphId: restoredWorkflowGraph.graphId, sourceDigest: restoredWorkflowGraph.sourceDigest }
            : null,
          sourceWorkflowGraph: sourceWorkflowGraph
            ? { graphId: sourceWorkflowGraph.graphId, sourceDigest: sourceWorkflowGraph.sourceDigest }
            : null,
          restoredWorkflowGraph: restoredWorkflowGraph
            ? { graphId: restoredWorkflowGraph.graphId, sourceDigest: restoredWorkflowGraph.sourceDigest }
            : null,
        },
      },
    });
    const adopted = adoptResultChangeSet({
      projectId: input.projectId,
      workspaceRoot: input.workspaceRoot,
      changeSetId,
    }, { ...dependencies, getToolJob });
    const cohortRevisions = batch.revisions.map((revision) => repository.getRevision(revision.revisionId));
    return {
      restored: true,
      idempotent: false,
      changeSet: adopted.changeSet,
      revision: cohortRevisions.find((revision) => revision.artifactFamilyId === target.artifactFamilyId),
      cohortRevisions,
    };
  } catch (error) {
    const changeSet = repository.getChangeSet(changeSetId);
    if (changeSet?.status === 'running') {
      try { repository.transitionChangeSet({ changeSetId, to: 'validation_failed', reason: error.code || 'restore_failed' }); } catch { /* recovery scan */ }
    }
    throw error;
  }
}


module.exports = {
  restoreArtifactRevision,
};
