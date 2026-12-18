'use strict';

const { verifyWorkflowGraphIntegrity } = require('../result-workflow-graph');
const {
  ResultStudioRepositoryError,
  toJson,
  nowIso,
  rowToWorkflowGraph,
} = require('./rows');

function createWorkflowGraph(db) {
  function validateWorkflowGraphPayload(graph) {
    const integrity = verifyWorkflowGraphIntegrity(graph);
    if (!integrity.ok) {
      throw new ResultStudioRepositoryError(
        'workflow_graph_integrity_failed',
        'Authoritative workflow graph failed content-addressed integrity validation.',
        { diagnostics: integrity.diagnostics }
      );
    }
    return graph;
  }

  function readWorkflowGraphRow(row) {
    const graph = rowToWorkflowGraph(row);
    if (!graph) return null;
    return validateWorkflowGraphPayload(graph);
  }

  function persistWorkflowGraph(graph) {
    validateWorkflowGraphPayload(graph);
    const existing = db.prepare('SELECT * FROM result_workflow_graphs WHERE project_id = ? AND source_digest = ?')
      .get(graph.projectId, graph.sourceDigest);
    if (existing) {
      const stored = readWorkflowGraphRow(existing);
      if (stored.graphId !== graph.graphId
          || stored.rootToolJobId !== graph.rootToolJobId
          || toJson(stored.nodes) !== toJson(graph.nodes)
          || toJson(stored.edges) !== toJson(graph.edges)) {
        throw new ResultStudioRepositoryError(
          'workflow_graph_digest_conflict',
          'The workflow graph digest is already bound to a different authoritative snapshot.',
          { graphId: graph.graphId, existingGraphId: stored.graphId, sourceDigest: graph.sourceDigest }
        );
      }
      return stored;
    }
    const timestamp = nowIso();
    db.prepare(`INSERT INTO result_workflow_graphs (
        graph_id, contract_version, project_id, root_tool_job_id, source_digest,
        nodes_json, edges_json, validation_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        graph.graphId, graph.contractVersion || 1, graph.projectId, graph.rootToolJobId, graph.sourceDigest,
        toJson(graph.nodes), toJson(graph.edges), graph.validationStatus, timestamp, timestamp
      );
    return readWorkflowGraphRow(
      db.prepare('SELECT * FROM result_workflow_graphs WHERE graph_id = ?').get(graph.graphId)
    );
  }

  const methods = {
    // -------------------------------------------------------- workflow graph

    /**
     * Persist a source-bound authoritative DAG snapshot.  The service that
     * produces `graph` has already validated Job/Artifact/Selection Truth;
     * this method deliberately does not accept arbitrary caller nodes later.
     * Same project + source digest is idempotent and never overwrites history.
     */
    saveWorkflowGraph(graph) {
      return persistWorkflowGraph(graph);
    },

    getWorkflowGraph(graphId) {
      return readWorkflowGraphRow(
        db.prepare('SELECT * FROM result_workflow_graphs WHERE graph_id = ?').get(graphId)
      );
    },

    findWorkflowGraph({ projectId, sourceDigest } = {}) {
      if (!projectId || !sourceDigest) return null;
      return readWorkflowGraphRow(
        db.prepare('SELECT * FROM result_workflow_graphs WHERE project_id = ? AND source_digest = ?')
          .get(projectId, sourceDigest)
      );
    },

    // BLOCK-127（BIO-3 P1）：按项目列出全部权威工作流图，updated_at 降序
    //（最新优先）——lineage 投影端点据此找包含目标 job 的图。
    listProjectWorkflowGraphs(projectId) {
      if (!projectId) return [];
      const rows = db.prepare(
        'SELECT * FROM result_workflow_graphs WHERE project_id = ? ORDER BY updated_at DESC, graph_id DESC'
      ).all(projectId);
      const graphs = [];
      for (const row of rows) {
        try {
          graphs.push(readWorkflowGraphRow(row));
        } catch { /* 单图载荷损坏不拖垮整列表，跳过 */ }
      }
      return graphs.filter(Boolean);
    },
  };

  return {
    validateWorkflowGraphPayload,
    readWorkflowGraphRow,
    persistWorkflowGraph,
    methods,
  };
}

module.exports = { createWorkflowGraph };
