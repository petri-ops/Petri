// HOST-REFACTOR-F3 — baseline cohort 保证逻辑原样外迁（零行为变化）。
'use strict';

const path = require('path');
const { stableStringify } = require('../../../host/packages/kernel/lib/canonical-json.js');
const {buildAuthoritativeWorkflowGraph} = require('../result-workflow-graph');
const { validateResultStudioCandidate } = require('../result-plugin-validator');

const {ResultChangeSetError, deterministicId, projectRelativeOutput, resultOf, safeSegment, sha256, stableJson} = require('./internal');
const {
  resolveCandidateDescriptor,
} = require('./projections');
const {resolveBaseCommit, saveResultEditCheckpoint, startResultEditChangeSet, transitionResultEditWithCheckpoint} = require('./checkpoints');


function createEnsureCohort({ adoptBaselineChangeSet, resolveCompleteBaselineCohort, ensureBaselineArtifactRevision }) {
function ensureBaselineArtifactCohort(input = {}, dependencies = {}) {
  const descriptor = resolveCandidateDescriptor({
    dependencies,
    toolId: input.pluginId || input.sourceJob?.tool_id || input.sourceJob?.toolId,
  });
  if (!descriptor) return ensureBaselineArtifactRevision(input, dependencies);
  const repository = dependencies.repository;
  const adapter = dependencies.adapter;
  if (!repository || !adapter || typeof repository.appendRevisionBatch !== 'function') {
    throw new ResultChangeSetError('baseline_cohort_dependencies_missing', 'Baseline cohort registration requires the canonical Repository batch API.');
  }
  const projectId = String(input.projectId || '').trim();
  const workspaceRoot = path.resolve(input.workspaceRoot || '');
  const sourceJob = input.sourceJob;
  if (!projectId || !sourceJob || String(sourceJob.project_id || sourceJob.projectId || '') !== projectId
      || sourceJob.status !== 'completed') {
    throw new ResultChangeSetError('baseline_source_job_invalid', 'Baseline source must be a completed Job in the active project.');
  }
  const sourceResult = resultOf(sourceJob);
  const rawParams = sourceJob.params && typeof sourceJob.params === 'object' && !Array.isArray(sourceJob.params)
    ? sourceJob.params
    : (() => {
      try { return JSON.parse(sourceJob.params_json || '{}'); } catch { return {}; }
    })();
  const validation = validateResultStudioCandidate({
    descriptor,
    job: sourceJob,
    workspaceRoot,
    expectedScriptSha256: input.sourceScriptSha256,
    rawParams,
  });
  if (!validation.ok) {
    throw new ResultChangeSetError(
      'baseline_plugin_validation_failed',
      'The admitted source Job failed its Result Studio validator.',
      { validatorId: validation.validatorId, diagnostics: validation.diagnostics }
    );
  }
  const formalArtifacts = validation.formalArtifacts;
  const requested = String(input.artifactId || '').trim();
  if (!requested || !formalArtifacts.some((artifact) => artifact.artifactId === requested)) {
    throw new ResultChangeSetError('baseline_artifact_missing', 'Requested Artifact is not a descriptor-declared formal output.');
  }
  const cohortDigest = sha256(stableStringify(formalArtifacts.map((artifact) => ({
    artifactId: artifact.artifactId,
    sha256: artifact.sha256,
  })).sort((left, right) => left.artifactId.localeCompare(right.artifactId))));
  const existingById = new Map(formalArtifacts.map((artifact) => [
    artifact.artifactId,
    repository.findRevisionByJobArtifact({ projectId, toolJobId: sourceJob.id, artifactId: artifact.artifactId }),
  ]));
  const preferredChangeSetId = deterministicId('cs', 'baseline-cohort-v2', projectId, sourceJob.id, cohortDigest);
  const reusableChangeSetIds = [
    preferredChangeSetId,
    ...new Set([...existingById.values()].filter(Boolean).map((revision) => revision.changeSetId)),
  ];
  for (const existingChangeSetId of reusableChangeSetIds) {
    const reusable = resolveCompleteBaselineCohort({
      repository,
      changeSetId: existingChangeSetId,
      projectId,
      sourceJobId: sourceJob.id,
      formalArtifacts,
      validatorId: validation.validatorId,
    });
    if (reusable) {
      return {
        revision: reusable.revisions.find((revision) => revision.artifactId === requested),
        cohortRevisions: reusable.revisions,
        created: false,
        cohort: true,
      };
    }
  }

  const artifactFamilyIds = new Map(formalArtifacts.map((artifact) => [
    artifact.artifactId,
    deterministicId('af', projectId, sourceJob.id, artifact.artifactId),
  ]));
  const currentById = new Map(formalArtifacts.map((artifact) => [
    artifact.artifactId,
    repository.getCurrentRevision(artifactFamilyIds.get(artifact.artifactId), projectId),
  ]));
  const conflictingCurrent = formalArtifacts.find((artifact) => {
    const current = currentById.get(artifact.artifactId);
    return current && (current.toolJobId !== sourceJob.id
      || current.artifactId !== artifact.artifactId
      || current.outputHash !== artifact.sha256);
  });
  if (conflictingCurrent) {
    const current = currentById.get(conflictingCurrent.artifactId);
    throw new ResultChangeSetError(
      'baseline_cohort_current_conflict',
      'A different current Revision already owns a formal baseline Artifact family.',
      { artifactId: conflictingCurrent.artifactId, currentRevisionId: current.revisionId }
    );
  }

  let changeSetId = null;
  let changeSet = null;
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidateId = attempt === 0
      ? preferredChangeSetId
      : deterministicId('cs', `baseline-cohort-v2-repair-${attempt}`, projectId, sourceJob.id, cohortDigest);
    const candidate = repository.getChangeSet(candidateId);
    if (!candidate) {
      changeSetId = candidateId;
      break;
    }
    const preview = resolveCompleteBaselineCohort({
      repository,
      changeSetId: candidateId,
      projectId,
      sourceJobId: sourceJob.id,
      formalArtifacts,
      validatorId: validation.validatorId,
      allowedStatuses: ['preview_ready'],
    });
    if (preview) {
      adoptBaselineChangeSet({
        repository,
        adapter,
        changeSetId: candidateId,
        candidateCommit: preview.changeSet.candidateCommit,
        afterRefsApplied: dependencies.afterRefsApplied,
      });
      const adopted = resolveCompleteBaselineCohort({
        repository,
        changeSetId: candidateId,
        projectId,
        sourceJobId: sourceJob.id,
        formalArtifacts,
        validatorId: validation.validatorId,
      });
      if (!adopted) {
        throw new ResultChangeSetError('baseline_cohort_incoherent', 'Recovered baseline preview did not adopt as one complete cohort.');
      }
      return {
        revision: adopted.revisions.find((revision) => revision.artifactId === requested),
        cohortRevisions: adopted.revisions,
        created: false,
        cohort: true,
      };
    }
    if (['draft', 'running'].includes(candidate.status)
        && repository.listRevisionsByChangeSet(candidateId).length === 0) {
      changeSetId = candidateId;
      changeSet = candidate;
      break;
    }
  }
  if (!changeSetId) {
    throw new ResultChangeSetError(
      'baseline_cohort_registration_exhausted',
      'Unable to allocate a coherent baseline cohort after prior incomplete registrations.'
    );
  }
  const workingBranchRef = `refs/heads/petri/baseline/${changeSetId}`;
  const baseCommit = resolveBaseCommit(adapter, projectId);
  let candidateCommit = adapter.revParse(workingBranchRef);
  const language = String(input.language || '').toLowerCase() === 'python' ? 'python' : 'r';
  const extension = language === 'python' ? 'py' : 'R';
  const sourceScriptContent = input.sourceScriptContent;
  if (typeof sourceScriptContent !== 'string' || sha256(sourceScriptContent) !== input.sourceScriptSha256) {
    throw new ResultChangeSetError('baseline_script_hash_mismatch', 'Baseline script snapshot is unavailable or changed.');
  }
  const inputArtifactRefs = (sourceResult.executionProvenance?.inputs || [])
    .filter((entry) => entry && (entry.sourceArtifactRef || entry.id))
    .map((entry) => ({ artifactId: entry.sourceArtifactRef || entry.id, hash: entry.sha256 || null, role: entry.role || null }));
  const parameters = sourceResult.executionProvenance?.params?.normalized;
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
    throw new ResultChangeSetError('baseline_parameters_unavailable', 'Normalized execution parameters are required for a reproducible baseline.');
  }
  const parametersContent = stableJson(parameters);
  const parametersHash = sha256(parametersContent);
  const gitPathPrefix = String(dependencies.gitPathPrefix || '').replace(/^\/+|\/+$/g, '');
  const repositoryPath = (relativePath) => (
    gitPathPrefix ? path.posix.join(gitPathPrefix, relativePath) : relativePath
  );
  const cohortRows = formalArtifacts.map((artifact) => {
    const artifactFamilyId = artifactFamilyIds.get(artifact.artifactId);
    const revisionId = deterministicId('rev', 'baseline-cohort-v2', changeSetId, artifact.artifactId, artifact.sha256);
    const managedBase = path.posix.join('analysis/scripts', artifactFamilyId, revisionId);
    const scriptRelativePath = path.posix.join(managedBase, `${safeSegment(artifact.artifactId, 'artifact_id')}.${extension}`);
    const parametersRelativePath = path.posix.join(managedBase, 'parameters.json');
    const manifestRelativePath = path.posix.join(managedBase, 'materialization.json');
    const manifestContent = stableJson({
      resultStudioMaterializationVersion: 1,
      baseline: true,
      cohortDigest,
      changeSetId,
      revisionId,
      artifactFamilyId,
      artifactId: artifact.artifactId,
      pluginId: input.pluginId || sourceJob.tool_id,
      language,
      sourceToolJobId: sourceJob.id,
      scriptRelativePath,
      scriptSha256: input.sourceScriptSha256,
      parametersRelativePath,
      parametersSha256: parametersHash,
    });
    return {
      artifact,
      revisionId,
      artifactFamilyId,
      scriptRelativePath,
      parametersRelativePath,
      manifestRelativePath,
      parametersHash,
      manifestContent,
      revision: {
        revisionId,
        projectId,
        artifactFamilyId,
        artifactId: artifact.artifactId,
        parentRevisionIds: currentById.get(artifact.artifactId)
          ? [currentById.get(artifact.artifactId).revisionId]
          : [],
        sourceCommit: null,
        sourceScriptRef: {
          relativePath: scriptRelativePath,
          sha256: input.sourceScriptSha256,
          entryPoint: path.posix.basename(scriptRelativePath),
          artifactId: artifact.artifactId,
          rendererId: `${input.pluginId || sourceJob.tool_id}:${artifact.artifactId}`,
          language,
          origin: 'project_materialized',
        },
        inputArtifactRefs,
        parametersRef: parametersRelativePath,
        parametersHash,
        toolJobId: sourceJob.id,
        outputPath: projectRelativeOutput(workspaceRoot, artifact),
        outputHash: artifact.sha256,
        validationStatus: validation.validationStatus,
        reproducibilityStatus: 'available',
        changeSetId,
      },
    };
  });

  try {
    if (!changeSet) {
      const started = startResultEditChangeSet({ repository, stage: 'change_set', changeSet: {
        changeSetId,
        projectId,
        intentRef: `baseline:${sourceJob.id}:cohort`,
        baseCommit,
        workingBranchRef,
        createdBy: 'agent',
        parentArtifactRefs: [],
      } });
      changeSet = started.changeSet;
    } else if (changeSet.status === 'draft') {
      changeSet = transitionResultEditWithCheckpoint({
        repository, projectId, conversationId: null, changeSetId, to: 'running', stage: 'change_set',
      }).changeSet;
    }
    if (changeSet.status !== 'running') {
      throw new ResultChangeSetError('baseline_cohort_status_invalid', `Cannot complete baseline cohort from status ${changeSet.status}.`);
    }
    if (!candidateCommit) {
      const gitFiles = cohortRows.flatMap((row) => [
        { path: row.scriptRelativePath, content: sourceScriptContent },
        { path: row.parametersRelativePath, content: parametersContent },
        { path: row.manifestRelativePath, content: row.manifestContent },
      ]).map((file) => ({ ...file, path: repositoryPath(file.path) }));
      candidateCommit = adapter.commitVirtualFiles({
        parentCommit: baseCommit,
        ref: workingBranchRef,
        expectedOld: '0'.repeat(40),
        message: `Petri baseline cohort ${sourceJob.id}`,
        files: gitFiles,
      }).commit;
    }
    const revisionInputs = cohortRows.map((row) => ({ ...row.revision, sourceCommit: candidateCommit }));
    const graphBuilder = dependencies.buildCandidateWorkflowGraph || buildAuthoritativeWorkflowGraph;
    const resolvedWorkflowJobs = typeof dependencies.resolveWorkflowJobs === 'function'
      ? dependencies.resolveWorkflowJobs({ projectId, sourceJob })
      : [sourceJob];
    const workflowJobsById = new Map((Array.isArray(resolvedWorkflowJobs) ? resolvedWorkflowJobs : [])
      .filter((job) => job && typeof job === 'object')
      .map((job) => [String(job.id || '').trim(), job])
      .filter(([jobId]) => jobId));
    // The source Job was reloaded from canonical Job truth by the caller.  It
    // wins over any duplicate returned while resolving its immutable parents.
    workflowJobsById.set(sourceJob.id, sourceJob);
    const baselineGraphResult = graphBuilder({
      projectId,
      sourceToolJobId: sourceJob.id,
      jobs: [...workflowJobsById.values()],
      repository,
      requiredToolJobIds: [sourceJob.id],
      stagedRevisions: revisionInputs,
    });
    if (!baselineGraphResult || baselineGraphResult.ok !== true || !baselineGraphResult.graph) {
      throw new ResultChangeSetError(
        'baseline_workflow_graph_invalid',
        'Baseline Job could not be projected into one complete authoritative workflow graph.',
        { diagnostics: baselineGraphResult?.diagnostics || [] }
      );
    }
    const baselineWorkflowGraph = baselineGraphResult.graph;
    repository.appendRevisionBatch({
      revisions: revisionInputs,
      workflowGraph: baselineWorkflowGraph,
      transition: {
        changeSetId,
        to: 'preview_ready',
        candidateCommit,
        changedPaths: cohortRows.flatMap((row) => [
          { relativePath: row.scriptRelativePath, changeType: 'added', beforeHash: null, afterHash: input.sourceScriptSha256 },
          { relativePath: row.parametersRelativePath, changeType: 'added', beforeHash: null, afterHash: row.parametersHash },
          { relativePath: row.manifestRelativePath, changeType: 'added', beforeHash: null, afterHash: sha256(row.manifestContent) },
        ]),
        jobRefs: [sourceJob.id],
        candidateArtifactRefs: revisionInputs.map((row) => row.revisionId),
        validationSummary: {
          baseline: true,
          cohort: true,
          cohortDigest,
          formalArtifactIds: formalArtifacts.map((artifact) => artifact.artifactId),
          formalArtifactCount: formalArtifacts.length,
          formalArtifactCohort: revisionInputs.map((revision) => ({
            toolJobId: revision.toolJobId,
            artifactId: revision.artifactId,
            outputHash: revision.outputHash,
          })),
          validatorId: validation.validatorId,
          validatorIds: [validation.validatorId],
          artifactTruthStatus: 'valid',
          workflowGraph: {
            graphId: baselineWorkflowGraph.graphId,
            sourceDigest: baselineWorkflowGraph.sourceDigest,
          },
        },
      },
      beforeCommit: () => {
        saveResultEditCheckpoint({
          repository,
          projectId,
          conversationId: null,
          changeSetId,
          candidateCommit,
          stage: 'preview_ready',
          recovery: 'awaiting_user_decision',
        });
      },
    });
    if (repository.getChangeSet(changeSetId)?.status === 'preview_ready') {
      adoptBaselineChangeSet({
        repository,
        adapter,
        changeSetId,
        candidateCommit,
        afterRefsApplied: dependencies.afterRefsApplied,
      });
    }
    const complete = resolveCompleteBaselineCohort({
      repository,
      changeSetId,
      projectId,
      sourceJobId: sourceJob.id,
      formalArtifacts,
      validatorId: validation.validatorId,
    });
    if (!complete) {
      throw new ResultChangeSetError('baseline_cohort_incoherent', 'Baseline registration did not produce one complete adopted cohort.');
    }
    return {
      revision: complete.revisions.find((revision) => revision.artifactId === requested),
      cohortRevisions: complete.revisions,
      created: true,
      cohort: true,
    };
  } catch (error) {
    const current = repository.getChangeSet(changeSetId);
    if (current?.status === 'running') {
      try {
        transitionResultEditWithCheckpoint({
          repository,
          projectId,
          conversationId: null,
          changeSetId,
          to: 'validation_failed',
          stage: 'failed',
          recovery: error.code || 'baseline_cohort_failed',
          transition: {
            reason: error.code || 'baseline_cohort_failed',
            validationSummary: { error: error.code || 'baseline_cohort_failed' },
          },
        });
      } catch { /* recovery scan */ }
    }
    throw error;
  }
}

/**
 * 把一个已经完成且 Artifact Truth=valid 的普通 Job 登记成 lineage 的 v1。
 *
 * 这是 RS5 的生产入口：RS2 只有表和 Repository，RS3/RS4 若没有 v1 会一直
 * 得到 null revision。登记使用确定性 id，且每个 root Job/Artifact 拥有自己的
 * family；无法证明两个普通 Job 同源时绝不擅自把它们并入同一 lineage。
 */

  return { ensureBaselineArtifactCohort };
}
module.exports = { createEnsureCohort };

