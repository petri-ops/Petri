#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s4.mjs — KERNEL-SDK-S4 Golden（二批内核抽取：model/policy/agent/memory/task/loop/lib 纯模块）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s4', 'KERNEL-SDK-S4.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

const MOVES = [
  ['host/shared-backend/llm-providers/model-profile.js', 'host/packages/kernel/model/model-profile.js'],
  ['host/shared-backend/llm-providers/protocol-conversion.js', 'host/packages/kernel/model/protocol-conversion.js'],
  ['host/shared-backend/llm-providers/protocol-usage.js', 'host/packages/kernel/model/protocol-usage.js'],
  ['host/shared-backend/llm-providers/stream-aggregate.js', 'host/packages/kernel/model/stream-aggregate.js'],
  ['host/shared-backend/llm-providers/dsml-guard.js', 'host/packages/kernel/model/dsml-guard.js'],
  ['host/server/helpers/model/model-fallback-policy.js', 'host/packages/kernel/model/model-fallback-policy.js'],
  ['host/server/helpers/model/model-timeout.js', 'host/packages/kernel/model/model-timeout.js'],
  ['host/server/helpers/model/model-token-ratios.js', 'host/packages/kernel/model/model-token-ratios.js'],
  ['host/server/helpers/model/run-usage.js', 'host/packages/kernel/model/run-usage.js'],
  ['host/server/helpers/approval/command-risk-rules.js', 'host/packages/kernel/policy/command-risk-rules.js'],
  ['host/server/helpers/approval/command-risk-spans.js', 'host/packages/kernel/policy/command-risk-spans.js'],
  ['host/server/helpers/agent/agent-execution-policy.js', 'host/packages/kernel/agent/agent-execution-policy.js'],
  ['host/server/helpers/agent/agent-pause.js', 'host/packages/kernel/agent/agent-pause.js'],
  ['host/server/helpers/agent/agent-reconciliation.js', 'host/packages/kernel/agent/agent-reconciliation.js'],
  ['host/server/helpers/agent/agent-task-lifecycle.js', 'host/packages/kernel/agent/agent-task-lifecycle.js'],
  ['host/server/helpers/agent/context-freshness.js', 'host/packages/kernel/agent/context-freshness.js'],
  ['host/server/helpers/agent/generation-intent.js', 'host/packages/kernel/agent/generation-intent.js'],
  ['host/server/helpers/agent/json-schema-subset.js', 'host/packages/kernel/agent/json-schema-subset.js'],
  ['host/server/helpers/agent/no-stream-subscriber.js', 'host/packages/kernel/agent/no-stream-subscriber.js'],
  ['host/server/helpers/agent/prompt-enhance-retry.js', 'host/packages/kernel/agent/prompt-enhance-retry.js'],
  ['host/server/helpers/agent/provider-tool-names.js', 'host/packages/kernel/agent/provider-tool-names.js'],
  ['host/server/helpers/memory/memory-guard.js', 'host/packages/kernel/memory/memory-guard.js'],
  ['host/server/helpers/memory/local-retrieval.js', 'host/packages/kernel/memory/local-retrieval.js'],
  ['host/server/helpers/memory/embedding-dim-guard.js', 'host/packages/kernel/memory/embedding-dim-guard.js'],
  ['host/server/helpers/loop-orchestrator/result-cards.js', 'host/packages/kernel/loop/result-cards.js'],
  ['host/server/helpers/task/tool-job-lifecycle-registry.js', 'host/packages/kernel/task/tool-job-lifecycle-registry.js'],
  ['host/shared-backend/canonical-json.js', 'host/packages/kernel/lib/canonical-json.js'],
  ['host/shared-backend/budget-constants.js', 'host/packages/kernel/lib/budget-constants.js'],
];

const movedLines = MOVES.reduce((sum, [, nw]) => sum + read(nw).split('\n').length, 0);
gate('extraction_surface_modules', Boolean(kernel.model && kernel.model.modelProfile && kernel.model.protocolConversion
  && kernel.model.modelFallbackPolicy && kernel.policy && kernel.policy.permissionsContract && kernel.agent
  && kernel.agent.jsonSchemaSubset && kernel.memory && kernel.memory.localRetrieval && kernel.task
  && kernel.task.toolJobLifecycleRegistry && kernel.loop.resultCards && kernel.lib.canonicalJson && kernel.lib.budgetConstants)
  && MOVES.length === 28,
`movedFiles=${MOVES.length} movedLines=${movedLines} modules=model/policy/agent/memory/task/loop/lib`);

gate('domain_validation_host_owned', !fs.existsSync(path.join(ROOT, 'host/packages/kernel/policy/upload-domain-validation.js'))
  && read('host/server/helpers/approval/upload-domain-validation.js').includes('validateDomainUploads'),
'upload-domain-validation 归 Petri 宿主实现（kernel 零领域专属）');

