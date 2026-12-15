#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s6.mjs — KERNEL-SDK-S6 Golden（宿主 adapter 迁移：env DI / providers / db / route / 边界）。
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
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s6', 'KERNEL-SDK-S6.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const adapters = require(path.join(ROOT, 'core/packages/kernel-adapters/index.js'));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

// 1. env 耦合 modules -> kernel DI + host wrappers
const watch = kernel.model.streamStallWatchdog;
const retry = kernel.task.toolRetryPolicy;
const watchKernelPure = !read('core/packages/kernel/model/stream-stall-watchdog.js').includes('process.env');
const retryKernelPure = !read('core/packages/kernel/task/tool-retry-policy.js').includes('process.env');
const oldWatch = require(path.join(ROOT, 'core/shared-backend/llm-providers/stream-stall-watchdog.js'));
const oldRetry = require(path.join(ROOT, 'core/petri-server/helpers/task/tool-retry-policy.js'));
process.env.PETRI_STREAM_STALL_FIRST_MS = '1000';
process.env.PETRI_STREAM_STALL_IDLE_MS = '2000';
process.env.PETRI_TOOL_RETRY_MAX = '4';
let oldWatchEnv = null;
let oldRetryEnv = null;
try {
  oldWatchEnv = oldWatch.resolveStallThresholds();
  oldRetryEnv = oldRetry.getRetryMax();
} finally {
  delete process.env.PETRI_STREAM_STALL_FIRST_MS;
  delete process.env.PETRI_STREAM_STALL_IDLE_MS;
  delete process.env.PETRI_TOOL_RETRY_MAX;
}
gate('env_di_modules', watchKernelPure && retryKernelPure
  && watch.resolveStallThresholds().firstTokenMs === 90000
  && watch.resolveStallThresholds({ PETRI_STREAM_STALL_FIRST_MS: '30000' }).firstTokenMs === 30000
  && retry.getRetryMax({}) === 1 && retry.getRetryMax({ PETRI_TOOL_RETRY_MAX: '2' }) === 2
  && oldWatchEnv && oldWatchEnv.firstTokenMs === 1000 && oldWatchEnv.idleTokenMs === 2000
  && oldRetryEnv === 4,
`kernelPure=${watchKernelPure}/${retryKernelPure} oldWatch=${oldWatchEnv ? oldWatchEnv.firstTokenMs : '?'} oldRetry=${oldRetryEnv}`);

// 2. providers adapter package + shims
const providerNames = adapters.providers.listProviders();
const requiredProviders = ['deepseek', 'openai', 'openai-compatible', 'ollama', 'lmstudio', 'vllm', 'anthropic', 'deepseek-responses', 'dashscope', 'dashscope-vision'];
const shimPairs = [
  ['core/shared-backend/llm-providers/index.js', 'core/packages/kernel-adapters/providers/index.js'],
  ['core/shared-backend/llm-providers/deepseek.js', 'core/packages/kernel-adapters/providers/deepseek.js'],
  ['core/shared-backend/llm-providers/anthropic.js', 'core/packages/kernel-adapters/providers/anthropic.js'],
  ['core/shared-backend/llm-providers/dashscope.js', 'core/packages/kernel-adapters/providers/dashscope.js'],
  ['core/shared-backend/llm-providers/dashscope-vision.js', 'core/packages/kernel-adapters/providers/dashscope-vision.js'],
  ['core/shared-backend/llm-providers/responses.js', 'core/packages/kernel-adapters/providers/responses.js'],
  ['core/shared-backend/llm-providers/model-gateway.js', 'core/packages/kernel-adapters/providers/model-gateway.js'],
  ['core/shared-backend/llm-providers/thinking-level.js', 'core/packages/kernel-adapters/providers/thinking-level.js'],
  ['core/shared-backend/llm-providers/io-transcript.js', 'core/packages/kernel-adapters/providers/io-transcript.js'],
  ['core/shared-backend/llm-providers/provider-reliability.js', 'core/packages/kernel-adapters/providers/provider-reliability.js'],
  ['core/shared-backend/logger.js', 'core/packages/kernel-adapters/lib/logger.js'],
  ['core/shared-backend/ai-usage-helper.js', 'core/packages/kernel-adapters/lib/ai-usage-helper.js'],
];
const shimOk = shimPairs.every(([oldRel, newRel]) => {
  const text = read(oldRel);
  return text.split('\n').length <= 4 && require(path.join(ROOT, oldRel)) === require(path.join(ROOT, newRel));
});
const chatProvider = adapters.providers.getChatProvider();
gate('provider_adapters_package', requiredProviders.every((name) => providerNames.includes(name))
  && typeof chatProvider.chat === 'function' && typeof adapters.providers.getEmbedProvider().embed === 'function'
  && typeof adapters.providers.providerReliability.shouldRetry === 'function'
  && shimOk,
`providers=${providerNames.length} shims=${shimPairs.length} ok=${shimOk}`);

