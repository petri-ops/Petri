/**
 * SQLite database layer for Petri scRNA platform.
 *
 * Tables: projects, datasets, analyses
 * Uses better-sqlite3 (synchronous, fast, zero-config).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { v4: _uuidv4 } = require('uuid');
const {
  LEGACY_BASELINE_ID,
  PROJECT_BASELINE_RECORD_VERSION,
  getCurrentG0Baseline,
  evaluateProjectBaselineCompatibility,
} = require('./governance/g0-baseline');
const { runTaskConfirmationHooks } = require('./domain/task-confirmation-hooks');
// BLOCK-336 P2：项目层 worktreeOf 副本（git 调用与登记纪律在 helpers/git/project-worktree）
const projectWorktree = require('./helpers/git/project-worktree');
const { resolveDataDir } = require('../libs/libcore/data-paths');

// BLOCK-92 Wave C-3 — 连接/DDL/用户与设置/子集与标签已拆入 db/ 子模块
// （纯搬运零行为变化）；本文件保留 stmts 预编译注册表与其余主 DAO 群，
// module.exports 面逐符号保持不变（消费方零改动）。
const {
  db,
  getDatabase,
  closeDatabase,
  getAsyncDatabase,
  uid,
  now,
  initializeRuntimeSchema,
} = require('./db/connection');
const {
  getUserByUsername,
  getUserById,
  createUser,
  getUserByUsernameAsync,
  getUserByIdAsync,
  createUserAsync,
  listUsers,
  updateUser,
  deleteUser,
  listUsersAsync,
  updateUserAsync,
  deleteUserAsync,
  getSiteSetting,
  setSiteSetting,
  getSiteSettingAsync,
  setSiteSettingAsync,
} = require('./db/users');
const {
  listSubsets,
  getSubset,
  createSubset,
  updateSubset,
  deleteSubset,
  listCellLabels,
  getCellLabel,
  createCellLabel,
  deleteCellLabel,
  getLabelsSummary,
} = require('./db/subsets-labels');


// BLOCK-336 P2：旧库（未跑 021 迁移）加载期自愈加列，否则含 worktree_of 的 prepared 语句直接炸模块
// W8-04 — 显式自愈 seam（加载期调用保留）
function ensureLegacySchemaSelfHeal() {
  projectWorktree.ensureProjectWorktreeColumn(db);
}
ensureLegacySchemaSelfHeal();

const stmts = {
  listProjects: db.prepare('SELECT * FROM projects WHERE status = ? ORDER BY updated_at DESC'),
  // W1-3: modality-filtered listing (used by /spatial and /single-cell pages)
  listProjectsByModality: db.prepare(
    'SELECT * FROM projects WHERE modality = ? AND status = ? ORDER BY updated_at DESC'
  ),
  getProject: db.prepare('SELECT * FROM projects WHERE id = ?'),
  insertProject: db.prepare(
    'INSERT INTO projects (id, name, description, created_at, updated_at, modality, workspace_path, workspace_kind, ssh_host, remote_path, worktree_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  updateProject: db.prepare(
    'UPDATE projects SET name = COALESCE(?, name), description = COALESCE(?, description), workspace_path = COALESCE(?, workspace_path), updated_at = ? WHERE id = ?'
  ),
  // BLOCK-336 P2：worktree_of 需可置 NULL（解除声明），COALESCE 做不到
  updateProjectWorktreeOf: db.prepare(
    'UPDATE projects SET worktree_of = ?, updated_at = ? WHERE id = ?'
  ),
  updateProjectStatus: db.prepare(
    'UPDATE projects SET status = ?, updated_at = ? WHERE id = ?'
  ),
  setProjectWorkspacePath: db.prepare(
    'UPDATE projects SET workspace_path = ?, updated_at = ? WHERE id = ?'
  ),
  deleteProject: db.prepare('DELETE FROM projects WHERE id = ?'),
  touchProject: db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?'),
  getProjectG0Baseline: db.prepare('SELECT * FROM project_g0_baselines WHERE project_id = ?'),
  insertProjectG0Baseline: db.prepare(
    `INSERT INTO project_g0_baselines (
      project_id, record_version,
      created_baseline_id, created_baseline_version, created_manifest_digest, created_bundle_digest,
      opened_baseline_id, opened_baseline_version, opened_manifest_digest, opened_bundle_digest,
      compatibility_status, compatibility_reason,
      first_recorded_at, last_opened_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ),
  updateProjectG0BaselineOpen: db.prepare(
    `UPDATE project_g0_baselines SET
      opened_baseline_id = ?,
      opened_baseline_version = ?,
      opened_manifest_digest = ?,
      opened_bundle_digest = ?,
      compatibility_status = ?,
      compatibility_reason = ?,
      last_opened_at = ?
    WHERE project_id = ?`
  ),
  deleteProjectG0Baseline: db.prepare('DELETE FROM project_g0_baselines WHERE project_id = ?'),

  // Datasets
  listDatasets: db.prepare('SELECT * FROM datasets WHERE project_id = ? ORDER BY uploaded_at DESC'),
  getDataset: db.prepare('SELECT * FROM datasets WHERE id = ?'),
  insertDataset: db.prepare(
    'INSERT INTO datasets (id, project_id, name, oss_url, size, description, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ),
  updateDataset: db.prepare(
    'UPDATE datasets SET name = COALESCE(?, name), n_cells = COALESCE(?, n_cells), n_genes = COALESCE(?, n_genes), description = COALESCE(?, description) WHERE id = ?'
  ),
  deleteDataset: db.prepare('DELETE FROM datasets WHERE id = ?'),

  // Analyses
  listAnalyses: db.prepare('SELECT * FROM analyses WHERE dataset_id = ? ORDER BY created_at DESC'),
  getAnalysis: db.prepare('SELECT * FROM analyses WHERE id = ?'),
  getAnalysisByTask: db.prepare('SELECT * FROM analyses WHERE task_id = ?'),
  insertAnalysis: db.prepare(
    'INSERT INTO analyses (id, dataset_id, task_id, type, name, parent_analysis_id, params, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  updateAnalysis: db.prepare(
    'UPDATE analyses SET name = COALESCE(?, name), status = COALESCE(?, status), summary = COALESCE(?, summary), error = COALESCE(?, error), finished_at = COALESCE(?, finished_at), results = COALESCE(?, results) WHERE id = ?'
  ),
  updateAnalysisByTask: db.prepare(
    'UPDATE analyses SET status = COALESCE(?, status), summary = COALESCE(?, summary), error = COALESCE(?, error), finished_at = COALESCE(?, finished_at), results = COALESCE(?, results) WHERE task_id = ?'
  ),
  deleteAnalysis: db.prepare('DELETE FROM analyses WHERE id = ?'),
  deleteAnalysesByDataset: db.prepare('DELETE FROM analyses WHERE dataset_id = ?'),
  // tool_jobs（bulk 工具执行记录，方案 C）
  getToolJob: db.prepare('SELECT * FROM tool_jobs WHERE id = ?'),
  listProjectToolJobs: db.prepare(
    'SELECT * FROM tool_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 200'
  ),
  listProjectToolJobsByConversation: db.prepare(
    'SELECT * FROM tool_jobs WHERE project_id = ? AND conversation_id = ? ORDER BY created_at DESC LIMIT 200'
  ),
  // Workflow Truth must see the complete project history.  The bounded query
  // above is a UI/listing projection and can silently drop an older parent.
  listProjectToolJobsForWorkflow: db.prepare(
    'SELECT * FROM tool_jobs WHERE project_id = ? ORDER BY created_at ASC, id ASC'
  ),
  insertToolJob: db.prepare(
    'INSERT INTO tool_jobs (id, user_id, tool_id, params_json, status, created_at, name, is_test_run, project_id, conversation_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  updateToolJob: db.prepare(
    'UPDATE tool_jobs SET status = COALESCE(?, status), result_json = COALESCE(?, result_json), completed_at = COALESCE(?, completed_at), error = COALESCE(?, error) WHERE id = ?'
  ),
  updateToolJobParams: db.prepare('UPDATE tool_jobs SET params_json=? WHERE id=?'),
  prepareToolJobForRun: db.prepare(
    'UPDATE tool_jobs SET params_json=?, status=?, name=COALESCE(?, name), error=NULL, completed_at=NULL WHERE id=?'
  ),
};


function getLocalDataRoot() {
  return (
    process.env.PETRI_LOCAL_DATA_DIR ||
    path.join(os.homedir(), 'Documents', 'Petri-Local')
  );
}

function safeProjectSlug(name) {
  const slug = String(name || 'project')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'project';
}

function defaultProjectWorkspacePath(project) {
  const shortId = String(project.id || 'local').replace(/^p_/, '').slice(0, 8);
  return path.join(getLocalDataRoot(), 'projects', `${safeProjectSlug(project.name)}-${shortId}`);
}

function ensureWorkspaceDir(workspacePath) {
  if (!workspacePath) return;
  try {
    fs.mkdirSync(workspacePath, { recursive: true });
  } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
}

function hydrateProjectWorkspace(project) {
  if (!project) return project;
  // BLOCK-67：ssh 项目本地不落 workspace_path（远程唯一真值），不补缺省目录。
  if (project.workspace_kind === 'ssh') return project;
  if (project.workspace_path) {
    ensureWorkspaceDir(project.workspace_path);
    return project;
  }
  const workspacePath = defaultProjectWorkspacePath(project);
  try {
    stmts.setProjectWorkspacePath.run(workspacePath, now(), project.id);
  } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  ensureWorkspaceDir(workspacePath);
  return { ...project, workspace_path: workspacePath };
}

// BLOCK-67：ssh 项目字段校验（fail-closed）。alias 走 ssh-transport assertAlias 同型白名单；
// remote_path 必须绝对 POSIX 路径且不含 .. 与控制字符。
function validateSshProjectFields({ sshHost, remotePath }) {
  if (typeof sshHost !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(sshHost)) return 'invalid_ssh_host';
  if (
    typeof remotePath !== 'string'
    || !remotePath.startsWith('/')
    || remotePath.includes('..')
    || /[\0\r\n]/.test(remotePath)
    || remotePath.length > 4096
  ) return 'invalid_remote_path';
  return null;
}

function projectBaselineView(row, compatibility) {
  const current = compatibility.current || getCurrentG0Baseline();
  return {
    recordVersion: Number(row.record_version || PROJECT_BASELINE_RECORD_VERSION),
    createdBaselineId: row.created_baseline_id,
    createdBaselineVersion: row.created_baseline_version || null,
    createdManifestDigest: row.created_manifest_digest || null,
    createdBundleDigest: row.created_bundle_digest || null,
    openedBaselineId: row.opened_baseline_id || current.baselineId,
    openedBaselineVersion: row.opened_baseline_version || current.baselineVersion,
    openedManifestDigest: row.opened_manifest_digest || current.manifestDigest,
    openedBundleDigest: row.opened_bundle_digest || current.bundleDigest,
    compatibilityStatus: compatibility.status,
    compatibilityReason: compatibility.reason,
    executionAllowed: compatibility.executionAllowed === true,
    migrationRequired: compatibility.migrationRequired === true,
    firstRecordedAt: row.first_recorded_at || null,
    lastOpenedAt: row.last_opened_at || null,
  };
}

function ensureProjectG0Baseline(project, options = {}) {
  if (!project) return project;
  const current = getCurrentG0Baseline();
  const existing = stmts.getProjectG0Baseline.get(project.id);
  const ts = now();

  if (!existing) {
    const createdByCurrent = options.createdByCurrent === true;
    const seed = {
      record_version: PROJECT_BASELINE_RECORD_VERSION,
      created_baseline_id: createdByCurrent ? current.baselineId : LEGACY_BASELINE_ID,
      created_baseline_version: createdByCurrent ? current.baselineVersion : null,
      created_manifest_digest: createdByCurrent ? current.manifestDigest : null,
      created_bundle_digest: createdByCurrent ? current.bundleDigest : null,
      opened_baseline_id: current.baselineId,
      opened_baseline_version: current.baselineVersion,
      opened_manifest_digest: current.manifestDigest,
      opened_bundle_digest: current.bundleDigest,
      first_recorded_at: ts,
      last_opened_at: ts,
    };
    const compatibility = evaluateProjectBaselineCompatibility(seed);
    if (options.persist !== false) {
      stmts.insertProjectG0Baseline.run(
        project.id,
        seed.record_version,
        seed.created_baseline_id,
        seed.created_baseline_version,
        seed.created_manifest_digest,
        seed.created_bundle_digest,
        current.baselineId,
        current.baselineVersion,
        current.manifestDigest,
        current.bundleDigest,
        compatibility.status,
        compatibility.reason,
        ts,
        ts,
      );
    }
    return {
      ...project,
      g0_baseline: projectBaselineView(seed, compatibility),
    };
  }

  const compatibility = evaluateProjectBaselineCompatibility(existing);
  const shouldRefresh =
    existing.opened_baseline_id !== current.baselineId
    || existing.opened_baseline_version !== current.baselineVersion
    || existing.opened_manifest_digest !== current.manifestDigest
    || existing.opened_bundle_digest !== current.bundleDigest
    || existing.compatibility_status !== compatibility.status
    || existing.compatibility_reason !== compatibility.reason;
  if (options.recordOpen === true && shouldRefresh) {
    stmts.updateProjectG0BaselineOpen.run(
      current.baselineId,
      current.baselineVersion,
      current.manifestDigest,
      current.bundleDigest,
      compatibility.status,
      compatibility.reason,
      ts,
      project.id,
    );
  }
  return {
    ...project,
    g0_baseline: projectBaselineView(
      {
        ...existing,
        ...(options.recordOpen === true && shouldRefresh ? {
          opened_baseline_id: current.baselineId,
          opened_baseline_version: current.baselineVersion,
          opened_manifest_digest: current.manifestDigest,
          opened_bundle_digest: current.bundleDigest,
        } : {}),
        last_opened_at: options.recordOpen === true && shouldRefresh ? ts : existing.last_opened_at,
      },
      compatibility,
    ),
  };
}

function hydrateProject(project, options = {}) {
  return ensureProjectG0Baseline(hydrateProjectWorkspace(project), options);
}

// ---- Projects ----

function listProjects(status = 'active') {
  const normalizedStatus = status === 'archived' ? 'archived' : 'active';
  return stmts.listProjects.all(normalizedStatus).map((project) => hydrateProject(project, { persist: false }));
}

// W1-3: list projects by modality (single-cell | spatial | bulk).
// Pass null/undefined to get everything (back-compat with existing callers).
function listProjectsByModality(modality, status = 'active') {
  const normalizedStatus = status === 'archived' ? 'archived' : 'active';
  if (!modality) return stmts.listProjects.all(normalizedStatus).map((project) => hydrateProject(project, { persist: false }));
  return stmts.listProjectsByModality.all(modality, normalizedStatus).map((project) => hydrateProject(project, { persist: false }));
}

function getProject(id) {
  return hydrateProject(stmts.getProject.get(id) || null, { recordOpen: true });
}

function createProject({ name, description, modality, workspacePath, workspaceKind, sshHost, remotePath, worktreeOf }) {
  const id = uid('p');
  const ts = now();
  // BLOCK-336 P2：声明式副本——先真建 git worktree（失败即抛，不插行），再落项目行。
  if (worktreeOf) {
    if (workspaceKind === 'ssh') {
      const error = new Error('ssh 项目没有本地 git 仓，不能作为副本源');
      error.code = 'worktree_ssh_incompatible';
      throw error;
    }
    const source = stmts.getProject.get(worktreeOf) || null;
    const attached = projectWorktree.attach({ dataDir: resolveDataDir(), projectId: id, source, database: getDatabase() });
    stmts.insertProject.run(id, name, description || '', ts, ts, modality || 'general', attached.path, 'local', null, null, worktreeOf);
    return hydrateProject(stmts.getProject.get(id), { createdByCurrent: true, recordOpen: true });
  }
  // BLOCK-67：ssh 项目 —— workspace 三字段定死不可运行时切换（防双模式回潮），
  // 本地不建 workspace 目录；local 项目行为与既有逐字节同语义（零回归红线）。
  if (workspaceKind === 'ssh') {
    const invalid = validateSshProjectFields({ sshHost, remotePath });
    if (invalid) {
      const error = new Error(invalid);
      error.code = invalid;
      throw error;
    }
    stmts.insertProject.run(id, name, description || '', ts, ts, modality || 'general', null, 'ssh', sshHost, remotePath, null);
    return hydrateProject(stmts.getProject.get(id), { createdByCurrent: true, recordOpen: true });
  }
  const finalWorkspacePath = workspacePath || defaultProjectWorkspacePath({ id, name });
  ensureWorkspaceDir(finalWorkspacePath);
  stmts.insertProject.run(id, name, description || '', ts, ts, modality || 'general', finalWorkspacePath, 'local', null, null, null);
  return hydrateProject(stmts.getProject.get(id), {
    createdByCurrent: true,
    recordOpen: true,
  });
}

function getProjectG0Baseline(projectId) {
  const project = stmts.getProject.get(projectId);
  return project ? hydrateProject(project, { recordOpen: true }).g0_baseline : null;
}

function setProjectUserId(projectId, userId) {
  db.prepare('UPDATE projects SET user_id = ? WHERE id = ?').run(userId, projectId);
}

// Toggle a project's public flag.
function setProjectPublic(projectId, isPublic) {
  db.prepare('UPDATE projects SET is_public = ? WHERE id = ?').run(isPublic ? 1 : 0, projectId);
}

function updateProject(id, { name, description, workspacePath, worktreeOf }) {
  const current = stmts.getProject.get(id);
  if (!current) return null;
  // BLOCK-336 P2：语义收窄（幂等 / 解除 / 改挂拒绝）在 helper 内单源
  const nextWorktreeOf = projectWorktree.resolveWorktreeOfUpdate(current, worktreeOf);
  if (workspacePath) ensureWorkspaceDir(workspacePath);
  stmts.updateProject.run(name || null, description ?? null, workspacePath || null, now(), id);
  if (nextWorktreeOf !== undefined) stmts.updateProjectWorktreeOf.run(nextWorktreeOf, now(), id);
  return hydrateProject(stmts.getProject.get(id), { recordOpen: true });
}

function setProjectStatus(id, status) {
  const normalizedStatus = status === 'archived' ? 'archived' : 'active';
  stmts.updateProjectStatus.run(normalizedStatus, now(), id);
  return hydrateProject(stmts.getProject.get(id), { recordOpen: true });
}

/**
 * BLOCK-336 P2：删除前的副本预检（不改状态）。
 * 路由层必须先调它——`deleteProject` 前会先删会话/记忆，脏树 409 若发生在之后就成了「项目在、对话没了」。
 */
