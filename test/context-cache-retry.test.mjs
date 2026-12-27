/**
 * P1-1 — 上下文工程、KV 前缀缓存、CJK token 估算与 retry/stall-resume 修复契约测试。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const estimator = require(path.join(ROOT, 'server/helpers/model/token-estimator.js'));
const trimmer = require(path.join(ROOT, 'server/helpers/agent/message-trimmer.js'));
const ratios = require(path.join(ROOT, 'vendor/kernel/model/model-token-ratios.js'));
const { createResumeEventFilter } = require(path.join(ROOT, 'vendor/kernel/loop/loop-stall-resume.js'));
const { createAgentResilience } = require(path.join(ROOT, 'vendor/kernel-adapters/agent/agent-resilience.js'));

test('P1-1① CJK 启发式估算不再 3.7-5x 低估，且计入 tool_calls.arguments 与图片部件', () => {
  const cjk = '中文测试文本'.repeat(200); // 1200 CJK chars
  const cjkTokens = estimator.countTokens(cjk);
  assert.ok(cjkTokens >= 1000 && cjkTokens <= 1400, `CJK 1200 字应估算约 1200 tok，实际 ${cjkTokens}`);

  const bigArgs = 'x'.repeat(20000);
  const tcTokens = estimator.countMessages([
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', function: { name: 'workspace_write', arguments: bigArgs } }] },
  ]);
  assert.ok(tcTokens > 4000, `20KB tool_calls.arguments 必须计入 token，实际 ${tcTokens}`);

  const imgTokens = estimator.countMessages([
    { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,aaa' } }] },
  ]);
  assert.ok(imgTokens >= 800, `图片部件应计入 token，实际 ${imgTokens}`);
});

test('P1-1② model-token-ratios 在 heuristic 模式下跳过 cl100k 0.65/0.70 缩减种子，观测后仍按 EWMA 收敛', () => {
  ratios._resetForTests();
  assert.equal(ratios.getRatio('deepseek-chat', { estimatorMode: 'heuristic' }), 1.0);
  assert.equal(ratios.getRatio('qwen-max', { estimatorMode: 'heuristic' }), 1.0);
  assert.equal(ratios.calibratedEstimate(1000, 'deepseek-chat', { estimatorMode: 'heuristic' }), 1000);
  // legacy 默认模式保持不变（兼容 BLOCK-163）
  assert.equal(ratios.getRatio('deepseek-chat'), 0.65);
  // 真实观测后 heuristic 模式也使用 EWMA 收敛结果
  ratios.observeRatio('deepseek-chat', 1000, 800);
  assert.equal(ratios.getRatio('deepseek-chat', { estimatorMode: 'heuristic' }), 0.8);
});

test('P1-1③ message-trimmer 保护安全/约束类 trailing system 消息不被静默裁掉', () => {
  const msgs = [
    { role: 'system', content: 'static prefix' },
    { role: 'user', content: 'a'.repeat(4000) },
    { role: 'assistant', content: 'b'.repeat(4000) },
    { role: 'user', content: 'c'.repeat(4000) },
    { role: 'system', content: '=== 本轮只读约束 ===\n禁止写操作。' },
    { role: 'system', content: '=== 计划模式 ===\n仅输出方案。' },
  ];
  const res = trimmer.trimMessagesToBudget({
    fullMessages: msgs,
    contextWindow: 3000,
    headroom: 500,
    systemPromptTokens: 20,
  });
  const keptContents = res.messages.map((m) => String(m.content || ''));
  assert.ok(keptContents.some((t) => t.includes('本轮只读约束')), '必须保留本轮只读约束');
  assert.ok(keptContents.some((t) => t.includes('计划模式')), '必须保留计划模式约束');
});

test('P1-1④ microcompactMessages 仅按 tool-result token 触发主动折叠，1M 窗口不被 system/历史误触发', () => {
  const resilience = createAgentResilience({ resolveFlag: () => true, tokenEstimator: estimator, aiUsage: {} });
  const msgs = [
    { role: 'system', content: 's'.repeat(40000) }, // ~10000 tok system
    { role: 'user', content: 'hi' },
  ];
  for (let i = 0; i < 8; i++) {
    msgs.push({ role: 'assistant', content: null, tool_calls: [{ id: `a${i}`, function: { name: 'r', arguments: '{}' } }, { id: `b${i}`, function: { name: 'r', arguments: '{}' } }] });
    msgs.push({ role: 'tool', tool_call_id: `a${i}`, name: 'r', content: 'ok' });
    msgs.push({ role: 'tool', tool_call_id: `b${i}`, name: 'r', content: 'ok' });
  }
  const out = resilience.microcompactMessages(msgs, { contextWindow: 1_000_000 });
  assert.equal(out.triggered, false, '系统提示 10K 但工具结果极小时不得误触发 microcompact');
  assert.equal(out.folded, 0);
});

test('P1-1⑤ loop-stall-resume 支持嵌套 event.delta.id 且精确前缀不匹配时不按长度乱裁', () => {
  const fTool = createResumeEventFilter({ emittedTextLength: 0, emittedToolCallIds: ['tc_nested'] });
  assert.equal(fTool({ type: 'tool_call_delta', delta: { id: 'tc_nested', arguments: '{}' } }).suppressed, true);
  assert.equal(fTool({ type: 'tool_call_delta', delta: { id: 'tc_fresh', arguments: '{}' } }).suppressed, false);

  const fExact = createResumeEventFilter({ emittedText: '你好世界', emittedTextLength: 4 });
  assert.deepEqual(
    fExact({ type: 'content_delta', content: '你好世界，继续' }),
    { type: 'content_delta', content: '，继续', suppressed: false },
  );

  const fDiverge = createResumeEventFilter({ emittedText: '你好世界', emittedTextLength: 4 });
  const diverged = fDiverge({ type: 'content_delta', content: '换一种说法重新开始' });
  assert.equal(diverged.content, '换一种说法重新开始', '前缀改写时不得按长度截断成乱码');
  assert.equal(diverged.prefixDiverged, true);
  assert.equal(diverged.suppressed, false);
});

test('P1-1⑥ provider-turn 收集 tool_call_delta id、传 emittedText 且禁用内层 stall 重试叠加', () => {
  const pt = fs.readFileSync(path.join(ROOT, 'server/helpers/loop-orchestrator/provider-turn.js'), 'utf8');
  assert.match(pt, /stallRetryDelaysMs:\s*\[\]/);
  assert.match(pt, /srEmittedToolIds\.push\(tcId\)/);
  assert.match(pt, /emittedText:\s*streamedText/);
  const ar = fs.readFileSync(path.join(ROOT, 'server/agent-runner.js'), 'utf8');
  assert.match(ar, /staticPrompt \+=[\s\S]*本轮只读约束/);
  assert.match(ar, /staticPrompt \+= PLAN_MODE_PROMPT_SECTION/);
  const lo = fs.readFileSync(path.join(ROOT, 'server/loop-orchestrator.js'), 'utf8');
  assert.match(lo, /observeRatio\(/);
});