// 3. storage adapter contract
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s6-'));
let storageOk = false;
try {
  const { createFileStorage } = adapters.storage;
  const store = path.join(tmp, 'storage.json');
  const storage = createFileStorage(store);
  storageOk = kernel.ports.assertStorage(storage) === true && storage.set('tasks', [{ id: 't1' }]) === true
    && createFileStorage(store).get('tasks')[0].id === 't1';
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
gate('storage_adapter_contract', storageOk, 'file-storage implements kernel Storage port + roundtrip');

// 4. db/route adapters factories + host binders
const runPersistenceAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/loop/run-persistence.js'));
const policyStoreAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/stores/policy-observation-store.js'));
const toolRouterAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/routing/tool-router.js'));
let policyThrows = false;
try { policyStoreAdapter.createPolicyObservationStore({}); } catch (error) { policyThrows = /getDatabase/.test(error.message); }
const router = toolRouterAdapter.createToolRouterAdapter({
  askDecision: async () => ({ ok: true, answers: { family: { choice: 'workspace', confidence: 0.9 } } }),
  thresholdForPoint: () => 0.8,
  getPointRuntime: () => ({ enabled: true, threshold: 0.5 }),
  env: {},
});
const routed = await router.resolveToolRoute('x');
const disabled = toolRouterAdapter.createToolRouterAdapter({
  askDecision: async () => ({ ok: true, answers: {} }),
  thresholdForPoint: () => 0.8,
  getPointRuntime: () => ({ enabled: true }),
  env: { PETRI_JEV_TOOL_ROUTE: '0' },
});
const disabledRes = await disabled.resolveToolRoute('x');
const oldPersistence = require(path.join(ROOT, 'core/petri-server/helpers/loop-orchestrator/run-persistence.js'));
const oldPolicyStore = require(path.join(ROOT, 'core/petri-server/helpers/approval/policy-observation-store.js'));
const oldRouter = require(path.join(ROOT, 'core/petri-server/helpers/tools/tool-router.js'));
gate('db_route_adapters', typeof runPersistenceAdapter.createRunPersistence === 'function'
  && typeof policyStoreAdapter.createPolicyObservationStore === 'function' && policyThrows
  && typeof toolRouterAdapter.createToolRouterAdapter === 'function'
  && routed.route === true && routed.family === 'workspace' && disabledRes.reason === 'guard_disabled'
  && typeof oldPersistence.initLoopRun === 'function' && typeof oldPolicyStore.recordObservation === 'function'
  && typeof oldRouter.resolveToolRoute === 'function'
  && !read('core/packages/kernel-adapters/loop/run-persistence.js').includes("require('../../db')")
  && !read('core/packages/kernel-adapters/stores/policy-observation-store.js').includes("require('../../db')")
  && !read('core/packages/kernel-adapters/routing/tool-router.js').includes('process.env'),
`persistence=${typeof runPersistenceAdapter.createRunPersistence} policy=${typeof policyStoreAdapter.createPolicyObservationStore} router=${routed.route}/${disabledRes.reason}`);

// 5. boundaries
const kernelBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
const kernelSummary = JSON.parse(kernelBoundary.stdout || '{}');
const adapterBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
const adapterSummary = JSON.parse(adapterBoundary.stdout || '{}');
gate('boundary_gates', kernelBoundary.status === 0 && kernelSummary.ok === true && kernelSummary.violations.length === 0
  && adapterBoundary.status === 0 && adapterSummary.ok === true && adapterSummary.violations.length === 0
  && kernelSummary.filesScanned >= 73 && adapterSummary.filesScanned >= 17,
`kernel=${kernelSummary.filesScanned} files/0 violations; adapters=${adapterSummary.filesScanned} files/0 violations`);

const evidence = {
  schemaVersion: 1,
  kind: 'kernel-sdk-s6-evidence',
  generatedAt: new Date().toISOString(),
  envMigration: { streamStallWatchdog: 'core/packages/kernel/model/stream-stall-watchdog.js', toolRetryPolicy: 'core/packages/kernel/task/tool-retry-policy.js', hostWrappersInjectProcessEnv: true, kernelNoProcessEnv: watchKernelPure && retryKernelPure },
  adaptersPackage: { path: 'core/packages/kernel-adapters', files: adapterSummary.filesScanned, providers: providerNames, shims: shimPairs.map(([old, nw]) => ({ old, new: nw })) },
  dbAdapters: { runPersistence: 'kernel-adapters/loop/run-persistence.js', policyObservationStore: 'kernel-adapters/stores/policy-observation-store.js' },
  routeAdapter: { toolRouter: 'kernel-adapters/routing/tool-router.js', routed: { route: routed.route, family: routed.family }, disabledReason: disabledRes.reason },
  storageAdapter: { fileStorage: 'kernel-adapters/storage/file-storage.js', contractPass: storageOk },
  boundary: { kernel: kernelSummary, adapters: adapterSummary },
  gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
  remainingHostModules: [
    'core/petri-server/helpers/tools-executor*.js（宿主工具执行服务：db/routes/fs/network/prompt 深度组合）',
    'core/petri-server/helpers/loop-orchestrator/{post-turn,harness-integration}.js（db/decision/agent-tools/plans 组合）',
    'core/petri-server/helpers/agent-resilience.js、conversation-compaction.js、memory/memory-vectors.js 等（host-config/db/model 组合）',
    'core/petri-server/helpers/approval/{permissions,guest-permissions,trust-policy,tool-approval-policy}.js 等（db/fs/config 组合）',
  ],
  honestGaps: [
    '本轮迁移 env 耦合 2 文件 + providers 10 文件/provider 支撑 2 文件/存储 1 文件 + db adapter 2 文件 + route/decision adapter 1 文件；深层宿主组合模块（见 remainingHostModules）仍留宿主，后续批次继续。',
    '真实线上 Provider 调用未测试（G-10 external-blocked）；Java client 无 Java Runtime（G-03）；独立仓/npm 发布待 owner（G-04）；完整安装包重打 G-07。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
