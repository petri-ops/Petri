#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s7.mjs — KERNEL-SDK-S7 Golden（深层宿主组合模块迁移）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s7', 'KERNEL-SDK-S7.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s7-'));

try {
  // 1. harness-integration
  const hiAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/loop/harness-integration.js'));
  const hi = hiAdapter.createHarnessIntegration({
    TOOL_CONTRACT_VERSION: '9.9.9',
    MAX_VERIFY_RETRIES: 2,
    getToolContract: () => ({ capability: 'read' }),
    policy: { effectiveOperation: () => ({ mutating: false }), evaluateDynamicGuards: () => null, evaluateUserRules: () => null },
    getProject: () => ({ workspace_path: '/tmp/ws' }),
    getLatestContextCheckpoint: () => null,
    getActivePlanForUser: () => ({ id: 'p1', steps: [{ n: 1, status: 'open' }] }),
  });
  const oldHi = require(path.join(ROOT, 'core/petri-server/helpers/loop-orchestrator/harness-integration.js'));
  const hiText = read('core/packages/kernel-adapters/loop/harness-integration.js');
  gate('harness_integration_adapter', typeof hiAdapter.createHarnessIntegration === 'function'
    && hi.computeLiveToolTier('workspace_read', {}, {}).tier === 'read'
    && hi.createReplayEnvelope({ name: 't', traceId: 'tr', callId: 'c', replayEntry: null }).contractVersion === '9.9.9'
    && JSON.stringify(hi.collectPlanGoalGaps('u', 'c')) === JSON.stringify(['plan:p1:step:1'])
    && typeof oldHi.computeLiveToolTier === 'function' && typeof oldHi.checkHarnessVerifyGate === 'function'
    && !hiText.includes("require('../../db')") && !hiText.includes("require('../../agent-tools/") && !hiText.includes('shared-backend'),
  `tier=${hi.computeLiveToolTier('workspace_read', {}, {}).tier} gaps=${hi.collectPlanGoalGaps('u', 'c').length} oldBinder=ok`);

  // 2. post-turn
  const ptAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/loop/post-turn.js'));
  const ptText = read('core/packages/kernel-adapters/loop/post-turn.js');
  const pt = ptAdapter.createPostTurn({});
  const ptNoop = await pt.processPostTurn({ loopRunId: null, loopSequence: 5, loopIterations: [], loopState: null, loopPublicConclusion: null, verifyRedStreak: 2 });
  const oldPt = require(path.join(ROOT, 'core/petri-server/helpers/loop-orchestrator/post-turn.js'));
  const oldPtNoop = await oldPt.processPostTurn({ loopRunId: null, loopSequence: 6, loopIterations: [], loopState: null, loopPublicConclusion: null, verifyRedStreak: 0 });
  gate('post_turn_adapter', typeof ptAdapter.createPostTurn === 'function' && ptNoop.loopSequence === 5 && ptNoop.verifyRedStreak === 2
    && oldPtNoop.loopSequence === 6 && typeof oldPt.processPostTurn === 'function'
    && !ptText.includes("require('../../db')") && !ptText.includes("require('../decision/loop-decision')")
    && !ptText.includes("require('./run-persistence')") && !ptText.includes("require('./harness-integration')"),
  `factorySeq=${ptNoop.loopSequence} oldSeq=${oldPtNoop.loopSequence} hostRequires=false`);

  // 3. result-files + tool-result-misc
  const rfAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/tools/result-files.js'));
  const rf = rfAdapter.createResultFiles({
    isInternalArtifactName: (name) => name === 'manifest.json',
    isSafeFlatFilename: (name) => /^[\w.-]+$/.test(String(name)),
    createVerifiedFileSnapshot: () => ({ ok: true }),
    getToolSizeLimitMB: () => 10,
    listCsvValidationToolIds: () => [],
    toolAcceptsSingleColumnGeneList: () => false,
  });
  const rfNames = [...rf.declaredResultFilenames({ files: [{ name: 'a.txt' }, { name: 'manifest.json' }, { name: '../evil' }] })];
  const oldRf = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/result-files.js'));
  const oldTr = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/tool-result-misc.js'));
  const rfText = read('core/packages/kernel-adapters/tools/result-files.js');
  gate('result_files_and_tool_result_misc', typeof rfAdapter.createResultFiles === 'function'
    && JSON.stringify(rfNames) === JSON.stringify(['a.txt'])
    && typeof oldRf.resolveToolJobExportDirs === 'function' && oldTr === kernel.lib.toolResultMisc
    && kernel.lib.toolResultMisc.parseStoredToolResult({ result_json: '{"ok":true}' }).ok === true
    && !rfText.includes("require('../artifact-truth')") && !rfText.includes("require('../verified-file-snapshot')") && !rfText.includes("require('../../tool-registry')"),
  `names=${rfNames.join(',')} toolResultMiscSame=${oldTr === kernel.lib.toolResultMisc}`);

  // 4. job-provenance
  const jpAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/tools/job-provenance.js'));
  const jobDir = path.join(tmp, 'job');
  fs.mkdirSync(jobDir, { recursive: true });
  const jp = jpAdapter.createJobProvenance({
    scriptExtensionFor: () => 'sh',
    createExecutionProvenance: (input) => ({ ...input, marker: 's7' }),
    collectExecutionInputs: () => ({ inputs: [] }),
    getScientificTaskByToolJob: () => null,
    getToolDefinition: () => ({ inputs: [] }),
    getPluginManifest: () => ({ id: 'plug' }),
  });
  const jpOut = jp.buildJobProvenance({
    jobId: 'job1',
    job: { project_id: 'p1', params: {} },
    toolId: 'tool1',
    cfg: { lang: 'sh' },
    jobDir,
    runtimeCommand: '/bin/sh',
    runtimeReady: { ready: true },
    runtimeVersion: '1',
    runCmd: ['/bin/sh', 'run.sh'],
    startedAt: '2026-01-01T00:00:00.000Z',
    artifacts: [],
  });
  const oldJp = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/job-provenance.js'));
  const jpText = read('core/packages/kernel-adapters/tools/job-provenance.js');
  gate('job_provenance_adapter', typeof jpAdapter.createJobProvenance === 'function'
    && fs.existsSync(path.join(jobDir, 'provenance.json'))
    && JSON.parse(fs.readFileSync(path.join(jobDir, 'provenance.json'), 'utf8')).marker === 's7'
    && jpOut.pluginManifest.id === 'plug' && typeof oldJp.buildJobProvenance === 'function'
    && !jpText.includes('shared-backend') && !jpText.includes("require('../../db')") && !jpText.includes("require('../../plugin-loader')"),
  `provenanceFile=${fs.existsSync(path.join(jobDir, 'provenance.json'))} oldBinder=ok`);

  // 5. boundaries
  const kernelBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const kernelSummary = JSON.parse(kernelBoundary.stdout || '{}');
  const adapterBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const adapterSummary = JSON.parse(adapterBoundary.stdout || '{}');
  gate('boundary_gates', kernelBoundary.status === 0 && kernelSummary.ok === true && kernelSummary.violations.length === 0
    && adapterBoundary.status === 0 && adapterSummary.ok === true && adapterSummary.violations.length === 0
    && kernelSummary.filesScanned >= 74 && adapterSummary.filesScanned >= 21,
  `kernel=${kernelSummary.filesScanned} files/0 violations; adapters=${adapterSummary.filesScanned} files/0 violations`);

  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-s7-evidence',
    generatedAt: new Date().toISOString(),
    migrated: {
      harnessIntegration: 'core/packages/kernel-adapters/loop/harness-integration.js',
      postTurn: 'core/packages/kernel-adapters/loop/post-turn.js',
      resultFiles: 'core/packages/kernel-adapters/tools/result-files.js',
      jobProvenance: 'core/packages/kernel-adapters/tools/job-provenance.js',
      toolResultMisc: 'core/packages/kernel/lib/tool-result-misc.js',
    },
    boundary: { kernel: kernelSummary, adapters: adapterSummary },
    gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
    remainingDeepHostModules: [
      'core/petri-server/helpers/tools-executor.js（966 行宿主工具执行编排：db/routes/fs/network/prompts 深度组合）',
      'core/petri-server/helpers/tools-executor/{active-job,job-run-finalizer,job-support,preflight,private-file-handlers,ssh-direct-cluster}.js',
      'core/petri-server/helpers/agent-resilience.js、conversation-compaction.js、memory/memory-vectors.js',
      'core/petri-server/helpers/approval/{permissions,guest-permissions,trust-policy,tool-approval-policy}.js、observability/incident-log.js 等',
    ],
    honestGaps: [
      'S7 迁移 harness-integration/post-turn（loop 组合）+ result-files/job-provenance/tool-result-misc（tools 组合）5 模块；tools-executor 核心与 job-run-finalizer 等、agent-resilience/conversation-compaction/memory-vectors/approval host stores 仍留宿主（下一批）。',
      '真实线上 Provider（G-10）、Java Runtime（G-03）、独立仓/npm 发布（G-04）、完整安装包重打（G-07）、协议正式冻结（G-09）保持外部/待 owner。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
