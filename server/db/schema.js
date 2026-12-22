'use strict';

// BLOCK-330 — 装配层循环已断开：本模块不再 require('./connection')。原先那行只为「借副作用」
// （schema 用到 connection 的任何导出都是零），却把 connection.js:46 的顶层回调变成 CJS 环：
// 先 require 本模块的调用方会在环内拿到半成品导出，BLOCK-328 把入口前置挂载后崩点只是后移到
// getCurrentG0Baseline 的 TDZ。现在依赖是单向的 connection → schema（DDL 只在连上后在 pragma
// 之后执行），本模块可被独立 require（测试/工具/迁移脚本），导出只在文件末尾一次性合并。
const { getCurrentG0Baseline } = require('../governance/g0-baseline');

// BLOCK-92 Wave C-3 — DDL 与迁移外迁（原 db.js，纯搬运零行为变化）。
// initSchema(db) 由 connection.js 在连接建立、pragma 设置后立即调用，
// 与拆分前"模块加载即执行 DDL"的时序逐行一致。

// BLOCK-328 防线② — initSchema 的 SQLITE_BUSY 有界重试退避（327 取证：加载期
// schema init 遇另一进程持写锁时同步 busy 等待，最长 busy_timeout=10s 后直接崩——
// 孤儿/双后端争用窗口）。两次尝试 × 指数退避（2s/5s），给瞬态争用一个自愈窗口；
// 持锁到超时仍失败则如实抛出（fail-closed，不掩盖真实锁冲突）。
const BUSY_RETRY_DELAYS_MS = Object.freeze([2000, 5000]);

const logger = require('../logger');

const DUPLICATE_COLUMN_RE = /duplicate column name/i;

/**
 * W5-14（repair-roadmap-2026-12-07）— DDL 单语句分级执行。
 * 此前 tool_jobs 等整块 DDL 共用一个空 catch：块中途 BUSY/IOERR 会吞错并**跳过同块
 * 剩余语句**（审查实测：存量库 ack_token 重复时 tool_jobs 缺 7 列、execution_targets
 * 表不存在），而注释自己写着「不以吞错方式放行」。
 * 分级语义：duplicate column = 幂等容错（存量库已加列即跳过）；其余错误记日志后
 * **重抛**——transient BUSY 由 initSchemaWithBusyRetry 整体重试窗口覆盖，确定性失败
 * 显式阻断启动（fail-closed），不再静默制造缺表/缺列的半成品 schema。
 */
function ddlStep(db, sql, label) {
  try {
    db.exec(sql);
    return true;
  } catch (e) {
    if (e && DUPLICATE_COLUMN_RE.test(String((e && e.message) || ''))) return false;
    logger.error(`[schema] DDL failed${label ? ` (${label})` : ''}: ${(e && e.message) || e} — sql=${String(sql).slice(0, 120)}`);
    throw e;
  }
}

function sleepSync(ms) {
  const shared = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(shared), 0, 0, ms);
}

function initSchemaWithBusyRetry(db) {
  const delays = BUSY_RETRY_DELAYS_MS;
  let lastError = null;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      return initSchema(db);
    } catch (e) {
      lastError = e;
      const isBusy = e && (e.code === 'SQLITE_BUSY' || /database is locked/i.test(String(e.message)));
      if (!isBusy || attempt === delays.length) break;
      const delay = delays[attempt];
      logger.warn(`[schema] initSchema hit SQLITE_BUSY (attempt ${attempt + 1}); retrying in ${delay}ms`);
      sleepSync(delay);
    }
  }
  throw lastError;
}

