'use strict';

const { verifyExecutionProvenance } = require('./execution-provenance');
const {
  RESULT_WORKFLOW_GRAPH_VERSION,
  RESULT_WORKFLOW_GRAPH_MIGRATION_VERSION,
  WORKFLOW_GRAPH_AUTHORITY,
  SHA256,
  WORKFLOW_GRAPH_SCHEMA_STATEMENTS,
  WORKFLOW_GRAPH_MIGRATION_HEADER,
  buildWorkflowGraphMigrationSql,
  ensureResultWorkflowGraphSchema,
  trimmed,
  workflowGraphDigest,
  diagnostic,
  edgeIdentity,
  verifyWorkflowGraphIntegrity
} = require('./result-workflow-graph-integrity');

function parseJobResult(job) {
  if (!job) return {};
  if (job.result && typeof job.result === 'object') return job.result;
  if (job.result_json && typeof job.result_json === 'object') return job.result_json;
  try { return JSON.parse(job.result_json || '{}'); } catch { return {}; }
}

function projectJobNode(job) {
  const result = parseJobResult(job);
  const provenance = result.executionProvenance || {};
  const artifacts = Array.isArray(provenance.artifacts) ? provenance.artifacts : [];
  return {
    id: `job:${job.id}`,
    toolJobId: job.id,
    toolId: trimmed(job.tool_id || job.toolId) || null,
    artifactIds: [...new Set(artifacts.map((item) => trimmed(item && item.id)).filter(Boolean))].sort(),
    provenanceHash: trimmed(provenance.provenanceHash) || null,
    dependsOn: [],
  };
}

function validCompletedJob(job, projectId) {
  if (!job || trimmed(job.id) === '' || !trimmed(job.tool_id || job.toolId)
      || trimmed(job.project_id || job.projectId) !== projectId || job.status !== 'completed') return false;
  const result = parseJobResult(job);
  const provenance = result.executionProvenance || null;
  if (result.artifactTruth?.status !== 'valid' || result.artifactTruth?.blocking === true) return false;
  if (!provenance || provenance.executionProvenanceVersion !== 1 || provenance.toolJobId !== job.id || trimmed(provenance.projectId) !== projectId) return false;
  if (!verifyExecutionProvenance(provenance).ok) return false;
  if (!Array.isArray(provenance.artifacts) || provenance.artifacts.length === 0) return false;
  return provenance.artifacts.every((artifact) => trimmed(artifact && artifact.id) && SHA256.test(trimmed(artifact.sha256)));
}

