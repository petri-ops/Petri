'use strict';

// HOST-REFACTOR-F3 — 数据集/分析/工具任务/科学任务规格/统计 DAO 群（原样外迁，零行为变化）。
// 依赖由 db.js 注入（单源连接、预编译语句、uid/now 与任务确认 hook）。
function createDatasetAnalyses({ db, stmts, uid, now, runTaskConfirmationHooks, getAsyncDatabase }) {
function listDatasets(projectId) {
  return stmts.listDatasets.all(projectId);
}

function getDataset(id) {
  return stmts.getDataset.get(id) || null;
}

function createDataset({ projectId, name, ossUrl, size, description }) {
  const id = uid('d');
  stmts.insertDataset.run(id, projectId, name, ossUrl, size || 0, description || '', now());
  stmts.touchProject.run(now(), projectId);
  return stmts.getDataset.get(id);
}

function updateDataset(id, { name, nCells, nGenes, description }) {
  stmts.updateDataset.run(name ?? null, nCells ?? null, nGenes ?? null, description ?? null, id);
  return stmts.getDataset.get(id);
}

function deleteDataset(id) {
  stmts.deleteAnalysesByDataset.run(id);
  stmts.deleteDataset.run(id);
}

// Set data-preview URLs (meta_url/features_url). Used by task-manager after
// exporting metadata.csv/features.csv.
function setDatasetMetaUrls(id, { metaUrl, featuresUrl }) {
  db.prepare('UPDATE datasets SET meta_url = ?, features_url = ? WHERE id = ?').run(
    metaUrl ?? null,
    featuresUrl ?? null,
    id
  );
  return stmts.getDataset.get(id);
}

// ---- Analyses ----

function listAnalyses(datasetId) {
  const rows = stmts.listAnalyses.all(datasetId);
  return rows.map(parseAnalysisRow);
}

function getAnalysis(id) {
  const row = stmts.getAnalysis.get(id);
  return row ? parseAnalysisRow(row) : null;
}

function getAnalysisByTaskId(taskId) {
  const row = stmts.getAnalysisByTask.get(taskId);
  return row ? parseAnalysisRow(row) : null;
}

async function getAnalysisByTaskIdAsync(taskId) {
  const row = stmts.getAnalysisByTask.get(taskId);
  return row ? parseAnalysisRow(row) : null;
}

function createAnalysis({ datasetId, taskId, type, name, parentAnalysisId, params, status }) {
  const id = uid('a');
  stmts.insertAnalysis.run(
    id,
    datasetId,
    taskId || null,
    type,
    name,
    parentAnalysisId || null,
    JSON.stringify(params || {}),
    status || 'pending',
    now()
  );
  const ds = stmts.getDataset.get(datasetId);
  if (ds) stmts.touchProject.run(now(), ds.project_id);
  return getAnalysis(id);
}

function updateAnalysis(id, { name, status, summary, error, finishedAt, results }) {
  stmts.updateAnalysis.run(
    name || null,
    status || null,
    summary ? JSON.stringify(summary) : null,
    error || null,
    finishedAt || null,
    results ? JSON.stringify(results) : null,
    id
  );
  return getAnalysis(id);
}

function updateAnalysisByTaskId(taskId, { status, summary, error, finishedAt, results }) {
  stmts.updateAnalysisByTask.run(
    status || null,
    summary ? JSON.stringify(summary) : null,
    error || null,
    finishedAt || null,
    results ? JSON.stringify(results) : null,
    taskId
  );
  return getAnalysisByTaskId(taskId);
}

function deleteAnalysis(id) {
  stmts.deleteAnalysis.run(id);
}

// ---- Tool jobs（bulk 工具执行记录，方案 C）----

function getToolJob(id) {
  const row = stmts.getToolJob.get(id);
  return row ? parseToolJobRow(row) : null;
}

function listProjectToolJobs(projectId, conversationId = undefined) {
  const rows = conversationId == null
    ? stmts.listProjectToolJobs.all(projectId)
    : stmts.listProjectToolJobsByConversation.all(projectId, conversationId);
  return rows.map(parseToolJobRow);
}

function listProjectToolJobsForWorkflow(projectId) {
  const rows = stmts.listProjectToolJobsForWorkflow.all(projectId);
  return rows.map(parseToolJobRow);
}

function createToolJob({ toolId, userId = 'agent', params, status = 'running', name = '', isTestRun = 0, projectId = null, conversationId = null }) {
  const id = uid('tj');
  const normalizedConversationId = typeof conversationId === 'string' && conversationId.trim()
    ? conversationId.trim()
    : null;
  stmts.insertToolJob.run(
    id,
    userId,
    toolId,
    JSON.stringify(params || {}),
    status,
    Date.now(),
    name,
    isTestRun,
    projectId,
    normalizedConversationId
  );
  return getToolJob(id);
}

function updateToolJob(id, { status, resultJson, completedAt, error }) {
  stmts.updateToolJob.run(
    status || null,
    resultJson != null ? (typeof resultJson === 'string' ? resultJson : JSON.stringify(resultJson)) : null,
    completedAt != null ? completedAt : null,
    error || null,
    id
  );
  return getToolJob(id);
}

function saveScientificTaskSpec({ spec, specHash, confirmation = null, version = 1, toolJobId = null }) {
  if (!spec || !spec.taskId || !spec.projectId || !spec.conversationId || !specHash) {
    throw new Error('scientific_task_spec_persistence_fields_required');
  }
  const timestamp = new Date().toISOString();
  const existing = getScientificTaskSpec(spec.taskId, version);
  if (existing && existing.spec_hash !== specHash) {
    throw new Error('scientific_task_version_immutable');
  }
  db.prepare(`
    INSERT INTO scientific_task_specs(
      task_id, version, project_id, conversation_id, status, spec_json,
      spec_hash, confirmation_json, tool_job_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(task_id, version) DO UPDATE SET
      confirmation_json=COALESCE(excluded.confirmation_json, scientific_task_specs.confirmation_json),
      tool_job_id=COALESCE(excluded.tool_job_id, scientific_task_specs.tool_job_id),
      updated_at=excluded.updated_at
  `).run(
    spec.taskId, version, spec.projectId, spec.conversationId, spec.status,
    JSON.stringify(spec), specHash, confirmation ? JSON.stringify(confirmation) : null,
    toolJobId, timestamp, timestamp
  );
  return getScientificTaskSpec(spec.taskId, version);
}

function parseScientificTaskRow(row) {
  if (!row) return null;
  return {
    ...row,
    spec: JSON.parse(row.spec_json),
    confirmation: row.confirmation_json ? JSON.parse(row.confirmation_json) : null,
  };
}

function getScientificTaskSpec(taskId, version = null) {
  const row = version == null
    ? db.prepare('SELECT * FROM scientific_task_specs WHERE task_id=? ORDER BY version DESC LIMIT 1').get(taskId)
    : db.prepare('SELECT * FROM scientific_task_specs WHERE task_id=? AND version=?').get(taskId, version);
  return parseScientificTaskRow(row);
}

function listConversationScientificTasks(conversationId) {
  return db.prepare('SELECT * FROM scientific_task_specs WHERE conversation_id=? ORDER BY updated_at DESC').all(conversationId).map(parseScientificTaskRow);
}

function getScientificTaskByToolJob(toolJobId) {
  return parseScientificTaskRow(db.prepare('SELECT * FROM scientific_task_specs WHERE tool_job_id=?').get(toolJobId));
}

function bindScientificTaskToolJob({ taskId, version = 1, toolJobId }) {
  const job = getToolJob(toolJobId);
  const task = getScientificTaskSpec(taskId, version);
  if (!task) throw new Error('scientific_task_not_found');
  if (!job) throw new Error('tool_job_not_found');
  if (task.project_id !== job.project_id) throw new Error('scientific_task_job_project_mismatch');
  if (task.conversation_id !== job.conversation_id) throw new Error('scientific_task_job_conversation_mismatch');
  if (task.status !== 'confirmed') throw new Error('scientific_task_not_confirmed');
  if (!task.confirmation) throw new Error('scientific_task_confirmation_missing');
  if (task.confirmation.userId !== job.user_id) throw new Error('scientific_task_job_user_mismatch');
  // BLOCK-83 D3：执行确认经领域钩子注册表（核心零注册 = 直通）；科学确认由 plugin-loader 装配注册。
  const executionGate = runTaskConfirmationHooks({
    persistedTask: task,
    projectId: job.project_id,
    toolId: job.tool_id,
    params: job.params || {},
  });
  if (!executionGate.ok) throw new Error(executionGate.error);
  db.prepare('UPDATE scientific_task_specs SET tool_job_id=?, updated_at=? WHERE task_id=? AND version=?')
    .run(toolJobId, new Date().toISOString(), taskId, version);
  return getScientificTaskSpec(taskId, version);
}

function updateToolJobParams(id, params) {
  stmts.updateToolJobParams.run(JSON.stringify(params || {}), id);
  return getToolJob(id);
}

function prepareToolJobForRun(id, { params, name }) {
  stmts.prepareToolJobForRun.run(
    JSON.stringify(params || {}),
    'running',
    name || null,
    id
  );
  return getToolJob(id);
}

// TOOL_JOB_APPROVAL_v1（阶段2 Task3）：重操作 run_tool 强制确认。
// setToolJobApproval：tool_run_tool 对 HEAVY_TOOLS 跑前落 ack_status='pending' + ack_token。
// ackToolJob：前端确认卡 ack 后调，approve=true → 'approved'，false → 'rejected'。
function setToolJobApproval(id, ackToken, expiresAt) {
  db.prepare('UPDATE tool_jobs SET ack_token=?, ack_status=?, ack_expires_at=? WHERE id=?').run(
    ackToken,
    'pending',
    expiresAt,
    id
  );
  return getToolJob(id);
}

function toolJobMatchesScope(row, scope = {}) {
  if (scope.userId !== undefined && row.user_id !== scope.userId) return false;
  if (scope.projectId !== undefined && row.project_id !== scope.projectId) return false;
  if (Object.prototype.hasOwnProperty.call(scope, 'conversationId')) {
    const conversationId = scope.conversationId == null ? null : scope.conversationId;
    if (row.conversation_id !== conversationId) return false;
  }
  return true;
}

function ackToolJob(ackToken, approve, scope = {}) {
  const row = db.prepare('SELECT * FROM tool_jobs WHERE ack_token=?').get(ackToken);
  if (!row) return null;
  if (!toolJobMatchesScope(row, scope)) return null;
  // harness M1：CAS——仅当 ack_status 仍未被处理（NULL 或 createToolJob 写入的 'pending'）
  // 才生效；已 approved/rejected 的并发重入返回 null。pending 是初始态，不可排除。
  if (approve) {
    const changed = db.prepare("UPDATE tool_jobs SET ack_status=? WHERE id=? AND (ack_status IS NULL OR ack_status='pending')").run('approved', row.id);
    if (!changed.changes) return null;
  } else {
    const changed = db.prepare("UPDATE tool_jobs SET ack_status=?, status=?, error=?, completed_at=? WHERE id=? AND (ack_status IS NULL OR ack_status='pending')").run(
      'rejected',
      'failed',
      '用户取消了该重操作',
      Date.now(),
      row.id
    );
    if (!changed.changes) return null;
  }
  return getToolJob(row.id);
}

function consumeControlApproval(id, token, at) {
  return db.prepare(`UPDATE tool_jobs SET status='running', ack_status='consumed'
    WHERE id=? AND ack_token=? AND ack_status='approved' AND status='pending' AND ack_expires_at>?`)
    .run(id, token, at).changes === 1;
}

function getToolJobByAckToken(ackToken, scope = {}) {
  const row = db.prepare('SELECT * FROM tool_jobs WHERE ack_token=?').get(ackToken);
  return row && toolJobMatchesScope(row, scope) ? parseToolJobRow(row) : null;
}

function listStalledAnalyses() {
  return db
    .prepare(
      "SELECT id, name, task_id FROM analyses WHERE status IN ('running', 'pending', 'queued')"
    )
    .all();
}

function markStalledToolJobsRecovery(now = Date.now()) {
  const rows = db.prepare("SELECT id FROM tool_jobs WHERE status='running'").all();
  if (rows.length > 0) {
    db.prepare("UPDATE tool_jobs SET status='failed', error='recovery_required_after_restart', completed_at=? WHERE status='running'").run(now);
  }
  return rows.map((row) => row.id);
}

function countAnalysesForUserSince(userId, sinceIso) {
  const row = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM analyses WHERE dataset_id IN (
         SELECT id FROM datasets WHERE project_id IN (
           SELECT id FROM projects WHERE user_id = ?
         )
       ) AND created_at >= ?`
    )
    .get(userId, sinceIso);
  return row?.cnt ?? 0;
}

async function countAnalysesForUserSinceAsync(userId, sinceIso) {
  const adb = getAsyncDatabase();
  const row = await adb
    .prepare(
      `SELECT COUNT(*) as cnt FROM analyses WHERE dataset_id IN (
         SELECT id FROM datasets WHERE project_id IN (
           SELECT id FROM projects WHERE user_id = ?
         )
       ) AND created_at >= ?`
    )
    .get(userId, sinceIso);
  return row?.cnt ?? 0;
}

// ---- Helpers ----

function parseAnalysisRow(row) {
  return {
    ...row,
    params: tryParse(row.params),
    summary: tryParse(row.summary),
    results: tryParse(row.results),
  };
}

function parseToolJobRow(row) {
  if (!row) return row;
  return {
    ...row,
    params: tryParse(row.params_json),
    result: tryParse(row.result_json),
  };
}

function tryParse(str) {
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch {
    return str;
  }
}

// ---- Stats ----

function getProjectStats(projectId) {
  const datasets = stmts.listDatasets.all(projectId);
  let analysisCount = 0;
  for (const ds of datasets) {
    analysisCount += db
      .prepare('SELECT COUNT(*) as c FROM analyses WHERE dataset_id = ?')
      .get(ds.id).c;
  }
  return { datasets: datasets.length, analyses: analysisCount };
}

function getDatasetStats(datasetId) {
  const count = db
    .prepare('SELECT COUNT(*) as c FROM analyses WHERE dataset_id = ?')
    .get(datasetId).c;
  const last = db
    .prepare(
      'SELECT created_at FROM analyses WHERE dataset_id = ? ORDER BY created_at DESC LIMIT 1'
    )
    .get(datasetId);
  return { analyses: count, lastAnalysisAt: last?.created_at || null };
}

// ============================================================
// Users
// ============================================================



  return {
    listDatasets,
    getDataset,
    createDataset,
    updateDataset,
    deleteDataset,
    setDatasetMetaUrls,
    listAnalyses,
    getAnalysis,
    getAnalysisByTaskId,
    getAnalysisByTaskIdAsync,
    createAnalysis,
    updateAnalysis,
    updateAnalysisByTaskId,
    deleteAnalysis,
    getToolJob,
    listProjectToolJobs,
    listProjectToolJobsForWorkflow,
    createToolJob,
    updateToolJob,
    saveScientificTaskSpec,
    getScientificTaskSpec,
    listConversationScientificTasks,
    getScientificTaskByToolJob,
    bindScientificTaskToolJob,
    updateToolJobParams,
    prepareToolJobForRun,
    setToolJobApproval,
    ackToolJob,
    consumeControlApproval,
    getToolJobByAckToken,
    listStalledAnalyses,
    markStalledToolJobsRecovery,
    countAnalysesForUserSince,
    countAnalysesForUserSinceAsync,
    getProjectStats,
    getDatasetStats,
  };
}

module.exports = { createDatasetAnalyses };

