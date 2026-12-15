/**
 * W8-14 — 取末 seq 不得全量回放事件流（20万行 287ms）；统一用
 * appendAgentTaskEventAuto（MAX(seq)+1 单点分配，W5-01 已有）。
 * HK-01 源码契约红绿先行。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SITES = [
  'core/petri-server/agent-tools/agent-tool-interceptor.js',
  'core/petri-server/agent-tools/federation-tools.js',
  'core/petri-server/helpers/agent-fallback.js',
  'core/packages/kernel-adapters/agent/conversation-compaction.js',
  'core/petri-server/routes/ai-agent/task-actions.js',
  'core/petri-server/routes/ai-agent/resume.js',
  'core/petri-server/agent-tools/spawn-agent-tools.js',
];

test('W8-14 写事件路径：不再 getAgentTaskEventsSince(0, ALL_LIMIT) 只为取末 seq', () => {
  for (const rel of SITES) {
    const src = read(rel);
    // 允许保留全量回放但必须是对事件内容本身的操作（buildProgressDigest 等），
    // 禁止 `const seq = (events.length ? events[events.length - 1].seq : 0) + 1` 形态。
    assert.doesNotMatch(src, /const seq = \(events\.length \? events\[events\.length - 1\]\.seq : 0\) \+ 1/, `${rel} 仍全量回放取 seq`);
  }
});

test('W8-14 写事件路径统一 appendAgentTaskEventAuto', () => {
  for (const rel of SITES) {
    assert.match(read(rel), /appendAgentTaskEventAuto/, `${rel} 未用单点分配器`);
  }
});

test('W8-14 单点分配器：MAX(seq)+1 语义在场', () => {
  const src = read('core/petri-server/agent-task-store.js');
  assert.match(src, /COALESCE\(MAX\(seq\),0\)\+1/);
});
