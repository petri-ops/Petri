// result-workflow-graph integrity/schema layer — extracted from result-workflow-graph.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

/**
 * G0-RS-P5 — authoritative Result Studio workflow graph.
 *
 * The old AgentWorkflowPlan is a transient model-carried convenience object.
 * It cannot decide scientific impact.  This module projects the only graph
 * accepted by Result Studio edits from durable SQLite Job/Revision/Selection
 * truth.  A graph edge exists only when a completed child Job carries a
 * server-only lineage record whose source revision, hashes and (when used)
 * selection still verify.
 */

const crypto = require('node:crypto');

const RESULT_WORKFLOW_GRAPH_VERSION = 1;
// This is deliberately separate from the graph contract version.  SQLite
// migration ordering is global, while the graph contract can evolve without
// requiring a new table every time its projection gains a field.
const RESULT_WORKFLOW_GRAPH_MIGRATION_VERSION = 2;
const WORKFLOW_GRAPH_AUTHORITY = 'sqlite_job_artifact_truth';
const SHA256 = /^[a-f0-9]{64}$/;
const WORKFLOW_GRAPH_NODE_FIELDS = Object.freeze([
  'id',
  'toolJobId',
  'toolId',
  'artifactIds',
  'provenanceHash',
  'dependsOn',
]);
const WORKFLOW_GRAPH_EDGE_FIELDS = Object.freeze([
  'kind',
  'fromNodeId',
  'toNodeId',
  'sourceToolJobId',
  'sourceRevisionId',
  'sourceArtifactId',
  'sourceOutputHash',
  'selectionId',
  'selectionHash',
  'inputId',
]);

