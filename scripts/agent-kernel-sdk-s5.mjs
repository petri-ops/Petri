#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s5.mjs — KERNEL-SDK-S5 Golden（缺口补强：参考 adapter / planner+auto-plan / 模拟 packaged 布局）。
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
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s5', 'KERNEL-SDK-S5.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const { createOpenAICompatibleProvider } = require(path.join(ROOT, 'core/packages/kernel-cli/adapters/openai-compatible.js'));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

const requests = [];
let turn = 0;
const adapter = createOpenAICompatibleProvider({
  apiKey: 'golden-secret-key',
  baseUrl: 'https://provider.example/v1',
  model: 'golden-model',
  fetchImpl: async (url, init) => {
    requests.push({ url, method: init.method, auth: init.headers.Authorization, body: JSON.parse(init.body) });
    turn += 1;
    if (turn === 1) {
      return new Response(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'echo', arguments: '{"text":"hi"}' } }] } }],
        usage: { prompt_tokens: 12, completion_tokens: 4 },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content: 'adapter-final', tool_calls: [] } }],
      usage: { prompt_tokens: 7, completion_tokens: 3 },
    }), { status: 200 });
  },
});
const runtimeResult = await kernel.runtime.runAgentTask({
  task: { id: 's5-golden', goal: 'hello', tools: ['echo'], permissions: ['read'] },
  modelProvider: adapter,
  toolRegistry: {
    listTools: () => [],
    getTool: () => ({ name: 'echo', contract: { idempotency: 'pure', capability: 'read', schema: { type: 'object' } } }),
    execute: async (name, callArgs) => ({ ok: true, data: { echoed: callArgs.text } }),
  },
  policy: { evaluate: () => ({ decision: 'allow', reason: 's5' }) },
  events: { emit() {} },
  config: { maxSteps: 4 },
});
let missingConfig = false;
try { createOpenAICompatibleProvider({}); } catch (error) { missingConfig = error.code === 'provider_config_missing'; }
let httpErrorRedacted = false;
try {
  const failing = createOpenAICompatibleProvider({ apiKey: 'golden-secret-key', baseUrl: 'https://provider.example/v1', model: 'm', fetchImpl: async () => new Response('down', { status: 503 }) });
  await failing.complete({ messages: [{ role: 'user', content: 'x' }], tools: [] });
} catch (error) { httpErrorRedacted = error.code === 'provider_error' && !error.message.includes('golden-secret-key'); }
gate('openai_adapter_contract', runtimeResult.status === 'completed' && runtimeResult.output === 'adapter-final'
  && runtimeResult.usage.inputTokens === 19 && runtimeResult.usage.outputTokens === 7
  && requests.length === 2 && requests[0].url === 'https://provider.example/v1/chat/completions'
  && requests[0].method === 'POST' && requests[0].auth === 'Bearer golden-secret-key'
  && requests[0].body.model === 'golden-model' && requests[0].body.tools[0].function.name === 'echo'
  && missingConfig && httpErrorRedacted,
`requests=${requests.length} output=${runtimeResult.output} tokens=${runtimeResult.usage.inputTokens}/${runtimeResult.usage.outputTokens} missingConfig=${missingConfig} redacted=${httpErrorRedacted}`);

