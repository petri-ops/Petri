#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s9.mjs — KERNEL-SDK-S9 Golden（G-17 剩余深层宿主模块迁移）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AD = 'core/packages/kernel-adapters';
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s9', 'KERNEL-SDK-S9.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s9-'));

try {
  // 1. observability + active-job
  const jobEventsAdapter = require(path.join(ROOT, `${AD}/observability/job-events.js`));
  const published = [];
  const jobEvents = jobEventsAdapter.createJobEvents({ eventBus: { publishInvalidation: (d, p) => published.push({ d, p }) } });
  jobEvents.publishJobTerminalState('tj_1', 'completed');
  const Database = require('better-sqlite3');
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE funnel_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, event TEXT NOT NULL, user_id TEXT)');
  sqlite.prepare('INSERT INTO funnel_events (at, event, user_id) VALUES (?,?,?)').run('2026-01-01T00:00:00.000Z', 'app_started', 'u1');
  sqlite.prepare('INSERT INTO funnel_events (at, event, user_id) VALUES (?,?,?)').run('2026-01-01T00:00:01.000Z', 'first_job_succeeded', 'u1');
  const funnel = require(path.join(ROOT, `${AD}/observability/funnel-log.js`)).createFunnelLog({
    isFunnelEvent: (name) => name === 'report_generated',
    getDb: () => sqlite,
  });
  await funnel.recordFunnelEvent('report_generated', { userId: 'u1' });
  const ttfs = await funnel.computeTTFS({ userId: 'u1' });
  sqlite.close();
  const activeJobAdapter = require(path.join(ROOT, `${AD}/tools/active-job.js`));
  const terminalPublishes = [];
  const jobEventsAdapterInstance = activeJobAdapter.createActiveJob({
    processLifecycle: {
      isChildProcessAlive: () => true,
      scheduleHardTimeout: () => ({ unref() {} }),
      terminateChildProcess: async () => ({ terminated: true, signal: 'SIGTERM' }),
    },
    publishJobTerminalState: (jobId, state) => terminalPublishes.push(`${jobId}:${state}`),
  });
  const map = new Map();
  const owner = jobEventsAdapterInstance.claimActiveToolJob(map, { jobId: 'j1', toolId: 't1' });
  const released = jobEventsAdapterInstance.releaseActiveToolJob(map, 'j1', owner);
  const fakeDb = { prepare: () => ({ run: () => ({ changes: 1 }) }) };
  await jobEventsAdapterInstance.transitionToolJobToCompleted({ db: fakeDb, jobId: 'j1', result: { ok: true } });
  await jobEventsAdapterInstance.transitionToolJobToFailed({ db: fakeDb, jobId: 'j1', error: 'x' });
  gate('observability_active_job_adapters',
    typeof jobEventsAdapter.createJobEvents === 'function'
    && published.length === 1 && published[0].d === 'jobs' && published[0].p.state === 'completed'
    && ttfs.ttfsMs === 1000
    && typeof activeJobAdapter.createActiveJob === 'function'
    && released === true
    && terminalPublishes.join(',') === 'j1:completed,j1:failed'
    && !read(`${AD}/observability/job-events.js`).includes("require('../event-bus'")
    && !read(`${AD}/observability/funnel-log.js`).includes("require('../../db')")
    && read('core/petri-server/helpers/observability/funnel-log.js').includes('createFunnelLog'),
  `published=${published.length} ttfs=${ttfs.ttfsMs} terminal=${terminalPublishes.join(',')}`);

  // 2. memory-vectors / agent-resilience / conversation-compaction
  const memSqlite = new Database(':memory:');
  const memoryVectors = require(path.join(ROOT, `${AD}/memory/memory-vectors.js`)).createMemoryVectors({
    dbMod: { getDatabase: () => memSqlite },
    uuidv4: () => 'u1',
    memoryPolicy: {
      DEFAULTS: { memoryTopK: 3, memoryThreshold: 0.55, memoryMaxChars: 1500, embeddingModel: 'text-embedding-v3' },
      memorySettings: () => ({ topK: 3, threshold: 0.55, maxChars: 1500, embeddingModel: 'text-embedding-v3' }),
    },
    memoryOutbound: { logMemoryOutbound() {} },
    getModelGateway: () => ({ modelGateway: { embed: async () => [] } }),
  });
  memoryVectors.saveMemoryVector({
    userId: 'u1', kind: 'chat_turn', content: 'hello memory', vec: new Float32Array([1, 0, 0]), ts: '2026-01-01T00:00:00.000Z',
  });
  const hits = memoryVectors.retrieveMemories('u1', new Float32Array([1, 0, 0]), 1, 0.5);
  memSqlite.close();
  const resilience = require(path.join(ROOT, `${AD}/agent/agent-resilience.js`)).createAgentResilience({
    resolveFlag: (key, env) => (key === 'agent_resilience' ? env.enabled !== false : false),
    tokenEstimator: { countMessages: (m) => m.length * 100, countTokens: (t) => String(t).length },
    aiUsage: { recordAiUsage() {} },
    env: { PETRI_LOCAL_DATA_DIR: '/tmp/petri-data', enabled: true },
  });
  const compaction = require(path.join(ROOT, `${AD}/agent/conversation-compaction.js`)).createConversationCompaction({
    memoryPolicy: {
      DEFAULTS: { compactionTriggerTokens: 100, compactionMinMessages: 2, compactionKeepRecent: 2, compactionSummaryBudgetChars: 1000 },
      compactionSettings: () => ({ triggerTokens: 100, minMessages: 2, keepRecent: 2, summaryBudgetChars: 1000 }),
    },
    resolveFlag: (key, env) => (key === 'session_compaction' ? env.session_compaction !== false : env.agent_resilience !== false),
    tokenEstimator: { countMessages: (rows) => rows.length * 100, countTokens: (t) => String(t).length },
    agentResilience: {
      continuationLines: () => 'CONT', SUMMARY_NINE_SECTION_PROMPT: 'NINE',
      isResilienceEnabled: (env) => env.agent_resilience !== false,
      planThreshold: () => ({ threshold: 50 }), transcriptPathFor: () => '/tmp/t.jsonl',
    },
    getCallModelTask: () => async () => ({ text: 'summary', model: 'm' }),
    memoryOutbound: { logMemoryOutbound() {} },
    getChatModelPreset: () => null,
    getAgentTaskStore: () => ({ getLatestPrimaryTaskForConversation: () => null, appendAgentTaskEventAuto() {} }),
    hostEnv: { session_compaction: true, agent_resilience: true },
  });
  const plan = compaction.planCompaction(Array.from({ length: 6 }, (_, i) => ({
    rowid: i + 1, role: i % 2 ? 'assistant' : 'user', content: `c${i}`,
  })));
  const view = compaction.applyCompactionView(
    [{ rowid: 1, role: 'user', content: 'old' }, { rowid: 3, role: 'user', content: 'new' }],
    { summary: 'SUM', covers_rowid: 2 },
    { resilienceEnabled: true },
  );
  gate('memory_resilience_compaction_adapters',
    hits.length === 1 && hits[0].sim > 0.99 && memoryVectors.makeTurnText({ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }).includes('AI: b')
    && resilience.planThreshold(200000, 8192).threshold === 178808
    && resilience.transcriptPathFor('conv_abc', null) === '/tmp/petri-data/conv_abc.jsonl'
    && plan.should === true && plan.coveredRows.length === 4
    && view[0].content.includes('CONT') && compaction.resolveCompactionMode({}, () => true).mode === 'resilience'
    && !read(`${AD}/agent/agent-resilience.js`).includes("require('./feature-flags')")
    && !read(`${AD}/agent/conversation-compaction.js`).includes("require('./feature-flags')"),
  `hits=${hits.length} coverage=${plan.coveredRows.length} mode=${compaction.resolveCompactionMode({}, () => true).mode}`);

  // 3. tools-executor child adapters
  const supportFactory = require(path.join(ROOT, `${AD}/tools/job-support.js`));
  const finalizerFactory = require(path.join(ROOT, `${AD}/tools/job-run-finalizer.js`));
  const privateFactory = require(path.join(ROOT, `${AD}/tools/private-file-handlers.js`));
  const sshFactory = require(path.join(ROOT, `${AD}/tools/ssh-direct-cluster.js`));
  const support = supportFactory.createJobSupportFactory({
    logger: { info() {}, warn() {} },
    processLifecycle: { markUnownedStaleJobs: async () => ({ changes: 0 }), recoverStaleActiveJobs: async () => [] },
    activeJob: { transitionToolJobToFailed: async () => ({ changes: 1 }) },
    preflight: { R_ERROR_TRANSLATIONS: [], ZOMBIE_TIMEOUT_MS: 1 },
    loadProjectNoticeStore: () => ({ getProjectNoticeStore: () => ({ insertNotice() {} }) }),
    loadPluginLoader: () => ({ getPlugin: () => null, getScriptForTool: () => null }),
    loadToolRegistry: () => ({ getToolConfig: () => null }),
  }).createJobSupport({ db: { prepare: () => ({ get: async () => null }) }, notify: { custom() {}, toolJobFailed() {} } });
  const finalizer = finalizerFactory.createJobRunFinalizerFactory({
    logger: { info() {}, warn() {} }, logError() {}, createResultArchive: async () => {},
    decodeRDeparseManifest: (x) => x, reconcileArtifactTruth: (x) => x,
    createCanonicalExecutionContext: () => ({ canonicalizePath: (p) => p, context: {} }),
    attachProvenanceToResult: (r) => r, writeArtifactManifest() {}, createRuntimeResourceSnapshot: () => ({}),
    directoryBytes: async () => ({ bytes: 0 }), diskSnapshot: () => ({}),
    toolRetryPolicy: { classifyToolJobFailure: () => ({ transient: false }), getRetryMax: () => 0, isRetryEnabled: () => false },
    activeJob: { clearActiveToolJobLifecycleTimers() {}, releaseActiveToolJob() {}, settleConfirmedToolCancellation: async () => {}, transitionToolJobToCompleted: async () => ({ changes: 1 }) },
    resolveProducedResultDirectory: () => ({ resultDir: tmp, manifestPath: path.join(tmp, 'manifest.json') }),
    getPluginLoader: () => ({ getToolDefinition: () => ({}) }),
  });
  const jobsDir = path.join(tmp, 'jobs');
  fs.mkdirSync(path.join(jobsDir, 'j1', 'output'), { recursive: true });
  const privateHandlers = privateFactory.createPrivateFileHandlersFactory({
    logger: { warn() {} }, artifactContentTypeHint: () => 'text/html', createVerifiedSnapshotReadStream() {},
    pipeVerifiedSnapshotToResponse() {}, readVerifiedFileSnapshot: async () => '<html/>', injectReportTheme: (h) => h,
    isHtmlFile: () => true, normalizeReportTheme: () => null, materializeFinalReport: () => ({ fileName: 'report.html' }),
    createJobOutputReader: () => null, resolveProjectRunLayout: () => ({ outputDir: path.join(jobsDir, 'j1', 'output'), exportsDir: null }),
    resultFiles: { openVerifiedAuthorizedToolResultFile: async () => ({ ok: true }), resolveAuthorizedToolResultFile: () => ({ ok: true }) },
    loadWorkspaceGateway: () => ({}), env: {},
  }).createPrivateFileHandlers({
    db: { prepare: () => ({ get: async () => null }) },
    dbMod: { getAsyncDatabase: () => ({ prepare: () => ({ get: async () => null }) }) },
    jobsDir, scriptsDir: tmp, safeJoinUnder: (...parts) => path.join(...parts),
  });
  let reportPayload = null;
  await privateHandlers.handleGenerateFinalReport(
    { params: { jobId: 'j1' }, body: {}, toolJob: { id: 'j1', project_id: null, result_json: null } },
    { status() { return this; }, json(body) { reportPayload = body; return this; } },
  );
  const sshCluster = sshFactory.createSshDirectClusterFactory({
    logger: { info() {}, warn() {} },
    createTargetRegistry: () => ({
      getById: async () => ({ id: 't1', alias: 'node-a', runtime_json: JSON.stringify({ r: '/opt/custom/R' }) }),
      probe: async () => ({ ok: true, info: { os: 'linux' } }),
    }),
    createRemoteJobRunner: () => ({ resolveRuntime: () => ({ ready: true, runtimeBin: '/usr/bin/R', version: '4.2' }) }),
    createSshDirectRunner: () => ({}), captureREnv: async () => null,
    activeJob: { claimActiveToolJob() {}, releaseActiveToolJob() {}, settleConfirmedToolCancellation: async () => {}, transitionToolJobToCompleted: async () => ({ changes: 1 }) },
    preflight: { HEARTBEAT_INTERVAL_MS: 1 }, getWorkspaceGateway: () => ({}),
  }).createSshDirectCluster({ db: {}, dbMod: {}, markJobFailed: async () => {}, activeDirectJobs: new Map() });
  const dispatch = await sshCluster.resolveRemoteTargetForJob({ cfg: { lang: 'r' }, targetId: 't1' });
  gate('tools_executor_child_adapters',
    typeof support.getToolConfig === 'function' && typeof finalizer.createJobRunFinalizer === 'function'
    && reportPayload && reportPayload.ok === true && reportPayload.fileName === 'report.html'
    && dispatch.runtime.overridden === true && dispatch.runtime.runtimeBin === '/opt/custom/R'
    && typeof require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/job-support.js')).createJobSupport === 'function'
    && typeof require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/job-run-finalizer.js')).createJobRunFinalizer === 'function'
    && typeof require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/private-file-handlers.js')).createPrivateFileHandlers === 'function'
    && typeof require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/ssh-direct-cluster.js')).createSshDirectCluster === 'function',
  `report=${reportPayload && reportPayload.fileName} override=${dispatch.runtime.runtimeBin}`);

  // 4. tools-executor core
  const oldCore = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor.js'));
  const coreAdapter = require(path.join(ROOT, `${AD}/tools/tools-executor.js`));
  const noop = () => {};
  const fakeResultFiles = Object.fromEntries([
    'hydrateExecutionJob', 'openVerifiedAuthorizedToolResultFile', 'resolveAuthorizedToolResultFile',
    'resolveProducedResultDirectory', 'resolveStoredArtifactTruthBinding', 'resolveUploadedFiles',
    'resolveUploadedFilePath', 'validateUploadedFiles', 'writeUploadedFiles',
  ].map((key) => [key, noop]));
  const fakeActiveJob = Object.fromEntries([
    'armActiveToolJobLifecycle', 'persistVerifiedToolJobHeartbeat', 'canLaunchOwnedToolJob', 'claimActiveToolJob',
    'clearActiveToolJobLifecycleTimers', 'handleActiveToolJobSetupFailure', 'releaseActiveToolJob',
    'requestActiveToolJobCancellation', 'settleConfirmedToolCancellation', 'terminateOwnedToolJobProcess',
    'transitionToolJobToCompleted', 'transitionToolJobToFailed',
  ].map((key) => [key, noop]));
  const minimalModule = coreAdapter.createToolsExecutorModule({
    resultFiles: fakeResultFiles,
    preflight: { evaluateRuntimePreflight: () => ({ ready: true }), HEARTBEAT_INTERVAL_MS: 1, TOOL_LIFECYCLE: {} },
    activeJob: fakeActiveJob,
  });
  const binderText = read('core/petri-server/helpers/tools-executor.js');
  const adapterText = read(`${AD}/tools/tools-executor.js`);
  gate('tools_executor_core_adapter',
    typeof oldCore.createToolsExecutor === 'function' && Object.keys(oldCore._test).length === 26
    && typeof coreAdapter.createToolsExecutorModule === 'function'
    && typeof minimalModule.createToolsExecutor === 'function' && Object.keys(minimalModule._test).length === 26
    && binderText.includes('createToolsExecutorModule')
    && adapterText.includes('createJobRunFinalizer(') && adapterText.includes('validateDomainUploads')
    && !adapterText.includes("require('../../shared-backend"),
  `oldTestKeys=${Object.keys(oldCore._test).length} minimalTestKeys=${Object.keys(minimalModule._test).length}`);

  // 5. boundaries
  const kernelBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const kernelSummary = JSON.parse(kernelBoundary.stdout || '{}');
  const adapterBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const adapterSummary = JSON.parse(adapterBoundary.stdout || '{}');
  const migrated = [
    'observability/job-events.js', 'observability/funnel-log.js', 'tools/active-job.js',
    'tools/job-support.js', 'tools/job-run-finalizer.js', 'tools/private-file-handlers.js',
    'tools/ssh-direct-cluster.js', 'tools/tools-executor.js', 'memory/memory-vectors.js',
    'agent/agent-resilience.js', 'agent/conversation-compaction.js',
  ];
  gate('boundary_gates',
    kernelBoundary.status === 0 && kernelSummary.ok === true && kernelSummary.violations.length === 0
    && adapterBoundary.status === 0 && adapterSummary.ok === true && adapterSummary.violations.length === 0
    && kernelSummary.filesScanned >= 74 && adapterSummary.filesScanned >= 38
    && migrated.every((rel) => fs.existsSync(path.join(ROOT, `${AD}/${rel}`))),
  `kernel=${kernelSummary.filesScanned} files/0 violations; adapters=${adapterSummary.filesScanned} files/0 violations; migrated=${migrated.length}`);

  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-s9-evidence',
    generatedAt: new Date().toISOString(),
    migrated: {
      toolsExecutor: `${AD}/tools/tools-executor.js`,
      activeJob: `${AD}/tools/active-job.js`,
      jobSupport: `${AD}/tools/job-support.js`,
      jobRunFinalizer: `${AD}/tools/job-run-finalizer.js`,
      privateFileHandlers: `${AD}/tools/private-file-handlers.js`,
      sshDirectCluster: `${AD}/tools/ssh-direct-cluster.js`,
      agentResilience: `${AD}/agent/agent-resilience.js`,
      conversationCompaction: `${AD}/agent/conversation-compaction.js`,
      memoryVectors: `${AD}/memory/memory-vectors.js`,
      funnelLog: `${AD}/observability/funnel-log.js`,
      jobEvents: `${AD}/observability/job-events.js`,
    },
    boundary: { kernel: kernelSummary, adapters: adapterSummary },
    gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
    remainingHostModules: [],
    honestGaps: [
      'G-17 点名的 11 个深层宿主模块已全部迁入 kernel-adapters 工厂 + 宿主薄 binder；process-lifecycle/宿主路由/配置装配等属于宿主薄依赖，非 G-17 点名深层模块。',
      'G-03 Java Runtime、G-04 独立仓/npm 发布、G-07 完整安装包重打、G-09 协议正式冻结、G-10 线上 Provider 保持外部/待 owner。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