function initSchema(db) {
// HRT-3: durable ScientificTaskSpec + confirmation ledger. The immutable
// spec hash and confirmation record are stored separately from tool_jobs;
// execution still uses tool_jobs as the only runtime truth.
try {
  db.exec(`CREATE TABLE IF NOT EXISTS scientific_task_specs (
    task_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    project_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    status TEXT NOT NULL,
    spec_json TEXT NOT NULL,
    spec_hash TEXT NOT NULL,
    confirmation_json TEXT,
    tool_job_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (task_id, version)
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_scientific_task_project ON scientific_task_specs(project_id, updated_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_scientific_task_conversation ON scientific_task_specs(conversation_id, updated_at DESC)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_scientific_task_hash ON scientific_task_specs(spec_hash)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_scientific_task_job ON scientific_task_specs(tool_job_id) WHERE tool_job_id IS NOT NULL');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// HRT-6: durable, source-addressed context checkpoints used by exported
// scientific replay/handoff packages. Raw conversation text remains in the
// conversation ledger; checkpoints store only the validated structured
// projection and its source digest.
try {
  db.exec(`CREATE TABLE IF NOT EXISTS context_checkpoints (
    checkpoint_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    checkpoint_json TEXT NOT NULL,
    supersedes TEXT,
    created_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_context_checkpoint_conversation ON context_checkpoints(project_id, conversation_id, created_at DESC)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_context_checkpoint_source ON context_checkpoints(project_id, conversation_id, source_digest)');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// HLE-1: durable Loop ledger — LoopRun / Iteration / Action / Evidence / Decision
// / Snapshot. JSON columns hold the canonical contract objects produced by
// host/shared-backend/loop-contract.js; the hash columns enable stable
// dedupe and replay. Loop ledger is append-only; idempotent actionKey
// prevents double execution. Raw Provider responses and stack traces
// never enter these columns (handled by loop-contract redaction).
try {
  db.exec(`CREATE TABLE IF NOT EXISTS loop_runs (
    loop_run_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    task_spec_ref TEXT,
    automation_mode TEXT,
    loop_status TEXT NOT NULL,
    loop_status_hash TEXT NOT NULL,
    loop_status_json TEXT NOT NULL,
    is_partial INTEGER NOT NULL DEFAULT 0,
    partial_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_run_conversation ON loop_runs(project_id, conversation_id, updated_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_run_status ON loop_runs(loop_status)');

  db.exec(`CREATE TABLE IF NOT EXISTS loop_iterations (
    iteration_id TEXT PRIMARY KEY,
    loop_run_id TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    observed_state_digest TEXT,
    goal_gap_ids_json TEXT,
    decision TEXT NOT NULL,
    decision_reason_code TEXT NOT NULL,
    confidence REAL,
    notes TEXT,
    public_conclusion TEXT,
    status TEXT NOT NULL,
    hash TEXT NOT NULL,
    parent_iteration_hash TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(loop_run_id, sequence)
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_iter_run ON loop_iterations(loop_run_id, sequence DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_iter_hash ON loop_iterations(hash)');

  db.exec(`CREATE TABLE IF NOT EXISTS loop_actions (
    action_id TEXT PRIMARY KEY,
    action_key TEXT NOT NULL UNIQUE,
    iteration_id TEXT,
    loop_run_id TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    action_type TEXT NOT NULL,
    tool_id TEXT,
    inputs_json TEXT,
    params_json TEXT,
    expected_artifact_kinds_json TEXT,
    attempt INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_action_run ON loop_actions(loop_run_id, sequence DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_action_iter ON loop_actions(iteration_id)');

  db.exec(`CREATE TABLE IF NOT EXISTS loop_evidence (
    evidence_id TEXT PRIMARY KEY,
    loop_run_id TEXT NOT NULL,
    iteration_id TEXT,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    summary_digest TEXT,
    parent_evidence_hash TEXT,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_evidence_run ON loop_evidence(loop_run_id, created_at DESC)');

  db.exec(`CREATE TABLE IF NOT EXISTS loop_decisions (
    decision_id TEXT PRIMARY KEY,
    iteration_id TEXT NOT NULL,
    loop_run_id TEXT NOT NULL,
    decision TEXT NOT NULL,
    decision_reason_code TEXT NOT NULL,
    confidence REAL,
    notes TEXT,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_decision_iter ON loop_decisions(iteration_id)');

  db.exec(`CREATE TABLE IF NOT EXISTS loop_state_snapshots (
    snapshot_id TEXT PRIMARY KEY,
    loop_run_id TEXT NOT NULL,
    sequence_at INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_loop_snapshot_run ON loop_state_snapshots(loop_run_id, sequence_at DESC)');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// AGENT-CONCURRENCY: sub-agent task pool — LoopRun identity columns (idempotent, safe to re-run)
try { db.exec('ALTER TABLE loop_runs ADD COLUMN kind TEXT'); } catch { /* fail-soft: idempotent DDL: column already exists */ }
try { db.exec('ALTER TABLE loop_runs ADD COLUMN parent_loop_run_id TEXT'); } catch { /* fail-soft: idempotent DDL: column already exists */ }
try { db.exec('ALTER TABLE loop_runs ADD COLUMN task_id TEXT'); } catch { /* fail-soft: idempotent DDL: column already exists */ }

// ============================================================
// Schema
// ============================================================
//
// Schema 分为两类：
// 1. 用户数据持久化表（projects/branches/messages/results 等）：
//    由 src/migrations/*.sql 管理，启动时 src/main.js 先执行 migration-runner
// 2. 运行时工作表（datasets/analyses/tool_jobs 等）：
//    在本文件中通过 CREATE TABLE IF NOT EXISTS 创建，用于临时计算和任务管理
//
// 历史遗留：project_g0_baselines 等表由 G0-LF0 特性引入，
// 未迁移到 migration 是因为它们是运行时元数据（非用户数据持久化）。

// 运行时工作表：datasets 和 analyses 用于单细胞分析流程的临时数据管理
db.exec(`
  CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    oss_url TEXT NOT NULL,
    size INTEGER DEFAULT 0,
    description TEXT DEFAULT '',
    n_cells INTEGER,
    n_genes INTEGER,
    source_dataset_ids TEXT NOT NULL DEFAULT '[]',
    uploaded_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS analyses (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    task_id TEXT,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    parent_analysis_id TEXT,
    params TEXT DEFAULT '{}',
    status TEXT DEFAULT 'pending',
    summary TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_datasets_project ON datasets(project_id);
  CREATE INDEX IF NOT EXISTS idx_analyses_dataset ON analyses(dataset_id);
  CREATE INDEX IF NOT EXISTS idx_analyses_task ON analyses(task_id);
`);

// G0-LF0: every project records the baseline that created it (or an explicit
// legacy marker), the baseline that most recently opened it, and the current
// compatibility verdict. This is metadata about the existing project truth;
// it does not create a second task, Job, Artifact or workflow ledger.
db.exec(`CREATE TABLE IF NOT EXISTS project_g0_baselines (
  project_id TEXT PRIMARY KEY,
  record_version INTEGER NOT NULL,
  created_baseline_id TEXT NOT NULL,
  created_baseline_version TEXT,
  created_manifest_digest TEXT,
  created_bundle_digest TEXT,
  opened_baseline_id TEXT NOT NULL,
  opened_baseline_version TEXT NOT NULL,
  opened_manifest_digest TEXT NOT NULL,
  opened_bundle_digest TEXT NOT NULL,
  compatibility_status TEXT NOT NULL,
  compatibility_reason TEXT NOT NULL,
  first_recorded_at TEXT NOT NULL,
  last_opened_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_project_g0_compatibility ON project_g0_baselines(compatibility_status, last_opened_at DESC)');

// The LF0 schema may already exist from an earlier establishing build. SQLite's
// CREATE TABLE IF NOT EXISTS does not add later columns, so upgrade the record
// in place before preparing statements. Creator bundle identity is backfilled
// only when the stored baseline id/version/manifest still exactly match the
// current baseline; legacy or ambiguous creator history remains null.
const projectG0Columns = new Set(
  db.prepare('PRAGMA table_info(project_g0_baselines)').all().map((column) => column.name)
);
if (!projectG0Columns.has('created_bundle_digest')) {
  db.exec('ALTER TABLE project_g0_baselines ADD COLUMN created_bundle_digest TEXT');
}
if (!projectG0Columns.has('opened_bundle_digest')) {
  db.exec('ALTER TABLE project_g0_baselines ADD COLUMN opened_bundle_digest TEXT');
}
const g0MigrationBaseline = getCurrentG0Baseline();
db.prepare(
  `UPDATE project_g0_baselines
   SET opened_bundle_digest = ?
   WHERE opened_bundle_digest IS NULL
     AND opened_baseline_id = ?
     AND opened_baseline_version = ?
     AND opened_manifest_digest = ?`
).run(
  g0MigrationBaseline.bundleDigest,
  g0MigrationBaseline.baselineId,
  g0MigrationBaseline.baselineVersion,
  g0MigrationBaseline.manifestDigest,
);
db.prepare(
  `UPDATE project_g0_baselines
   SET created_bundle_digest = ?
   WHERE created_bundle_digest IS NULL
     AND created_baseline_id = ?
     AND created_baseline_version = ?
     AND created_manifest_digest = ?`
).run(
  g0MigrationBaseline.bundleDigest,
  g0MigrationBaseline.baselineId,
  g0MigrationBaseline.baselineVersion,
  g0MigrationBaseline.manifestDigest,
);

// Migration: add users table
try {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
} catch { /* fail-soft: idempotent schema bootstrap */ }

// Migration: add is_public to projects
try {
  db.exec('ALTER TABLE projects ADD COLUMN is_public INTEGER DEFAULT 0');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
// Migration: add quota_mb and enabled to users
try {
  db.exec('ALTER TABLE users ADD COLUMN quota_mb INTEGER DEFAULT 500');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec('ALTER TABLE users ADD COLUMN enabled INTEGER DEFAULT 1');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
// Migration (MODULE_PERMS_v1): per-user feature-module authorization JSON
try {
  db.exec('ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT NULL');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec('ALTER TABLE users ADD COLUMN max_analyses_month INTEGER DEFAULT NULL');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
// Site-wide settings (guest permissions, etc.)
try {
  db.exec(`CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
} catch { /* fail-soft: idempotent schema bootstrap */ }
// Migration (PROJECT_MEMORY_SCOPE_v1): memory payloads must never cross projects.
// Legacy rows remain project-less unless a linked conversation can identify
// their project safely; helpers/conversations.js performs that backfill.
try { db.exec('ALTER TABLE user_facts ADD COLUMN project_id TEXT'); } catch { /* fail-soft: idempotent DDL: column already exists */ }
try { db.exec('ALTER TABLE memory_vectors ADD COLUMN project_id TEXT'); } catch { /* fail-soft: idempotent DDL: column already exists */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_user_facts_project ON user_facts(user_id, project_id, pinned DESC, updated_at DESC)'); } catch { /* fail-soft: idempotent DDL: column already exists */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_memvec_project ON memory_vectors(user_id, project_id, ts DESC)'); } catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }
try {
  db.exec(`CREATE TABLE IF NOT EXISTS project_chat_summaries (
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL,
    msg_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id)
  )`);
  db.exec(`
    INSERT OR IGNORE INTO project_chat_summaries(user_id, project_id, summary, msg_count, updated_at)
    SELECT user_id, '', summary, msg_count, updated_at FROM chat_summaries
  `);
} catch { /* fail-soft: idempotent schema bootstrap */ }
// Migration: add user_id to projects
try {
  db.exec('ALTER TABLE projects ADD COLUMN user_id TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }

// Migration: add results column if not exists
try {
  db.exec('ALTER TABLE analyses ADD COLUMN results TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }

// Migration: add meta_url and features_url to datasets (data preview)
try {
  db.exec('ALTER TABLE datasets ADD COLUMN meta_url TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec('ALTER TABLE datasets ADD COLUMN features_url TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }

// Migration (W1-3, 2026-05-28): add modality to projects
// Values: 'single-cell' | 'spatial' | 'bulk'(future). Distinguishes which云平台 owns the project.
// Default 'single-cell' so existing projects backfill correctly.
try {
  db.exec(`ALTER TABLE projects ADD COLUMN modality TEXT DEFAULT 'single-cell'`);
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec(`UPDATE projects SET modality = 'single-cell' WHERE modality IS NULL`);
} catch { /* fail-soft: idempotent legacy backfill */ }
try {
  db.exec(`CREATE INDEX IF NOT EXISTS idx_projects_modality ON projects(modality)`);
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }
// Migration (workspace_v1): project-scoped local workspace root for Codex-style workbench.
try {
  db.exec('ALTER TABLE projects ADD COLUMN workspace_path TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
// Migration (BLOCK-67 ssh_remote_v1): 远程项目工作区形态。workspace_kind = 'local'(默认) | 'ssh'；
// ssh 项目：ssh_host = ~/.ssh/config 别名（assertAlias 白名单），remote_path = 远端绝对路径，
// workspace_path 保持 NULL（本地不留副本真值，D3 远程唯一真值）。
try {
  db.exec("ALTER TABLE projects ADD COLUMN workspace_kind TEXT DEFAULT 'local'");
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec('ALTER TABLE projects ADD COLUMN ssh_host TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec('ALTER TABLE projects ADD COLUMN remote_path TEXT');
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec("UPDATE projects SET workspace_kind = 'local' WHERE workspace_kind IS NULL");
} catch { /* fail-soft: idempotent legacy backfill */ }
// Migration (project_trash_v1): soft-delete projects before permanent cleanup.
try {
  db.exec("ALTER TABLE projects ADD COLUMN status TEXT DEFAULT 'active'");
} catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec("UPDATE projects SET status = 'active' WHERE status IS NULL");
  db.exec('CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status, updated_at DESC)');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// Migration: subsets — saved cell selections for downstream analysis
try {
  db.exec(`CREATE TABLE IF NOT EXISTS subsets (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    cell_ids TEXT NOT NULL,
    n_cells INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_subsets_dataset ON subsets(dataset_id)');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// Migration: cell_labels — user-defined annotation columns
try {
  db.exec(`CREATE TABLE IF NOT EXISTS cell_labels (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    label_name TEXT NOT NULL,
    label_value TEXT NOT NULL,
    cell_ids TEXT NOT NULL,
    n_cells INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_cell_labels_dataset ON cell_labels(dataset_id)');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// Migration: tool_jobs — 在线分析工具任务表（deseq2/go-kegg/...）
// W5-14：整块共享空 catch 已退役——本块全部语句走 ddlStep 单语句分级（duplicate column
// 容错，其余记日志重抛），块中途 BUSY/IOERR 不再静默跳过剩余语句制造半成品 schema。
ddlStep(db, `CREATE TABLE IF NOT EXISTS tool_jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    tool_id TEXT NOT NULL,
    params_json TEXT DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at BIGINT NOT NULL,
    name TEXT DEFAULT '',
    is_test_run INTEGER DEFAULT 0,
    is_public INTEGER DEFAULT 0,
    result_json TEXT,
    completed_at BIGINT,
    error TEXT,
    conversation_id TEXT
  )`, 'tool_jobs.create');
ddlStep(db, 'CREATE INDEX IF NOT EXISTS idx_tool_jobs_user ON tool_jobs(user_id)', 'tool_jobs.idx_user');
ddlStep(db, 'CREATE INDEX IF NOT EXISTS idx_tool_jobs_status ON tool_jobs(status)', 'tool_jobs.idx_status');
ddlStep(db, 'CREATE INDEX IF NOT EXISTS idx_tool_jobs_created ON tool_jobs(created_at)', 'tool_jobs.idx_created');
// TOOL_JOB_APPROVAL_v1（阶段2 Task3）：重操作 run_tool 强制确认列
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN ack_token TEXT', 'tool_jobs.col.ack_token');
// harness M1（owner msg_8640320d302e）：ack_token 并发保护。
// 迁移前备份说明：本索引为幂等部分唯一索引（NULL 不参与），首次创建前请备份 petri.db；
// 若历史 DB 存在重复非空 ack_token，CREATE 会失败——需先人工去重，不以吞错方式放行。
// （W5-14：该失败现在会经 ddlStep 记日志并重抛，与注释语义一致。）
ddlStep(db, 'CREATE UNIQUE INDEX IF NOT EXISTS uq_tool_jobs_ack_token ON tool_jobs(ack_token) WHERE ack_token IS NOT NULL', 'tool_jobs.uq_ack_token');
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN ack_status TEXT', 'tool_jobs.col.ack_status');
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN ack_expires_at BIGINT', 'tool_jobs.col.ack_expires_at');
// 7.3: project_id column for project-scoped tool jobs
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN project_id TEXT', 'tool_jobs.col.project_id');
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN process_pid INTEGER', 'tool_jobs.col.process_pid');
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN heartbeat_at BIGINT', 'tool_jobs.col.heartbeat_at');
// BLOCK-135（PL-3 二刀）：分析级重试计数（0=未重试；瞬态判定策略见 helpers/task/tool-retry-policy.js）
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0', 'tool_jobs.col.retry_count');
ddlStep(db, 'CREATE INDEX IF NOT EXISTS idx_tool_jobs_project ON tool_jobs(project_id)', 'tool_jobs.idx_project');
// BLOCK-57：远程执行目标（作业级 ExecutionTarget，本地永远是默认——列为 NULL 即本地路径）
ddlStep(db, `CREATE TABLE IF NOT EXISTS execution_targets (
      id TEXT PRIMARY KEY,
      alias TEXT NOT NULL,
      label TEXT DEFAULT '',
      created_at BIGINT NOT NULL,
      last_probe_json TEXT,
      last_probe_at BIGINT,
      status TEXT DEFAULT 'unprobed'
    )`, 'execution_targets.create');
ddlStep(db, 'ALTER TABLE tool_jobs ADD COLUMN execution_target_id TEXT', 'tool_jobs.col.execution_target_id');
ddlStep(db, 'CREATE INDEX IF NOT EXISTS idx_tool_jobs_execution_target ON tool_jobs(execution_target_id)', 'tool_jobs.idx_execution_target');
  // 目标级运行时路径覆盖（{"r":"/abs/Rscript"}）——集群 module 系统 / 非 PATH 安装的运行时
ddlStep(db, 'ALTER TABLE execution_targets ADD COLUMN runtime_json TEXT', 'execution_targets.col.runtime_json');

// UX1G-1: bind persisted tool jobs to the conversation that authorized them.
// Legacy jobs are backfilled only when exactly one scientific task in the same
// project points at the job. Ambiguous, cross-project, and otherwise unknown
// history remains explicitly unscoped (NULL).
try { db.exec('ALTER TABLE tool_jobs ADD COLUMN conversation_id TEXT'); } catch { /* fail-soft: idempotent DDL: column already exists */ }
try {
  db.exec(`
    UPDATE tool_jobs
    SET conversation_id = (
      SELECT MIN(spec.conversation_id)
      FROM scientific_task_specs AS spec
      WHERE spec.tool_job_id = tool_jobs.id
        AND spec.project_id = tool_jobs.project_id
        AND json_extract(spec.confirmation_json, '$.userId') = tool_jobs.user_id
        AND json_extract(spec.confirmation_json, '$.selectedToolId') = tool_jobs.tool_id
    )
    WHERE conversation_id IS NULL
      AND (
        SELECT COUNT(*)
        FROM scientific_task_specs AS spec
        WHERE spec.tool_job_id = tool_jobs.id
          AND spec.project_id = tool_jobs.project_id
          AND json_extract(spec.confirmation_json, '$.userId') = tool_jobs.user_id
          AND json_extract(spec.confirmation_json, '$.selectedToolId') = tool_jobs.tool_id
      ) = 1
  `);
} catch { /* fail-soft: idempotent schema bootstrap */ }
try {
  db.exec('CREATE INDEX IF NOT EXISTS idx_tool_jobs_project_conversation ON tool_jobs(project_id, conversation_id, created_at DESC)');
} catch { /* fail-soft: idempotent DDL: index already exists or deferred */ }

// BLOCK-166 P2 — Gen UI widgetState 持久化（D4）：scope_key = sha256(workspacePath
// + conversationId)，file_path = fragment 绝对路径；整体替换式快照 ≤16KiB。
// dev 主进程不进程内开 better-sqlite3（Electron ABI≠系统 Node），桌面侧经本表
// 的 REST 面（routes/gen-ui.js）读写——P0 prepare 的 REST 先例同款。
try {
  db.exec(`CREATE TABLE IF NOT EXISTS gen_ui_widget_state (
    scope_key TEXT NOT NULL,
    file_path TEXT NOT NULL,
    state_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (scope_key, file_path)
  )`);
} catch { /* fail-soft: idempotent schema bootstrap */ }

// item88 工作台第一波：后端独立进程只跑本文件，wb_* 必须与 src/migrations/026_workbench.sql 同步。
// 四表独立，feature flag 关时零写入；wb_documents append-only（只 INSERT）。
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS wb_goals (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, description TEXT NOT NULL,
      budget_cny REAL, status TEXT NOT NULL DEFAULT 'draft', acceptance_json TEXT, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wb_goals_project ON wb_goals(project_id);
    CREATE TABLE IF NOT EXISTS wb_tasks (
      id TEXT PRIMARY KEY, goal_id TEXT, spec_json TEXT, status TEXT NOT NULL DEFAULT 'draft',
      worker_task_id TEXT, priority INTEGER NOT NULL DEFAULT 0, dependencies_json TEXT, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wb_tasks_goal ON wb_tasks(goal_id);
    CREATE INDEX IF NOT EXISTS idx_wb_tasks_status ON wb_tasks(status);
    CREATE TABLE IF NOT EXISTS wb_documents (
      id TEXT PRIMARY KEY, task_id TEXT, type TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
      content_json TEXT NOT NULL, prev_chain_hash TEXT, chain_hash TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wb_documents_task ON wb_documents(task_id);
    CREATE INDEX IF NOT EXISTS idx_wb_documents_chain ON wb_documents(task_id, version);
    CREATE TABLE IF NOT EXISTS wb_changes (
      id TEXT PRIMARY KEY, task_id TEXT, content_json TEXT NOT NULL,
      impact_json TEXT, decision TEXT, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wb_changes_task ON wb_changes(task_id);
  `);
} catch { /* fail-soft: idempotent schema bootstrap */ }

// ============================================================
// Projects
// ============================================================
}

Object.assign(module.exports, { initSchema, initSchemaWithBusyRetry, BUSY_RETRY_DELAYS_MS });