const shimChecks = MOVES.map(([oldRel, newRel]) => {
  const text = read(oldRel);
  const loaded = require(path.join(ROOT, oldRel));
  const expected = require(path.join(ROOT, newRel));
  return { oldRel, newRel, same: loaded === expected, thin: text.split('\n').length <= 4, reexport: /module\.exports = require\(/.test(text) };
});
gate('shims_single_source', shimChecks.every((s) => s.same && s.thin && s.reexport),
  `${shimChecks.filter((s) => s.same && s.thin && s.reexport).length}/${shimChecks.length} thin shims same module`);

const envExcluded = [
  ['host/shared-backend/llm-providers/stream-stall-watchdog.js', 'stream-stall-watchdog'],
  ['host/server/helpers/task/tool-retry-policy.js', 'tool-retry-policy'],
];
gate('env_coupled_not_in_kernel', envExcluded.every(([rel, marker]) => read(rel).includes('process.env') && read(rel).includes(marker))
  && !fs.existsSync(path.join(ROOT, 'host/packages/kernel/model/stream-stall-watchdog.js'))
  && !fs.existsSync(path.join(ROOT, 'host/packages/kernel/task/tool-retry-policy.js')),
'env-coupled stream-stall-watchdog/tool-retry-policy 保持宿主侧（未进内核）');

const smoke = {
  canonical: kernel.lib.canonicalJson.stableStringify({ b: 1, a: 2 }),
  maxAsset: kernel.lib.budgetConstants.MAX_ASSET_BYTES,
  contextWindow: kernel.model.modelProfile.resolveModelContextWindow({ contextWindow: 128000 }, 'gpt-4o'),
  validated: kernel.agent.jsonSchemaSubset.validateSubset({ a: 'x' }, { type: 'object', properties: { a: { type: 'string' } } }),
  permission: kernel.policy.permissionsContract.can({ role: 'admin' }, 'chat'),
  commandRisk: kernel.policy.commandRiskRules.firstToken('rm -rf /'),
  memoryGuard: kernel.memory.memoryGuard.checkFactCandidate({ category: 'preference', content: 'User prefers tabs', source: 'manual' }),
  retrieval: kernel.memory.localRetrieval.tokenize('petri kernel memory'),
  resultCards: kernel.loop.resultCards.extractArtifactFiles({ files: [{ name: 'a.txt' }] }),
};
const validatedOk = Array.isArray(smoke.validated) && smoke.validated.length === 0;
gate('behavior_smoke', smoke.canonical === '{"a":2,"b":1}' && smoke.maxAsset === 64 * 1024 * 1024
  && smoke.contextWindow === 128000 && validatedOk && smoke.permission === true
  && typeof smoke.commandRisk === 'string' && smoke.memoryGuard && smoke.memoryGuard.ok === true && Array.isArray(smoke.retrieval) && Array.isArray(smoke.resultCards),
`canonical=${smoke.canonical} contextWindow=${smoke.contextWindow} validated=${JSON.stringify(smoke.validated)} permission=${smoke.permission} retrieval=${smoke.retrieval.length} resultCards=${smoke.resultCards.length}`);

const boundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
const boundarySummary = JSON.parse(boundary.stdout || '{}');
gate('boundary_gate', boundary.status === 0 && boundarySummary.ok === true && boundarySummary.violations.length === 0 && boundarySummary.filesScanned >= 70,
  `files=${boundarySummary.filesScanned} violations=${boundarySummary.violations ? boundarySummary.violations.length : '?'}`);

const anchor = read('test/block322-mesh-format-single-source.test.mjs');
gate('source_anchor_updated', anchor.includes('host/packages/kernel/lib/budget-constants.js'),
'budget-constants 单源测试指向内核路径');

const evidence = {
  schemaVersion: 1,
  kind: 'kernel-sdk-s4-evidence',
  generatedAt: new Date().toISOString(),
  moved: { files: MOVES.length, lines: movedLines, groups: ['model','policy','agent','memory','task','loop/result-cards','lib/canonical-json','lib/budget-constants'] },
  boundary: boundarySummary,
  smoke,
  shims: shimChecks.map((s) => ({ old: s.oldRel, new: s.newRel, thin: s.thin })),
  gates: {
    allPass: checks.every((c) => c.ok),
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    failed: checks.filter((c) => !c.ok).map((c) => c.name),
    items: checks,
  },
  honestGaps: [
    'env-coupled stream-stall-watchdog/tool-retry-policy 保持宿主侧（process.env 耦合，未进内核）。',
    'providers/ai-settings/tools-executor/loop-orchestrator 等 db/routes/network/env 耦合模块仍留宿主 adapter；下一包 S5 补参考 provider adapter、模型规划器与模拟 packaged 路径测试。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
