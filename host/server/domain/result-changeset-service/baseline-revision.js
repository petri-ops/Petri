// HOST-REFACTOR-F3 — baseline revision 保证逻辑原样外迁（零行为变化）。
'use strict';

const path = require('path');




const {ResultChangeSetError, MAX_PARAMETERS_BYTES, MAX_SCRIPT_BYTES, deterministicId, exactArtifact, hashFile, projectRelativeOutput, safeSegment, sha256, stableJson} = require('./internal');

const {resolveBaseCommit, saveResultEditCheckpoint, startResultEditChangeSet, transitionResultEditWithCheckpoint} = require('./checkpoints');


function createEnsureRevision({ adoptBaselineChangeSet }) {
function ensureBaselineArtifactRevision(input = {}, dependencies = {}) {
  const repository = dependencies.repository;
  const adapter = dependencies.adapter;
  if (!repository || !adapter) {
    throw new ResultChangeSetError('baseline_dependencies_missing', 'Baseline registration requires repository and Git adapter.');
  }
  const projectId = String(input.projectId || '').trim();
  const workspaceRoot = path.resolve(input.workspaceRoot || '');
  const sourceJob = input.sourceJob;
  const artifactId = String(input.artifactId || '').trim();
  if (!projectId || !sourceJob || String(sourceJob.project_id || sourceJob.projectId || '') !== projectId
    || sourceJob.status !== 'completed') {
    throw new ResultChangeSetError('baseline_source_job_invalid', 'Baseline source must be a completed Job in the active project.');
  }
  const existing = repository.findRevisionByJobArtifact({
    projectId,
    toolJobId: sourceJob.id,
    artifactId,
  });
  if (existing) return { revision: existing, created: false };

  const result = sourceJob.result || {};
  if (!result.artifactTruth || result.artifactTruth.status !== 'valid' || result.artifactTruth.blocking === true) {
    throw new ResultChangeSetError('baseline_artifact_truth_invalid', 'Only valid non-blocking Artifact Truth can become a baseline Revision.');
  }
  const artifact = exactArtifact(result, artifactId);
  if (!artifact) throw new ResultChangeSetError('baseline_artifact_missing', 'Baseline artifact id is not uniquely present.');
  const outputPath = projectRelativeOutput(workspaceRoot, artifact);
  const outputHash = hashFile(artifact.path);
  const provenanceArtifact = (result.executionProvenance?.artifacts || [])
    .find((entry) => entry && entry.id === artifactId);
  if (!outputHash || !provenanceArtifact || provenanceArtifact.sha256 !== outputHash) {
    throw new ResultChangeSetError('baseline_artifact_hash_mismatch', 'Baseline Artifact hash does not match execution provenance.');
  }

  const sourceScriptContent = input.sourceScriptContent;
  const sourceScriptSha256 = sha256(sourceScriptContent || '');
  if (typeof sourceScriptContent !== 'string' || !input.sourceScriptSha256
    || sourceScriptSha256 !== input.sourceScriptSha256
    || Buffer.byteLength(sourceScriptContent) > MAX_SCRIPT_BYTES) {
    throw new ResultChangeSetError('baseline_script_hash_mismatch', 'Baseline script snapshot is unavailable or changed.');
  }
  const pluginId = safeSegment(input.pluginId || sourceJob.tool_id || sourceJob.toolId, 'plugin_id');
  const language = String(input.language || '').toLowerCase() === 'python' ? 'python' : 'r';
  const extension = language === 'python' ? 'py' : 'R';
  const artifactFamilyId = deterministicId('af', projectId, sourceJob.id, artifactId);
  const revisionId = deterministicId('rev', projectId, sourceJob.id, artifactId, outputHash);
  const changeSetId = deterministicId('cs', 'baseline', projectId, sourceJob.id, artifactId, outputHash);
  const workingBranchRef = `refs/heads/petri/baseline/${changeSetId}`;
  const managedBase = path.posix.join('analysis/scripts', artifactFamilyId, revisionId);
  const scriptRelativePath = path.posix.join(managedBase, `${safeSegment(artifactId, 'artifact_id')}.${extension}`);
  const parametersRelativePath = path.posix.join(managedBase, 'parameters.json');
  const manifestRelativePath = path.posix.join(managedBase, 'materialization.json');
  const parameters = result.executionProvenance?.params?.normalized;
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
    throw new ResultChangeSetError('baseline_parameters_unavailable', 'Normalized execution parameters are required for a reproducible baseline.');
  }
  const parametersContent = stableJson(parameters);
  if (Buffer.byteLength(parametersContent) > MAX_PARAMETERS_BYTES) {
    throw new ResultChangeSetError('baseline_parameters_too_large', 'Normalized baseline parameters exceed 1 MiB.');
  }
  const parametersHash = sha256(parametersContent);
  const rendererId = `${pluginId}:${artifactId}`;
  const manifestContent = stableJson({
    resultStudioMaterializationVersion: 1,
    baseline: true,
    changeSetId,
    revisionId,
    artifactFamilyId,
    artifactId,
    rendererId,
    pluginId,
    language,
    sourceToolJobId: sourceJob.id,
    scriptRelativePath,
    scriptSha256: sourceScriptSha256,
    parametersRelativePath,
    parametersSha256: parametersHash,
  });
  const baseCommit = resolveBaseCommit(adapter, projectId);
  let changeSet = repository.getChangeSet(changeSetId);
  let candidateCommit = adapter.revParse(workingBranchRef);
  try {
    if (!changeSet) {
      const started = startResultEditChangeSet({ repository, stage: 'change_set', changeSet: {
        changeSetId,
        projectId,
        intentRef: `baseline:${sourceJob.id}:${artifactId}`,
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
    if (!candidateCommit) {
      const gitPathPrefix = String(dependencies.gitPathPrefix || '').replace(/^\/+|\/+$/g, '');
      const files = [
        { path: scriptRelativePath, content: sourceScriptContent },
        { path: parametersRelativePath, content: parametersContent },
        { path: manifestRelativePath, content: manifestContent },
      ].map((file) => ({
        ...file,
        path: gitPathPrefix ? path.posix.join(gitPathPrefix, file.path) : file.path,
      }));
      candidateCommit = adapter.commitVirtualFiles({
        parentCommit: baseCommit,
        ref: workingBranchRef,
        expectedOld: '0'.repeat(40),
        message: `Petri baseline ${sourceJob.id}: ${artifactId}`,
        files,
      }).commit;
    }
    const inputArtifactRefs = (result.executionProvenance?.inputs || [])
      .filter((entry) => entry && (entry.sourceArtifactRef || entry.id))
      .map((entry) => ({
        artifactId: entry.sourceArtifactRef || entry.id,
        hash: entry.sha256 || null,
        role: entry.role || null,
      }));
    const revisionInput = {
      revisionId,
      projectId,
      artifactFamilyId,
      artifactId,
      parentRevisionIds: [],
      sourceCommit: candidateCommit,
      sourceScriptRef: {
        relativePath: scriptRelativePath,
        sha256: sourceScriptSha256,
        entryPoint: path.posix.basename(scriptRelativePath),
        artifactId,
        rendererId,
        language,
        origin: 'project_materialized',
      },
      inputArtifactRefs,
      parametersRef: parametersRelativePath,
      parametersHash,
      toolJobId: sourceJob.id,
      outputPath,
      outputHash,
      validationStatus: result.artifactTruth.status,
      reproducibilityStatus: 'available',
      changeSetId,
    };
    const changedPaths = [
      { relativePath: scriptRelativePath, changeType: 'added', beforeHash: null, afterHash: sourceScriptSha256 },
      { relativePath: parametersRelativePath, changeType: 'added', beforeHash: null, afterHash: parametersHash },
      { relativePath: manifestRelativePath, changeType: 'added', beforeHash: null, afterHash: sha256(manifestContent) },
    ];
    const validationSummary = {
      artifactTruthStatus: 'valid',
      baseline: true,
      outputSha256: outputHash,
      formalArtifactCount: 1,
      formalArtifactCohort: [{ toolJobId: sourceJob.id, artifactId, outputHash }],
    };
    let revision = repository.getRevision(revisionId);
    changeSet = repository.getChangeSet(changeSetId);
    if (!revision) {
      const batch = repository.appendRevisionBatch({
        revisions: [revisionInput],
        transition: {
          changeSetId,
          to: 'preview_ready',
          candidateCommit,
          changedPaths,
          jobRefs: [sourceJob.id],
          candidateArtifactRefs: [revisionId],
          validationSummary,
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
      revision = batch.revisions[0];
      changeSet = batch.changeSet;
    } else if (changeSet.status === 'running') {
      changeSet = transitionResultEditWithCheckpoint({
        repository,
        projectId,
        conversationId: null,
        changeSetId,
        to: 'preview_ready',
        candidateCommit,
        stage: 'preview_ready',
        recovery: 'awaiting_user_decision',
        transition: {
          changedPaths,
          jobRefs: [sourceJob.id],
          candidateArtifactRefs: [revisionId],
          validationSummary,
        },
      }).changeSet;
    }
    if (changeSet.status === 'preview_ready') {
      adoptBaselineChangeSet({
        repository,
        adapter,
        changeSetId,
        candidateCommit,
        afterRefsApplied: dependencies.afterRefsApplied,
      });
    }
    return { revision: repository.getRevision(revisionId), created: true };
  } catch (error) {
    const current = repository.getChangeSet(changeSetId);
    if (current && current.status === 'running') {
      try {
        transitionResultEditWithCheckpoint({
          repository,
          projectId,
          conversationId: null,
          changeSetId,
          to: 'validation_failed',
          stage: 'failed',
          recovery: error.code || 'baseline_registration_failed',
          transition: {
            reason: error.code || 'baseline_registration_failed',
            validationSummary: { error: error.code || 'baseline_registration_failed' },
          },
        });
      } catch { /* leave the durable running record for recovery */ }
    }
    throw error;
  }
}

  return { ensureBaselineArtifactRevision };
}
module.exports = { createEnsureRevision };

