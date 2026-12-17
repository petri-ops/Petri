'use strict';

const path = require('path');
const {
  ResultChangeSetError,
  id,
  projectRelativeOutput,
  resultOf,
} = require('./internal');
const { exactProvenanceArtifact } = require('./projections');
const { resolveExactFormalSourceRevision } = require('./baseline-cohort');

// HOST-REFACTOR-F3 — 自 ../result-changeset-service.js 原样搬运候选 revision 输入装配簇（零行为变化）。
function buildCandidateRevisionInputs({
  repository,
  projectId,
  workspaceRoot,
  changeSetId,
  candidateCommit,
  revisionId,
  inputArtifactRefs,
  materialized,
  input,
  rootValidation,
  sourceRevision,
  sourceJob,
  candidateJob,
  downstreamCandidates,
}) {
  const sourceRevisionForFormalArtifact = ({ formalArtifact, selectedRevision, sourceFormalJob }) => {
    const formalSourceRevision = resolveExactFormalSourceRevision({
      repository,
      projectId,
      selectedRevision,
      sourceToolJobId: sourceFormalJob.id,
      artifactId: formalArtifact.artifactId,
    });
    const sourceProvenanceArtifact = exactProvenanceArtifact(resultOf(sourceFormalJob), formalArtifact.artifactId);
    if (!formalSourceRevision || formalSourceRevision.projectId !== projectId
        || formalSourceRevision.toolJobId !== sourceFormalJob.id
        || formalSourceRevision.artifactId !== formalArtifact.artifactId
        || !sourceProvenanceArtifact || sourceProvenanceArtifact.sha256 !== formalSourceRevision.outputHash) {
      throw new ResultChangeSetError(
        'candidate_formal_source_revision_missing',
        'Every produced formal output requires an exact source Revision in the same Job cohort.',
        { toolJobId: sourceFormalJob.id, artifactId: formalArtifact.artifactId }
      );
    }
    return formalSourceRevision;
  };
  const rootRevisionInputs = rootValidation.formalArtifacts.map((formalArtifact) => {
    const formalSourceRevision = sourceRevisionForFormalArtifact({
      formalArtifact,
      selectedRevision: sourceRevision,
      sourceFormalJob: sourceJob,
    });
    const formalRevisionId = formalArtifact.artifactId === sourceRevision.artifactId ? revisionId : id('rev');
    return {
      revisionId: formalRevisionId,
      projectId,
      artifactFamilyId: formalSourceRevision.artifactFamilyId,
      artifactId: formalArtifact.artifactId,
      parentRevisionIds: [formalSourceRevision.revisionId],
      sourceCommit: candidateCommit,
      sourceScriptRef: {
        relativePath: materialized.scriptRelativePath,
        sha256: materialized.scriptSha256,
        entryPoint: path.posix.basename(materialized.scriptRelativePath),
        artifactId: formalArtifact.artifactId,
        rendererId: `${input.pluginId}:${formalArtifact.artifactId}`,
        language: materialized.language,
        origin: 'project_materialized',
      },
      inputArtifactRefs,
      parametersRef: materialized.parametersRelativePath,
      parametersHash: materialized.parametersSha256,
      toolJobId: candidateJob.id,
      outputPath: projectRelativeOutput(workspaceRoot, formalArtifact),
      outputHash: formalArtifact.sha256,
      validationStatus: rootValidation.status,
      reproducibilityStatus: rootValidation.reproducibilityStatus,
      changeSetId,
    };
  });
  const downstreamRevisionIds = new Set();
  const downstreamRevisionInputs = downstreamCandidates.flatMap((entry) => {
    const downstreamInputArtifactRefs = (entry.result.executionProvenance?.inputs || [])
      .filter((item) => item && (item.sourceArtifactRef || item.id))
      .map((item) => ({
        artifactId: item.sourceArtifactRef || item.id,
        hash: item.sha256 || null,
        role: item.role || null,
      }));
    return entry.validation.formalArtifacts.map((formalArtifact) => {
      const formalSourceRevision = sourceRevisionForFormalArtifact({
        formalArtifact,
        selectedRevision: entry.sourceRevision,
        sourceFormalJob: entry.sourceJob,
      });
      const formalRevisionId = formalArtifact.artifactId === entry.sourceRevision.artifactId
        ? entry.revisionId
        : id('rev');
      downstreamRevisionIds.add(formalRevisionId);
      return {
        revisionId: formalRevisionId,
        projectId,
        artifactFamilyId: formalSourceRevision.artifactFamilyId,
        artifactId: formalArtifact.artifactId,
        parentRevisionIds: [formalSourceRevision.revisionId, revisionId],
        sourceCommit: candidateCommit,
        sourceScriptRef: {
          relativePath: entry.materialization.scriptRelativePath,
          sha256: entry.materialization.scriptSha256,
          entryPoint: path.posix.basename(entry.materialization.scriptRelativePath),
          artifactId: formalArtifact.artifactId,
          rendererId: `${entry.toolId}:${formalArtifact.artifactId}`,
          language: entry.materialization.language,
          origin: 'project_materialized',
        },
        inputArtifactRefs: downstreamInputArtifactRefs,
        parametersRef: entry.materialization.parametersRelativePath,
        parametersHash: entry.materialization.parametersSha256,
        toolJobId: entry.job.id,
        outputPath: projectRelativeOutput(workspaceRoot, formalArtifact),
        outputHash: formalArtifact.sha256,
        validationStatus: entry.validation.status,
        reproducibilityStatus: entry.validation.reproducibilityStatus,
        changeSetId,
      };
    });
  });
  const revisionInputs = [...rootRevisionInputs, ...downstreamRevisionInputs];

  return { revisionInputs, downstreamRevisionIds };
}

module.exports = {
  buildCandidateRevisionInputs,
};
