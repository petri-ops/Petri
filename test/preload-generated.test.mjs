/**
 * HOST-REFACTOR-BF E — 壳层 IPC preload 单一来源生成契约。
 * 真源：src/ipc/channels.js + src/preload.template；产物：src/preload.js（GENERATED，不手改）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('E：preload 生成物与模板+channels 一致（--check 绿）', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/generate-preload.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /PASS/);
});

test('E：preload.js 标注 GENERATED，模板用 __IPC_CHANNEL__ 引用而非手写通道字面量', () => {
  const preload = read('src/preload.js');
  const template = read('src/preload.template');
  assert.ok(preload.startsWith('// GENERATED FILE'), 'preload.js 必须有 GENERATED 文件头');
  assert.ok(template.includes("__IPC_CHANNEL__('app','writeClipboard')__"), '模板以 channels 键引用 writeClipboard');
  assert.ok(template.includes("__IPC_CHANNEL__('window','isMaximized')__"), '模板以 channels 键引用 window.isMaximized');
  assert.equal(/['"]app:write-clipboard['"]/.test(template), false, '模板不得手写通道字面量');
  assert.ok(preload.includes("'app:write-clipboard'"), '生成物含字面量通道名（sandbox 自包含）');
  assert.equal(preload.includes('__IPC_CHANNEL__('), false, '生成物不得残留占位标记');
});

test('E：channels.js 仍是唯一通道注册表（值唯一、无重复）', () => {
  const channels = JSON.parse(JSON.stringify(require('../src/ipc/channels.js')));
  const values = [];
  for (const sub of Object.values(channels)) for (const v of Object.values(sub)) values.push(v);
  assert.ok(values.length > 150);
  assert.equal(new Set(values).size, values.length, '通道值必须唯一');
});