function validateLineage({ input, projectId, repository, stagedRevisionsById = null }) {
  const lineage = input && input.lineage;
  if (!lineage || typeof lineage !== 'object' || Array.isArray(lineage)) return { ok: false, ignored: true };
  if (lineage.lineageVersion !== 1 || !['selection', 'artifact'].includes(lineage.kind)) {
    return { ok: false, diagnostic: diagnostic('workflow_lineage_invalid', 'Workflow input lineage has an unsupported contract.', { lineageVersion: lineage.lineageVersion, kind: lineage.kind }) };
  }
  const sourceRevisionId = trimmed(lineage.sourceRevisionId);
  const sourceToolJobId = trimmed(lineage.sourceToolJobId);
  const sourceArtifactId = trimmed(lineage.sourceArtifactId);
  const sourceOutputHash = trimmed(lineage.sourceOutputHash);
  const materializationHash = trimmed(lineage.materializationHash);
  if (!sourceRevisionId || !sourceToolJobId || !sourceArtifactId
      || !SHA256.test(sourceOutputHash) || !SHA256.test(materializationHash)) {
    return { ok: false, diagnostic: diagnostic('workflow_lineage_incomplete', 'Workflow input lineage lacks an immutable source revision, selection or hash.') };
  }
  if (!SHA256.test(trimmed(input.sha256)) || input.sha256 !== materializationHash) {
    return { ok: false, diagnostic: diagnostic('workflow_materialization_hash_drift', 'Materialized downstream input no longer matches its persisted lineage hash.', { inputId: input.id || null }) };
  }
  const stagedRevision = stagedRevisionsById instanceof Map
    ? stagedRevisionsById.get(sourceRevisionId) || null
    : null;
  const revision = stagedRevision || (repository && typeof repository.getRevision === 'function'
    ? repository.getRevision(sourceRevisionId)
    : null);
  if (!revision || revision.projectId !== projectId || revision.revisionId !== sourceRevisionId
      || revision.toolJobId !== sourceToolJobId || revision.artifactId !== sourceArtifactId
      || revision.outputHash !== sourceOutputHash) {
    return { ok: false, diagnostic: diagnostic('workflow_source_revision_drift', 'Workflow lineage no longer resolves to the recorded source ArtifactRevision.') };
  }
  if (lineage.kind === 'artifact') {
    // An artifact edge is an exact immutable-byte hand-off.  A transformed
    // file must use a distinct lineage kind rather than masquerading as the
    // upstream Artifact; otherwise an affected-subgraph rerun could silently
    // consume a different data set.
    if (materializationHash !== sourceOutputHash) {
      return { ok: false, diagnostic: diagnostic('workflow_artifact_materialization_drift', 'Artifact lineage must materialize the exact source Artifact bytes.') };
    }
    return {
      ok: true,
      edge: {
        kind: 'artifact',
        fromNodeId: `job:${sourceToolJobId}`,
        sourceToolJobId,
        sourceRevisionId,
        sourceArtifactId,
        sourceOutputHash,
        selectionId: null,
        selectionHash: null,
        inputId: trimmed(input.id) || null,
      },
    };
  }
  const selectionId = trimmed(lineage.selectionId);
  const selectionHash = trimmed(lineage.selectionHash);
  if (!selectionId || !SHA256.test(selectionHash)) {
    return { ok: false, diagnostic: diagnostic('workflow_lineage_incomplete', 'Selection workflow lineage lacks a durable selection identity or hash.') };
  }
  const selection = repository && typeof repository.getSelection === 'function' ? repository.getSelection(selectionId) : null;
  if (!selection || selection.projectId !== projectId || selection.revisionId !== sourceRevisionId
      || selection.artifactId !== sourceArtifactId || selection.entityIdsHash !== selectionHash) {
    return { ok: false, diagnostic: diagnostic('workflow_selection_drift', 'Workflow lineage selection changed or no longer belongs to the source Revision.') };
  }
  return {
    ok: true,
    edge: {
      kind: 'selection',
      fromNodeId: `job:${sourceToolJobId}`,
      sourceToolJobId,
      sourceRevisionId,
      sourceArtifactId,
      sourceOutputHash,
      selectionId,
      selectionHash,
      inputId: trimmed(input.id) || null,
    },
  };
}

function normalizedRequiredJobIds(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => trimmed(value))
    .filter(Boolean))]
    .sort();
}

function selectActiveWorkflowJobs({ jobs, repository, projectId, rootJobId, requiredJobIds, stagedRevisions }) {
  if (!repository || typeof repository.listCurrentRevisions !== 'function') {
    return { ok: true, jobs };
  }
  let currentRevisions;
  try { currentRevisions = repository.listCurrentRevisions(projectId); } catch {
    return {
      ok: false,
      diagnostic: diagnostic('workflow_current_revisions_unavailable', 'Current ArtifactRevision truth is unavailable.'),
    };
  }
  if (!Array.isArray(currentRevisions)) {
    return {
      ok: false,
      diagnostic: diagnostic('workflow_current_revisions_invalid', 'Current ArtifactRevision truth has an invalid shape.'),
    };
  }
  const jobsById = new Map((Array.isArray(jobs) ? jobs : [])
    .filter((job) => trimmed(job?.id))
    .map((job) => [trimmed(job.id), job]));
  const activeJobIds = new Set([
    rootJobId,
    ...requiredJobIds,
    ...currentRevisions.map((revision) => trimmed(revision?.toolJobId)).filter(Boolean),
    ...(Array.isArray(stagedRevisions) ? stagedRevisions : [])
      .map((revision) => trimmed(revision?.toolJobId)).filter(Boolean),
  ]);
  const queue = [...activeJobIds];
  while (queue.length > 0) {
    const toolJobId = queue.shift();
    const provenanceInputs = parseJobResult(jobsById.get(toolJobId)).executionProvenance?.inputs;
    for (const input of Array.isArray(provenanceInputs) ? provenanceInputs : []) {
      const parentJobId = trimmed(input?.lineage?.sourceToolJobId);
      if (parentJobId && !activeJobIds.has(parentJobId)) {
        activeJobIds.add(parentJobId);
        queue.push(parentJobId);
      }
    }
  }
  return {
    ok: true,
    jobs: (Array.isArray(jobs) ? jobs : []).filter((job) => activeJobIds.has(trimmed(job?.id))),
  };
}

