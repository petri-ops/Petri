// Tools module — job submission + execution + results.
// Route registration is delegated to two submodules:
//   - tools-metadata:   SQLite reads/writes (status, history, job name/public)
//   - tools-platform:   desktop-local execution, files, reports and demos
const fs = require('fs');
const path = require('path');
const dbMod = require('../db');
const config = require('../config');
const notify = require('../notify-feishu');
const {
  PUBLIC_DEMO_JOB_IDS,
  safeJoinUnder,
  createToolsAssetHandlers,
} = require('../helpers/tools/tools-assets');
const {createToolsExecutor} = require('../helpers/tools-executor/tools-executor');
const {createToolsMetadataRoutes} = require('./tools-metadata');
const {createToolsPlatformRoutes} = require('./tools-platform');

// Promise facade over the desktop SQLite database.
// tool_jobs table must exist (006_tool_jobs.sql migration).
const db = dbMod.getAsyncDatabase();

// 桌面 job 目录位于本地用户数据目录。
const JOBS_DIR = path.join(
  config.localResultsDir || path.join(require('os').homedir(), 'Documents', 'Petri-Local', 'results'),
  'tool-jobs'
);
const SCRIPTS_DIR = path.join(__dirname, '..', 'tool-scripts');
/** Legacy static demo dirs — off by default (PETRI_TOOL_DEMO_DISABLED=1). Demo = tool_jobs.is_public. */
const TOOL_DEMO_RESULTS_DIR = config.toolDemoResultsDir || '';
const TOOL_DEMO_DATA_DIR = config.toolDemoDataDir || '';
const STATIC_DEMO_ENABLED =
  !config.toolDemoDisabled &&
  !!(
    TOOL_DEMO_RESULTS_DIR &&
    TOOL_DEMO_DATA_DIR &&
    fs.existsSync(TOOL_DEMO_RESULTS_DIR)
  );

try { fs.mkdirSync(JOBS_DIR, {recursive: true}); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
// BLOCK-83 P4：legacy 脚本目录不再由核心创建（领域脚本随领域包交付）

function userId(req) { return req.user && (req.user.id || req.user.userId) || null; }

function canAccessToolJob(req, job) {
  const uid = userId(req);
  return job && (job.user_id === uid || (req.user && req.user.role === 'admin'));
}

function isCancellableJob(job) {
  return job && (job.status === 'pending' || job.status === 'running');
}

/**
 * Detect smoke-test requests by validating the X-Petri-Smoke-Test header
 * against the SMOKE_TEST_TOKEN env var. Returns true only when the header
 * is present and matches. Used to isolate automated test traffic from
 * real-user analytics.
 */
function isSmokeTestRequest(req) {
  const expected = process.env.SMOKE_TEST_TOKEN;
  if (!expected) return false; // Disabled when token not set
  const got = req.headers['x-petri-smoke-test'];
  return typeof got === 'string' && got === expected;
}

const {
  handlePublicDemo,
  handlePublicFile,
  handleDemoData,
  handleLegacyDemoFile,
  handleLegacyDemoList,
} = createToolsAssetHandlers({
  db,
  jobsDir: JOBS_DIR,
  toolDemoResultsDir: TOOL_DEMO_RESULTS_DIR,
  toolDemoDataDir: TOOL_DEMO_DATA_DIR,
  staticDemoEnabled: STATIC_DEMO_ENABLED,
});

const {
  handleToolRun,
  handlePrivateFileRead,
  handlePrivateFileWrite,
  handleGenerateFinalReport,
  killLocalToolJob,
  cleanupLocalToolJobDir,
} = createToolsExecutor({
  db,
  dbMod,
  config,
  notify,
  jobsDir: JOBS_DIR,
  scriptsDir: SCRIPTS_DIR,
  publicDemoJobIds: PUBLIC_DEMO_JOB_IDS,
  safeJoinUnder,
  getUserId: userId,
  isSmokeTestRequest,
});

const registerToolsMetadata = createToolsMetadataRoutes({db, getUserId: userId, jobsDir: JOBS_DIR});

// BLOCK-77 P2 — 驻留任务回访循环（60s 可配；交接班/异常/完成的应用内通知）
require('../helpers/remote-execution/resident-revisit').startResidentRevisitLoop({
  dbModule: require('../db'),
  notify,
  intervalMs: Number(process.env.PETRI_RESIDENT_INTERVAL_MS) || undefined,
});
// BLOCK-57：远程执行目标管理（列表/注册/探测/移除）
const { registerRemoteTargets } = require('./remote-targets').createRemoteTargetRoutes({ db, getUserId: userId });
const registerToolsPlatform = createToolsPlatformRoutes({
  db,
  getUserId: userId,
  canAccessToolJob,
  isCancellableJob,
  handleToolRun,
  handlePrivateFileRead,
  handlePrivateFileWrite,
  handleGenerateFinalReport,
  killLocalToolJob,
  cleanupLocalToolJobDir,
  handlePublicDemo,
  handlePublicFile,
  handleDemoData,
  handleLegacyDemoFile,
  handleLegacyDemoList,
});

// BLOCK-83 D4：工具目录投影（目录提供者 SPI —— 投影自已装插件，非核心硬编码清单）
const { createToolsCatalogRoutes } = require('./tools-catalog');
const registerToolsCatalog = createToolsCatalogRoutes();

module.exports = function registerTools(app) {
  registerToolsMetadata(app);
  registerToolsPlatform(app);
  registerRemoteTargets(app);
  registerToolsCatalog(app);
};