function inspectProjectWorktree(id) {
  const project = stmts.getProject.get(id) || null;
  if (!project || !project.worktree_of) return { isWorktree: false, dirty: false, files: [] };
  const state = projectWorktree.inspectDirty(project.workspace_path);
  return { isWorktree: true, dirty: state.dirty, files: state.files, dirtyCount: state.total || state.files.length };
}

function deleteProject(id, options = {}) {
  // BLOCK-336 P2：副本项目先拆 worktree（脏树未显式确认即抛，项目与目录都保留）。
  const project = stmts.getProject.get(id) || null;
  if (project && project.worktree_of) {
    projectWorktree.detach({
      dataDir: resolveDataDir(),
      project,
      confirmDirty: options.confirmDirty === true,
      userId: options.userId || null,
      database: getDatabase(),
    });
  }
  const datasets = stmts.listDatasets.all(id);
  for (const ds of datasets) {
    stmts.deleteAnalysesByDataset.run(ds.id);
  }
  db.prepare('DELETE FROM datasets WHERE project_id = ?').run(id);
  stmts.deleteProjectG0Baseline.run(id);
  stmts.deleteProject.run(id);
}

// ---- Datasets ----

// HOST-REFACTOR-F3 — DAO 群外迁 db/ 子模块（原样搬运，导出面/行为不变）。
const {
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
  ackToolJob, consumeControlApproval,
  getToolJobByAckToken,
  listStalledAnalyses,
  markStalledToolJobsRecovery,
  countAnalysesForUserSince,
  countAnalysesForUserSinceAsync,
  getProjectStats,
  getDatasetStats,
} = require('./db/dataset-analyses').createDatasetAnalyses({ db, stmts, uid, now, runTaskConfirmationHooks, getAsyncDatabase });
const {
  saveContextCheckpoint,
  getContextCheckpoint,
  listContextCheckpoints,
  getLatestContextCheckpoint,
  persistLoopRun,
  updateLoopRunStatus,
  getLoopRun,
  getLoopRunByTaskId,
  getLoopRunsByParentLoopRunId,
  listLoopRunsForConversation,
  listRunningLoopRuns,
  getActiveLoopRunForConversation,
  listLoopActions,
  persistLoopIteration,
  getLoopIteration,
  listLoopIterations,
  findLoopIterationByActionKey,
  persistLoopAction,
  getLoopAction,
  getLoopActionByKey,
  persistLoopEvidence,
  getLoopEvidence,
  listLoopEvidence,
  persistLoopDecision,
  getLoopDecision,
  persistLoopSnapshot,
  getLoopSnapshot,
  getLatestLoopSnapshot,
} = require('./db/loop-ledger').createLoopLedger({ db });
module.exports = {
  listProjects,
  getProject,
  createProject,
  validateSshProjectFields,
  getProjectG0Baseline,
  setProjectUserId,
  setProjectPublic,
  updateProject,
  setProjectStatus,
  deleteProject,
  inspectProjectWorktree,
  listProjectsByModality,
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
  saveContextCheckpoint,
  getContextCheckpoint,
  listContextCheckpoints,
  getLatestContextCheckpoint,
  updateToolJobParams,
  prepareToolJobForRun,
  setToolJobApproval,
  ackToolJob, consumeControlApproval,
  getToolJobByAckToken,
  listStalledAnalyses,
  markStalledToolJobsRecovery,
  countAnalysesForUserSince,
  getProjectStats,
  getDatasetStats,
  getUserByUsername,
  getUserById,
  createUser,
  listUsers,
  updateUser,
  deleteUser,
  getUserByUsernameAsync,
  getUserByIdAsync,
  createUserAsync,
  getSiteSettingAsync,
  listUsersAsync,
  updateUserAsync,
  deleteUserAsync,
  setSiteSettingAsync,
  countAnalysesForUserSinceAsync,
  getSiteSetting,
  setSiteSetting,
  listSubsets,
  getSubset,
  createSubset,
  updateSubset,
  deleteSubset,
  listCellLabels,
  getCellLabel,
  createCellLabel,
  deleteCellLabel,
  getLabelsSummary,
  // HLE-1 Loop ledger
  persistLoopRun,
  updateLoopRunStatus,
  getLoopRun,
  getLoopRunByTaskId,
  getLoopRunsByParentLoopRunId,
  listLoopRunsForConversation,
  listRunningLoopRuns,
  getActiveLoopRunForConversation,
  persistLoopIteration,
  getLoopIteration,
  listLoopIterations,
  findLoopIterationByActionKey,
  persistLoopAction,
  getLoopAction,
  getLoopActionByKey,
  listLoopActions,
  persistLoopEvidence,
  getLoopEvidence,
  listLoopEvidence,
  persistLoopDecision,
  getLoopDecision,
  persistLoopSnapshot,
  getLoopSnapshot,
  getLatestLoopSnapshot,
  db,
  getDatabase,
  closeDatabase,
  getAsyncDatabase,
  initializeRuntimeSchema, // W8-04 seam
  ensureLegacySchemaSelfHeal, // W8-04 seam
};