function stagedRevisionIndex(stagedRevisions, projectId) {
  const byId = new Map();
  const diagnostics = [];
  for (const revision of Array.isArray(stagedRevisions) ? stagedRevisions : []) {
    const revisionId = trimmed(revision && revision.revisionId);
    if (!revisionId || trimmed(revision && revision.projectId) !== projectId
        || !trimmed(revision && revision.toolJobId) || !trimmed(revision && revision.artifactId)
        || !SHA256.test(trimmed(revision && revision.outputHash))) {
      diagnostics.push(diagnostic(
        'workflow_staged_revision_invalid',
        'A staged candidate Revision is incomplete or belongs to another project.',
        { revisionId: revisionId || null }
      ));
      continue;
    }
    if (byId.has(revisionId)) {
      diagnostics.push(diagnostic(
        'workflow_staged_revision_duplicate',
        'A staged candidate Revision id is duplicated.',
        { revisionId }
      ));
      continue;
    }
    byId.set(revisionId, revision);
  }
  return { byId, diagnostics };
}

function artifactProducerIndexes(validJobs) {
  const byHash = new Map();
  const byArtifactId = new Map();
  const add = (index, key, nodeId) => {
    if (!key) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(nodeId);
  };
  for (const job of validJobs) {
    const nodeId = `job:${job.id}`;
    const artifacts = parseJobResult(job).executionProvenance?.artifacts || [];
    for (const artifact of artifacts) {
      add(byHash, trimmed(artifact && artifact.sha256), nodeId);
      add(byArtifactId, trimmed(artifact && artifact.id), nodeId);
    }
  }
  return { byHash, byArtifactId };
}

function missingLineageParents({ input, repository, nodesById, producerIndexes }) {
  const parents = new Set();
  const inputHash = trimmed(input && input.sha256);
  const sourceArtifactRef = trimmed(input && input.sourceArtifactRef);
  for (const nodeId of producerIndexes.byHash.get(inputHash) || []) parents.add(nodeId);
  for (const nodeId of producerIndexes.byArtifactId.get(sourceArtifactRef) || []) parents.add(nodeId);
  if (sourceArtifactRef && repository && typeof repository.getRevision === 'function') {
    const revision = repository.getRevision(sourceArtifactRef);
    const nodeId = revision && `job:${trimmed(revision.toolJobId)}`;
    if (nodeId && nodesById.has(nodeId)) parents.add(nodeId);
  }
  return [...parents].sort();
}

function topologicalComponent({ rootId, nodesById, edges }) {
  const adjacency = new Map();
  for (const id of nodesById.keys()) adjacency.set(id, new Set());
  for (const edge of edges) {
    if (!adjacency.has(edge.fromNodeId) || !adjacency.has(edge.toNodeId)) continue;
    adjacency.get(edge.fromNodeId).add(edge.toNodeId);
    adjacency.get(edge.toNodeId).add(edge.fromNodeId);
  }
  const component = new Set();
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift();
    if (component.has(id) || !adjacency.has(id)) continue;
    component.add(id);
    queue.push(...adjacency.get(id));
  }
  const directed = edges.filter((edge) => component.has(edge.fromNodeId) && component.has(edge.toNodeId));
  const children = new Map([...component].map((id) => [id, new Set()]));
  const indegree = new Map([...component].map((id) => [id, 0]));
  for (const edge of directed) {
    if (children.get(edge.fromNodeId).has(edge.toNodeId)) continue;
    children.get(edge.fromNodeId).add(edge.toNodeId);
    indegree.set(edge.toNodeId, indegree.get(edge.toNodeId) + 1);
  }
  const ready = [...component].filter((id) => indegree.get(id) === 0).sort();
  const ordered = [];
  while (ready.length > 0) {
    const id = ready.shift();
    ordered.push(id);
    for (const child of [...children.get(id)].sort()) {
      indegree.set(child, indegree.get(child) - 1);
      if (indegree.get(child) === 0) ready.push(child);
    }
    ready.sort();
  }
  return { component, edges: directed, ordered, cyclic: ordered.length !== component.size };
}

