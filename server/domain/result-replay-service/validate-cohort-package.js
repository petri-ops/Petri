'use strict';

// HOST-REFACTOR-F3 — replay cohort 包校验逻辑原样外迁（零行为变化）；
// 常量与纯 helper 由 cohort-package.js 单源注入。
const fs = require('node:fs');
const path = require('node:path');
const { stableStringify } = require('../../../host/packages/kernel/lib/canonical-json.js');
const { workflowGraphDigest } = require('../result-workflow-graph');
const { validateScientificReplayPackage } = require('../scientific-replay-package');

function createCohortPackageValidator({ object, stableHash, SHA256, GIT_COMMIT, SAFE_ID, RESULT_CHANGESET_REPLAY_PACKAGE_VERSION, REPLAY_PACKAGE_STATUSES, COHORT_MANIFEST_FIELDS, COHORT_WORKFLOW_FIELDS, COHORT_WORKFLOW_NODE_FIELDS, COHORT_WORKFLOW_EDGE_FIELDS, COHORT_REVISION_FIELDS, COHORT_JOB_FIELDS }) {
function hasExactFields(value, fields) {
  if (!object(value)) return false;
  const actual = Object.keys(value).sort();
  const expected = [...fields].sort();
  return actual.length === expected.length && actual.every((field, index) => field === expected[index]);
}

function isSafeIdentifier(value) {
  return typeof value === 'string' && SAFE_ID.test(value);
}

function isSafeCohortRelativePath(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\')) return false;
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) return false;
  const segments = value.split('/');
  return !segments.some((segment) => !segment || segment === '.' || segment === '..')
    && path.posix.normalize(value) === value;
}

function isStrictlyContainedPath(root, target) {
  const relative = path.relative(root, target);
  return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function isSafeWorkflowNodeId(value) {
  return typeof value === 'string' && value.startsWith('job:') && isSafeIdentifier(value.slice(4));
}

function validUniqueIdentifiers(value, { allowEmpty = false, requireSorted = false } = {}) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) return false;
  if (value.some((item) => !isSafeIdentifier(item))) return false;
  if (new Set(value).size !== value.length) return false;
  return !requireSorted || value.every((item, index) => index === 0 || value[index - 1].localeCompare(item) < 0);
}

function readRegularJsonInside(root, relativePath) {
  if (!isSafeCohortRelativePath(relativePath)) return null;
  const target = path.resolve(root, relativePath);
  if (!isStrictlyContainedPath(root, target)) return null;
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;
    const realTarget = fs.realpathSync(target);
    if (!isStrictlyContainedPath(root, realTarget)) return null;
    const parsed = JSON.parse(fs.readFileSync(realTarget, 'utf8'));
    return object(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function resolveCohortChildDirectory(root, relativePath) {
  if (!isSafeCohortRelativePath(relativePath)) return null;
  const target = path.resolve(root, relativePath);
  if (!isStrictlyContainedPath(root, target)) return null;
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
    const realTarget = fs.realpathSync(target);
    return isStrictlyContainedPath(root, realTarget) ? realTarget : null;
  } catch {
    return null;
  }
}

function validateCohortPackageRoot({ root, sourceToolJobIds, diagnostics }) {
  let rootEntries;
  try {
    rootEntries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    diagnostics.push({ code: 'replay_cohort_inventory_unreadable' });
    return;
  }
  const names = new Set(rootEntries.map((entry) => entry.name));
  for (const entry of rootEntries) {
    if (entry.name !== 'cohort-manifest.json' && entry.name !== 'jobs') {
      diagnostics.push({ code: 'replay_cohort_root_entry_unexpected', path: entry.name });
    }
    if (entry.isSymbolicLink()) diagnostics.push({ code: 'replay_cohort_root_symlink', path: entry.name });
  }
  if (!names.has('jobs')) {
    diagnostics.push({ code: 'replay_cohort_jobs_directory_missing' });
    return;
  }
  const jobsDirectory = path.join(root, 'jobs');
  try {
    const stat = fs.lstatSync(jobsDirectory);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('jobs_not_directory');
    if (fs.realpathSync(jobsDirectory) !== jobsDirectory) throw new Error('jobs_symlinked_parent');
  } catch {
    diagnostics.push({ code: 'replay_cohort_jobs_directory_invalid' });
    return;
  }
  let entries;
  try {
    entries = fs.readdirSync(jobsDirectory, { withFileTypes: true });
  } catch {
    diagnostics.push({ code: 'replay_cohort_jobs_inventory_unreadable' });
    return;
  }
  const expected = new Set(sourceToolJobIds);
  for (const entry of entries) {
    if (!expected.has(entry.name)) {
      diagnostics.push({ code: 'replay_cohort_job_directory_unexpected', sourceToolJobId: entry.name });
      continue;
    }
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      diagnostics.push({ code: 'replay_cohort_job_directory_invalid', sourceToolJobId: entry.name });
    }
  }
  for (const sourceToolJobId of expected) {
    if (!entries.some((entry) => entry.name === sourceToolJobId)) {
      diagnostics.push({ code: 'replay_cohort_job_directory_missing', sourceToolJobId });
    }
  }
}

