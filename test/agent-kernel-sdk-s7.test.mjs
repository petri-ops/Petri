/**
 * KERNEL-SDK-S7 HK-01 — 深层宿主组合模块迁移（harness-integration / post-turn / result-files / job-provenance / tool-result-misc）。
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
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));

test('S7 harness-integration adapter：工厂注入 decision/registry/db/plans + 旧路径薄 binder', () => {
  const adapter = require(path.join(ROOT, 'core/packages/kernel-adapters/loop/harness-integration.js'));
  assert.equal(typeof adapter.createHarnessIntegration, 'function');
  const text = read('core/packages/kernel-adapters/loop/harness-integration.js');
  assert.ok(!text.includes("require('../../db')"));
  assert.ok(!text.includes("require('../../agent-tools/"));
  assert.ok(!text.includes("require('../plans')"));
  assert.ok(!text.includes('shared-backend'));
  const hi = adapter.createHarnessIntegration({
    TOOL_CONTRACT_VERSION: 7,
    MAX_VERIFY_RETRIES: 2,
    getToolContract: () => ({ idempotency: 'pure', capability: 'read' }),
    policy: {
      effectiveOperation: () => ({ mutating: false }),
      evaluateDynamicGuards: () => null,
      evaluateUserRules: () => null,
    },
    getProject: () => ({ workspace_path: '/tmp/ws' }),
    getLatestContextCheckpoint: () => null,
    getActivePlanForUser: () => ({ id: 'plan1', steps: [{ n: 1, status: 'done' }, { n: 2, status: 'open' }, { n: 3, status: 'skipped' }] }),
  });
  assert.equal(hi.computeLiveToolTier('workspace_read', {}, {}).tier, 'read');
  const envelope = hi.createReplayEnvelope({ name: 'workspace_write', traceId: 't1', callId: 'c1', replayEntry: { replay: { ok: true } } });
  assert.equal(envelope.contractVersion, 7);
  assert.deepEqual(hi.collectPlanGoalGaps('u1', 'c1'), ['plan:plan1:step:2']);
  assert.equal(hi.initHarnessRun({ toolCtx: {}, kind: 'subagent' }), null);
  assert.equal(typeof hi.checkHarnessVerifyGate, 'function');
  assert.equal(typeof hi.applyHarnessToolGuards, 'function');
  const old = require(path.join(ROOT, 'core/petri-server/helpers/loop-orchestrator/harness-integration.js'));
  const oldFns = [
    old.computeLiveToolTier, old.initHarnessRun, old.createReplayEnvelope, old.executeToolWithHarness,
    old.applyHarnessToolGuards, old.collectPlanGoalGaps, old.buildPostTurnFailure,
    old.checkHarnessVerifyGate, old.makeHarnessDecisionVerifier, old.explainHarnessFailure,
  ];
  for (const fn of oldFns) assert.equal(typeof fn, 'function', '旧 binder 缺函数');
  assert.equal(old.createReplayEnvelope({ name: 'x', traceId: 't', callId: 'c', replayEntry: null }).contractVersion, '1.0.0');
});

test('S7 post-turn adapter：工厂注入 db/decision/persistence/harness 依赖 + 旧路径薄 binder', async () => {
  const adapter = require(path.join(ROOT, 'core/packages/kernel-adapters/loop/post-turn.js'));
  assert.equal(typeof adapter.createPostTurn, 'function');
  const text = read('core/packages/kernel-adapters/loop/post-turn.js');
  assert.ok(!text.includes("require('../../db')"));
  assert.ok(!text.includes("require('../decision/loop-decision')"));
  assert.ok(!text.includes("require('./run-persistence')"));
  assert.ok(!text.includes("require('./harness-integration')"));
  assert.ok(!text.includes('shared-backend'));
  const pt = adapter.createPostTurn({});
  const noop = await pt.processPostTurn({ loopRunId: null, loopSequence: 2, loopIterations: [], loopState: null, loopPublicConclusion: null, verifyRedStreak: 0 });
  assert.deepEqual(noop, { loopSequence: 2, loopIterations: [], loopState: null, loopPublicConclusion: null, verifyRedStreak: 0 });
  const old = require(path.join(ROOT, 'core/petri-server/helpers/loop-orchestrator/post-turn.js'));
  assert.equal(typeof old.processPostTurn, 'function');
  const oldNoop = await old.processPostTurn({ loopRunId: null, loopSequence: 3, loopIterations: [], loopState: null, loopPublicConclusion: null, verifyRedStreak: 1 });
  assert.equal(oldNoop.loopSequence, 3);
});

test('S7 result-files adapter + tool-result-misc kernel：工厂注入宿主 helper + 旧 binder/shim 同源', () => {
  const adapter = require(path.join(ROOT, 'core/packages/kernel-adapters/tools/result-files.js'));
  assert.equal(typeof adapter.createResultFiles, 'function');
  const text = read('core/packages/kernel-adapters/tools/result-files.js');
  assert.ok(!text.includes("require('../artifact-truth')"));
  assert.ok(!text.includes("require('../verified-file-snapshot')"));
  assert.ok(!text.includes("require('../../tool-registry')"));
  const rf = adapter.createResultFiles({
    isInternalArtifactName: (name) => name === 'manifest.json',
    isSafeFlatFilename: (name) => typeof name === 'string' && /^[\w.-]+$/.test(name),
    createVerifiedFileSnapshot: () => ({ ok: true }),
    getToolSizeLimitMB: () => 10,
    listCsvValidationToolIds: () => [],
    toolAcceptsSingleColumnGeneList: () => false,
  });
  const names = rf.declaredResultFilenames({ files: [{ name: 'a.txt' }, { name: 'manifest.json' }, { name: '../evil' }] });
  assert.deepEqual([...names], ['a.txt']);
  const old = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/result-files.js'));
  assert.equal(typeof old.resolveToolJobExportDirs, 'function');
  assert.equal(typeof old.hydrateExecutionJob, 'function');
  // tool-result-misc 纯模块迁入 kernel/lib
  assert.equal(kernel.lib.toolResultMisc.parseStoredToolResult({ result_json: '{"ok":true}' }).ok, true);
  assert.equal(require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/tool-result-misc.js')), kernel.lib.toolResultMisc);
  assert.ok(!read('core/packages/kernel/lib/tool-result-misc.js').includes('/petri-server/'));
});

test('S7 job-provenance adapter：工厂注入内部构建器/DB/plugin + 旧路径薄 binder', () => {
  const adapter = require(path.join(ROOT, 'core/packages/kernel-adapters/tools/job-provenance.js'));
  assert.equal(typeof adapter.createJobProvenance, 'function');
  const text = read('core/packages/kernel-adapters/tools/job-provenance.js');
  assert.ok(!text.includes('shared-backend'));
  assert.ok(!text.includes("require('../../db')"));
  assert.ok(!text.includes("require('../../plugin-loader')"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s7-prov-'));
  try {
    const jp = adapter.createJobProvenance({
      scriptExtensionFor: () => 'sh',
      createExecutionProvenance: (input) => ({ ...input, stub: true }),
      collectExecutionInputs: () => ({ inputs: [] }),
      getScientificTaskByToolJob: () => null,
      getToolDefinition: () => ({ inputs: [] }),
      getPluginManifest: () => ({ id: 'plug' }),
    });
    const out = jp.buildJobProvenance({
      jobId: 'job1',
      job: { project_id: 'p1', params: {} },
      toolId: 'tool1',
      cfg: { lang: 'sh' },
      jobDir: tmp,
      runtimeCommand: '/bin/sh',
      runtimeReady: { ready: true },
      runtimeVersion: '1',
      runCmd: ['/bin/sh', 'run.sh'],
      startedAt: '2026-01-01T00:00:00.000Z',
      artifacts: [],
    });
    assert.ok(fs.existsSync(path.join(tmp, 'provenance.json')));
    assert.equal(out.pluginManifest.id, 'plug');
    assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'provenance.json'), 'utf8')).stub, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const old = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/job-provenance.js'));
  assert.equal(typeof old.buildJobProvenance, 'function');
});

test('S7 边界门禁：kernel 74 文件 0 违规；adapters 21 文件 0 违规；旧实现无反向宿主 require', () => {
  const kernelRes = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const adapterRes = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(kernelRes.status, 0, kernelRes.stderr || kernelRes.stdout);
  assert.equal(adapterRes.status, 0, adapterRes.stderr || adapterRes.stdout);
  const kernelSummary = JSON.parse(kernelRes.stdout);
  const adapterSummary = JSON.parse(adapterRes.stdout);
  assert.equal(kernelSummary.violations.length, 0);
  assert.equal(adapterSummary.violations.length, 0);
  assert.ok(kernelSummary.filesScanned >= 74);
  assert.ok(adapterSummary.filesScanned >= 21);
});