/**
 * Build a graph solely from persisted Job / ArtifactRevision / Selection truth.
 * No caller-supplied node, edge or WorkflowPlan is read.
 */
function buildAuthoritativeWorkflowGraph({
  projectId,
  sourceToolJobId,
  jobs = [],
  repository,
  requiredToolJobIds = [],
  stagedRevisions = [],
} = {}) {
  const normalizedProjectId = trimmed(projectId);
  const rootJobId = trimmed(sourceToolJobId);
  if (!normalizedProjectId || !rootJobId || !repository) {
    return { ok: false, diagnostics: [diagnostic('workflow_truth_context_missing', 'Project, source Job and Result Studio repository are required.')] };
  }
  const requiredJobIds = normalizedRequiredJobIds(requiredToolJobIds);
  const staged = stagedRevisionIndex(stagedRevisions, normalizedProjectId);
  if (staged.diagnostics.length > 0) return { ok: false, diagnostics: staged.diagnostics };
  const active = selectActiveWorkflowJobs({
    jobs: Array.isArray(jobs) ? jobs : [],
    repository,
    projectId: normalizedProjectId,
    rootJobId,
    requiredJobIds,
    stagedRevisions,
  });
  if (!active.ok) return { ok: false, diagnostics: [active.diagnostic] };
  const validJobs = active.jobs.filter((job) => validCompletedJob(job, normalizedProjectId));
  const entryJob = validJobs.find((job) => job.id === rootJobId) || null;
  if (!entryJob) {
    return { ok: false, diagnostics: [diagnostic('workflow_source_job_unverified', 'The source Job is not a completed valid Artifact Truth record.')] };
  }
  const nodesById = new Map(validJobs.map((job) => [`job:${job.id}`, projectJobNode(job)]));
  const diagnostics = [];
  const edges = [];
  const edgeKeys = new Set();
  const missingLineageInputs = [];
  for (const job of validJobs) {
    const provenance = parseJobResult(job).executionProvenance;
    for (const input of provenance.inputs || []) {
      const lineage = validateLineage({
        input,
        projectId: normalizedProjectId,
        repository,
        stagedRevisionsById: staged.byId,
      });
      if (lineage.ignored) {
        missingLineageInputs.push({ job, input });
        continue;
      }
      if (!lineage.ok) {
        diagnostics.push({ ...lineage.diagnostic, detail: { ...(lineage.diagnostic.detail || {}), toolJobId: job.id } });
        continue;
      }
      if (!nodesById.has(lineage.edge.fromNodeId)) {
        diagnostics.push(diagnostic('workflow_parent_job_unverified', 'Workflow lineage points to a Job without valid Artifact Truth.', { toolJobId: job.id, sourceToolJobId: lineage.edge.sourceToolJobId }));
        continue;
      }
      const edge = { ...lineage.edge, toNodeId: `job:${job.id}` };
      const key = edgeIdentity(edge);
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push(edge);
      }
    }
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics };
  const rootId = `job:${rootJobId}`;
  const component = topologicalComponent({ rootId, nodesById, edges });
  if (component.cyclic) return { ok: false, diagnostics: [diagnostic('workflow_cycle_detected', 'Persisted Job lineage contains a cycle.')] };
  const authoritativeRootIds = component.ordered.filter((nodeId) => (
    !component.edges.some((edge) => edge.toNodeId === nodeId)
  ));
  if (authoritativeRootIds.length !== 1) {
    return {
      ok: false,
      diagnostics: [diagnostic(
        'workflow_root_ambiguous',
        'Persisted Job lineage must resolve to exactly one authoritative upstream root.',
        { entryToolJobId: rootJobId, rootNodeIds: authoritativeRootIds }
      )],
    };
  }
  const authoritativeRootId = authoritativeRootIds[0];
  const authoritativeRootJobId = nodesById.get(authoritativeRootId).toolJobId;
  const producerIndexes = artifactProducerIndexes(validJobs);
  for (const { job, input } of missingLineageInputs) {
    const jobNodeId = `job:${job.id}`;
    const candidateParents = missingLineageParents({ input, repository, nodesById, producerIndexes })
      .filter((nodeId) => nodeId !== jobNodeId);
    const touchesComponent = component.component.has(jobNodeId)
      || candidateParents.some((nodeId) => component.component.has(nodeId));
    if (!touchesComponent) continue;
    if (candidateParents.length === 0 && !trimmed(input && input.sourceArtifactRef)) continue;
    diagnostics.push(diagnostic(
      'workflow_lineage_missing',
      'A Job input connected to this workflow lacks server-issued immutable lineage.',
      {
        toolJobId: job.id,
        inputId: trimmed(input && input.id) || null,
        sourceArtifactRef: trimmed(input && input.sourceArtifactRef) || null,
        candidateParentNodeIds: candidateParents,
      }
    ));
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics };
  for (const requiredJobId of requiredJobIds) {
    const requiredNodeId = `job:${requiredJobId}`;
    if (!nodesById.has(requiredNodeId)) {
      diagnostics.push(diagnostic(
        'workflow_required_job_unverified',
        'The Job required by this graph snapshot is not completed valid Artifact Truth.',
        { toolJobId: requiredJobId }
      ));
    } else if (!component.component.has(requiredNodeId)) {
      diagnostics.push(diagnostic(
        'workflow_required_job_disconnected',
        'The Job required by this graph snapshot has no verified lineage path to the source Job.',
        { toolJobId: requiredJobId, sourceToolJobId: authoritativeRootJobId }
      ));
    }
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics };
  const componentNodes = component.ordered.map((id) => ({
    ...nodesById.get(id),
    dependsOn: [...new Set(component.edges
      .filter((edge) => edge.toNodeId === id)
      .map((edge) => edge.fromNodeId))].sort(),
  }));
  const componentEdges = component.edges
    .map((edge) => ({ ...edge }))
    .sort((left, right) => edgeIdentity(left).localeCompare(edgeIdentity(right)));
  const sourceDigest = workflowGraphDigest({
    projectId: normalizedProjectId,
    rootToolJobId: authoritativeRootJobId,
    nodes: componentNodes,
    edges: componentEdges,
  });
  const graphId = `wfg_${sourceDigest.slice(0, 24)}`;
  const workflowPlan = {
    workflowTruthVersion: RESULT_WORKFLOW_GRAPH_VERSION,
    authority: WORKFLOW_GRAPH_AUTHORITY,
    graphId,
    sourceDigest,
    rootToolJobId: authoritativeRootJobId,
    steps: componentNodes.map((node) => ({ id: node.id, toolJobId: node.toolJobId, toolId: node.toolId, dependsOn: node.dependsOn })),
  };
  return {
    ok: true,
    diagnostics: [],
    graph: {
      graphId,
      contractVersion: RESULT_WORKFLOW_GRAPH_VERSION,
      projectId: normalizedProjectId,
      rootToolJobId: authoritativeRootJobId,
      sourceDigest,
      nodes: componentNodes,
      edges: componentEdges,
      validationStatus: 'valid',
    },
    workflowPlan,
  };
}