function validateCohortWorkflowGraph({ workflowGraph, jobsById, revisionsById, diagnostics }) {
  if (!hasExactFields(workflowGraph, COHORT_WORKFLOW_FIELDS)) {
    diagnostics.push({ code: 'replay_cohort_workflow_schema_invalid' });
    return;
  }
  if (workflowGraph.contractVersion !== 1 || workflowGraph.validationStatus !== 'valid'
      || !isSafeIdentifier(workflowGraph.projectId) || !isSafeIdentifier(workflowGraph.rootToolJobId)
      || !SHA256.test(workflowGraph.sourceDigest) || !isSafeIdentifier(workflowGraph.graphId)) {
    diagnostics.push({ code: 'replay_cohort_workflow_identity_invalid' });
  }
  if (workflowGraph.graphId !== `wfg_${String(workflowGraph.sourceDigest || '').slice(0, 24)}`) {
    diagnostics.push({ code: 'replay_cohort_workflow_graph_id_mismatch' });
  }
  if (!jobsById.has(workflowGraph.rootToolJobId)) {
    diagnostics.push({ code: 'replay_cohort_workflow_root_job_missing', sourceToolJobId: workflowGraph.rootToolJobId || null });
  }
  if (!Array.isArray(workflowGraph.nodes) || workflowGraph.nodes.length === 0) {
    diagnostics.push({ code: 'replay_cohort_workflow_nodes_invalid' });
    return;
  }
  if (!Array.isArray(workflowGraph.edges) || workflowGraph.edges.length === 0) {
    diagnostics.push({ code: 'replay_cohort_workflow_edges_invalid' });
    return;
  }

  const nodesById = new Map();
  for (const node of workflowGraph.nodes) {
    if (!hasExactFields(node, COHORT_WORKFLOW_NODE_FIELDS)) {
      diagnostics.push({ code: 'replay_cohort_workflow_node_schema_invalid' });
      continue;
    }
    const expectedNodeId = isSafeIdentifier(node.toolJobId) ? `job:${node.toolJobId}` : null;
    const job = jobsById.get(node.toolJobId) || null;
    if (!isSafeWorkflowNodeId(node.id) || !expectedNodeId || node.id !== expectedNodeId
        || !job || node.toolId !== job.toolId || !SHA256.test(node.provenanceHash)
        || !validUniqueIdentifiers(node.artifactIds, { requireSorted: true })
        || !Array.isArray(node.dependsOn) || node.dependsOn.some((dependency) => !isSafeWorkflowNodeId(dependency))
        || new Set(node.dependsOn).size !== node.dependsOn.length
        || !node.dependsOn.every((dependency, index) => index === 0 || node.dependsOn[index - 1].localeCompare(dependency) < 0)) {
      diagnostics.push({ code: 'replay_cohort_workflow_node_invalid', nodeId: node.id || null });
      continue;
    }
    if (nodesById.has(node.id)) {
      diagnostics.push({ code: 'replay_cohort_workflow_node_duplicate', nodeId: node.id });
      continue;
    }
    nodesById.set(node.id, node);
  }
  for (const sourceToolJobId of jobsById.keys()) {
    if (!nodesById.has(`job:${sourceToolJobId}`)) {
      diagnostics.push({ code: 'replay_cohort_workflow_job_node_missing', sourceToolJobId });
    }
  }
  if (nodesById.size !== jobsById.size) {
    diagnostics.push({ code: 'replay_cohort_workflow_node_cohort_mismatch' });
  }

  const children = new Map([...nodesById.keys()].map((nodeId) => [nodeId, new Set()]));
  const incoming = new Map([...nodesById.keys()].map((nodeId) => [nodeId, new Set()]));
  const edgeKeys = new Set();
  for (const edge of workflowGraph.edges) {
    if (!hasExactFields(edge, COHORT_WORKFLOW_EDGE_FIELDS)) {
      diagnostics.push({ code: 'replay_cohort_workflow_edge_schema_invalid' });
      continue;
    }
    const source = revisionsById.get(edge.sourceRevisionId) || null;
    const sourceNode = nodesById.get(edge.fromNodeId) || null;
    const targetNode = nodesById.get(edge.toNodeId) || null;
    const selectionValid = edge.kind === 'artifact'
      ? edge.selectionId === null && edge.selectionHash === null
      : edge.kind === 'selection' && isSafeIdentifier(edge.selectionId) && SHA256.test(edge.selectionHash);
    if (!selectionValid || !isSafeWorkflowNodeId(edge.fromNodeId) || !isSafeWorkflowNodeId(edge.toNodeId)
        || edge.fromNodeId === edge.toNodeId || !isSafeIdentifier(edge.sourceToolJobId)
        || !isSafeIdentifier(edge.sourceRevisionId) || !isSafeIdentifier(edge.sourceArtifactId)
        || !SHA256.test(edge.sourceOutputHash)
        || (edge.inputId !== null && !isSafeIdentifier(edge.inputId))
        || !sourceNode || !targetNode || !source
        || edge.sourceToolJobId !== sourceNode.toolJobId
        || source.toolJobId !== edge.sourceToolJobId
        || source.artifactId !== edge.sourceArtifactId
        || source.outputHash !== edge.sourceOutputHash) {
      diagnostics.push({ code: 'replay_cohort_workflow_edge_invalid', sourceRevisionId: edge.sourceRevisionId || null });
      continue;
    }
    const edgeKey = stableStringify(edge);
    if (edgeKeys.has(edgeKey)) {
      diagnostics.push({ code: 'replay_cohort_workflow_edge_duplicate', sourceRevisionId: edge.sourceRevisionId });
      continue;
    }
    edgeKeys.add(edgeKey);
    children.get(edge.fromNodeId).add(edge.toNodeId);
    incoming.get(edge.toNodeId).add(edge.fromNodeId);
  }

  const rootNodeId = `job:${workflowGraph.rootToolJobId}`;
  if (incoming.get(rootNodeId)?.size > 0) {
    diagnostics.push({ code: 'replay_cohort_workflow_root_has_parent', sourceToolJobId: workflowGraph.rootToolJobId });
  }
  for (const [nodeId, node] of nodesById.entries()) {
    const expectedDependencies = [...(incoming.get(nodeId) || [])].sort();
    if (stableStringify(node.dependsOn) !== stableStringify(expectedDependencies)) {
      diagnostics.push({ code: 'replay_cohort_workflow_dependencies_mismatch', nodeId });
    }
  }
  const visited = new Set();
  const visiting = new Set();
  let cyclic = false;
  const visit = (nodeId) => {
    if (visiting.has(nodeId)) { cyclic = true; return; }
    if (visited.has(nodeId)) return;
    visiting.add(nodeId);
    for (const child of children.get(nodeId) || []) visit(child);
    visiting.delete(nodeId);
    visited.add(nodeId);
  };
  if (nodesById.has(rootNodeId)) visit(rootNodeId);
  if (cyclic) diagnostics.push({ code: 'replay_cohort_workflow_cycle_detected' });
  if (visited.size !== nodesById.size) diagnostics.push({ code: 'replay_cohort_workflow_disconnected' });

  const expectedDigest = workflowGraphDigest(workflowGraph);
  if (workflowGraph.sourceDigest !== expectedDigest) {
    diagnostics.push({ code: 'replay_cohort_workflow_digest_mismatch' });
  }
}

