/**
 * KERNEL-SDK-S4 HK-01 — 第二批内核抽取（model/policy/agent/memory/task/loop/lib 纯模块）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));

test('S4 内核二批模块表面齐备并保持既有导出', () => {
  assert.ok(kernel.model && typeof kernel.model.modelProfile === 'object');
  assert.equal(typeof kernel.model.modelProfile.resolveModelContextWindow, 'function');
  assert.ok(kernel.model.protocolConversion && kernel.model.protocolUsage && kernel.model.streamAggregate && kernel.model.dsmlGuard);
  assert.ok(kernel.model.modelFallbackPolicy && kernel.model.modelTimeout && kernel.model.modelTokenRatios && kernel.model.runUsage);
  assert.ok(kernel.policy && kernel.policy.permissionsContract && kernel.policy.commandRiskRules && kernel.policy.commandRiskSpans && kernel.policy.uploadDomainValidation);
  assert.ok(kernel.agent && kernel.agent.agentExecutionPolicy && kernel.agent.agentPause && kernel.agent.agentReconciliation && kernel.agent.agentTaskLifecycle);
  assert.ok(kernel.agent.contextFreshness && kernel.agent.generationIntent && kernel.agent.jsonSchemaSubset && kernel.agent.providerToolNames && kernel.agent.noStreamSubscriber && kernel.agent.promptEnhanceRetry);
  assert.ok(kernel.memory && kernel.memory.memoryGuard && kernel.memory.localRetrieval && kernel.memory.embeddingDimGuard);
  assert.ok(kernel.task && kernel.task.toolJobLifecycleRegistry);
  assert.equal(typeof kernel.loop.resultCards.extractArtifactFiles, 'function');
  assert.equal(typeof kernel.lib.canonicalJson.stableStringify, 'function');
  assert.equal(typeof kernel.lib.budgetConstants.MAX_ASSET_BYTES, 'number');
});

test('S4 旧路径薄 shim 同源且无实现标记', () => {
  const shims = [
    ['host/shared-backend/llm-providers/model-profile.js', kernel.model.modelProfile, 'resolveModelContextWindow'],
    ['host/shared-backend/llm-providers/protocol-conversion.js', kernel.model.protocolConversion, 'openAIToAnthropicRequest'],
    ['host/shared-backend/llm-providers/protocol-usage.js', kernel.model.protocolUsage, 'normalizeUsage'],
    ['host/shared-backend/llm-providers/stream-aggregate.js', kernel.model.streamAggregate, 'OpenAIStreamAggregator'],
    ['host/shared-backend/llm-providers/dsml-guard.js', kernel.model.dsmlGuard, 'stripLeakedToolMarkup'],
    ['host/server/helpers/approval/command-risk-rules.js', kernel.policy.commandRiskRules, 'DANGEROUS_FIRST_TOKENS'],
    ['host/server/helpers/approval/upload-domain-validation.js', kernel.policy.uploadDomainValidation, 'validateDomainUploads'],
    ['host/server/helpers/agent/agent-execution-policy.js', kernel.agent.agentExecutionPolicy, 'inferExecutionPolicy'],
    ['host/server/helpers/agent/json-schema-subset.js', kernel.agent.jsonSchemaSubset, 'validateSubset'],
    ['host/server/helpers/agent/provider-tool-names.js', kernel.agent.providerToolNames, 'toProviderToolName'],
    ['host/server/helpers/memory/memory-guard.js', kernel.memory.memoryGuard, 'checkFactCandidate'],
    ['host/server/helpers/memory/local-retrieval.js', kernel.memory.localRetrieval, 'searchLocalMemories'],
    ['host/server/helpers/model/model-fallback-policy.js', kernel.model.modelFallbackPolicy, 'classifyDegradableError'],
    ['host/server/helpers/model/run-usage.js', kernel.model.runUsage, 'buildRunUsageEvent'],
    ['host/server/helpers/loop-orchestrator/result-cards.js', kernel.loop.resultCards, 'extractArtifactFiles'],
    ['host/shared-backend/canonical-json.js', kernel.lib.canonicalJson, 'stableStringify'],
    ['host/shared-backend/budget-constants.js', kernel.lib.budgetConstants, 'MAX_ASSET_BYTES'],
  ];
  for (const [rel, expected] of shims) {
    const text = read(rel);
    const loaded = require(path.join(ROOT, rel));
    assert.equal(loaded, expected, `${rel} 必须与内核同源`);
    assert.ok(text.split('\n').length <= 4, `${rel} 应为 ≤4 行薄 shim`);
    assert.match(text, /module\.exports = require\(/);
  }
  // 关键旧实现标记不得留在 shim 中
  for (const [rel, marker] of [
    ['host/shared-backend/llm-providers/model-profile.js', 'resolveModelContextWindow'],
    ['host/shared-backend/canonical-json.js', 'stableStringify'],
    ['host/server/helpers/memory/local-retrieval.js', 'searchLocalMemories'],
  ]) {
    assert.ok(!read(rel).includes(marker), `${rel} 不得保留实现（${marker}）`);
  }
});

test('S4 零宿主依赖边界门禁覆盖二批内核文件', () => {
  const script = path.join(ROOT, 'scripts/kernel-boundary-check.mjs');
  const res = spawnSync(process.execPath, [script, '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const summary = JSON.parse(res.stdout);
  assert.equal(summary.violations.length, 0);
  assert.ok(summary.filesScanned >= 60, `内核文件数应 >=60，实际 ${summary.filesScanned}`);
});

test('S4 行为回归：二批模块核心纯函数可正常执行', () => {
  assert.equal(kernel.lib.canonicalJson.stableStringify({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(kernel.lib.budgetConstants.MAX_ASSET_BYTES, 64 * 1024 * 1024);
  const profile = kernel.model.modelProfile.resolveModelContextWindow({ contextWindow: 128000 }, 'gpt-4o');
  assert.equal(profile, 128000);
  assert.equal(typeof kernel.agent.jsonSchemaSubset.validateSubset, 'function');
  const card = kernel.loop.resultCards.extractArtifactFiles({ files: [{ path: 'a.txt' }] });
  assert.ok(Array.isArray(card));
});

test('S4 源码锚点同步：budget-constants 单源测试读取内核路径', () => {
  const anchor = read('test/block322-mesh-format-single-source.test.mjs');
  assert.ok(anchor.includes('host/packages/kernel/lib/budget-constants.js'));
});