/**
 * A restore cohort may be a downstream subset of its authoritative graph.
 * Every graph node outside the cohort must therefore be an ancestor of a
 * cohort-producing Job; descendants and unrelated siblings would expand the
 * restore beyond the historical ChangeSet being restored.
 */
function validateRestoreWorkflowScope({ graph, sourceRevisions } = {}) {
  if (!graph || graph.validationStatus !== 'valid' || !graph.projectId || !graph.rootToolJobId
      || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)
      || graph.nodes.length === 0) {
    return { ok: false, diagnostic: diagnostic('restore_workflow_graph_invalid', 'Historical restore requires a valid persisted authoritative workflow graph.') };
  }
  const integrity = verifyWorkflowGraphIntegrity(graph);
  if (!integrity.ok) {
    return { ok: false, diagnostic: diagnostic('restore_workflow_graph_digest_drift', 'Persisted workflow graph digest no longer matches its authoritative contents.') };
  }
  const source = Array.isArray(sourceRevisions) ? sourceRevisions : [];
  if (source.length === 0) {
    return { ok: false, diagnostic: diagnostic('restore_workflow_cohort_incomplete', 'Historical restore requires a non-empty Revision cohort.') };
  }
  const nodesByJobId = new Map(graph.nodes.map((node) => [node.toolJobId, node]));
  const cohortJobIds = new Set();
  for (const revision of source) {
    const node = nodesByJobId.get(trimmed(revision && revision.toolJobId));
    if (!node || revision.projectId !== graph.projectId
        || !trimmed(revision && revision.artifactId)
        || !node.artifactIds.includes(revision.artifactId)) {
      return {
        ok: false,
        diagnostic: diagnostic(
          'restore_workflow_graph_scope_mismatch',
          'Historical workflow graph does not cover every cohort-producing Job and formal Artifact.',
          { toolJobId: revision?.toolJobId || null, artifactId: revision?.artifactId || null },
        ),
      };
    }
    cohortJobIds.add(revision.toolJobId);
  }

  const ancestorNodeIds = new Set();
  const queue = [...cohortJobIds].map((toolJobId) => `job:${toolJobId}`);
  while (queue.length > 0) {
    const nodeId = queue.shift();
    if (ancestorNodeIds.has(nodeId)) continue;
    ancestorNodeIds.add(nodeId);
    const node = graph.nodes.find((entry) => entry.id === nodeId);
    queue.push(...(node?.dependsOn || []));
  }
  const nonAncestorJobIds = graph.nodes
    .filter((node) => !ancestorNodeIds.has(node.id))
    .map((node) => node.toolJobId);
  if (nonAncestorJobIds.length > 0) {
    return {
      ok: false,
      diagnostic: diagnostic(
        'restore_workflow_graph_scope_mismatch',
        'Historical workflow graph contains Jobs that are not immutable ancestors of the restored cohort.',
        { nonAncestorJobIds },
      ),
    };
  }
  return {
    ok: true,
    cohortJobIds,
    externalAncestorJobIds: new Set(
      graph.nodes.map((node) => node.toolJobId).filter((toolJobId) => !cohortJobIds.has(toolJobId)),
    ),
  };
}