function validateCohortChildPackage({ root, entry, revisions, projectId, diagnostics }) {
  const sourceToolJobId = entry?.sourceToolJobId || null;
  const expectedPath = isSafeIdentifier(sourceToolJobId) ? `jobs/${sourceToolJobId}` : null;
  if (!expectedPath || entry.relativePath !== expectedPath) {
    diagnostics.push({ code: 'replay_cohort_job_path_noncanonical', sourceToolJobId });
    return;
  }
  const child = resolveCohortChildDirectory(root, entry.relativePath);
  if (!child) {
    diagnostics.push({ code: 'replay_cohort_job_path_invalid', sourceToolJobId });
    return;
  }
  const validation = validateScientificReplayPackage(child);
  if (!validation.ok || validation.manifest?.packageDigest !== entry.packageDigest
      || validation.manifest?.status !== entry.status) {
    diagnostics.push({ code: 'replay_cohort_job_package_invalid', sourceToolJobId });
    return;
  }
  const jobManifest = readRegularJsonInside(child, 'job-manifest.json');
  const replay = readRegularJsonInside(child, 'replay.json');
  if (!jobManifest || jobManifest.id !== sourceToolJobId || jobManifest.toolId !== entry.toolId
      || jobManifest.projectId !== projectId || !replay || !object(replay.plugin)
      || replay.plugin.id !== entry.toolId || !Array.isArray(replay.artifacts)) {
    diagnostics.push({ code: 'replay_cohort_job_binding_invalid', sourceToolJobId });
    return;
  }
  const artifactsById = new Map();
  for (const artifact of replay.artifacts) {
    const artifactId = artifact?.sourceArtifactId || artifact?.artifactId;
    const outputHash = artifact?.expected?.sha256;
    if (!isSafeIdentifier(artifactId) || !SHA256.test(outputHash) || artifactsById.has(artifactId)) {
      diagnostics.push({ code: 'replay_cohort_job_artifact_binding_invalid', sourceToolJobId, artifactId: artifactId || null });
      continue;
    }
    artifactsById.set(artifactId, outputHash);
  }
  if (artifactsById.size !== entry.formalArtifactIds.length
      || entry.formalArtifactIds.some((artifactId) => !artifactsById.has(artifactId))) {
    diagnostics.push({ code: 'replay_cohort_job_artifact_cohort_mismatch', sourceToolJobId });
  }
  for (const revision of revisions) {
    if (artifactsById.get(revision.artifactId) !== revision.outputHash) {
      diagnostics.push({
        code: 'replay_cohort_job_artifact_hash_mismatch',
        sourceToolJobId,
        revisionId: revision.revisionId,
        artifactId: revision.artifactId,
      });
    }
  }
}