const WORKFLOW_GRAPH_SCHEMA_STATEMENTS = Object.freeze([
  `CREATE TABLE IF NOT EXISTS result_workflow_graphs (
  graph_id TEXT PRIMARY KEY,
  contract_version INTEGER NOT NULL DEFAULT 1,
  project_id TEXT NOT NULL,
  root_tool_job_id TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  nodes_json TEXT NOT NULL,
  edges_json TEXT NOT NULL,
  validation_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS uq_rs_workflow_graphs_project_digest ON result_workflow_graphs(project_id, source_digest)',
  'CREATE INDEX IF NOT EXISTS idx_rs_workflow_graphs_project_root ON result_workflow_graphs(project_id, root_tool_job_id)',
]);

const WORKFLOW_GRAPH_MIGRATION_HEADER = `-- G0-RS-P5 — authoritative Result Studio workflow graph (migration 002)
--
-- This file is generated from host/shared-backend/result-workflow-graph.js.
-- It only adds persistent graph snapshots; Job, Artifact and Revision Truth
-- remain in their existing canonical tables.`;

function buildWorkflowGraphMigrationSql() {
  return `${WORKFLOW_GRAPH_MIGRATION_HEADER}\n\n${WORKFLOW_GRAPH_SCHEMA_STATEMENTS.map((statement) => `${statement};`).join('\n\n')}\n`;
}

function ensureResultWorkflowGraphSchema(db) {
  if (!db || typeof db.exec !== 'function') throw new Error('workflow_graph_db_required');
  for (const statement of WORKFLOW_GRAPH_SCHEMA_STATEMENTS) db.exec(statement);
  return { version: RESULT_WORKFLOW_GRAPH_VERSION, table: 'result_workflow_graphs' };
}

function trimmed(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
}

function stableHash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

function workflowGraphDigest({ projectId, rootToolJobId, nodes, edges }) {
  return stableHash({
    version: RESULT_WORKFLOW_GRAPH_VERSION,
    projectId,
    rootToolJobId,
    nodes: nodes.map((node) => ({
      id: node.id,
      toolJobId: node.toolJobId,
      toolId: node.toolId,
      artifactIds: node.artifactIds,
      provenanceHash: node.provenanceHash,
      dependsOn: node.dependsOn,
    })),
    edges: edges.map((edge) => Object.fromEntries(
      WORKFLOW_GRAPH_EDGE_FIELDS.map((field) => [field, edge[field]])
    )),
  });
}

function diagnostic(code, message, detail = null) {
  return { code, message, ...(detail == null ? {} : { detail }) };
}

function hasExactFields(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const expected = [...fields].sort();
  return actual.length === expected.length
    && actual.every((field, index) => field === expected[index]);
}

function isSortedUniqueStrings(values, { allowEmpty = false } = {}) {
  return Array.isArray(values)
    && (allowEmpty || values.length > 0)
    && values.every((value) => trimmed(value) === value && value.length > 0)
    && values.every((value, index) => index === 0 || values[index - 1].localeCompare(value) < 0);
}

function edgeIdentity(edge) {
  return JSON.stringify(stable(Object.fromEntries(
    WORKFLOW_GRAPH_EDGE_FIELDS.map((field) => [field, edge[field]])
  )));
}

function verifyWorkflowGraphIntegrity(graph) {
  const diagnostics = [];
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)
      || graph.contractVersion !== RESULT_WORKFLOW_GRAPH_VERSION
      || graph.validationStatus !== 'valid'
      || !trimmed(graph.projectId)
      || !trimmed(graph.rootToolJobId)
      || !Array.isArray(graph.nodes)
      || graph.nodes.length === 0
      || !Array.isArray(graph.edges)) {
    return {
      ok: false,
      diagnostics: [diagnostic('workflow_graph_contract_invalid', 'Persisted workflow graph contract is incomplete.')],
      expectedDigest: null,
    };
  }

  const nodesById = new Map();
  for (const node of graph.nodes) {
    if (!hasExactFields(node, WORKFLOW_GRAPH_NODE_FIELDS)
        || node.id !== `job:${trimmed(node.toolJobId)}`
        || !trimmed(node.toolId)
        || !isSortedUniqueStrings(node.artifactIds)
        || !SHA256.test(trimmed(node.provenanceHash))
        || !isSortedUniqueStrings(node.dependsOn, { allowEmpty: true })) {
      diagnostics.push(diagnostic('workflow_graph_node_invalid', 'Persisted workflow graph contains an invalid node.', { nodeId: node?.id || null }));
      continue;
    }
    if (nodesById.has(node.id)) {
      diagnostics.push(diagnostic('workflow_graph_node_duplicate', 'Persisted workflow graph contains a duplicate node.', { nodeId: node.id }));
      continue;
    }
    nodesById.set(node.id, node);
  }

  const parentSets = new Map([...nodesById.keys()].map((nodeId) => [nodeId, new Set()]));
  const childSets = new Map([...nodesById.keys()].map((nodeId) => [nodeId, new Set()]));
  const edgeKeys = new Set();
  for (const edge of graph.edges) {
    const sourceNode = nodesById.get(edge?.fromNodeId) || null;
    const targetNode = nodesById.get(edge?.toNodeId) || null;
    const selectionValid = edge?.kind === 'artifact'
      ? edge.selectionId === null && edge.selectionHash === null
      : edge?.kind === 'selection' && !!trimmed(edge.selectionId) && SHA256.test(trimmed(edge.selectionHash));
    if (!hasExactFields(edge, WORKFLOW_GRAPH_EDGE_FIELDS)
        || !sourceNode || !targetNode || edge.fromNodeId === edge.toNodeId
        || edge.sourceToolJobId !== sourceNode.toolJobId
        || !trimmed(edge.sourceRevisionId)
        || !trimmed(edge.sourceArtifactId)
        || !sourceNode.artifactIds.includes(edge.sourceArtifactId)
        || !SHA256.test(trimmed(edge.sourceOutputHash))
        || !(edge.inputId === null || !!trimmed(edge.inputId))
        || !selectionValid) {
      diagnostics.push(diagnostic('workflow_graph_edge_invalid', 'Persisted workflow graph contains an invalid edge.', {
        fromNodeId: edge?.fromNodeId || null,
        toNodeId: edge?.toNodeId || null,
      }));
      continue;
    }
    const key = edgeIdentity(edge);
    if (edgeKeys.has(key)) {
      diagnostics.push(diagnostic('workflow_graph_edge_duplicate', 'Persisted workflow graph contains a duplicate lineage edge.', {
        fromNodeId: edge.fromNodeId,
        toNodeId: edge.toNodeId,
      }));
      continue;
    }
    edgeKeys.add(key);
    parentSets.get(edge.toNodeId).add(edge.fromNodeId);
    childSets.get(edge.fromNodeId).add(edge.toNodeId);
  }

  for (const [nodeId, node] of nodesById) {
    const expectedParents = [...parentSets.get(nodeId)].sort();
    if (JSON.stringify(node.dependsOn) !== JSON.stringify(expectedParents)) {
      diagnostics.push(diagnostic('workflow_graph_dependency_drift', 'Workflow node dependencies do not match persisted lineage edges.', {
        nodeId,
        expectedParents,
        actualParents: node.dependsOn,
      }));
    }
  }

  const roots = [...nodesById.keys()].filter((nodeId) => parentSets.get(nodeId).size === 0).sort();
  const expectedRootNodeId = `job:${graph.rootToolJobId}`;
  if (roots.length !== 1 || roots[0] !== expectedRootNodeId) {
    diagnostics.push(diagnostic('workflow_graph_root_invalid', 'Workflow graph must have exactly one authoritative upstream root.', {
      rootToolJobId: graph.rootToolJobId,
      rootNodeIds: roots,
    }));
  } else {
    const reached = new Set();
    const queue = [expectedRootNodeId];
    while (queue.length > 0) {
      const nodeId = queue.shift();
      if (reached.has(nodeId)) continue;
      reached.add(nodeId);
      queue.push(...childSets.get(nodeId));
    }
    if (reached.size !== nodesById.size) {
      diagnostics.push(diagnostic('workflow_graph_disconnected', 'Workflow graph contains nodes outside the authoritative root subgraph.'));
    }
  }

  const expectedDigest = nodesById.size === graph.nodes.length
    ? workflowGraphDigest(graph)
    : null;
  if (!expectedDigest || graph.sourceDigest !== expectedDigest
      || graph.graphId !== `wfg_${expectedDigest.slice(0, 24)}`) {
    diagnostics.push(diagnostic('workflow_graph_digest_drift', 'Persisted workflow graph digest does not match its authoritative contents.', {
      actualDigest: graph.sourceDigest || null,
      expectedDigest,
    }));
  }
  return { ok: diagnostics.length === 0, diagnostics, expectedDigest };
}


module.exports = {
  crypto,
  RESULT_WORKFLOW_GRAPH_VERSION,
  RESULT_WORKFLOW_GRAPH_MIGRATION_VERSION,
  WORKFLOW_GRAPH_AUTHORITY,
  SHA256,
  WORKFLOW_GRAPH_NODE_FIELDS,
  WORKFLOW_GRAPH_EDGE_FIELDS,
  WORKFLOW_GRAPH_SCHEMA_STATEMENTS,
  WORKFLOW_GRAPH_MIGRATION_HEADER,
  buildWorkflowGraphMigrationSql,
  ensureResultWorkflowGraphSchema,
  trimmed,
  stable,
  stableHash,
  workflowGraphDigest,
  diagnostic,
  hasExactFields,
  isSortedUniqueStrings,
  edgeIdentity,
  verifyWorkflowGraphIntegrity
};