const plannerProvider = {
  id: 'planner-golden',
  getCapabilities: () => ({ models: ['m'], tools: false, streaming: false }),
  complete: async () => ({ content: '{"mode":"parallel","subtasks":[{"id":"a","goal":"do a"},{"id":"b","goal":"do b"}]}', toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, costCNY: 0 } }),
};
const planned = await kernel.orchestration.planTaskOrchestration({ modelProvider: plannerProvider, task: { id: 'plan-golden', goal: 'root' } });
let invalidPlan = false;
try { await kernel.orchestration.planTaskOrchestration({ modelProvider: { id: 'm2', getCapabilities: () => ({ tools: false }), complete: async () => ({ content: 'not-json', toolCalls: [], usage: {} }) }, task: { id: 'p', goal: 'g' } }); } catch (error) { invalidPlan = error.code === 'invalid_plan'; }
const autoPlanStore = path.join(os.tmpdir(), `petri-ksdk-s5-store-${process.pid}.json`);
const autoPlanCli = spawnSync(process.execPath, [
  path.join(ROOT, 'core/packages/kernel-cli/cli.js'), '--goal', 'echo hello', '--tools', 'echo', '--auto-approve', '--auto-plan', '--json', '--store', autoPlanStore,
], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
try { fs.rmSync(autoPlanStore, { force: true }); } catch { /* temp cleanup best-effort */ }
let autoPlanOut = null;
try { autoPlanOut = JSON.parse(String(autoPlanCli.stdout || '').trim().split('\n').slice(-1)[0]); } catch { autoPlanOut = null; }
gate('planner_and_cli_auto_plan', planned.source === 'model' && planned.plan.subtasks.length === 2 && invalidPlan
  && autoPlanCli.status === 0 && autoPlanOut && autoPlanOut.status === 'completed'
  && autoPlanOut.orchestration.mode === 'parallel' && autoPlanOut.subtasks.length === 1
  && autoPlanOut.output === 'echo:echo hello' && autoPlanOut.toolCalls === 1,
`planned=${planned.plan.subtasks.length} invalidPlan=${invalidPlan} cli=${autoPlanOut ? `${autoPlanOut.status}:${autoPlanOut.orchestration.mode}:${autoPlanOut.subtasks.length}` : 'fail'}`);

const env = { ...process.env };
delete env.KERNEL_CLI_API_KEY; delete env.KERNEL_CLI_BASE_URL; delete env.KERNEL_CLI_MODEL;
const providerErr = spawnSync(process.execPath, [
  path.join(ROOT, 'core/packages/kernel-cli/cli.js'), '--provider', 'openai-compatible', '--goal', 'hi', '--json',
], { cwd: ROOT, encoding: 'utf8', env, timeout: 30000 });
gate('cli_provider_config_error', providerErr.status === 1 && /provider_config_missing/.test(providerErr.stderr + providerErr.stdout),
  `exit=${providerErr.status} hasCode=${/provider_config_missing/.test(providerErr.stderr + providerErr.stdout)}`);

const layout = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-packaged-layout-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
let layoutOut = null;
try { layoutOut = JSON.parse(String(layout.stdout || '').trim().split('\n').slice(-1)[0]); } catch { layoutOut = null; }
gate('packaged_layout_simulated', layout.status === 0 && layoutOut && layoutOut.ok === true
  && layoutOut.kernelName === '@petri/kernel' && layoutOut.runtimeStatus === 'completed'
  && layoutOut.output === 'packaged-ok' && layoutOut.filesCopied >= 70,
layoutOut ? `files=${layoutOut.filesCopied} runtime=${layoutOut.runtimeStatus}` : `fail:${layout.stderr}`);

const boundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
const boundarySummary = JSON.parse(boundary.stdout || '{}');
gate('boundary_gate', boundary.status === 0 && boundarySummary.ok === true && boundarySummary.violations.length === 0 && boundarySummary.filesScanned >= 71,
`files=${boundarySummary.filesScanned} violations=${boundarySummary.violations ? boundarySummary.violations.length : '?'}`);

const readme = read('core/packages/kernel/README.md');
gate('docs_updated', readme.includes('createOpenAICompatibleProvider') && readme.includes('planTaskOrchestration')
  && readme.includes('--auto-plan') && readme.includes('kernel-packaged-layout-check'),
'README covers adapter/planner/packaged layout');

const evidence = {
  schemaVersion: 1,
  kind: 'kernel-sdk-s5-evidence',
  generatedAt: new Date().toISOString(),
  adapter: { id: adapter.id, requests: requests.length, runtime: { status: runtimeResult.status, output: runtimeResult.output, usage: runtimeResult.usage }, missingConfig, httpErrorRedacted },
  planner: { source: planned.source, mode: planned.plan.mode, subtasks: planned.plan.subtasks.length, invalidPlan, autoPlanCli: autoPlanOut },
  providerConfigError: { exit: providerErr.status, codeSeen: /provider_config_missing/.test(providerErr.stderr + providerErr.stdout) },
  packagedLayout: layoutOut,
  boundary: boundarySummary,
  gates: {
    allPass: checks.every((c) => c.ok),
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    failed: checks.filter((c) => !c.ok).map((c) => c.name),
    items: checks,
  },
  honestGaps: [
    'OpenAI-compatible adapter 仅以注入 fetch 单测/runtime 集成验证；真实线上 Provider/公网调用（G-10）待凭据/网络条件，不伪造。',
    'Java client 编译/运行（G-03）本机无 Java Runtime，维持 external-blocked。',
    '完整安装包未重打（G-07）；本包用模拟 Resources/core/packages 布局验证加载（G-05 收口）。',
    '独立仓/npm publish（G-04）与协议正式 v1 冻结（G-09）待 owner 单独发令/对外裁决，未执行。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
