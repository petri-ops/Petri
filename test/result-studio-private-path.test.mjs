/**
 * W8-20 — RS 退役后仍被 7 个活模块依赖、此前唯一无直接测试的模块：
 * core/shared-backend/result-studio-private-path.js 契约测试（零生产改动）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  ResultStudioPrivatePathError,
  resolveWorkspaceAnchor,
  ensurePrivateDirectory,
  inspectPrivateDirectory,
  inspectPrivateEntry,
  createPrivateFileExclusiveSync,
  removePrivatePathSync,
} = require('../core/shared-backend/result-studio-private-path.js');

function fixture(t) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-private-path-'));
  t.after(() => { try { fs.rmSync(ws, { recursive: true, force: true }); } catch {} });
  return ws;
}

test('W8-20 private-path：workspace anchor realpath + 目录创建幂等', (t) => {
  const ws = fixture(t);
  const anchor = resolveWorkspaceAnchor(ws);
  assert.equal(anchor, fs.realpathSync(ws));
  const dir = ensurePrivateDirectory(ws, ['.petri', 'result-objects']);
  assert.equal(fs.existsSync(dir), true);
  assert.ok(dir.startsWith(anchor));
  assert.equal(ensurePrivateDirectory(ws, ['.petri', 'result-objects']), dir);
  assert.equal(inspectPrivateDirectory(ws, ['.petri', 'result-objects']), dir);
  assert.equal(inspectPrivateDirectory(ws, ['.petri', 'absent'], { allowMissing: true }), null);
});

test('W8-20 private-path：越界组件 / symlink 均 fail-closed', (t) => {
  const ws = fixture(t);
  for (const bad of [['..'], ['a/b'], ['.'], ['']]) {
    assert.throws(() => ensurePrivateDirectory(ws, bad), (e) =>
      e instanceof ResultStudioPrivatePathError && e.code === 'private_path_component_invalid');
  }
  ensurePrivateDirectory(ws, ['.petri']);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-private-outside-'));
  t.after(() => { try { fs.rmSync(outside, { recursive: true, force: true }); } catch {} });
  fs.symlinkSync(outside, path.join(ws, '.petri', 'link'), 'junction');
  assert.throws(() => inspectPrivateEntry(ws, ['.petri', 'link'], { kind: 'directory' }), (e) =>
    e instanceof ResultStudioPrivatePathError && e.code === 'private_path_symlink');
});

test('W8-20 private-path：独占写 + 拒绝覆盖 + 删除', (t) => {
  const ws = fixture(t);
  ensurePrivateDirectory(ws, ['.petri']);
  const target = createPrivateFileExclusiveSync(ws, ['.petri', 'result.json'], '{"ok":true}');
  assert.equal(fs.readFileSync(target, 'utf8'), '{"ok":true}');
  assert.throws(() => createPrivateFileExclusiveSync(ws, ['.petri', 'result.json'], 'x'), (e) =>
    e instanceof ResultStudioPrivatePathError);
  assert.equal(removePrivatePathSync(ws, ['.petri', 'result.json']), true);
  assert.equal(removePrivatePathSync(ws, ['.petri', 'result.json'], { force: true }), false);
});
