/**
 * W8-17 — 空转门与指标中可独立落地的两项：
 * ① memory-lifecycle DDL 每调用都跑 → 每 handle 一次；② flushLogs 空操作 → 真 flush。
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

test('W8-17 DDL 每 handle 一次：WeakSet guard 在场', () => {
  const src = read('host/server/helpers/memory/memory-lifecycle.js');
  assert.match(src, /WeakSet/);
  assert.match(src, /_ddlDone\.has\(sqlite\)/);
});

test('W8-17 DDL catch 收窄：只吞「已存在」类错误', () => {
  const src = read('host/server/helpers/memory/memory-lifecycle.js');
  assert.match(src, /duplicate column|already exists/i);
});

test('W8-17 flushLogs 真 flush：等 drain + fsync fd（非空写）', () => {
  const src = read('host/packages/electron-backend/src/backend-proc-manager.js');
  assert.match(src, /async function flushLogs/);
  assert.match(src, /fsync|drain/);
  assert.doesNotMatch(src, /s\.write\(""\)/);
  assert.match(read('src/ipc/diagnostic.js'), /await flushLogs\(\)/);
});

// W8-12 — desktopBridge 绕行棘轮：新增直读必须判红（负测用纯函数，不改工作区）
test('W8-12 desktopBridge 绕行计数：直接全局与 cast 形态都能识别', () => {
  const { countBypasses } = require(path.join(ROOT, 'scripts/desktop-bridge-ratchet.mjs'));
  assert.equal(countBypasses("const x = await window.petriDesktop?.data.info();"), 1);
  assert.equal(countBypasses("const x = (window as { petri?: unknown }).petri;"), 1);
  assert.equal(countBypasses("// window.petriDesktop?.data.info()\nconst ok = 1;"), 0);
  assert.equal(countBypasses("const b = getBridge('files');"), 0);
});
