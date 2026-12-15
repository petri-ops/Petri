/**
 * KERNEL-SDK-S6 HK-01 — 宿主 adapter 迁移：env DI、providers adapter 包、db/route DI adapter、边界门禁。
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

test('S6 env 耦合模块迁入内核并改为依赖注入；宿主旧路径薄 wrapper 注入 process.env 保持行为', () => {
  // stream-stall-watchdog：kernel 纯函数无 process.env；显式 env 参数
  const watch = kernel.model.streamStallWatchdog;
  assert.equal(typeof watch.resolveStallThresholds, 'function');
  assert.deepEqual(watch.resolveStallThresholds(), { firstTokenMs: 90_000, idleTokenMs: 60_000 });
  assert.deepEqual(watch.resolveStallThresholds({ PETRI_STREAM_STALL_FIRST_MS: '30000', PETRI_STREAM_STALL_IDLE_MS: '90000' }), { firstTokenMs: 30_000, idleTokenMs: 90_000 });
  assert.equal(read('core/packages/kernel/model/stream-stall-watchdog.js').includes('process.env'), false, 'kernel 内不得读 process.env');

  // 旧路径 host wrapper 默认注入 process.env
  const oldWatchPath = path.join(ROOT, 'core/shared-backend/llm-providers/stream-stall-watchdog.js');
  const oldWatch = require(oldWatchPath);
  process.env.PETRI_STREAM_STALL_FIRST_MS = '1000';
  process.env.PETRI_STREAM_STALL_IDLE_MS = '1000';
  try {
    assert.deepEqual(oldWatch.resolveStallThresholds(), { firstTokenMs: 1000, idleTokenMs: 1000 }, '旧 wrapper 缺省注入 process.env');
    assert.deepEqual(oldWatch.resolveStallThresholds({}), { firstTokenMs: 90_000, idleTokenMs: 60_000 }, '显式 env 覆盖默认：空对象回落默认阈值');
  } finally {
    delete process.env.PETRI_STREAM_STALL_FIRST_MS;
    delete process.env.PETRI_STREAM_STALL_IDLE_MS;
  }
  assert.deepEqual(oldWatch.resolveStallThresholds({}), { firstTokenMs: 90_000, idleTokenMs: 60_000 });

  // tool-retry-policy：kernel 显式 env；旧宿主 wrapper 默认读 process.env
  const retry = kernel.task.toolRetryPolicy;
  assert.equal(retry.getRetryMax({}), 1);
  assert.equal(retry.getRetryMax({ PETRI_TOOL_RETRY_MAX: '2' }), 2);
  assert.equal(retry.getRetryMax({ PETRI_TOOL_RETRY_MAX: '0' }), 0);
  assert.equal(retry.isRetryEnabled({ PETRI_TOOL_RETRY_MAX: '0' }), false);
  assert.equal(read('core/packages/kernel/task/tool-retry-policy.js').includes('process.env'), false, 'kernel 内不得读 process.env');
  const oldRetry = require(path.join(ROOT, 'core/petri-server/helpers/task/tool-retry-policy.js'));
  process.env.PETRI_TOOL_RETRY_MAX = '3';
  try {
    assert.equal(oldRetry.getRetryMax(), 3);
    assert.equal(oldRetry.isRetryEnabled(), true);
  } finally {
    delete process.env.PETRI_TOOL_RETRY_MAX;
  }
  assert.equal(oldRetry.getRetryMax(), 1);
  assert.equal(oldRetry.classifyToolJobFailure({ signal: 'SIGKILL' }).transient, true);
});

test('S6 providers 全部迁入 kernel-adapters/providers + logger/ai-usage-helper 迁入 adapter/lib；旧路径 shim 同源', () => {
  const adapters = require(path.join(ROOT, 'core/packages/kernel-adapters/index.js'));
  const providers = adapters.providers;
  const names = providers.listProviders();
  for (const expected of ['deepseek', 'openai', 'openai-compatible', 'ollama', 'lmstudio', 'vllm', 'anthropic', 'deepseek-responses', 'dashscope', 'dashscope-vision']) {
    assert.ok(names.includes(expected), `provider registry 缺 ${expected}`);
  }
  const chat = providers.getChatProvider();
  assert.equal(typeof chat.chat, 'function');
  assert.equal(typeof chat.name, 'string');
  assert.equal(typeof chat.capabilities, 'string');
  const embed = providers.getEmbedProvider();
  assert.equal(typeof embed.embed, 'function');

  const shimPairs = [
    ['core/shared-backend/llm-providers/index.js', path.join(ROOT, 'core/packages/kernel-adapters/providers/index.js')],
    ['core/shared-backend/llm-providers/deepseek.js', path.join(ROOT, 'core/packages/kernel-adapters/providers/deepseek.js')],
    ['core/shared-backend/llm-providers/anthropic.js', path.join(ROOT, 'core/packages/kernel-adapters/providers/anthropic.js')],
    ['core/shared-backend/llm-providers/model-gateway.js', path.join(ROOT, 'core/packages/kernel-adapters/providers/model-gateway.js')],
    ['core/shared-backend/llm-providers/thinking-level.js', path.join(ROOT, 'core/packages/kernel-adapters/providers/thinking-level.js')],
    ['core/shared-backend/llm-providers/io-transcript.js', path.join(ROOT, 'core/packages/kernel-adapters/providers/io-transcript.js')],
    ['core/shared-backend/logger.js', path.join(ROOT, 'core/packages/kernel-adapters/lib/logger.js')],
    ['core/shared-backend/ai-usage-helper.js', path.join(ROOT, 'core/packages/kernel-adapters/lib/ai-usage-helper.js')],
  ];
  for (const [oldRel, newAbs] of shimPairs) {
    const text = read(oldRel);
    assert.ok(text.split('\n').length <= 4, `${oldRel} 应为薄 shim`);
    assert.equal(require(path.join(ROOT, oldRel)), require(newAbs), `${oldRel} 必须与 adapter 同源`);
  }
  const gw = providers.providerReliability;
  assert.equal(typeof gw.shouldRetry, 'function');
  assert.equal(typeof gw.CircuitBreaker, 'function');
  const modelGateway = require(path.join(ROOT, 'core/packages/kernel-adapters/providers/model-gateway.js'));
  assert.equal(typeof modelGateway.ModelGateway, 'function');
  assert.equal(typeof modelGateway.isRetryableProviderError, 'function');
  assert.equal(typeof providers.protocolConversion.openAIToAnthropicRequest, 'function');
  assert.equal(typeof providers.streamAggregate.OpenAIStreamAggregator, 'function');
  assert.equal(typeof providers.protocolUsage.normalizeUsage, 'function');
});

test('S6 文件存储 adapter 实现 kernel Storage port 契约并可持久化', () => {
  const adapters = require(path.join(ROOT, 'core/packages/kernel-adapters/index.js'));
  const { createFileStorage } = adapters.storage;
  assert.equal(typeof createFileStorage, 'function');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s6-storage-'));
  try {
    const store = path.join(tmp, 'store.json');
    const storage = createFileStorage(store);
    assert.equal(kernel.ports.assertStorage(storage), true);
    assert.equal(storage.set('tasks', [{ id: 't1' }]), true);
    assert.equal(storage.get('tasks')[0].id, 't1');
    assert.equal(storage.list().includes('tasks'), true);
    const reloaded = createFileStorage(store);
    assert.equal(reloaded.get('tasks')[0].id, 't1');
    assert.equal(storage.delete('tasks'), true);
    assert.equal(storage.get('tasks'), null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S6 db adapter 迁移：run-persistence / policy-observation-store 工厂实现 + 旧路径薄宿主 binder', () => {
  const runPersistenceAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/loop/run-persistence.js'));
  assert.equal(typeof runPersistenceAdapter.createRunPersistence, 'function');
  const runPersistenceText = read('core/packages/kernel-adapters/loop/run-persistence.js');
  assert.ok(!runPersistenceText.includes("require('../../db')"));
  assert.ok(!runPersistenceText.includes('/petri-server/'));
  const oldRunPersistence = require(path.join(ROOT, 'core/petri-server/helpers/loop-orchestrator/run-persistence.js'));
  const {
    initLoopRun: oldInitLoopRun,
    emitIterationEvent: oldEmitIterationEvent,
    saveLoopCheckpoint: oldSaveLoopCheckpoint,
    persistProgressIteration: oldPersistProgressIteration,
    persistLoopPhase: oldPersistLoopPhase,
  } = oldRunPersistence;
  for (const [name, fn] of [
    ['initLoopRun', oldInitLoopRun],
    ['emitIterationEvent', oldEmitIterationEvent],
    ['saveLoopCheckpoint', oldSaveLoopCheckpoint],
    ['persistProgressIteration', oldPersistProgressIteration],
    ['persistLoopPhase', oldPersistLoopPhase],
  ]) {
    assert.equal(typeof fn, 'function', `旧 binder 缺 ${name}`);
  }
  const noDeps = runPersistenceAdapter.createRunPersistence({});
  assert.equal(typeof noDeps.initLoopRun, 'function');

  const policyStoreAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/stores/policy-observation-store.js'));
  assert.equal(typeof policyStoreAdapter.createPolicyObservationStore, 'function');
  assert.throws(() => policyStoreAdapter.createPolicyObservationStore({}), /getDatabase/);
  const policyStoreText = read('core/packages/kernel-adapters/stores/policy-observation-store.js');
  assert.ok(!policyStoreText.includes("require('../../db')"));
  assert.ok(!policyStoreText.includes('/petri-server/'));
  const store = policyStoreAdapter.createPolicyObservationStore({ getDatabase: async () => ({}) });
  assert.equal(typeof store.recordObservation, 'function');
  assert.equal(typeof store.listUnreviewed, 'function');
  assert.equal(typeof store._setPolicyObservationDb, 'function');
  const oldStore = require(path.join(ROOT, 'core/petri-server/helpers/approval/policy-observation-store.js'));
  assert.equal(typeof oldStore.recordObservation, 'function');
  assert.equal(typeof oldStore.markReviewed, 'function');
});

test('S6 route/decision adapter 迁移：tool-router 工厂注入 decision 依赖 + env；旧路径 binder 行为不变', async () => {
  const routerAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/routing/tool-router.js'));
  assert.equal(typeof routerAdapter.createToolRouterAdapter, 'function');
  const text = read('core/packages/kernel-adapters/routing/tool-router.js');
  assert.ok(!text.includes('../decision-api'));
  assert.ok(!text.includes('process.env'));
  const make = (env, choice = 'workspace', confidence = 0.9) => routerAdapter.createToolRouterAdapter({
    askDecision: async () => ({ ok: true, answers: { family: { choice, confidence } } }),
    thresholdForPoint: () => 0.8,
    getPointRuntime: () => ({ enabled: true, threshold: 0.5 }),
    env,
  });
  const disabled = make({ PETRI_JEV_TOOL_ROUTE: '0' });
  assert.deepEqual(await disabled.resolveToolRoute('x'), { route: false, reason: 'guard_disabled' });
  const enabled = make({});
  const routed = await enabled.resolveToolRoute('x');
  assert.equal(routed.route, true);
  assert.equal(routed.family, 'workspace');
  const low = make({}, 'knowledge', 0.2);
  const notRouted = await low.resolveToolRoute('x');
  assert.equal(notRouted.route, false);
  assert.equal(notRouted.reason, 'below_threshold');
  assert.equal(enabled.TOOL_ROUTE_THRESHOLD, 0.8);
  const old = require(path.join(ROOT, 'core/petri-server/helpers/tools/tool-router.js'));
  const {
    isToolRouteEnabled: oldIsEnabled,
    buildToolRouteDecisionRequest: oldBuildRequest,
    narrowToolDefsByFamily: oldNarrow,
    resolveToolRoute: oldResolve,
  } = old;
  for (const [name, fn] of [
    ['isToolRouteEnabled', oldIsEnabled],
    ['buildToolRouteDecisionRequest', oldBuildRequest],
    ['narrowToolDefsByFamily', oldNarrow],
    ['resolveToolRoute', oldResolve],
  ]) {
    assert.equal(typeof fn, 'function', `旧 binder 缺 ${name}`);
  }
  assert.equal(old.TOOL_ROUTE_THRESHOLD, 0.8);
});

test('S6 adapter 边界门禁：默认 PASS；注入宿主 db/express require 负例 FAIL', () => {
  const script = path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs');
  const ok = spawnSync(process.execPath, [script, '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);
  const summary = JSON.parse(ok.stdout);
  assert.ok(summary.filesScanned >= 15);
  assert.equal(summary.violations.length, 0);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kadapters-boundary-'));
  try {
    fs.writeFileSync(path.join(tmp, 'bad.js'), "const db = require('../../../petri-server/db');\nconst express = require('express');\n");
    const bad = spawnSync(process.execPath, [script, '--json', `--root=${tmp}`], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(bad.status, 1);
    const parsed = JSON.parse(bad.stdout);
    assert.ok(parsed.violations.some((v) => v.includes('petri-server')));
    assert.ok(parsed.violations.some((v) => v.includes('express')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
