/**
 * P1-2 — 只读死循环护栏、Provider 协议归一化与离线向量维度解耦契约测试。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const {
  createAgentToolCallController,
  createContinuationGuard,
  runAgentToolCallBatch,
} = require(path.join(ROOT, 'server/helpers/agent/agent-loop-control.js'));
const {
  openAIToAnthropicRequest,
  anthropicToOpenAIResponse,
} = require(path.join(ROOT, 'vendor/kernel/model/protocol-conversion.js'));
const { normalizeUsage } = require(path.join(ROOT, 'vendor/kernel/model/protocol-usage.js'));
const { AnthropicStreamAggregator } = require(path.join(ROOT, 'vendor/kernel/model/stream-aggregate.js'));
const {
  openAIToResponsesRequest,
  ResponsesProvider,
} = require(path.join(ROOT, 'vendor/kernel-adapters/providers/responses.js'));
const { DeepSeekProvider } = require(path.join(ROOT, 'vendor/kernel-adapters/providers/deepseek.js'));
const {
  acceptedEmbeddingVectors,
  resolveActiveEmbeddingConfig,
} = require(path.join(ROOT, 'vendor/kernel/memory/embedding-dim-guard.js'));

test('P1-2① 交互态解耦 read-only 死循环（6 次同参 & A-B-A-B-A-B 振荡硬停），跨轮复用 call_1 允许', async () => {
  const ctrl = createAgentToolCallController({ canAskApproval: () => true });
  // 跨轮复用 call_1 不再误拒
  ctrl.beginTurn();
  assert.equal(ctrl.parse({ id: 'call_1', function: { name: 'workspace_read', arguments: '{"path":"a"}' } }).ok, true);
  ctrl.beginTurn();
  assert.equal(ctrl.parse({ id: 'call_1', function: { name: 'workspace_read', arguments: '{"path":"b"}' } }).ok, true);
  // 同轮重复仍拒
  assert.equal(ctrl.parse({ id: 'call_1', function: { name: 'workspace_read', arguments: '{"path":"c"}' } }).error, 'duplicate_tool_call');

  // 交互态 read-only 连续 6 次同参触发硬停
  const ctrl2 = createAgentToolCallController({ canAskApproval: () => true });
  let last = null;
  for (let i = 0; i < 6; i++) {
    ctrl2.beginTurn();
    last = ctrl2.parse({ id: `r_${i}`, function: { name: 'workspace_read', arguments: '{"path":"same.txt"}' } });
  }
  assert.equal(last.ok, false);
  assert.equal(last.error, 'repeated_tool_call');
  assert.equal(ctrl2.anomalyHit(), true);

  // A→B→A→B→A→B 振荡检测
  const ctrl3 = createAgentToolCallController({ canAskApproval: () => true });
  let res = null;
  for (let i = 0; i < 6; i++) {
    ctrl3.beginTurn();
    const p = i % 2 === 0 ? '{"path":"a.txt"}' : '{"path":"b.txt"}';
    res = ctrl3.parse({ id: `alt_${i}`, function: { name: 'workspace_read', arguments: p } });
  }
  assert.equal(res.ok, false);
  assert.equal(res.error, 'alternating_tool_loop');
});

test('P1-2② continuationGuard 随 requestMaxTokens 缩放，runAgentToolCallBatch 并发抛错仍配对返回', async () => {
  const cg = createContinuationGuard({ maxChains: 4, requestMaxTokens: 65536 });
  cg.recordTruncation(65536);
  assert.equal(cg.capHit(), false, '单次 65536 满额截断不得立刻耗尽 4 链续写预算');

  const ctrl = createAgentToolCallController({});
  const batch = await runAgentToolCallBatch({
    controller: ctrl,
    toolCalls: [
      { id: 'p1', function: { name: 'workspace_read', arguments: '{"path":"a"}' } },
      { id: 'p2', function: { name: 'workspace_read', arguments: '{"path":"b"}' } },
    ],
    execute: async (parsed) => {
      if (parsed.args.path === 'a') throw new Error('boom');
      return { ok: true, content: 'ok' };
    },
    reject: async (parsed) => ({ ok: false, error: parsed.error, message: parsed.message }),
  });
  assert.equal(batch.outcomes.length, 2, '并发异常不得丢失配对结果');
  assert.equal(batch.outcomes[0].outcome.error, 'tool_execution_error');
  assert.equal(batch.outcomes[1].outcome.ok, true);
});

test('P1-2③ Anthropic 协议归一化：cache 累加、合并连续 tool_result、thinking 禁用 temperature/any、保留 thinking 块', () => {
  // cacheRead <= input 也必须累加
  const u = normalizeUsage({ input_tokens: 200, output_tokens: 10, cache_read_input_tokens: 80, cache_creation_input_tokens: 20 });
  assert.equal(u.input, 300);

  const req = openAIToAnthropicRequest({
    model: 'claude-test',
    temperature: 0.4,
    thinking: { type: 'enabled', budget_tokens: 8000 },
    tool_choice: 'required',
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'go' },
      { role: 'assistant', content: null, tool_calls: [{ id: '1', function: { name: 'f', arguments: '{}' } }, { id: '2', function: { name: 'f', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: '1', content: 'r1' },
      { role: 'tool', tool_call_id: '2', content: 'r2' },
    ],
  });
  assert.equal(req.temperature, undefined, 'thinking enabled 时不得发 temperature');
  assert.deepEqual(req.tool_choice, { type: 'auto' }, 'thinking enabled 时不得强制 tool_choice=any');
  const toolResultTurns = req.messages.filter((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result'));
  assert.equal(toolResultTurns.length, 1, '连续 tool_result 必须合并为单条 user');
  assert.equal(toolResultTurns[0].content.length, 2);

  const agg = new AnthropicStreamAggregator();
  agg.feed('data: {"type":"message_start","message":{"id":"m1","model":"c","usage":{"input_tokens":50,"cache_read_input_tokens":20}}}\n\n');
  agg.feed('data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n');
  agg.feed('data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"step1"}}\n\n');
  agg.feed('data: {"type":"content_block_stop","index":0}\n\n');
  agg.feed('data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":12}}');
  const openAi = anthropicToOpenAIResponse(agg.getResult(), 'c');
  assert.equal(openAi.choices[0].message.reasoning_content, 'step1');
  assert.equal(openAi.usage.prompt_tokens, 70);
  assert.equal(openAi.usage.cache_read_tokens, 20);
});

test('P1-2④ Responses API 提升 system→instructions、展平 tool_choice、转发 reasoning/tool_call/usage', async () => {
  const req = openAIToResponsesRequest({
    model: 'ds-r',
    messages: [{ role: 'system', content: 'be strict' }, { role: 'user', content: 'hi' }],
    tool_choice: { type: 'function', function: { name: 'my_tool' } },
  });
  assert.equal(req.instructions, 'be strict');
  assert.equal(req.input.some((m) => m.role === 'system'), false);
  assert.deepEqual(req.tool_choice, { type: 'function', name: 'my_tool' });

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('event: response.reasoning_summary_text.delta\ndata: {"delta":"think"}\n\n');
    res.write('event: response.output_item.added\ndata: {"output_index":0,"item":{"id":"fc1","type":"function_call","call_id":"c1","name":"ws","arguments":""}}\n\n');
    res.write('event: response.function_call_arguments.delta\ndata: {"item_id":"fc1","output_index":0,"delta":"{\\"a\\":1}"}\n\n');
    res.write('event: response.completed\ndata: {"id":"r1","status":"completed","output":[],"usage":{"input_tokens":10,"output_tokens":5}}\n\n');
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const events = [];
    const prov = new ResponsesProvider();
    const out = await prov.chatStream('k', { model: 'ds-r', messages: [] }, {}, (e) => events.push(e), {
      baseUrl: `http://127.0.0.1:${server.address().port}`,
    });
    assert.ok(events.some((e) => e.type === 'reasoning_delta' && e.content === 'think'));
    assert.ok(events.some((e) => e.type === 'tool_call_delta'));
    assert.ok(events.some((e) => e.type === 'usage'));
    assert.equal(out.choices[0].message.tool_calls[0].function.name, 'ws');
    assert.equal(out.choices[0].message.tool_calls[0].function.arguments, '{"a":1}');
  } finally {
    server.close();
  }
});

test('P1-2⑤ OpenAI 兼容 appendToolCall 幂等、聚合 reasoning_content、openai 发 include_usage', async () => {
  let seenBody = null;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seenBody = JSON.parse(raw);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"reasoning_content":"r1"}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"{"}}]}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"}"}}]}}],"finish_reason":"tool_calls"}\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const prov = new DeepSeekProvider({ name: 'openai', requiresApiKey: false });
    const out = await prov.chatStream('', { model: 'gpt-4o', messages: [] }, {}, () => {}, {
      baseUrl: `http://127.0.0.1:${server.address().port}`,
      profile: { provider: 'openai' },
    });
    assert.deepEqual(seenBody.stream_options, { include_usage: true });
    assert.equal(out.choices[0].message.reasoning_content, 'r1');
    assert.equal(out.choices[0].message.tool_calls[0].id, 'call_1');
    assert.equal(out.choices[0].message.tool_calls[0].function.name, 'read_file');
  } finally {
    server.close();
  }
});

test('P1-2⑥ 离线 embedding-dim-guard 支持本地 768d/auto 与显式配置', () => {
  assert.equal(acceptedEmbeddingVectors([new Float32Array(768)]), null, '默认 1024 仍拒 768');
  assert.ok(acceptedEmbeddingVectors([new Float32Array(768)], { expectedDim: 768 }));
  assert.ok(acceptedEmbeddingVectors([new Float32Array(384), new Float32Array(384)], { expectedDim: 'auto' }));
  assert.equal(acceptedEmbeddingVectors([new Float32Array(384), new Float32Array(768)], { expectedDim: 'auto' }), null);
  assert.deepEqual(resolveActiveEmbeddingConfig({ model: 'nomic-embed-text', dim: 768 }), { model: 'nomic-embed-text', dim: 768 });
});
