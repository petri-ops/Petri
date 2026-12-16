/**
 * KERNEL-SDK-S5 HK-01 — 缺口补强：OpenAI-compatible 参考 adapter、模型规划 planner、模拟 packaged 布局。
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
const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));
const adapterPath = path.join(ROOT, 'host/packages/kernel-cli/adapters/openai-compatible.js');

test('S5 OpenAI-compatible 参考 adapter：请求映射/响应解析/错误脱敏/配置缺失', async () => {
  const { createOpenAICompatibleProvider } = require(adapterPath);
  assert.equal(typeof createOpenAICompatibleProvider, 'function');
  assert.throws(() => createOpenAICompatibleProvider({}), (err) => err.code === 'provider_config_missing');

  const requests = [];
  const provider = createOpenAICompatibleProvider({
    apiKey: 'test-secret-key',
    baseUrl: 'https://provider.example/v1',
    model: 'test-model',
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      const body = JSON.parse(init.body);
      if (body.messages.some((m) => m.role === 'tool')) {
        return new Response(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'final answer', tool_calls: [] } }],
          usage: { prompt_tokens: 7, completion_tokens: 3 },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        choices: [{
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'echo', arguments: '{"text":"hi"}' } }],
          },
        }],
        usage: { prompt_tokens: 12, completion_tokens: 4 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(provider.id, 'openai-compatible');
  const caps = provider.getCapabilities();
  assert.equal(caps.tools, true);
  assert.deepEqual(caps.models, ['test-model']);

  const first = await provider.complete({
    taskId: 't1',
    traceId: 'tr1',
    messages: [{ role: 'user', content: 'hello' }],
    tools: [{ name: 'echo', description: 'echo', schema: { type: 'object', properties: { text: { type: 'string' } } } }],
    metadata: { step: 1 },
  });
  assert.equal(requests[0].url, 'https://provider.example/v1/chat/completions');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer test-secret-key');
  const body = JSON.parse(requests[0].init.body);
  assert.equal(body.model, 'test-model');
  assert.equal(body.tools[0].type, 'function');
  assert.equal(body.tools[0].function.name, 'echo');
  assert.equal(first.toolCalls.length, 1);
  assert.equal(first.toolCalls[0].name, 'echo');
  assert.deepEqual(first.toolCalls[0].arguments, { text: 'hi' });
  assert.deepEqual(first.usage, { inputTokens: 12, outputTokens: 4, costCNY: 0 });
  assert.equal(first.content, '');

  // runtime 集成：provider 经真实 kernel.runtime 跑通工具→最终答复
  const result = await kernel.runtime.runAgentTask({
    task: { id: 'openai-task', goal: 'hello', tools: ['echo'], permissions: ['read'] },
    modelProvider: provider,
    toolRegistry: {
      listTools: () => [],
      getTool: () => ({ name: 'echo', contract: { idempotency: 'pure', capability: 'read', schema: { type: 'object' } } }),
      execute: async (name, args) => ({ ok: true, data: { echoed: args.text } }),
    },
    policy: { evaluate: () => ({ decision: 'allow', reason: 'test' }) },
    events: { emit() {} },
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.output, 'final answer');
  assert.equal(result.usage.inputTokens, 19);
  assert.equal(result.usage.outputTokens, 7);

  // HTTP 错误：结构化 provider_error 且错误消息不含 apiKey
  const failing = createOpenAICompatibleProvider({
    apiKey: 'super-secret-api-key',
    baseUrl: 'https://provider.example/v1',
    model: 'm',
    fetchImpl: async () => new Response('upstream down', { status: 503 }),
  });
  await assert.rejects(
    () => failing.complete({ messages: [{ role: 'user', content: 'x' }], tools: [] }),
    (err) => err.code === 'provider_error' && !String(err.message).includes('super-secret-api-key'),
  );
});

test('S5 模型规划器 planner：JSON 计划解析/校验/错误处理，可驱动编排', async () => {
  const planner = kernel.orchestration.planTaskOrchestration;
  assert.equal(typeof planner, 'function');
  const providerFor = (content) => ({
    id: 'planner-mock',
    getCapabilities: () => ({ models: ['m'], tools: false, streaming: false }),
    complete: async () => ({ content, toolCalls: [], usage: { inputTokens: 5, outputTokens: 3, costCNY: 0 } }),
  });
  const planResult = await planner({
    modelProvider: providerFor('```json\n{"mode":"parallel","subtasks":[{"id":"a","goal":"do a"},{"id":"b","goal":"do b"}]}\n```'),
    task: { id: 'p1', goal: 'root goal', tools: ['echo'] },
  });
  assert.equal(planResult.source, 'model');
  assert.equal(planResult.plan.mode, 'parallel');
  assert.equal(planResult.plan.subtasks.length, 2);
  assert.equal(planResult.plan.subtasks[0].id, 'a');

  await assert.rejects(
    () => planner({ modelProvider: providerFor('not json'), task: { id: 'p2', goal: 'g' } }),
    (err) => err.code === 'invalid_plan',
  );
  await assert.rejects(
    () => planner({ modelProvider: providerFor('{"mode":"parallel","subtasks":[{"id":"a","goal":"a"},{"id":"a","goal":"b"}]}'), task: { id: 'p3', goal: 'g' } }),
    (err) => err.code === 'duplicate_subtask_id',
  );
  await assert.rejects(
    () => planner({ modelProvider: providerFor('{"mode":"parallel","subtasks":[]}'), task: { id: 'p4', goal: 'g' } }),
    (err) => err.code === 'invalid_orchestration_spec' || err.code === 'invalid_plan',
  );
  await assert.rejects(
    () => planner({ modelProvider: providerFor('{}'), task: { id: 'p5', goal: '' } }),
    (err) => err.code === 'invalid_plan_payload',
  );

  // planner 结果可直接交给 Task API 编排执行
  const api = kernel.orchestration.createTaskApi({
    runAgentTask: async ({ task }) => ({ status: 'completed', output: `run:${task.id}:${task.goal}`, steps: 1, trace: [], artifacts: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costCNY: 0 } }),
  });
  const runRes = await api.runTask({ id: 'planned', goal: 'root', tools: ['echo'], orchestration: planResult.plan });
  assert.equal(runRes.status, 'completed');
  assert.equal(runRes.subtasks.length, 2);
});

test('S5 CLI --auto-plan：mock provider 生成计划并由编排执行', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s5-cli-'));
  try {
    const res = spawnSync(process.execPath, [
      path.join(ROOT, 'host/packages/kernel-cli/cli.js'),
      '--goal', 'echo hello', '--tools', 'echo', '--auto-approve', '--auto-plan', '--json',
      '--store', path.join(tmp, 'store.json'),
    ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const out = JSON.parse(res.stdout.trim().split('\n').slice(-1)[0]);
    assert.equal(out.status, 'completed');
    assert.equal(out.orchestration.mode, 'parallel');
    assert.equal(out.subtasks.length, 1);
    assert.equal(out.output, 'echo:echo hello');
    assert.equal(out.toolCalls, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S5 模拟 packaged 布局：Resources/host/packages/{kernel,std} 复制后可直接 require 运行', () => {
  const script = path.join(ROOT, 'scripts/kernel-packaged-layout-check.mjs');
  assert.ok(fs.existsSync(script));
  const res = spawnSync(process.execPath, [script, '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const out = JSON.parse(res.stdout.trim().split('\n').slice(-1)[0]);
  assert.equal(out.ok, true);
  assert.equal(out.kernelName, '@petri/kernel');
  assert.ok(out.filesCopied >= 70);
  assert.equal(out.runtimeStatus, 'completed');
});

test('S5 CLI --provider=openai-compatible 缺配置时结构化报错（无网络调用）', () => {
  const env = { ...process.env };
  delete env.KERNEL_CLI_API_KEY;
  delete env.KERNEL_CLI_BASE_URL;
  delete env.KERNEL_CLI_MODEL;
  const res = spawnSync(process.execPath, [
    path.join(ROOT, 'host/packages/kernel-cli/cli.js'),
    '--provider', 'openai-compatible', '--goal', 'hi', '--json',
  ], { cwd: ROOT, encoding: 'utf8', env, timeout: 30000 });
  assert.equal(res.status, 1);
  assert.match(res.stderr + res.stdout, /provider_config_missing/);
});