function validateResultChangeSetReplayPackage(packageDir) {
  let root;
  let manifest;
  try {
    root = fs.realpathSync(packageDir);
    if (!fs.statSync(root).isDirectory()) throw new Error('not_directory');
    const manifestPath = path.join(root, 'cohort-manifest.json');
    const stat = fs.lstatSync(manifestPath);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('not_regular');
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return { ok: false, diagnostics: [{ code: 'replay_cohort_manifest_missing' }] };
  }

  const diagnostics = [];
  if (!hasExactFields(manifest, COHORT_MANIFEST_FIELDS)) {
    diagnostics.push({ code: 'replay_cohort_manifest_schema_invalid' });
  }
  const { packageDigest, ...payload } = object(manifest) ? manifest : {};
  if (!SHA256.test(packageDigest) || stableHash(payload) !== packageDigest) {
    diagnostics.push({ code: 'replay_cohort_manifest_hash_mismatch' });
  }
  if (!object(manifest) || manifest.resultChangeSetReplayPackageVersion !== RESULT_CHANGESET_REPLAY_PACKAGE_VERSION
      || !isSafeIdentifier(manifest.sourceChangeSetId) || !GIT_COMMIT.test(manifest.sourceCandidateCommit)
      || !isSafeIdentifier(manifest.selectedSourceRevisionId) || !isSafeIdentifier(manifest.executionRootRevisionId)) {
    diagnostics.push({ code: 'replay_cohort_manifest_identity_invalid' });
  }

  const jobsById = new Map();
  if (!Array.isArray(manifest?.jobs) || manifest.jobs.length < 2) {
    diagnostics.push({ code: 'replay_cohort_jobs_missing' });
  } else {
    for (const entry of manifest.jobs) {
      const sourceToolJobId = entry?.sourceToolJobId || null;
      if (!hasExactFields(entry, COHORT_JOB_FIELDS)
          || !isSafeIdentifier(sourceToolJobId) || !isSafeIdentifier(entry.toolId)
          || !validUniqueIdentifiers(entry.formalArtifactIds, { requireSorted: true })
          || !isSafeCohortRelativePath(entry.relativePath) || !SHA256.test(entry.packageDigest)
          || !REPLAY_PACKAGE_STATUSES.has(entry.status)) {
        diagnostics.push({ code: 'replay_cohort_job_schema_invalid', sourceToolJobId });
        continue;
      }
      if (jobsById.has(sourceToolJobId)) {
        diagnostics.push({ code: 'replay_cohort_job_duplicate', sourceToolJobId });
        continue;
      }
      jobsById.set(sourceToolJobId, entry);
    }
    if (jobsById.size !== manifest.jobs.length) {
      diagnostics.push({ code: 'replay_cohort_job_cohort_mismatch' });
    }
  }

  const revisionsById = new Map();
  const revisionsByJobArtifact = new Map();
  if (!Array.isArray(manifest?.revisions) || manifest.revisions.length === 0) {
    diagnostics.push({ code: 'replay_cohort_revisions_missing' });
  } else {
    for (const revision of manifest.revisions) {
      const revisionId = revision?.revisionId || null;
      if (!hasExactFields(revision, COHORT_REVISION_FIELDS)
          || !isSafeIdentifier(revisionId) || !isSafeIdentifier(revision.toolJobId)
          || !isSafeIdentifier(revision.artifactFamilyId) || !isSafeIdentifier(revision.artifactId)
          || !SHA256.test(revision.outputHash)) {
        diagnostics.push({ code: 'replay_cohort_revision_schema_invalid', revisionId });
        continue;
      }
      const identity = `${revision.toolJobId}\u0000${revision.artifactId}`;
      if (revisionsById.has(revisionId) || revisionsByJobArtifact.has(identity)) {
        diagnostics.push({ code: 'replay_cohort_revision_duplicate', revisionId });
        continue;
      }
      revisionsById.set(revisionId, revision);
      revisionsByJobArtifact.set(identity, revision);
    }
    if (revisionsById.size !== manifest.revisions.length) {
      diagnostics.push({ code: 'replay_cohort_revision_cohort_mismatch' });
    }
  }

  for (const [sourceToolJobId, entry] of jobsById.entries()) {
    for (const artifactId of entry.formalArtifactIds) {
      if (!revisionsByJobArtifact.has(`${sourceToolJobId}\u0000${artifactId}`)) {
        diagnostics.push({ code: 'replay_cohort_formal_artifact_revision_missing', sourceToolJobId, artifactId });
      }
    }
  }
  for (const revision of revisionsById.values()) {
    const entry = jobsById.get(revision.toolJobId) || null;
    if (!entry || !entry.formalArtifactIds.includes(revision.artifactId)) {
      diagnostics.push({
        code: 'replay_cohort_revision_formal_artifact_mismatch',
        revisionId: revision.revisionId,
        sourceToolJobId: revision.toolJobId,
        artifactId: revision.artifactId,
      });
    }
  }
  if (!revisionsById.has(manifest?.selectedSourceRevisionId)
      || !revisionsById.has(manifest?.executionRootRevisionId)) {
    diagnostics.push({ code: 'replay_cohort_selected_revision_missing' });
  }

  validateCohortWorkflowGraph({
    workflowGraph: manifest?.workflowGraph,
    jobsById,
    revisionsById,
    diagnostics,
  });
  const rootRevision = revisionsById.get(manifest?.executionRootRevisionId) || null;
  if (rootRevision && rootRevision.toolJobId !== manifest?.workflowGraph?.rootToolJobId) {
    diagnostics.push({ code: 'replay_cohort_execution_root_mismatch', revisionId: rootRevision.revisionId });
  }

  validateCohortPackageRoot({ root, sourceToolJobIds: [...jobsById.keys()], diagnostics });
  const projectId = manifest?.workflowGraph?.projectId;
  for (const [sourceToolJobId, entry] of jobsById.entries()) {
    const revisions = [...revisionsById.values()]
      .filter((revision) => revision.toolJobId === sourceToolJobId)
      .sort((left, right) => left.artifactId.localeCompare(right.artifactId));
    validateCohortChildPackage({ root, entry, revisions, projectId, diagnostics });
  }

  return {
    ok: diagnostics.length === 0,
    packageDigest: packageDigest || null,
    diagnostics,
    manifest,
  };
}


  return {
    hasExactFields,
    isSafeIdentifier,
    isSafeCohortRelativePath,
    isStrictlyContainedPath,
    isSafeWorkflowNodeId,
    validUniqueIdentifiers,
    readRegularJsonInside,
    resolveCohortChildDirectory,
    validateCohortPackageRoot,
    validateCohortWorkflowGraph,
    validateCohortChildPackage,
    validateResultChangeSetReplayPackage,
  };
}
module.exports = { createCohortPackageValidator };

