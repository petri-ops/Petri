/**
 * W8-15 — 5 处列表 limit 边界统一钳制（limit=0 不再无限；显式超大值封顶）。
 * 保留 files.js「不传 limit = 全量」既有契约（block67 钉住）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W8-15 files.js：显式 limit 经 clampInteger，保留不传=全量', () => {
  const src = read('core/petri-server/routes/files.js');
  assert.match(src, /clampInteger/);
  assert.equal((src.match(/clampInteger\(/g) || []).length >= 2, true);
  assert.match(src, /req\.query\.limit === undefined \? 0 :/);
});

test('W8-15 其余三处边界：task-actions/notices/spawn-agent-tools 均用 clampInteger', () => {
  for (const rel of [
    'core/petri-server/routes/ai-agent/task-actions.js',
    'core/petri-server/routes/harness/notices.js',
    'core/petri-server/agent-tools/spawn-agent-tools.js',
  ]) {
    assert.match(read(rel), /clampInteger/, `${rel} 未钳制`);
  }
});