/**
 * A historical restore creates new Revision identities while preserving the
 * exact immutable outputs of an already-authoritative cohort. Rebind only
 * edges whose source Revision belongs to the cohort. External ancestor edges
 * remain byte-for-byte identical and must still resolve to durable Revision
 * (and, when applicable, Selection) truth.
 */
function rebindWorkflowGraphForEquivalentRestore({
  graph,
  sourceRevisions,
  restoredRevisions,
  resolveRevision,
  resolveSelection,
} = {}) {
  const scope = validateRestoreWorkflowScope({ graph, sourceRevisions });
  if (!scope.ok) return scope;
  const source = Array.isArray(sourceRevisions) ? sourceRevisions : [];
  const restored = Array.isArray(restoredRevisions) ? restoredRevisions : [];
  if (source.length !== restored.length) {
    return { ok: false, diagnostic: diagnostic('restore_workflow_cohort_incomplete', 'Historical restore requires a complete one-to-one Revision cohort.') };
  }
  const sourceById = new Map();
  const restoredByIdentity = new Map();
  const identityFor = (revision) => {
    const familyId = trimmed(revision && revision.artifactFamilyId);
    const artifactId = trimmed(revision && revision.artifactId);
    return familyId && artifactId ? `${familyId}\u0000${artifactId}` : null;
  };
  for (const revision of source) {
    const identity = identityFor(revision);
    if (!trimmed(revision && revision.revisionId) || !trimmed(revision && revision.toolJobId)
        || !identity || revision.projectId !== graph.projectId
        || !SHA256.test(trimmed(revision && revision.outputHash))
        || sourceById.has(revision.revisionId)) {
      return { ok: false, diagnostic: diagnostic('restore_workflow_source_revision_invalid', 'Historical workflow graph cannot be rebound from an invalid source Revision.') };
    }
    sourceById.set(revision.revisionId, revision);
  }
  for (const revision of restored) {
    const identity = identityFor(revision);
    if (!trimmed(revision && revision.revisionId) || !trimmed(revision && revision.toolJobId)
        || !identity || revision.projectId !== graph.projectId
        || !SHA256.test(trimmed(revision && revision.outputHash))
        || restoredByIdentity.has(identity)) {
      return { ok: false, diagnostic: diagnostic('restore_workflow_restored_revision_invalid', 'Historical workflow graph cannot be rebound to an invalid restored Revision.') };
    }
    restoredByIdentity.set(identity, revision);
  }
  const replacements = new Map();
  for (const sourceRevision of source) {
    const restoredRevision = restoredByIdentity.get(identityFor(sourceRevision));
    if (!restoredRevision
        || restoredRevision.toolJobId !== sourceRevision.toolJobId
        || restoredRevision.outputHash !== sourceRevision.outputHash) {
      return { ok: false, diagnostic: diagnostic('restore_workflow_equivalence_failed', 'Restored Revision does not preserve the exact source Job and output bytes.') };
    }
    replacements.set(sourceRevision.revisionId, restoredRevision);
  }
  const edges = graph.edges.map((edge) => {
    if (!scope.cohortJobIds.has(edge.sourceToolJobId)) {
      const externalRevision = typeof resolveRevision === 'function'
        ? resolveRevision(edge.sourceRevisionId)
        : null;
      const exactRevision = externalRevision
        && externalRevision.projectId === graph.projectId
        && externalRevision.revisionId === edge.sourceRevisionId
        && externalRevision.toolJobId === edge.sourceToolJobId
        && externalRevision.artifactId === edge.sourceArtifactId
        && externalRevision.outputHash === edge.sourceOutputHash;
      const externalSelection = edge.kind === 'selection' && typeof resolveSelection === 'function'
        ? resolveSelection(edge.selectionId)
        : null;
      const exactSelection = edge.kind !== 'selection'
        || (externalSelection
          && externalSelection.projectId === graph.projectId
          && externalSelection.selectionId === edge.selectionId
          && externalSelection.revisionId === edge.sourceRevisionId
          && externalSelection.artifactId === edge.sourceArtifactId
          && externalSelection.entityIdsHash === edge.selectionHash);
      return exactRevision && exactSelection ? { ...edge } : null;
    }
    const sourceRevision = sourceById.get(edge && edge.sourceRevisionId);
    const restoredRevision = sourceRevision && replacements.get(sourceRevision.revisionId);
    if (!edge || edge.kind !== 'artifact' || !sourceRevision || !restoredRevision
        || edge.sourceToolJobId !== sourceRevision.toolJobId
        || edge.sourceArtifactId !== sourceRevision.artifactId
        || edge.sourceOutputHash !== sourceRevision.outputHash) {
      return null;
    }
    return { ...edge, sourceRevisionId: restoredRevision.revisionId };
  });
  if (edges.some((edge) => edge == null)) {
    return { ok: false, diagnostic: diagnostic('restore_workflow_edge_unverified', 'Historical workflow edges do not exactly resolve to the restored cohort or its immutable ancestors.') };
  }
  const sourceDigest = workflowGraphDigest({
    projectId: graph.projectId,
    rootToolJobId: graph.rootToolJobId,
    nodes: graph.nodes,
    edges,
  });
  return {
    ok: true,
    graph: {
      graphId: `wfg_${sourceDigest.slice(0, 24)}`,
      contractVersion: RESULT_WORKFLOW_GRAPH_VERSION,
      projectId: graph.projectId,
      rootToolJobId: graph.rootToolJobId,
      sourceDigest,
      nodes: graph.nodes.map((node) => ({ ...node, dependsOn: [...(node.dependsOn || [])] })),
      edges,
      validationStatus: 'valid',
    },
  };
}

function isAuthoritativeWorkflowPlan(workflowPlan) {
  return !!workflowPlan
    && workflowPlan.workflowTruthVersion === RESULT_WORKFLOW_GRAPH_VERSION
    && workflowPlan.authority === WORKFLOW_GRAPH_AUTHORITY
    && trimmed(workflowPlan.graphId).startsWith('wfg_')
    && SHA256.test(trimmed(workflowPlan.sourceDigest))
    && Array.isArray(workflowPlan.steps);
}

module.exports = {
  RESULT_WORKFLOW_GRAPH_VERSION,
  RESULT_WORKFLOW_GRAPH_MIGRATION_VERSION,
  WORKFLOW_GRAPH_AUTHORITY,
  WORKFLOW_GRAPH_SCHEMA_STATEMENTS,
  WORKFLOW_GRAPH_MIGRATION_HEADER,
  buildWorkflowGraphMigrationSql,
  ensureResultWorkflowGraphSchema,
  workflowGraphDigest,
  verifyWorkflowGraphIntegrity,
  buildAuthoritativeWorkflowGraph,
  validateRestoreWorkflowScope,
  rebindWorkflowGraphForEquivalentRestore,
  isAuthoritativeWorkflowPlan,
};

