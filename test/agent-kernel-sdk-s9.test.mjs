/**
 * KERNEL-SDK-S9 HK-01 — G-17 剩余深层宿主模块迁移（observability/memory/agent/tools-executor 核心与子模块）工厂化与薄 binder。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const AD = 'core/packages/kernel-adapters';

test('S9 observability + active-job adapter：job-events/funnel-log 注入 eventBus/isFunnelEvent/db；active-job 注入 lifecycle + publish', async () => {
  const jobEventsAdapter = require(path.join(ROOT, `${AD}/observability/job-events.js`));
  assert.equal(typeof jobEventsAdapter.createJobEvents, 'function');
  const published = [];
  const jobEvents = jobEventsAdapter.createJobEvents({
    eventBus: { publishInvalidation(domain, payload) { published.push({ domain, payload }); } },
  });
  jobEvents.publishJobTerminalState('tj_1', 'completed', { extra: 'x' });
  assert.deepEqual(published[0], { domain: 'jobs', payload: { toolJobId: 'tj_1', state: 'completed', extra: 'x' } });
  assert.doesNotThrow(() => jobEventsAdapter.createJobEvents({ eventBus: { publishInvalidation() { throw new Error('sse down'); } } })
    .publishJobTerminalState('tj_2', 'failed'));
  assert.ok(!read(`${AD}/observability/job-events.js`).includes("require('../event-bus'"));
  assert.ok(read('core/petri-server/helpers/observability/job-events.js').includes('createJobEvents'));

  const Database = require('better-sqlite3');
  const sqlite = new Database(':memory:');
  try {
    sqlite.exec('CREATE TABLE funnel_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, event TEXT NOT NULL, user_id TEXT)');
    sqlite.prepare('INSERT INTO funnel_events (at, event, user_id) VALUES (?,?,?)')
      .run('2026-01-01T00:00:00.000Z', 'app_started', 'u1');
    sqlite.prepare('INSERT INTO funnel_events (at, event, user_id) VALUES (?,?,?)')
      .run('2026-01-01T00:00:01.000Z', 'first_job_succeeded', 'u1');
    const funnelAdapter = require(path.join(ROOT, `${AD}/observability/funnel-log.js`));
    assert.equal(typeof funnelAdapter.createFunnelLog, 'function');
    const funnel = funnelAdapter.createFunnelLog({
      isFunnelEvent: (name) => name === 'app_started' || name === 'first_job_succeeded' || name === 'report_generated',
      getDb: () => sqlite,
    });
    await funnel.recordFunnelEvent('not-whitelisted', { userId: 'u1' });
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM funnel_events').get().n, 2);
    await funnel.recordFunnelEvent('report_generated', { userId: 'u2' });
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM funnel_events').get().n, 3);
    const ttfs = await funnel.computeTTFS({ userId: 'u1' });
    assert.equal(ttfs.ttfsMs, 1000);
    const recent = await funnel.recentFunnelEvents({ limit: 10 });
    assert.equal(recent.length, 3);
    assert.ok(!read(`${AD}/observability/funnel-log.js`).includes("require('../../db')"));
    assert.ok(read('core/petri-server/helpers/observability/funnel-log.js').includes('createFunnelLog'));
  } finally {
    sqlite.close();
  }

  const activeJobAdapter = require(path.join(ROOT, `${AD}/tools/active-job.js`));
  assert.equal(typeof activeJobAdapter.createActiveJob, 'function');
  const terminalPublishes = [];
  const activeJob = activeJobAdapter.createActiveJob({
    processLifecycle: {
      isChildProcessAlive: () => true,
      scheduleHardTimeout: () => ({ unref() {} }),
      terminateChildProcess: async () => ({ terminated: true, signal: 'SIGTERM' }),
    },
    publishJobTerminalState: (jobId, state) => terminalPublishes.push({ jobId, state }),
  });
  const map = new Map();
  const owner = activeJob.claimActiveToolJob(map, { jobId: 'j1', toolId: 't1' });
  assert.ok(owner && map.get('j1') === owner);
  assert.equal(activeJob.claimActiveToolJob(map, { jobId: 'j1', toolId: 't1' }), null);
  assert.equal(activeJob.releaseActiveToolJob(map, 'j1', owner), true);
  const fakeDb = { prepare: () => ({ run: () => ({ changes: 1 }) }) };
  await activeJob.transitionToolJobToCompleted({ db: fakeDb, jobId: 'j1', result: { ok: true } });
  await activeJob.transitionToolJobToFailed({ db: fakeDb, jobId: 'j1', error: 'boom' });
  await activeJob.settleConfirmedToolCancellation({ db: fakeDb, jobId: 'j1', result: { cancelled: true } });
  assert.deepEqual(terminalPublishes, [
    { jobId: 'j1', state: 'completed' },
    { jobId: 'j1', state: 'failed' },
    { jobId: 'j1', state: 'cancelled' },
  ]);
  const cancelOwner = activeJob.claimActiveToolJob(map, { jobId: 'j2', toolId: 't2' });
  cancelOwner.process = {};
  const cancelRes = activeJob.requestActiveToolJobCancellation(map, 'j2');
  const termination = await cancelRes.termination;
  assert.equal(termination.terminated, true);
  assert.equal(cancelRes.killed, true);
  assert.ok(read('core/petri-server/helpers/tools-executor/active-job.js').includes('createActiveJob'));
});

test('S9 memory-vectors / agent-resilience / conversation-compaction adapter：工厂注入依赖，行为与旧 binder 一致', () => {
  const Database = require('better-sqlite3');
  const sqlite = new Database(':memory:');
  try {
    const memoryVectorsAdapter = require(path.join(ROOT, `${AD}/memory/memory-vectors.js`));
    assert.equal(typeof memoryVectorsAdapter.createMemoryVectors, 'function');
    const policy = {
      DEFAULTS: { memoryTopK: 3, memoryThreshold: 0.55, memoryMaxChars: 1500, embeddingModel: 'text-embedding-v3' },
      memorySettings: () => ({ topK: 3, threshold: 0.55, maxChars: 1500, embeddingModel: 'text-embedding-v3' }),
    };
    let idSeq = 0;
    const memoryVectors = memoryVectorsAdapter.createMemoryVectors({
      dbMod: { getDatabase: () => sqlite },
      uuidv4: () => `u${++idSeq}`,
      memoryPolicy: policy,
      memoryOutbound: { logMemoryOutbound() {} },
      getModelGateway: () => ({ modelGateway: { embed: async () => [] } }),
    });
    memoryVectors.saveMemoryVector({
      userId: 'u1',
      kind: 'chat_turn',
      content: 'hello memory',
      vec: new Float32Array([1, 0, 0]),
      ts: '2026-01-01T00:00:00.000Z',
    });
    const hits = memoryVectors.retrieveMemories('u1', new Float32Array([1, 0, 0]), 1, 0.5);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].content, 'hello memory');
    assert.ok(hits[0].sim > 0.99);
    assert.ok(memoryVectors.buildRetrievalBlock(hits).includes('hello memory'));
    assert.equal(memoryVectors.cosineSim(new Float32Array([1, 0]), new Float32Array([1, 0])), 1);
    assert.equal(memoryVectors.makeTurnText({ role: 'user', content: 'hi' }, { role: 'assistant', content: 'yo' }), '用户: hi\n\nAI: yo');
    assert.ok(!read(`${AD}/memory/memory-vectors.js`).includes("require('../../db')"));
    assert.ok(read('core/petri-server/helpers/memory/memory-vectors.js').includes('createMemoryVectors'));
  } finally {
    sqlite.close();
  }

  const resilienceAdapter = require(path.join(ROOT, `${AD}/agent/agent-resilience.js`));
  assert.equal(typeof resilienceAdapter.createAgentResilience, 'function');
  const usageRecords = [];
  const resilience = resilienceAdapter.createAgentResilience({
    resolveFlag: (key, env) => (key === 'agent_resilience' ? env.enabled !== false : false),
    tokenEstimator: { countMessages: (msgs) => msgs.length * 100, countTokens: (text) => String(text).length },
    aiUsage: { recordAiUsage: (record) => usageRecords.push(record) },
    env: { PETRI_LOCAL_DATA_DIR: '/tmp/petri-data', enabled: true },
  });
  assert.equal(resilience.isResilienceEnabled({ enabled: false }), false);
  assert.equal(resilience.isResilienceEnabled({}), true);
  assert.deepEqual(resilience.planThreshold(200000, 8192), { effectiveWindow: 191808, buffer: 13000, threshold: 178808 });
  assert.equal(resilience.transcriptPathFor('conv_abc', null), '/tmp/petri-data/conv_abc.jsonl');
  const messages = [
    { role: 'system', content: 's' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'a', function: { name: 'x', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'a', name: 'x', content: 'x'.repeat(50) },
    { role: 'tool', tool_call_id: 'a', name: 'x', content: 'y'.repeat(50) },
    { role: 'user', content: 'next' },
  ];
  assert.equal(resilience.microcompactMessages(messages, { contextWindow: 100 }).triggered, true);
  resilience.recordRetryUsage({ userId: 'u1', conversationId: 'c1', model: 'm', attempt: 1, contextExceeded: true });
  assert.equal(usageRecords.length, 1);
  assert.equal(usageRecords[0].errorCode, 'context_exceeded');
  assert.equal(resilience.enqueueUserInput('t1', 'steer').queued, true);
  assert.equal(resilience.pendingInputCount('t1'), 1);
  assert.equal(resilience.drainUserInput('t1').length, 1);
  assert.ok(!read(`${AD}/agent/agent-resilience.js`).includes("require('./feature-flags')"));
  assert.ok(read('core/petri-server/helpers/agent-resilience.js').includes('createAgentResilience'));

  const compactionAdapter = require(path.join(ROOT, `${AD}/agent/conversation-compaction.js`));
  assert.equal(typeof compactionAdapter.createConversationCompaction, 'function');
  const compaction = compactionAdapter.createConversationCompaction({
    memoryPolicy: {
      DEFAULTS: { compactionTriggerTokens: 100, compactionMinMessages: 2, compactionKeepRecent: 2, compactionSummaryBudgetChars: 1000 },
      compactionSettings: () => ({ triggerTokens: 100, minMessages: 2, keepRecent: 2, summaryBudgetChars: 1000 }),
    },
    resolveFlag: (key, env) => (key === 'session_compaction' ? env.session_compaction !== false : env.agent_resilience !== false),
    tokenEstimator: { countMessages: (rows) => rows.length * 100, countTokens: (text) => String(text).length },
    agentResilience: {
      continuationLines: () => 'CONT_DISCIPLINE',
      SUMMARY_NINE_SECTION_PROMPT: 'NINE',
      isResilienceEnabled: (env) => env.agent_resilience !== false,
      planThreshold: () => ({ threshold: 50 }),
      transcriptPathFor: () => '/tmp/t.jsonl',
    },
    getCallModelTask: () => async () => ({ text: 'summary', model: 'm' }),
    memoryOutbound: { logMemoryOutbound() {} },
    getChatModelPreset: () => null,
    getAgentTaskStore: () => ({ getLatestPrimaryTaskForConversation: () => null, appendAgentTaskEventAuto() {} }),
    hostEnv: { session_compaction: true, agent_resilience: true },
  });
  const rows = Array.from({ length: 6 }, (_, i) => ({ rowid: i + 1, role: i % 2 ? 'assistant' : 'user', content: `c${i}` }));
  const plan = compaction.planCompaction(rows);
  assert.equal(plan.should, true);
  assert.equal(plan.coveredRows.length, 4);
  assert.equal(plan.keepRows.length, 2);
  const legacyView = compaction.applyCompactionView(
    [{ rowid: 1, role: 'user', content: 'old' }, { rowid: 2, role: 'assistant', content: 'old2' }, { rowid: 3, role: 'user', content: 'new' }],
    { summary: 'SUM', covers_rowid: 2 },
  );
  assert.equal(legacyView[0].content, '[会话早期对话摘要（原文详见会话记录）]\nSUM\n[以上为摘要，此后为原文消息]');
  const resilientView = compaction.applyCompactionView(
    [{ rowid: 1, role: 'user', content: 'old' }, { rowid: 3, role: 'user', content: 'new' }],
    { summary: 'SUM', covers_rowid: 2 },
    { resilienceEnabled: true, transcriptPath: '/tmp/t.jsonl' },
  );
  assert.ok(resilientView[0].content.includes('CONT_DISCIPLINE'));
  assert.equal(compaction.resolveCompactionMode({}, () => true).mode, 'resilience');
  assert.equal(compaction.resolveCompactionMode({}, () => false).mode, 'disabled');
  assert.ok(!read(`${AD}/agent/conversation-compaction.js`).includes("require('./feature-flags')"));
  assert.ok(read('core/petri-server/helpers/conversation-compaction.js').includes('createConversationCompaction'));
});

test('S9 tools-executor 子模块 adapter：job-support/job-run-finalizer/private-file-handlers/ssh-direct-cluster 工厂 + 宿主 binder', async () => {
  const supportAdapter = require(path.join(ROOT, `${AD}/tools/job-support.js`));
  assert.equal(typeof supportAdapter.createJobSupportFactory, 'function');
  const support = supportAdapter.createJobSupportFactory({
    logger: { info() {}, warn() {} },
    processLifecycle: { markUnownedStaleJobs: async () => ({ changes: 0 }), recoverStaleActiveJobs: async () => [] },
    activeJob: { transitionToolJobToFailed: async () => ({ changes: 1 }) },
    preflight: { R_ERROR_TRANSLATIONS: [], ZOMBIE_TIMEOUT_MS: 1 },
    loadProjectNoticeStore: () => ({ getProjectNoticeStore: () => ({ insertNotice() {} }) }),
    loadPluginLoader: () => ({ getPlugin: () => null, getScriptForTool: () => null }),
    loadToolRegistry: () => ({ getToolConfig: () => null }),
  }).createJobSupport({
    db: { prepare: () => ({ get: async () => null, run: async () => ({ changes: 1 }) }) },
    notify: { custom() {}, toolJobFailed() {} },
  });
  assert.equal(support.getToolConfig('missing'), null);
  await support.markJobFailed('j1', 'small failure', 'execute');

  const finalizerAdapter = require(path.join(ROOT, `${AD}/tools/job-run-finalizer.js`));
  assert.equal(typeof finalizerAdapter.createJobRunFinalizerFactory, 'function');
  const finalizerFactory = finalizerAdapter.createJobRunFinalizerFactory({
    logger: { info() {}, warn() {} },
    logError() {},
    createResultArchive: async () => {},
    decodeRDeparseManifest: (x) => x,
    reconcileArtifactTruth: (x) => x,
    createCanonicalExecutionContext: () => ({ canonicalizePath: (p) => p, context: {} }),
    attachProvenanceToResult: (r) => r,
    writeArtifactManifest() {},
    createRuntimeResourceSnapshot: () => ({}),
    directoryBytes: async () => ({ bytes: 0 }),
    diskSnapshot: () => ({}),
    toolRetryPolicy: { classifyToolJobFailure: () => ({ transient: false }), getRetryMax: () => 0, isRetryEnabled: () => false },
    activeJob: {
      clearActiveToolJobLifecycleTimers() {}, releaseActiveToolJob() {}, settleConfirmedToolCancellation: async () => {},
      transitionToolJobToCompleted: async () => ({ changes: 1 }),
    },
    resolveProducedResultDirectory: () => ({ resultDir: '/tmp', manifestPath: '/tmp/manifest.json' }),
    getPluginLoader: () => ({ getToolDefinition: () => ({}) }),
  });
  assert.equal(typeof finalizerFactory.createJobRunFinalizer, 'function');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s9-private-'));
  try {
    const jobsDir = path.join(tmp, 'jobs');
    const scriptsDir = path.join(tmp, 'scripts');
    fs.mkdirSync(path.join(jobsDir, 'j1', 'output'), { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });
    const privateAdapter = require(path.join(ROOT, `${AD}/tools/private-file-handlers.js`));
    assert.equal(typeof privateAdapter.createPrivateFileHandlersFactory, 'function');
    const privateHandlers = privateAdapter.createPrivateFileHandlersFactory({
      logger: { warn() {} },
      artifactContentTypeHint: () => 'text/html',
      createVerifiedSnapshotReadStream() {},
      pipeVerifiedSnapshotToResponse() {},
      readVerifiedFileSnapshot: async () => '<html/>',
      injectReportTheme: (html) => html,
      isHtmlFile: () => true,
      normalizeReportTheme: () => null,
      materializeFinalReport: () => ({ fileName: 'report.html' }),
      createJobOutputReader: () => null,
      resolveProjectRunLayout: () => ({ outputDir: path.join(jobsDir, 'j1', 'output'), exportsDir: null }),
      resultFiles: { openVerifiedAuthorizedToolResultFile: async () => ({ ok: true }), resolveAuthorizedToolResultFile: () => ({ ok: true }) },
      loadWorkspaceGateway: () => ({}),
      env: {},
    }).createPrivateFileHandlers({
      db: { prepare: () => ({ get: async () => null }) },
      dbMod: { getAsyncDatabase: () => ({ prepare: () => ({ get: async () => null }) }) },
      jobsDir,
      scriptsDir,
      safeJoinUnder: (...parts) => path.join(...parts),
    });
    let payload = null;
    const res = {
      status() { return this; },
      json(body) { payload = body; return this; },
    };
    await privateHandlers.handleGenerateFinalReport(
      { params: { jobId: 'j1' }, body: {}, toolJob: { id: 'j1', project_id: null, result_json: null } },
      res,
    );
    assert.equal(payload.ok, true);
    assert.equal(payload.fileName, 'report.html');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const sshAdapter = require(path.join(ROOT, `${AD}/tools/ssh-direct-cluster.js`));
  assert.equal(typeof sshAdapter.createSshDirectClusterFactory, 'function');
  const sshFactory = sshAdapter.createSshDirectClusterFactory({
    logger: { info() {}, warn() {} },
    createTargetRegistry: () => ({
      getById: async () => ({ id: 't1', alias: 'node-a', runtime_json: JSON.stringify({ r: '/opt/custom/R' }) }),
      probe: async () => ({ ok: true, info: { os: 'linux' } }),
    }),
    createRemoteJobRunner: () => ({ resolveRuntime: () => ({ ready: true, runtimeBin: '/usr/bin/R', version: '4.2' }) }),
    createSshDirectRunner: () => ({}),
    captureREnv: async () => null,
    activeJob: {
      claimActiveToolJob() {}, releaseActiveToolJob() {}, settleConfirmedToolCancellation: async () => {},
      transitionToolJobToCompleted: async () => ({ changes: 1 }),
    },
    preflight: { HEARTBEAT_INTERVAL_MS: 1 },
    getWorkspaceGateway: () => ({}),
  });
  const cluster = sshFactory.createSshDirectCluster({
    db: {}, dbMod: {}, markJobFailed: async () => {}, activeDirectJobs: new Map(),
  });
  const dispatch = await cluster.resolveRemoteTargetForJob({ cfg: { lang: 'r' }, targetId: 't1' });
  assert.equal(dispatch.error, undefined);
  assert.equal(dispatch.runtime.overridden, true);
  assert.equal(dispatch.runtime.runtimeBin, '/opt/custom/R');
  assert.equal(dispatch.argmode, 'jobdir');

  for (const [rel, pickExport] of [
    ['job-support', (mod) => mod.createJobSupport],
    ['job-run-finalizer', (mod) => mod.createJobRunFinalizer],
    ['private-file-handlers', (mod) => mod.createPrivateFileHandlers],
    ['ssh-direct-cluster', (mod) => mod.createSshDirectCluster],
  ]) {
    const old = require(path.join(ROOT, `core/petri-server/helpers/tools-executor/${rel}.js`));
    assert.equal(typeof pickExport(old), 'function', `${rel} 旧 binder 导出必须保持`);
    assert.ok(read(`core/petri-server/helpers/tools-executor/${rel}.js`).includes('kernel-adapters/tools/'));
  }
});

test('S9 tools-executor 核心 adapter：旧导出面 6 handler + _test 26 键保持，宿主薄 binder 装配', () => {
  const { createToolsExecutor, _test } = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor.js'));
  assert.equal(typeof createToolsExecutor, 'function');
  assert.equal(typeof _test, 'object');
  assert.equal(Object.keys(_test).length, 26);
  assert.equal(typeof _test.claimActiveToolJob, 'function');
  assert.equal(typeof _test.evaluateRuntimePreflight, 'function');
  assert.equal(typeof _test.isManagedResultDir, 'function');
  const map = new Map();
  const owner = _test.claimActiveToolJob(map, { jobId: 'tj', toolId: 'echo' });
  assert.ok(owner && map.get('tj') === owner);
  assert.equal(_test.releaseActiveToolJob(map, 'tj', owner), true);

  const adapter = require(path.join(ROOT, `${AD}/tools/tools-executor.js`));
  assert.equal(typeof adapter.createToolsExecutorModule, 'function');
  const noop = () => {};
  const fakeResultFiles = Object.fromEntries([
    'hydrateExecutionJob', 'openVerifiedAuthorizedToolResultFile', 'resolveAuthorizedToolResultFile',
    'resolveProducedResultDirectory', 'resolveStoredArtifactTruthBinding', 'resolveUploadedFiles',
    'resolveUploadedFilePath', 'validateUploadedFiles', 'writeUploadedFiles',
  ].map((key) => [key, noop]));
  const fakePreflight = { evaluateRuntimePreflight: () => ({ ready: true }), HEARTBEAT_INTERVAL_MS: 1, TOOL_LIFECYCLE: {} };
  const fakeActiveJob = Object.fromEntries([
    'armActiveToolJobLifecycle', 'persistVerifiedToolJobHeartbeat', 'canLaunchOwnedToolJob', 'claimActiveToolJob',
    'clearActiveToolJobLifecycleTimers', 'handleActiveToolJobSetupFailure', 'releaseActiveToolJob',
    'requestActiveToolJobCancellation', 'settleConfirmedToolCancellation', 'terminateOwnedToolJobProcess',
    'transitionToolJobToCompleted', 'transitionToolJobToFailed',
  ].map((key) => [key, noop]));
  const mod = adapter.createToolsExecutorModule({ resultFiles: fakeResultFiles, preflight: fakePreflight, activeJob: fakeActiveJob });
  assert.equal(typeof mod.createToolsExecutor, 'function');
  assert.equal(Object.keys(mod._test).length, 26);
  const binderText = read('core/petri-server/helpers/tools-executor.js');
  assert.ok(binderText.includes('createToolsExecutorModule'));
  assert.ok(binderText.includes("require('child_process').spawn"));
  const adapterText = read(`${AD}/tools/tools-executor.js`);
  assert.ok(adapterText.includes('createJobRunFinalizer('));
  assert.ok(adapterText.includes('validateDomainUploads'));
  assert.ok(adapterText.includes('createJobSupport('));
  assert.ok(!adapterText.includes("require('../../shared-backend"));
  assert.ok(!adapterText.includes('require("../../shared-backend'));
});

test('S9 边界门禁：kernel 74 文件 0 违规；adapters 38 文件 0 违规；11 个 G-17 模块实现迁入', () => {
  const k = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const a = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(k.status, 0, k.stderr || k.stdout);
  assert.equal(a.status, 0, a.stderr || a.stdout);
  const ks = JSON.parse(k.stdout);
  const as = JSON.parse(a.stdout);
  assert.equal(ks.violations.length, 0);
  assert.equal(as.violations.length, 0);
  assert.ok(ks.filesScanned >= 74);
  assert.ok(as.filesScanned >= 38);
  for (const rel of [
    'observability/job-events.js', 'observability/funnel-log.js', 'tools/active-job.js',
    'tools/job-support.js', 'tools/job-run-finalizer.js', 'tools/private-file-handlers.js',
    'tools/ssh-direct-cluster.js', 'tools/tools-executor.js', 'memory/memory-vectors.js',
    'agent/agent-resilience.js', 'agent/conversation-compaction.js',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, `${AD}/${rel}`)), `缺少 adapter 实现 ${rel}`);
  }
  assert.ok(!read('core/petri-server/helpers/tools-executor.js').includes('function executeJob('), '旧路径必须为薄 binder');
  assert.ok(!read('core/petri-server/helpers/agent-resilience.js').includes('function microcompactMessages('), '旧路径必须为薄 binder');
  assert.ok(!read('core/petri-server/helpers/conversation-compaction.js').includes('function compactConversationNow('), '旧路径必须为薄 binder');
});
