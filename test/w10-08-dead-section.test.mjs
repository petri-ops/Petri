/**
 * W10-08 — agent-runner「Tool Calling 指南」死段删除 + BLOCK-172 CP-6 回归修复：
 * - 桌面链 runAgentLoop 在「=== Tool Calling 指南 ===」标记后拼的整段（指南/Act 反馈/
 *   vision 指引/Action Card 协议/MEMORY.md 写入指引）都被 desktop-agent-prompt 的
 *   strip 切掉 = 死段。规则块已覆盖其中大部分语义，按死段删除。
 * - 回归修复：BLOCK-172 CP-6 的「.petri/MEMORY.md 写入指引」落地时在 strip 之后
 *   （cad88ea73：606 行 vs 618 行=活），后续重构挪进死区后模型再也看不到。
 *   恢复为 strip 后的独立注入（appendMemoryWriteGuide）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W10-08 desktop-agent-prompt 提供 appendMemoryWriteGuide（strip 后注入）', () => {
  const { appendDesktopAgentInstructions, appendMemoryWriteGuide } = require(
    path.join(ROOT, 'core/petri-server/helpers/desktop-agent-prompt.js')
  );
  assert.equal(typeof appendMemoryWriteGuide, 'function', 'appendMemoryWriteGuide 存在');
  const base = appendDesktopAgentInstructions('BASE');
  const full = appendMemoryWriteGuide(base);
  // BLOCK-172 CP-6 原文语义保留（写侧通道 + 自动注入说明）
  assert.ok(full.includes('.petri/MEMORY.md'), '恢复 MEMORY.md 写入指引');
  assert.ok(full.includes('workspace_write'), '写侧通道语义保留');
  // 组合只注入一次（runAgentLoop 不再在死段里拼同名行）
  assert.equal(full.split('.petri/MEMORY.md').length - 1, 1, 'MEMORY.md 指引只出现一次');
});

test('W10-08 agent-runner 死段删除：标记行与死段内容不再存在', () => {
  const src = read('core/petri-server/agent-runner.js');
  assert.ok(!src.includes('=== Tool Calling 指南 ==='), '死段标记行已删');
  assert.ok(!src.includes('/plugin/<id>/<slug>'), 'W10-03 遗留的 /plugin 指令随死段消失');
  assert.ok(!src.includes('scope="plugins"'), 'W10-03 遗留的 plugins scope 指令随死段消失');
  assert.ok(!src.includes('renderPluginDemoPathsForPrompt'), '死段唯一消费的 demo 路径渲染已摘除');
  // 活内容保留：announce/strip/pack fragments 链不破坏
  assert.ok(src.includes('announceActiveConversation'), 'announce 链保留');
  assert.ok(src.includes('appendDesktopAgentInstructions(systemPrompt)'), 'strip 接线保留');
  assert.ok(src.includes('renderPackPromptFragments()'), 'pack fragments 保留');
});

test('W10-08 agent-runner 在 strip 之后恢复 MEMORY.md 写入指引', () => {
  const src = read('core/petri-server/agent-runner.js');
  const stripIdx = src.indexOf('systemPrompt = appendDesktopAgentInstructions(systemPrompt)');
  const memIdx = src.indexOf('appendMemoryWriteGuide(systemPrompt)');
  assert.ok(stripIdx > 0, 'strip 接线在');
  assert.ok(memIdx > stripIdx, 'MEMORY.md 指引在 strip 之后（BLOCK-172 CP-6 原序恢复）');
});
