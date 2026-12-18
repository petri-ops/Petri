'use strict';

const {
  CONTROLLED_REPLAY_VERSION,
  ResultReplayError,
  fail,
  stableHash,
  parseJobResult,
  projectReplayExecutionCohort,
  replayCohortFingerprint,
  SHA256,
} = require('./cohort-package');
const { ResultRevisionSourceError } = require('../result-revision-source');

// HOST-REFACTOR-F3 — 自 ../result-replay-service.js 原样搬运回放上下文判定/指纹/错误包装簇（零行为变化）。
function assertPluginCompatibility({ sourceJob, sourceProjection, plugin }) {
  const sourcePlugin = sourceProjection.reproduction.plugin || {};
  const toolId = String(sourceJob?.tool_id || sourceJob?.toolId || '').trim();
  if (!plugin || !toolId || sourcePlugin.id !== toolId || String(plugin.id || '') !== toolId) {
    fail('replay_plugin_unavailable', 'The exact source plugin is unavailable.');
  }
  if (!sourcePlugin.version || !plugin.version || String(sourcePlugin.version) !== String(plugin.version)) {
    fail('replay_plugin_version_drift', 'The installed plugin version does not match the source Revision.');
  }
  const sourceLanguage = String(sourceProjection.language || '').toLowerCase();
  const pluginLanguage = String(plugin.language || '').toLowerCase();
  if (!sourceLanguage || sourceLanguage !== pluginLanguage) {
    fail('replay_plugin_language_drift', 'The installed plugin language does not match the source Revision.');
  }
  return { toolId, language: pluginLanguage };
}

function replayFingerprint({ projectId, revision, sourceProjection, sourceJob, executionParams, contextToken }) {
  const sourceResult = parseJobResult(sourceJob);
  const provenanceInputs = Array.isArray(sourceResult.executionProvenance?.inputs)
    ? sourceResult.executionProvenance.inputs
    : [];
  return stableHash({
    controlledReplayVersion: CONTROLLED_REPLAY_VERSION,
    projectId,
    revisionId: revision.revisionId,
    sourceCommit: revision.sourceCommit,
    sourceSha256: sourceProjection.sha256,
    parametersHash: sourceProjection.parameters?.sha256 || null,
    normalizedParameters: sourceProjection.parameters?.rawValues || null,
    inputHashes: provenanceInputs.map((input) => ({ id: input.id, relativePath: input.relativePath, sha256: input.sha256 })),
    executionParamKeys: Object.keys(executionParams).sort(),
    toolJobId: sourceJob.id,
    toolId: sourceJob.tool_id || sourceJob.toolId,
    pluginVersion: sourceProjection.reproduction.plugin?.version || null,
    contextToken: contextToken || null,
  });
}

function wrapSourceError(error) {
  if (error instanceof ResultReplayError) throw error;
  if (error instanceof ResultRevisionSourceError) {
    throw new ResultReplayError(error.code, error.message, error.status, error.detail);
  }
  throw error;
}

function resolveQualifiedReplayCohort({ repository, projectId, revision, getToolJob } = {}) {
  if (typeof repository?.resolveRestorableRevision !== 'function') {
    fail('replay_source_cohort_qualification_unavailable', 'Exact ReplayPackage proof requires Repository cohort qualification.');
  }
  let qualified;
  try {
    qualified = repository.resolveRestorableRevision({ revisionId: revision.revisionId, projectId });
  } catch (error) {
    fail(error.code || 'replay_source_cohort_invalid', error.message || 'Adopted source cohort is incomplete.', 409, error.detail || null);
  }
  if (qualified.changeSet.status !== 'adopted' || !qualified.changeSet.adoptedAt) {
    fail('replay_package_requires_adopted_revision', 'Exact ReplayPackage proof requires an adopted Revision cohort.');
  }
  const graphRef = qualified.changeSet.validationSummary?.workflowGraph || null;
  if (!graphRef?.graphId || !SHA256.test(String(graphRef.sourceDigest || ''))
      || typeof repository.getWorkflowGraph !== 'function') {
    fail('replay_workflow_graph_missing', 'Scientific replay requires a source-bound persisted workflow graph.');
  }
  let workflowGraph;
  try {
    workflowGraph = repository.getWorkflowGraph(graphRef.graphId);
  } catch (error) {
    fail('replay_workflow_graph_stale', 'Persisted workflow graph failed repository integrity validation.', 409, {
      cause: error.code || 'workflow_graph_read_failed',
    });
  }
  if (!workflowGraph) {
    fail('replay_workflow_graph_missing', 'Scientific replay workflow graph is unavailable.');
  }
  if (workflowGraph.graphId !== graphRef.graphId
      || workflowGraph.projectId !== projectId
      || workflowGraph.sourceDigest !== graphRef.sourceDigest) {
    fail('replay_workflow_graph_drift', 'Persisted workflow graph no longer matches the adopted ChangeSet.');
  }
  const execution = projectReplayExecutionCohort({
    sourceRevisions: qualified.cohort,
    selectedRevision: revision,
    workflowGraph,
    getToolJob,
  });
  return {
    sourceChangeSet: qualified.changeSet,
    sourceRevisions: qualified.cohort,
    workflowGraph,
    execution,
    fingerprint: replayCohortFingerprint({
      sourceChangeSet: qualified.changeSet,
      sourceRevisions: qualified.cohort,
      workflowGraph,
      execution,
    }),
  };
}


module.exports = {
  assertPluginCompatibility,
  replayFingerprint,
  wrapSourceError,
  resolveQualifiedReplayCohort,
};
